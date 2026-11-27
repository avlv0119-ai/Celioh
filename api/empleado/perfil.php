<?php
/**
 * GET  /api/empleado/perfil.php  → { perfil, expira_ms }   (renueva la sesión)
 * POST /api/empleado/perfil.php  { accion: "cerrar_sesion" }
 */
require __DIR__ . '/../lib/bootstrap.php';
require __DIR__ . '/../lib/perfil.php';

$m = metodo('GET', 'POST');
$emp = requerir_empleado();

if ($m === 'POST') {
    $d = cuerpo_json();
    if (($d['accion'] ?? '') === 'cerrar_sesion') {
        cerrar_sesion((int) $emp['_sesion']['id']);
        responder(['cerrada' => true]);
    }
    fallar('Acción no válida.', 400);
}

$expira = renovar_sesion((int) $emp['_sesion']['id'], (int) cfg('token_empleado_dias', 30) * 86400);
responder(['perfil' => datos_perfil($emp), 'expira_ms' => $expira]);
