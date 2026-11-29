<?php
/**
 * Recordatorio del corte de nómina (Web Push).
 *
 * Programa este script en el cron de Hostinger cada 15 minutos (también respalda
 * la base una vez al día y ejecuta los flujos de avisos):
 *   php /home/uXXXXXXXX/domains/TU-DOMINIO/public_html/api/cron/recordatorio_corte.php
 *
 * El script decide solo, en la zona horaria de cada empresa, si ya toca:
 * el día del corte, a partir de la hora de recordatorio (16:00 por defecto) y
 * antes de la hora del corte. Manda un solo recordatorio por empresa al día a
 * quien tenga checadas pendientes reportadas o no haya sincronizado ese día.
 *
 * Opciones:  --forzar        ignora día y hora (para probar)
 *            --empresa=demo  solo una empresa
 *            --simular       no envía, solo muestra a quién le tocaría
 */
if (PHP_SAPI !== 'cli' && !defined('CELIOH_CRON_WEB')) {
    http_response_code(403);
    exit('Solo desde la línea de comandos (o desde api/cron_web.php con su clave).');
}
// El cron de Hostinger a veces usa una versión de PHP más vieja que la del sitio
if (PHP_VERSION_ID < 80100) {
    echo 'Celioh necesita PHP 8.1 o mayor y este cron usa PHP ' . PHP_VERSION . ".\n"
        . "Usa la ruta del PHP nuevo (por ejemplo /opt/alt/php82/usr/bin/php) o el cron por URL que muestra el Hub en Configuración → Salud del sistema.\n";
    exit(1);
}

require_once __DIR__ . '/../lib/bootstrap.php';
require_once __DIR__ . '/../lib/webpush.php';
require_once __DIR__ . '/../lib/flujos.php';

require_once __DIR__ . '/../lib/respaldo.php';

// Este mismo cron marca que está vivo, respalda la base una vez al día
// y ejecuta los flujos automáticos de avisos
try {
    latido_cron(defined('CELIOH_CRON_WEB') ? 'url' : 'comando');
    if ($r = respaldo_si_toca()) {
        echo '[' . gmdate('Y-m-d H:i:s') . " UTC] Respaldo: {$r['nombre']} (" . round($r['bytes'] / 1024) . " KB).\n";
    }
} catch (Throwable $e) {
    fwrite(STDERR, 'Respaldo: ' . $e->getMessage() . "\n");
}
try {
    $n = ejecutar_flujos();
    if ($n) echo '[' . gmdate('Y-m-d H:i:s') . " UTC] Flujos: {$n} aviso(s) enviado(s).\n";
} catch (Throwable $e) {
    fwrite(STDERR, 'Flujos: ' . $e->getMessage() . "\n");
}

$opts = PHP_SAPI === 'cli' ? (getopt('', ['forzar', 'empresa:', 'simular']) ?: []) : [];
$forzar = isset($opts['forzar']);
$simular = isset($opts['simular']);

$orgs = isset($opts['empresa'])
    ? filas('SELECT * FROM organizaciones WHERE activo = 1 AND codigo = ?', [$opts['empresa']])
    : filas('SELECT * FROM organizaciones WHERE activo = 1');

$log = fn(string $m) => print('[' . gmdate('Y-m-d H:i:s') . " UTC] {$m}\n");

if (!$simular && !wp_configurado()) {
    $log('Web Push no está configurado: genera las llaves con tools/generar_vapid.php.');
    if (defined('CELIOH_CRON_WEB')) {
        return;
    }
    exit(1);
}

foreach ($orgs as $org) {
    $conf = config_org((int) $org['id']);
    $tz = new DateTimeZone(zona_valida($org['zona_horaria']));
    $ahora = new DateTimeImmutable('now', $tz);
    $hoy = $ahora->format('Y-m-d');
    $hora = $ahora->format('H:i');

    $esDiaCorte = (int) $ahora->format('N') === (int) $conf['corte_dia'];
    $enVentana = $hora >= $conf['recordatorio_hora'] && $hora < $conf['corte_hora'];
    if (!$forzar && (!$esDiaCorte || !$enVentana)) {
        continue;
    }
    if (!$forzar && $conf['ultimo_recordatorio'] === $hoy) {
        continue;
    }

    $inicioDiaUtc = $ahora->setTime(0, 0)->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d H:i:s');
    $destinatarios = filas(
        'SELECT DISTINCT e.id, e.nombre, e.pendientes_reportadas, e.ultima_sincronizacion
           FROM empleados e JOIN suscripciones_push s ON s.empleado_id = e.id
          WHERE e.organizacion_id = ? AND e.activo = 1
            AND (e.pendientes_reportadas > 0 OR e.ultima_sincronizacion IS NULL OR e.ultima_sincronizacion < ?)',
        [$org['id'], $inicioDiaUtc]
    );

    $mensaje = [
        'titulo' => 'Hoy es el corte de nómina',
        'cuerpo' => 'El corte es a las ' . $conf['corte_hora'] . '. Abre Celioh. con internet para enviar tus checadas.',
        'url' => './?sincronizar=1',
        'etiqueta' => 'corte-' . $hoy,
    ];

    $enviados = 0;
    foreach ($destinatarios as $e) {
        if ($simular) {
            $log("[{$org['codigo']}] Tocaría a: {$e['nombre']}");
            continue;
        }
        $codigos = wp_enviar_a_empleado((int) $org['id'], (int) $e['id'], $mensaje, 'corte');
        $enviados += count(array_filter($codigos, fn($c) => $c >= 200 && $c < 300));
    }
    if (!$simular) {
        guardar_config((int) $org['id'], 'ultimo_recordatorio', $hoy);
    }
    $log("[{$org['codigo']}] Destinatarios: " . count($destinatarios) . ", notificaciones entregadas: {$enviados}");
}
