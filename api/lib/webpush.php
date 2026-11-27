<?php
/**
 * Web Push en PHP puro (sin Composer):
 *   RFC 8292 — VAPID (JWT firmado con ES256)
 *   RFC 8291 — cifrado del mensaje (aes128gcm, ECDH P-256 + HKDF)
 * Requiere las extensiones openssl y curl (incluidas en Hostinger).
 */
declare(strict_types=1);

function wp_pem_publica(string $raw65): string
{
    $der = hex2bin('3059301306072a8648ce3d020106082a8648ce3d030107034200') . $raw65;
    return "-----BEGIN PUBLIC KEY-----\n" . chunk_split(base64_encode($der), 64, "\n") . "-----END PUBLIC KEY-----\n";
}

function wp_pem_privada(string $d32, string $pub65): string
{
    $der = "\x30\x77\x02\x01\x01\x04\x20" . $d32
        . "\xa0\x0a\x06\x08\x2a\x86\x48\xce\x3d\x03\x01\x07"
        . "\xa1\x44\x03\x42\x00" . $pub65;
    return "-----BEGIN EC PRIVATE KEY-----\n" . chunk_split(base64_encode($der), 64, "\n") . "-----END EC PRIVATE KEY-----\n";
}

/** Firma ECDSA en DER → r||s (64 bytes) como pide JWT ES256. */
function wp_der_a_raw(string $der): string
{
    $pos = 2;
    if (ord($der[1]) & 0x80) {
        $pos += ord($der[1]) & 0x7f;
    }
    $partes = [];
    for ($i = 0; $i < 2; $i++) {
        $pos++; // 0x02
        $len = ord($der[$pos++]);
        $partes[] = str_pad(ltrim(substr($der, $pos, $len), "\x00"), 32, "\x00", STR_PAD_LEFT);
        $pos += $len;
    }
    return $partes[0] . $partes[1];
}

/** Genera un par de llaves VAPID (base64url). */
function wp_generar_llaves(): array
{
    $k = openssl_pkey_new(['curve_name' => 'prime256v1', 'private_key_type' => OPENSSL_KEYTYPE_EC]);
    $det = openssl_pkey_get_details($k)['ec'];
    $pub = "\x04" . str_pad($det['x'], 32, "\0", STR_PAD_LEFT) . str_pad($det['y'], 32, "\0", STR_PAD_LEFT);
    $priv = str_pad($det['d'], 32, "\0", STR_PAD_LEFT);
    return ['publica' => b64url_encode($pub), 'privada' => b64url_encode($priv)];
}

function wp_configurado(): bool
{
    return cfg('vapid.publica') && cfg('vapid.privada');
}

function wp_jwt(string $endpoint): string
{
    $partes = parse_url($endpoint);
    $aud = $partes['scheme'] . '://' . $partes['host'] . (isset($partes['port']) ? ':' . $partes['port'] : '');
    $h = b64url_encode(json_encode(['typ' => 'JWT', 'alg' => 'ES256']));
    $p = b64url_encode(json_encode([
        'aud' => $aud,
        'exp' => time() + 12 * 3600,
        'sub' => (string) cfg('vapid.sujeto', 'mailto:soporte@example.com'),
    ], JSON_UNESCAPED_SLASHES));
    $pem = wp_pem_privada(b64url_decode((string) cfg('vapid.privada')), b64url_decode((string) cfg('vapid.publica')));
    if (!openssl_sign("{$h}.{$p}", $firma, $pem, OPENSSL_ALGO_SHA256)) {
        throw new RuntimeException('No se pudo firmar el JWT de VAPID. Revisa las llaves en config.php.');
    }
    return "{$h}.{$p}." . b64url_encode(wp_der_a_raw($firma));
}

/** Cifra el mensaje para una suscripción (RFC 8291). Devuelve el cuerpo binario. */
function wp_cifrar(string $mensaje, string $p256dh, string $auth): string
{
    $uaPub = b64url_decode($p256dh);
    $secreto = b64url_decode($auth);
    if (strlen($uaPub) !== 65 || strlen($secreto) !== 16) {
        throw new InvalidArgumentException('Llaves de suscripción inválidas');
    }
    $local = openssl_pkey_new(['curve_name' => 'prime256v1', 'private_key_type' => OPENSSL_KEYTYPE_EC]);
    $det = openssl_pkey_get_details($local)['ec'];
    $asPub = "\x04" . str_pad($det['x'], 32, "\0", STR_PAD_LEFT) . str_pad($det['y'], 32, "\0", STR_PAD_LEFT);

    $compartido = openssl_pkey_derive(openssl_pkey_get_public(wp_pem_publica($uaPub)), $local);
    if ($compartido === false) {
        throw new RuntimeException('Falló ECDH');
    }
    $ikm = hash_hkdf('sha256', $compartido, 32, "WebPush: info\x00" . $uaPub . $asPub, $secreto);
    $sal = random_bytes(16);
    $cek = hash_hkdf('sha256', $ikm, 16, "Content-Encoding: aes128gcm\x00", $sal);
    $nonce = hash_hkdf('sha256', $ikm, 12, "Content-Encoding: nonce\x00", $sal);
    $cifrado = openssl_encrypt($mensaje . "\x02", 'aes-128-gcm', $cek, OPENSSL_RAW_DATA, $nonce, $tag);
    return $sal . pack('N', 4096) . chr(65) . $asPub . $cifrado . $tag;
}

/**
 * Envía una notificación. $sub: fila de suscripciones_push.
 * Devuelve el código HTTP (201 = entregado, 404/410 = suscripción muerta).
 */
function wp_enviar(array $sub, array $datos, int $ttl = 86400): int
{
    if (!wp_configurado()) {
        throw new RuntimeException('Web Push no está configurado (faltan llaves VAPID en config.php).');
    }
    $cuerpo = wp_cifrar(json_encode($datos, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), $sub['p256dh'], $sub['auth']);
    $ch = curl_init($sub['endpoint']);
    curl_setopt_array($ch, [
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => $cuerpo,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT => 15,
        CURLOPT_HTTPHEADER => [
            'Content-Type: application/octet-stream',
            'Content-Encoding: aes128gcm',
            'TTL: ' . $ttl,
            'Urgency: high',
            'Authorization: vapid t=' . wp_jwt($sub['endpoint']) . ', k=' . cfg('vapid.publica'),
        ],
    ]);
    curl_exec($ch);
    $codigo = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);

    if (in_array($codigo, [404, 410], true)) {
        q('DELETE FROM suscripciones_push WHERE id = ?', [$sub['id']]);
    } elseif ($codigo >= 200 && $codigo < 300) {
        q('UPDATE suscripciones_push SET ultimo_envio = UTC_TIMESTAMP(), fallos = 0 WHERE id = ?', [$sub['id']]);
    } else {
        q('UPDATE suscripciones_push SET fallos = LEAST(fallos + 1, 255) WHERE id = ?', [$sub['id']]);
    }
    return $codigo;
}

/** Envía a todas las suscripciones de un empleado y deja bitácora. */
function wp_enviar_a_empleado(int $orgId, int $empleadoId, array $datos, string $motivo): array
{
    $codigos = [];
    foreach (filas('SELECT * FROM suscripciones_push WHERE empleado_id = ?', [$empleadoId]) as $sub) {
        try {
            $codigos[] = wp_enviar($sub, $datos);
        } catch (Throwable $e) {
            error_log('[celioh push] ' . $e->getMessage());
            $codigos[] = 0;
        }
    }
    foreach ($codigos as $c) {
        q('INSERT INTO envios_push (organizacion_id, empleado_id, motivo, codigo_http) VALUES (?, ?, ?, ?)', [$orgId, $empleadoId, $motivo, $c]);
    }
    return $codigos;
}

/**
 * Envía la misma notificación a varios empleados en paralelo (curl_multi, de 25 en 25).
 * Devuelve ['enviados' => n, 'entregados' => n].
 */
function wp_enviar_a_empleados(int $orgId, array $empleadoIds, array $datos, string $motivo, int $ttl = 86400): array
{
    $res = ['enviados' => 0, 'entregados' => 0];
    if (!wp_configurado() || !$empleadoIds) {
        return $res;
    }
    $ids = array_values(array_unique(array_map('intval', $empleadoIds)));
    $marcas = implode(',', array_fill(0, count($ids), '?'));
    $subs = filas("SELECT * FROM suscripciones_push WHERE empleado_id IN ({$marcas})", $ids);
    $cuerpoJson = json_encode($datos, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

    foreach (array_chunk($subs, 25) as $lote) {
        $multi = curl_multi_init();
        $manejadores = [];
        foreach ($lote as $sub) {
            try {
                $ch = curl_init($sub['endpoint']);
                curl_setopt_array($ch, [
                    CURLOPT_POST => true,
                    CURLOPT_POSTFIELDS => wp_cifrar($cuerpoJson, $sub['p256dh'], $sub['auth']),
                    CURLOPT_RETURNTRANSFER => true,
                    CURLOPT_TIMEOUT => 15,
                    CURLOPT_HTTPHEADER => [
                        'Content-Type: application/octet-stream',
                        'Content-Encoding: aes128gcm',
                        'TTL: ' . $ttl,
                        'Urgency: normal',
                        'Authorization: vapid t=' . wp_jwt($sub['endpoint']) . ', k=' . cfg('vapid.publica'),
                    ],
                ]);
                curl_multi_add_handle($multi, $ch);
                $manejadores[] = [$ch, $sub];
            } catch (Throwable $e) {
                error_log('[celioh push] ' . $e->getMessage());
            }
        }
        do {
            $estado = curl_multi_exec($multi, $activos);
            if ($activos) {
                curl_multi_select($multi, 1.0);
            }
        } while ($activos && $estado === CURLM_OK);

        foreach ($manejadores as [$ch, $sub]) {
            $codigo = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
            curl_multi_remove_handle($multi, $ch);
            curl_close($ch);
            $res['enviados']++;
            if ($codigo >= 200 && $codigo < 300) {
                $res['entregados']++;
                q('UPDATE suscripciones_push SET ultimo_envio = UTC_TIMESTAMP(), fallos = 0 WHERE id = ?', [$sub['id']]);
            } elseif (in_array($codigo, [404, 410], true)) {
                q('DELETE FROM suscripciones_push WHERE id = ?', [$sub['id']]);
            } else {
                q('UPDATE suscripciones_push SET fallos = LEAST(fallos + 1, 255) WHERE id = ?', [$sub['id']]);
            }
            q('INSERT INTO envios_push (organizacion_id, empleado_id, motivo, codigo_http) VALUES (?, ?, ?, ?)',
                [$orgId, $sub['empleado_id'], $motivo, $codigo]);
        }
        curl_multi_close($multi);
    }
    return $res;
}
