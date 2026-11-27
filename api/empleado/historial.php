<?php
/**
 * GET /api/empleado/historial.php?desde=YYYY-MM-DD&hasta=YYYY-MM-DD
 * Checadas del propio empleado, con correcciones aplicadas (máximo 93 días).
 */
require __DIR__ . '/../lib/bootstrap.php';
require __DIR__ . '/../lib/checadas.php';

metodo('GET');
$emp = requerir_empleado();

$hoy = new DateTimeImmutable('now', new DateTimeZone(zona_valida($emp['org_zona'] ?? null)));
$hasta = fecha_ymd($_GET['hasta'] ?? null) ?? $hoy->format('Y-m-d');
$desde = fecha_ymd($_GET['desde'] ?? null) ?? $hoy->modify('-35 days')->format('Y-m-d');
if ($desde > $hasta) {
    [$desde, $hasta] = [$hasta, $desde];
}
if ((new DateTime($desde))->diff(new DateTime($hasta))->days > 93) {
    fallar('El periodo máximo es de 93 días.', 422);
}

$filas = checadas_efectivas(
    'c.empleado_id = ? AND c.organizacion_id = ? AND COALESCE(cr.fecha_local_nueva, c.fecha_local) BETWEEN ? AND ?',
    [$emp['id'], $emp['organizacion_id'], $desde, $hasta]
);

responder([
    'desde' => $desde,
    'hasta' => $hasta,
    'checadas' => array_map(fn($r) => formatear_checada($r), $filas),
]);
