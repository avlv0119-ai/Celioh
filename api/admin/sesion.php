<?php
/**
 * Sesión del administrador.
 * POST   { correo, password } → { token, expira_ms, admin }
 * GET    → { admin }             (valida el token)
 * DELETE → cierra la sesión
 */
require __DIR__ . '/../lib/bootstrap.php';

$m = metodo('GET', 'POST', 'DELETE');

function admin_publico(array $a): array
{
    return [
        'id' => (int) $a['id'],
        'nombre' => $a['nombre'],
        'correo' => $a['correo'],
        'organizacion' => ['nombre' => $a['org_nombre'], 'codigo' => $a['org_codigo'], 'zona_horaria' => $a['org_zona']],
    ];
}

if ($m === 'GET') {
    responder(['admin' => admin_publico(requerir_admin())]);
}
if ($m === 'DELETE') {
    $a = requerir_admin();
    cerrar_sesion((int) $a['_sesion']['id']);
    responder(['cerrada' => true]);
}

$d = cuerpo_json();
$correo = strtolower((string) texto($d, 'correo', 190, true));
$password = (string) ($d['password'] ?? '');
$generico = 'Correo o contraseña incorrectos.';

$a = fila(
    'SELECT a.*, o.nombre AS org_nombre, o.codigo AS org_codigo, o.zona_horaria AS org_zona
       FROM administradores a JOIN organizaciones o ON o.id = a.organizacion_id
      WHERE a.correo = ? AND o.activo = 1',
    [$correo]
);
if (!$a || !(int) $a['activo']) {
    demora_login();
    fallar($generico, 401);
}
$bloqueo = minutos_bloqueado($a);
if ($bloqueo > 0) {
    fallar("Demasiados intentos. Intenta de nuevo en {$bloqueo} min.", 429, ['codigo' => 'bloqueado']);
}
if (!password_verify($password, $a['password_hash'])) {
    demora_login();
    $restantes = registrar_fallo('administradores', (int) $a['id'], (int) $a['intentos_fallidos']);
    fallar($restantes > 0 ? $generico : 'Demasiados intentos. La cuenta se bloqueó ' . MINUTOS_BLOQUEO . ' minutos.', 401);
}
limpiar_fallos('administradores', (int) $a['id']);
if (password_needs_rehash($a['password_hash'], PASSWORD_DEFAULT)) {
    q('UPDATE administradores SET password_hash = ? WHERE id = ?', [password_hash($password, PASSWORD_DEFAULT), $a['id']]);
}
$s = crear_sesion('admin', (int) $a['id'], (int) $a['organizacion_id'], (int) cfg('token_admin_horas', 8) * 3600);
auditar((int) $a['organizacion_id'], 'admin', (int) $a['id'], $a['nombre'], 'admin.iniciar_sesion', 'administrador', (int) $a['id']);
responder(['token' => $s['token'], 'expira_ms' => $s['expira_ms'], 'admin' => admin_publico($a)]);
