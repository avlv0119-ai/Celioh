<?php
/**
 * POST { empleado_id } → manda una notificación de prueba a sus teléfonos.
 */
require __DIR__ . '/../lib/bootstrap.php';
require __DIR__ . '/../lib/webpush.php';

metodo('POST');
$admin = requerir_admin();
$org = (int) $admin['organizacion_id'];
if (!wp_configurado()) {
    fallar('Web Push no está configurado en el servidor. Genera las llaves VAPID (ver README).', 503);
}
$id = (int) (cuerpo_json()['empleado_id'] ?? 0);
$emp = fila('SELECT id, nombre FROM empleados WHERE id = ? AND organizacion_id = ? AND activo = 1', [$id, $org]);
if (!$emp) {
    fallar('Colaborador no encontrado.', 404);
}
$codigos = wp_enviar_a_empleado($org, $id, [
    'titulo' => 'Celioh.',
    'cuerpo' => 'Notificación de prueba enviada por ' . $admin['nombre'] . '.',
    'url' => './',
    'etiqueta' => 'prueba',
], 'prueba');
if (!$codigos) {
    fallar('Este colaborador no ha activado las notificaciones en su teléfono.', 409);
}
$entregadas = count(array_filter($codigos, fn($c) => $c >= 200 && $c < 300));
responder(['enviadas' => count($codigos), 'entregadas' => $entregadas, 'codigos' => $codigos]);
