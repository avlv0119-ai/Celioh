<?php
/**
 * Salud del sistema y respaldos (Hub).
 * GET                     → { revisiones: [{clave, estado: ok|aviso|error, titulo, detalle}], respaldos, puede_descargar }
 * GET ?descargar=<nombre> → el archivo .sql.gz (solo si el servidor tiene una sola empresa)
 * POST { accion: "respaldar" } → respaldo ahora
 */
require __DIR__ . '/../lib/bootstrap.php';
require __DIR__ . '/../lib/respaldo.php';
require __DIR__ . '/../lib/webpush.php';

$m = metodo('GET', 'POST');
$admin = requerir_admin();
$org = (int) $admin['organizacion_id'];
// Un respaldo trae TODA la base: solo se descarga si en este servidor vive una sola empresa
$unaEmpresa = (int) valor('SELECT COUNT(*) FROM organizaciones') === 1;

if ($m === 'POST') {
    $d = cuerpo_json();
    if (($d['accion'] ?? '') !== 'respaldar') {
        fallar('Acción no válida.', 400);
    }
    $ult = lista_respaldos()[0] ?? null;
    if ($ult && time() - $ult['creado_ms'] / 1000 < 120) {
        fallar('Se acaba de hacer un respaldo; espera un par de minutos.', 429);
    }
    $r = crear_respaldo();
    auditar($org, 'admin', (int) $admin['id'], $admin['nombre'], 'sistema.respaldar', 'organizacion', $org, null, null, ['archivo' => $r['nombre']]);
    responder(['respaldo' => $r]);
}

if (isset($_GET['descargar'])) {
    $nombre = (string) $_GET['descargar'];
    if (!$unaEmpresa) {
        fallar('En este servidor hay varias empresas: pide el respaldo a quien administra el servidor.', 403);
    }
    if (!preg_match(RESPALDO_NOMBRE, $nombre) || !is_file($ruta = carpeta_respaldos() . '/' . $nombre)) {
        fallar('Respaldo no encontrado.', 404);
    }
    auditar($org, 'admin', (int) $admin['id'], $admin['nombre'], 'sistema.descargar_respaldo', 'organizacion', $org, null, null, ['archivo' => $nombre]);
    header('Content-Type: application/gzip');
    header('Content-Length: ' . filesize($ruta));
    header('Content-Disposition: attachment; filename="' . $nombre . '"');
    header('Cache-Control: private, no-store');
    readfile($ruta);
    exit;
}

$conf = config_org($org);
$rev = [];
$agregar = function (string $clave, string $estado, string $titulo, string $detalle) use (&$rev): void {
    $rev[] = compact('clave', 'estado', 'titulo', 'detalle');
};

// Cron
$cron = (int) ($conf['cron_ultimo'] ?? 0);
if (!$cron) {
    $agregar('cron', 'error', 'El cron no ha corrido nunca',
        'Sin el cron no llegan a su hora los recordatorios del corte ni los flujos de avisos, y no se respalda la base. Abajo, en «Cómo configurar el cron», está el comando exacto para tu servidor.');
} elseif (time() - $cron > 3600) {
    $agregar('cron', 'aviso', 'El cron no ha corrido en ' . round((time() - $cron) / 3600) . ' horas',
        'Revisa en Hostinger → Cron Jobs que siga activo (debe correr cada 15 minutos).');
} else {
    $agregar('cron', 'ok', 'El cron está funcionando', 'Corrió hace ' . max(1, round((time() - $cron) / 60)) . ' min (' . ($conf['cron_via'] ?? 'comando') . ').');
}

// Respaldos
try {
    $resp = lista_respaldos();
} catch (Throwable $e) {
    $resp = [];
    $agregar('respaldo', 'error', 'No se pueden guardar respaldos', $e->getMessage());
}
$ult = $resp[0] ?? null;
if (!$ult) {
    $agregar('respaldo', 'aviso', 'Aún no hay respaldos de la base', 'Se hacen solos una vez al día con el cron. También puedes hacer uno ahora.');
} elseif (time() - $ult['creado_ms'] / 1000 > 2 * 86400) {
    $agregar('respaldo', 'aviso', 'El último respaldo tiene más de 2 días', 'Revisa que el cron esté corriendo.');
} else {
    $agregar('respaldo', 'ok', 'La base se respalda a diario', 'Último: ' . gmdate('Y-m-d H:i', (int) ($ult['creado_ms'] / 1000)) . ' UTC.');
}

// Cuentas demo
$demosAdmin = array_filter(filas("SELECT id, correo, password_hash FROM administradores WHERE correo LIKE '%@celioh.demo' AND activo = 1 AND organizacion_id = ?", [$org]),
    fn($x) => password_verify('Celioh2026!', $x['password_hash']));
if ($demosAdmin) {
    $agregar('admin_demo', 'error', 'Hay cuentas demo con su contraseña pública',
        'Cualquiera que haya leído la documentación puede entrar como ' . implode(' o ', array_column($demosAdmin, 'correo'))
        . '. En «Mi cuenta» cambia tu correo y contraseña, y da de baja las demás en Configuración → Administradores.');
} else {
    $agregar('admin_demo', 'ok', 'Sin contraseñas de ejemplo', 'Ningún administrador usa la contraseña de la demo.');
}
$demos = (int) valor("SELECT COUNT(*) FROM empleados WHERE organizacion_id = ? AND activo = 1 AND nombre LIKE '%(DEMO)%'", [$org]);
if ($demos) {
    $agregar('colaboradores_demo', 'aviso', "Hay {$demos} colaboradores de ejemplo (DEMO)",
        'Dalos de baja en Colaboradores (busca «DEMO») para que no salgan en reportes ni en la prenómina.');
}

// Notificaciones
$agregar('push', wp_configurado() ? 'ok' : 'aviso', wp_configurado() ? 'Las notificaciones están configuradas' : 'Las notificaciones no están configuradas',
    wp_configurado() ? 'Se pueden mandar avisos y recordatorios al teléfono.' : 'Genera las llaves con api/tools/generar_vapid.php y ponlas en config.php.');

// Clave para enlaces firmados
if ((string) cfg('secreto', '') === '') {
    $agregar('secreto', 'aviso', 'Falta la clave «secreto» en config.php',
        'Los enlaces de descarga funcionan, pero conviene una clave propia: agrega \'secreto\' => \'(40 letras y números al azar)\' en api/config.php.');
}

// Cómo configurar el cron en este servidor (rutas reales)
$archivoCron = realpath(__DIR__ . '/../cron/recordatorio_corte.php') ?: '';
$cronInfo = [
    'archivo' => $archivoCron,
    'comando' => '/usr/bin/php ' . $archivoCron,
    'url' => api_base() . '/cron_web.php?clave=' . clave_cron(),
    'php_sitio' => PHP_VERSION,
    'ultimo_ms' => $cron ? $cron * 1000 : null,
    'via' => $conf['cron_via'] ?? null,
];
$cronInfo['comando_url'] = 'wget -q -O /dev/null "' . $cronInfo['url'] . '"';
// Hostinger tiene un PHP por versión en /opt/alt/phpXY: el mismo que usa el sitio
$alt = '/opt/alt/php' . PHP_MAJOR_VERSION . PHP_MINOR_VERSION . '/usr/bin/php';
if (@is_file($alt)) {
    $cronInfo['comando'] = $alt . ' ' . $archivoCron;
}

responder(['revisiones' => $rev, 'respaldos' => $ult !== null ? $resp : [], 'puede_descargar' => $unaEmpresa, 'cron' => $cronInfo]);
