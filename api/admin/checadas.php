<?php
/**
 * Checadas de la empresa con filtros.
 * GET ?desde=YYYY-MM-DD&hasta=YYYY-MM-DD&empleado_id=&sede_id=&estado=&orden=&pagina=&por_pagina=
 *     estado: normal | fuera_radio | sospechosa | fuera_de_corte | corregida | anulada | agregada
 *     orden:  reciente (defecto) | antigua | empleado
 *     todo=1  → sin paginar (para exportar a Excel, máximo 20 000)
 * GET ?id=N  → detalle con el historial de correcciones
 * GET ?id=N&foto=1 → { url } enlace firmado a la selfie
 */
require __DIR__ . '/../lib/bootstrap.php';
require __DIR__ . '/../lib/checadas.php';

metodo('GET');
$admin = requerir_admin();
$org = (int) $admin['organizacion_id'];

if (isset($_GET['id'], $_GET['foto'])) {
    require_once __DIR__ . '/../lib/archivos.php';
    $f = fila('SELECT id, foto FROM checadas WHERE id = ? AND organizacion_id = ?', [(int) $_GET['id'], $org]);
    if (!$f || !$f['foto']) {
        fallar('Esta checada no tiene selfie.', 404);
    }
    responder(['url' => enlace_firmado((int) $f['id'], 'foto', 'a' . $admin['id'])]);
}

if (isset($_GET['id'])) {
    $r = checadas_efectivas('c.id = ? AND c.organizacion_id = ?', [(int) $_GET['id'], $org]);
    if (!$r) {
        fallar('Checada no encontrada.', 404);
    }
    $historial = filas(
        'SELECT cr.id, cr.accion, cr.tipo_nuevo, cr.ocurrida_utc_nueva, cr.motivo, cr.creado_en, a.nombre AS admin
           FROM correcciones cr JOIN administradores a ON a.id = cr.admin_id
          WHERE cr.checada_id = ? AND cr.organizacion_id = ? ORDER BY cr.id',
        [(int) $_GET['id'], $org]
    );
    foreach ($historial as &$h) {
        $h['ocurrida_ms'] = $h['ocurrida_utc_nueva'] ? ms_desde_utc($h['ocurrida_utc_nueva']) : null;
        $h['en_ms'] = ms_desde_utc($h['creado_en']);
        unset($h['ocurrida_utc_nueva'], $h['creado_en']);
    }
    responder(['checada' => formatear_checada($r[0], true), 'correcciones' => $historial]);
}

$tz = new DateTimeZone(zona_valida($admin['org_zona']));
$hoy = (new DateTimeImmutable('now', $tz))->format('Y-m-d');
$desde = fecha_ymd($_GET['desde'] ?? null) ?? (new DateTimeImmutable('now', $tz))->modify('-6 days')->format('Y-m-d');
$hasta = fecha_ymd($_GET['hasta'] ?? null) ?? $hoy;
if ($desde > $hasta) {
    [$desde, $hasta] = [$hasta, $desde];
}

$where = ['c.organizacion_id = ?', 'COALESCE(cr.fecha_local_nueva, c.fecha_local) BETWEEN ? AND ?'];
$p = [$org, $desde, $hasta];
if (!empty($_GET['empleado_id'])) {
    $where[] = 'c.empleado_id = ?';
    $p[] = (int) $_GET['empleado_id'];
}
if (!empty($_GET['sede_id'])) {
    $where[] = 'c.sede_id = ?';
    $p[] = (int) $_GET['sede_id'];
}
$filtrosEstado = [
    'normal' => 'c.sospechosa = 0 AND c.fuera_radio = 0 AND c.fuera_de_corte = 0',
    'fuera_radio' => 'c.fuera_radio = 1',
    'sospechosa' => 'c.sospechosa = 1',
    'fuera_de_corte' => 'c.fuera_de_corte = 1',
    'corregida' => "cr.accion = 'ajustar'",
    'anulada' => "cr.accion = 'anular'",
    'agregada' => "c.origen = 'admin'",
];
$estado = (string) ($_GET['estado'] ?? '');
if ($estado !== '' && isset($filtrosEstado[$estado])) {
    $where[] = '(' . $filtrosEstado[$estado] . ')';
}
$ordenes = [
    'reciente' => 'ocurrida_ef DESC, c.id DESC',
    'antigua' => 'ocurrida_ef ASC, c.id ASC',
    'empleado' => 'e.nombre ASC, ocurrida_ef ASC',
];
$orden = $ordenes[$_GET['orden'] ?? 'reciente'] ?? $ordenes['reciente'];
$whereSql = implode(' AND ', $where);

// Conteos por estado con los mismos filtros (sin el filtro de estado)
$whereBase = implode(' AND ', array_slice($where, 0, count($where) - ($estado !== '' && isset($filtrosEstado[$estado]) ? 1 : 0)));
$pBase = $p;
$conteos = fila(
    "SELECT COUNT(*) AS total,
            SUM(c.sospechosa = 0 AND c.fuera_radio = 0 AND c.fuera_de_corte = 0) AS normal,
            SUM(c.fuera_radio) AS fuera_radio, SUM(c.sospechosa) AS sospechosa, SUM(c.fuera_de_corte) AS fuera_de_corte,
            SUM(cr.accion = 'ajustar') AS corregida, SUM(cr.accion = 'anular') AS anulada, SUM(c.origen = 'admin') AS agregada
       FROM checadas c
       JOIN empleados e ON e.id = c.empleado_id
       LEFT JOIN correcciones cr ON cr.id = (SELECT MAX(x.id) FROM correcciones x WHERE x.checada_id = c.id)
      WHERE {$whereBase}",
    $pBase
);
$conteos = array_map(fn($v) => (int) $v, $conteos ?? []);

$total = (int) valor(
    "SELECT COUNT(*) FROM checadas c JOIN empleados e ON e.id = c.empleado_id
       LEFT JOIN correcciones cr ON cr.id = (SELECT MAX(x.id) FROM correcciones x WHERE x.checada_id = c.id)
      WHERE {$whereSql}",
    $p
);

if (!empty($_GET['todo'])) {
    $filas = checadas_efectivas($whereSql, $p, $orden, 20000);
    $pagina = 1;
    $porPagina = count($filas);
} else {
    $porPagina = max(10, min(100, (int) ($_GET['por_pagina'] ?? 25)));
    $pagina = max(1, (int) ($_GET['pagina'] ?? 1));
    $filas = checadas_efectivas($whereSql, $p, $orden, $porPagina, ($pagina - 1) * $porPagina);
}

responder([
    'desde' => $desde,
    'hasta' => $hasta,
    'total' => $total,
    'pagina' => $pagina,
    'por_pagina' => $porPagina,
    'conteos' => $conteos,
    'checadas' => array_map(fn($r) => formatear_checada($r, true), $filas),
]);
