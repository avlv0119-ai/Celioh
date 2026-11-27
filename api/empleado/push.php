<?php
/**
 * POST   /api/empleado/push.php  { endpoint, keys: { p256dh, auth } }  → guarda la suscripción
 * DELETE /api/empleado/push.php  { endpoint }                         → la quita
 */
require __DIR__ . '/../lib/bootstrap.php';

$m = metodo('POST', 'DELETE');
$emp = requerir_empleado();
$d = cuerpo_json();
$endpoint = (string) texto($d, 'endpoint', 2000, true);
if (!preg_match('#^https://#', $endpoint)) {
    fallar('Endpoint de notificaciones inválido.', 422);
}
$hash = hash('sha256', $endpoint);

if ($m === 'DELETE') {
    q('DELETE FROM suscripciones_push WHERE endpoint_hash = ? AND empleado_id = ?', [$hash, $emp['id']]);
    responder(['eliminada' => true]);
}

$p256dh = (string) ($d['keys']['p256dh'] ?? '');
$auth = (string) ($d['keys']['auth'] ?? '');
if (strlen(b64url_decode($p256dh)) !== 65 || strlen(b64url_decode($auth)) !== 16) {
    fallar('Llaves de la suscripción inválidas.', 422);
}
q(
    'INSERT INTO suscripciones_push (empleado_id, endpoint, endpoint_hash, p256dh, auth, user_agent)
     VALUES (?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE empleado_id = VALUES(empleado_id), p256dh = VALUES(p256dh), auth = VALUES(auth),
                             user_agent = VALUES(user_agent), fallos = 0',
    [$emp['id'], $endpoint, $hash, $p256dh, $auth, substr($_SERVER['HTTP_USER_AGENT'] ?? '', 0, 255)]
);
responder(['guardada' => true]);
