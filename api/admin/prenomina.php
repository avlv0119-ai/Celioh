<?php
/**
 * Prenómina para el contador.
 * GET ?desde=YYYY-MM-DD&hasta=YYYY-MM-DD&sede_id=&empleado_id=&detalle=1
 *     Sin fechas: el último periodo cerrado por el corte.
 *     → { desde, hasta, periodos: {cerrado, actual}, festivos, extra_minimo_min, empleados: [{empleado, resumen, dias?}] }
 */
require __DIR__ . '/../lib/bootstrap.php';
require __DIR__ . '/../lib/perfil.php';
require __DIR__ . '/../lib/prenomina.php';

metodo('GET');
$admin = requerir_admin();
$org = (int) $admin['organizacion_id'];
$tz = zona_valida($admin['org_zona']);
$conf = config_org($org);
$cerrado = periodo_cerrado($conf, $tz);
$desde = fecha_ymd($_GET['desde'] ?? null) ?? $cerrado['desde'];
$hasta = fecha_ymd($_GET['hasta'] ?? null) ?? $cerrado['hasta'];
if ($desde > $hasta) {
    [$desde, $hasta] = [$hasta, $desde];
}
if ((new DateTimeImmutable($desde))->diff(new DateTimeImmutable($hasta))->days > 62) {
    fallar('El periodo puede ser de hasta 2 meses.', 422, ['campo' => 'hasta']);
}
$r = calcular_prenomina($org, $desde, $hasta, [
    'sede_id' => (int) ($_GET['sede_id'] ?? 0),
    'empleado_id' => (int) ($_GET['empleado_id'] ?? 0),
]);
if (empty($_GET['detalle'])) {
    foreach ($r['empleados'] as &$e) {
        unset($e['dias']);
    }
    unset($e);
}
if (!empty($_GET['detalle'])) { // al exportar a Excel (incluye salarios)
    auditar($org, 'admin', (int) $admin['id'], $admin['nombre'], 'prenomina.exportar', 'organizacion', $org, null, null,
        ['desde' => $desde, 'hasta' => $hasta]);
}
responder($r + ['periodos' => ['cerrado' => $cerrado, 'actual' => periodo_actual($conf, $tz)]]);
