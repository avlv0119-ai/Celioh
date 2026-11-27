<?php
/**
 * Face ID / huella (WebAuthn). Requiere internet solo para registrar.
 *
 * GET    ?accion=opciones   → reto y datos para navigator.credentials.create()
 * POST   { accion: "registrar", credencial_id, client_data_json, authenticator_data, llave_publica, algoritmo }
 * DELETE { credencial_id }   → quita la credencial de este empleado
 */
require __DIR__ . '/../lib/bootstrap.php';
require __DIR__ . '/../lib/webauthn.php';

$m = metodo('GET', 'POST', 'DELETE');
$emp = requerir_empleado();
$sesion = $emp['_sesion'];

if (webauthn_rp_id() === '') {
    fallar('La biometría no está configurada en el servidor (webauthn.rp_id).', 503);
}

if ($m === 'GET') {
    $reto = b64url_encode(random_bytes(32));
    q('UPDATE sesiones SET desafio = ?, desafio_expira = ? WHERE id = ?', [$reto, ahora_utc('+5 minutes'), $sesion['id']]);
    $excluir = array_column(filas('SELECT credencial_id FROM credenciales_biometricas WHERE empleado_id = ?', [$emp['id']]), 'credencial_id');
    responder([
        'reto' => $reto,
        'rp' => ['id' => webauthn_rp_id(), 'nombre' => 'Celioh.'],
        'usuario' => [
            'id' => b64url_encode(hash('sha256', 'celioh-empleado-' . $emp['organizacion_id'] . '-' . $emp['id'], true)),
            'nombre' => $emp['org_codigo'] . '-' . $emp['numero_empleado'],
            'nombre_visible' => $emp['nombre'],
        ],
        'excluir' => $excluir,
    ]);
}

if ($m === 'POST') {
    $d = cuerpo_json();
    if (($d['accion'] ?? '') !== 'registrar') {
        fallar('Acción no válida.', 400);
    }
    if (empty($sesion['desafio']) || strtotime($sesion['desafio_expira'] . ' UTC') < time()) {
        fallar('El reto venció. Intenta de nuevo.', 409);
    }
    $credId = (string) texto($d, 'credencial_id', 512, true);
    if (!preg_match('/^[A-Za-z0-9_\-]+$/', $credId)) {
        fallar('Identificador de credencial inválido.', 422);
    }
    $alg = (int) ($d['algoritmo'] ?? 0);
    if (!in_array($alg, [-7, -257], true)) {
        fallar('Algoritmo no soportado.', 422);
    }
    $r = webauthn_validar_registro($d, (string) $sesion['desafio']);
    q('UPDATE sesiones SET desafio = NULL, desafio_expira = NULL WHERE id = ?', [$sesion['id']]);
    if (!$r['ok']) {
        fallar('No se pudo registrar la biometría: ' . $r['error'], 422);
    }
    q(
        'INSERT INTO credenciales_biometricas (empleado_id, credencial_id, llave_publica, algoritmo, user_agent)
         VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE llave_publica = IF(empleado_id = VALUES(empleado_id), VALUES(llave_publica), llave_publica)',
        [$emp['id'], $credId, $r['pem'], $alg, substr($_SERVER['HTTP_USER_AGENT'] ?? '', 0, 255)]
    );
    auditar((int) $emp['organizacion_id'], 'empleado', (int) $emp['id'], $emp['nombre'], 'biometria.registrar',
        'empleado', (int) $emp['id'], null, null, ['credencial' => substr($credId, 0, 16) . '…']);
    responder(['registrada' => true, 'credencial_id' => $credId]);
}

// DELETE
$d = cuerpo_json();
$credId = (string) texto($d, 'credencial_id', 512, true);
q('DELETE FROM credenciales_biometricas WHERE credencial_id = ? AND empleado_id = ?', [$credId, $emp['id']]);
auditar((int) $emp['organizacion_id'], 'empleado', (int) $emp['id'], $emp['nombre'], 'biometria.quitar',
    'empleado', (int) $emp['id']);
responder(['eliminada' => true]);
