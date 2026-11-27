<?php
/**
 * POST /api/empleado/login.php
 * { empresa, numero, pin }  →  { token, expira_ms, perfil }
 * 5 PIN incorrectos bloquean la cuenta 15 minutos.
 */
require __DIR__ . '/../lib/bootstrap.php';
require __DIR__ . '/../lib/perfil.php';

metodo('POST');
$d = cuerpo_json();
$empresa = strtolower((string) texto($d, 'empresa', 30, true));
$numero = (string) texto($d, 'numero', 20, true);
$pin = (string) ($d['pin'] ?? '');

$generico = 'Empresa, número de empleado o PIN incorrectos.';

$orgId = org_por_codigo($empresa); // también acepta el código anterior si la empresa lo cambió
$emp = $orgId ? fila(
    'SELECT e.*, o.codigo AS org_codigo, o.nombre AS org_nombre, o.zona_horaria AS org_zona
       FROM empleados e JOIN organizaciones o ON o.id = e.organizacion_id
      WHERE o.id = ? AND o.activo = 1 AND e.numero_empleado = ?',
    [$orgId, $numero]
) : null;

if (!$emp) {
    demora_login();
    fallar($generico, 401, ['codigo' => 'credenciales']);
}
if (!(int) $emp['activo']) {
    demora_login();
    fallar('Tu cuenta está dada de baja. Habla con tu administrador.', 403, ['codigo' => 'cuenta_inactiva']);
}
$bloqueo = minutos_bloqueado($emp);
if ($bloqueo > 0) {
    fallar("Demasiados intentos. Intenta de nuevo en {$bloqueo} min.", 429, ['codigo' => 'bloqueado', 'minutos' => $bloqueo]);
}
if (!pin_valido($pin) || !password_verify($pin, $emp['pin_hash'])) {
    demora_login();
    $restantes = registrar_fallo('empleados', (int) $emp['id'], (int) $emp['intentos_fallidos']);
    $msg = $restantes > 0
        ? $generico . " Te quedan {$restantes} intentos."
        : 'Demasiados intentos. Tu cuenta se bloqueó ' . MINUTOS_BLOQUEO . ' minutos.';
    fallar($msg, 401, ['codigo' => 'credenciales', 'intentos_restantes' => $restantes]);
}

limpiar_fallos('empleados', (int) $emp['id']);
if (password_needs_rehash($emp['pin_hash'], PASSWORD_DEFAULT)) {
    q('UPDATE empleados SET pin_hash = ? WHERE id = ?', [password_hash($pin, PASSWORD_DEFAULT), $emp['id']]);
}

$sesion = crear_sesion('empleado', (int) $emp['id'], (int) $emp['organizacion_id'], (int) cfg('token_empleado_dias', 30) * 86400);

responder([
    'token' => $sesion['token'],
    'expira_ms' => $sesion['expira_ms'],
    'perfil' => datos_perfil($emp),
]);
