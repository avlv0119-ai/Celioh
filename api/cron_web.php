<?php
/**
 * Cron por URL: para cuando el cron de Hostinger no puede correr el comando de PHP
 * (por ejemplo, porque usa otra versión de PHP). Hace exactamente lo mismo que
 * cron/recordatorio_corte.php. En Hostinger → Cron Jobs, cada 15 minutos:
 *   wget -q -O /dev/null "https://TU-SITIO/api/cron_web.php?clave=…"
 * La clave exacta (con su dirección) aparece en el Hub → Configuración → Salud del sistema.
 */
require __DIR__ . '/lib/bootstrap.php';
require_once __DIR__ . '/lib/respaldo.php';

metodo('GET');
if (!hash_equals(clave_cron(), (string) ($_GET['clave'] ?? ''))) {
    http_response_code(403);
    header('Content-Type: text/plain; charset=utf-8');
    exit("Clave incorrecta.\n");
}
@set_time_limit(300);
ignore_user_abort(true);
header('Content-Type: text/plain; charset=utf-8');
header('Cache-Control: no-store');
header('X-Robots-Tag: noindex');
define('CELIOH_CRON_WEB', true);
ob_start();
require __DIR__ . '/cron/recordatorio_corte.php';
$salida = trim((string) ob_get_clean());
echo '[' . gmdate('Y-m-d H:i:s') . " UTC] Cron de Celioh. ejecutado.\n" . ($salida !== '' ? $salida . "\n" : '');
