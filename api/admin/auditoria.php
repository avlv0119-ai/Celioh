<?php
/**
 * Bitácora de auditoría (solo lectura).
 * GET ?desde=YYYY-MM-DD&hasta=YYYY-MM-DD&entidad=&pagina=&por_pagina=
 */
require __DIR__ . '/../lib/bootstrap.php';

metodo('GET');
$admin = requerir_admin();
$org = (int) $admin['organizacion_id'];
$tz = new DateTimeZone(zona_valida($admin['org_zona']));

$desde = fecha_ymd($_GET['desde'] ?? null) ?? (new DateTimeImmutable('now', $tz))->modify('-30 days')->format('Y-m-d');
$hasta = fecha_ymd($_GET['hasta'] ?? null) ?? (new DateTimeImmutable('now', $tz))->format('Y-m-d');
// Rango local → UTC
$ini = (new DateTimeImmutable($desde . ' 00:00:00', $tz))->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d H:i:s');
$fin = (new DateTimeImmutable($hasta . ' 23:59:59', $tz))->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d H:i:s');

$where = ['organizacion_id = ?', 'creado_en BETWEEN ? AND ?'];
$p = [$org, $ini, $fin];
if (!empty($_GET['entidad']) && preg_match('/^[a-z_]+$/', (string) $_GET['entidad'])) {
    $where[] = 'entidad = ?';
    $p[] = $_GET['entidad'];
}
$w = implode(' AND ', $where);
$porPagina = max(10, min(100, (int) ($_GET['por_pagina'] ?? 50)));
$pagina = max(1, (int) ($_GET['pagina'] ?? 1));
$total = (int) valor("SELECT COUNT(*) FROM auditoria WHERE {$w}", $p);
$filas = filas(
    "SELECT * FROM auditoria WHERE {$w} ORDER BY id DESC LIMIT {$porPagina} OFFSET " . (($pagina - 1) * $porPagina),
    $p
);
$eventos = array_map(fn($r) => [
    'id' => (int) $r['id'],
    'en_ms' => ms_desde_utc($r['creado_en']),
    'actor' => ['tipo' => $r['actor_tipo'], 'id' => $r['actor_id'] === null ? null : (int) $r['actor_id'], 'nombre' => $r['actor_nombre']],
    'accion' => $r['accion'],
    'entidad' => $r['entidad'],
    'entidad_id' => $r['entidad_id'] === null ? null : (int) $r['entidad_id'],
    'motivo' => $r['motivo'],
    'antes' => $r['antes'] ? json_decode($r['antes'], true) : null,
    'despues' => $r['despues'] ? json_decode($r['despues'], true) : null,
    'ip' => $r['ip'],
], $filas);

responder(['total' => $total, 'pagina' => $pagina, 'por_pagina' => $porPagina, 'eventos' => $eventos]);
