<?php
/**
 * Face ID / huella con WebAuthn (passkeys), sin librerías externas.
 *
 * Registro: el teléfono crea una llave dentro de su chip seguro, protegida con
 * su biometría. El servidor guarda solo la llave pública.
 *
 * Checada: el reto son los bytes del texto "celioh|<uuid>|<tipo>|<ts_ms>".
 * Así la firma funciona sin internet, queda atada a esa checada exacta y el
 * servidor la verifica al sincronizar. (Sin hash en el teléfono: Safari exige
 * pedir Face ID directo desde el toque, sin operaciones asíncronas antes.)
 */
declare(strict_types=1);

/** Dominio de la app para Face ID / huella. Vacío en config.php = el mismo host de la API. */
function webauthn_rp_id(): string
{
    $rp = (string) cfg('webauthn.rp_id', '');
    if ($rp === '' && !empty($_SERVER['HTTP_HOST'])) {
        $rp = strtolower(preg_replace('/:\d+$/', '', (string) $_SERVER['HTTP_HOST']));
    }
    return $rp;
}

function webauthn_origen_valido(string $origen): bool
{
    $permitidos = array_map(fn($o) => rtrim((string) $o, '/'), (array) cfg('webauthn.origenes', []));
    if (!$permitidos && webauthn_rp_id() !== '') {
        $permitidos = ['https://' . webauthn_rp_id()];
    }
    return in_array(rtrim($origen, '/'), $permitidos, true);
}

function reto_checada(string $uuid, string $tipo, int $tsMs): string
{
    return b64url_encode("celioh|{$uuid}|{$tipo}|{$tsMs}");
}

function der_a_pem(string $der): string
{
    return "-----BEGIN PUBLIC KEY-----\n" . chunk_split(base64_encode($der), 64, "\n") . "-----END PUBLIC KEY-----\n";
}

/**
 * Revisa authenticatorData: hash del rp_id y banderas de presencia (UP) y
 * verificación del usuario (UV = biometría o código del teléfono).
 */
function webauthn_revisar_auth_data(string $authData): ?string
{
    if (strlen($authData) < 37) {
        return 'Datos del autenticador incompletos';
    }
    if (!hash_equals(hash('sha256', webauthn_rp_id(), true), substr($authData, 0, 32))) {
        return 'El dominio de la llave no coincide';
    }
    $flags = ord($authData[32]);
    if (($flags & 0x01) === 0) {
        return 'Sin presencia del usuario';
    }
    if (($flags & 0x04) === 0) {
        return 'Sin verificación biométrica';
    }
    return null;
}

/**
 * Valida el registro de una nueva credencial.
 * @return array{ok: bool, error?: string, pem?: string}
 */
function webauthn_validar_registro(array $d, string $retoEsperado): array
{
    $clientJson = b64url_decode((string) ($d['client_data_json'] ?? ''));
    $client = json_decode($clientJson, true);
    if (!is_array($client) || ($client['type'] ?? '') !== 'webauthn.create') {
        return ['ok' => false, 'error' => 'Respuesta del teléfono inválida'];
    }
    if (!hash_equals($retoEsperado, (string) ($client['challenge'] ?? ''))) {
        return ['ok' => false, 'error' => 'El reto no coincide o venció'];
    }
    if (!webauthn_origen_valido((string) ($client['origin'] ?? ''))) {
        return ['ok' => false, 'error' => 'Origen no permitido: ' . ($client['origin'] ?? '')];
    }
    $err = webauthn_revisar_auth_data(b64url_decode((string) ($d['authenticator_data'] ?? '')));
    if ($err) {
        return ['ok' => false, 'error' => $err];
    }
    $der = b64url_decode((string) ($d['llave_publica'] ?? ''));
    $pem = der_a_pem($der);
    if ($der === '' || openssl_pkey_get_public($pem) === false) {
        return ['ok' => false, 'error' => 'Llave pública inválida'];
    }
    return ['ok' => true, 'pem' => $pem];
}

/**
 * Verifica la firma biométrica de una checada.
 * @return array{ok: bool, error?: string, contador?: int}
 */
function webauthn_verificar_checada(array $c, int $empleadoId): array
{
    $w = $c['webauthn'] ?? null;
    if (!is_array($w)) {
        return ['ok' => false, 'error' => 'Falta la firma biométrica'];
    }
    $cred = fila(
        'SELECT * FROM credenciales_biometricas WHERE credencial_id = ? AND empleado_id = ?',
        [(string) ($w['credencial_id'] ?? ''), $empleadoId]
    );
    if (!$cred) {
        return ['ok' => false, 'error' => 'Credencial biométrica no registrada'];
    }
    $clientJson = b64url_decode((string) ($w['client_data_json'] ?? ''));
    $client = json_decode($clientJson, true);
    if (!is_array($client) || ($client['type'] ?? '') !== 'webauthn.get') {
        return ['ok' => false, 'error' => 'Firma biométrica con formato inválido'];
    }
    $reto = reto_checada((string) $c['uuid'], (string) $c['tipo'], (int) $c['ts_ms']);
    if (!hash_equals($reto, (string) ($client['challenge'] ?? ''))) {
        return ['ok' => false, 'error' => 'La firma biométrica no corresponde a esta checada'];
    }
    if (!webauthn_origen_valido((string) ($client['origin'] ?? ''))) {
        return ['ok' => false, 'error' => 'Origen de la firma no permitido'];
    }
    $authData = b64url_decode((string) ($w['authenticator_data'] ?? ''));
    $err = webauthn_revisar_auth_data($authData);
    if ($err) {
        return ['ok' => false, 'error' => $err];
    }
    $firma = b64url_decode((string) ($w['firma'] ?? ''));
    $firmado = $authData . hash('sha256', $clientJson, true);
    $ok = openssl_verify($firmado, $firma, $cred['llave_publica'], OPENSSL_ALGO_SHA256);
    if ($ok !== 1) {
        return ['ok' => false, 'error' => 'Firma biométrica inválida'];
    }
    $contador = unpack('N', substr($authData, 33, 4))[1];
    q(
        'UPDATE credenciales_biometricas SET ultimo_uso = UTC_TIMESTAMP(), contador = GREATEST(contador, ?) WHERE id = ?',
        [$contador, $cred['id']]
    );
    return ['ok' => true, 'contador' => $contador];
}
