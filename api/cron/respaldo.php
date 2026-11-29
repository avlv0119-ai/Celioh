<?php
/**
 * Respaldo de la base de datos (también lo hace recordatorio_corte.php una vez al día).
 *   php api/cron/respaldo.php          → respalda si el último tiene más de un día
 *   php api/cron/respaldo.php --ahora  → respalda ya
 */
if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('Solo desde la línea de comandos.');
}
require __DIR__ . '/../lib/bootstrap.php';
require __DIR__ . '/../lib/respaldo.php';

$opts = getopt('', ['ahora']);
latido_cron('comando');
$r = isset($opts['ahora']) ? crear_respaldo() : respaldo_si_toca();
echo $r ? "Respaldo: {$r['nombre']} (" . round($r['bytes'] / 1024) . " KB)\n" : "El último respaldo tiene menos de un día.\n";
