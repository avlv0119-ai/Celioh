<?php
/**
 * Flujos automáticos de avisos (bienvenida a nuevo ingreso y recurrentes).
 *
 * Programa este script en el cron de Hostinger cada 15 minutos:
 *   php /home/uXXXXXXXX/domains/TU-DOMINIO/public_html/Celioh/api/cron/flujos.php
 * (El de recordatorio_corte.php también los ejecuta, así que con uno basta.)
 *
 * Opciones:  --empresa=demo          solo una empresa
 *            --ahora=2026-12-01T15:00Z  simula otra fecha y hora (para probar)
 */
if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('Solo desde la línea de comandos.');
}
require __DIR__ . '/../lib/bootstrap.php';
require __DIR__ . '/../lib/flujos.php';

$opts = getopt('', ['empresa:', 'ahora:']);
$ahora = isset($opts['ahora']) ? (new DateTimeImmutable($opts['ahora']))->setTimezone(new DateTimeZone('UTC')) : null;
$orgId = null;
if (isset($opts['empresa'])) {
    $orgId = (int) valor('SELECT id FROM organizaciones WHERE codigo = ?', [$opts['empresa']]);
    if (!$orgId) {
        fwrite(STDERR, "No existe la empresa {$opts['empresa']}\n");
        exit(1);
    }
}
$n = ejecutar_flujos($orgId ?: null, null, true, $ahora);
echo '[' . gmdate('Y-m-d H:i:s') . " UTC] Flujos: {$n} aviso(s) enviado(s).\n";
