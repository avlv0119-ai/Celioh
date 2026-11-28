<?php
/**
 * Actualización en vivo de la app Android (sin reinstalar el APK).
 * GET            → { version, nativo_min, archivos: [{ruta, sha256, bytes}] }
 * GET ?f=<ruta>  → el archivo (la app lo descarga y revisa su sha256)
 *
 * Reparte los archivos de la app (index.html, css, js, img, fuentes…) que están
 * en la carpeta de arriba de /api. config.js se entrega con la dirección completa
 * de la API, porque dentro de Android la app no vive en este dominio.
 * Es público: son los mismos archivos que cualquiera descarga al abrir la app.
 */
require __DIR__ . '/lib/bootstrap.php';
require __DIR__ . '/lib/archivos.php';

metodo('GET');

/** Carpeta de la app: junto a /api (Hostinger) o app/www (repositorio en tu computadora). */
function carpeta_app(): ?string
{
    foreach ([cfg('app_dir'), dirname(__DIR__), dirname(__DIR__) . '/app/www'] as $d) {
        if ($d && is_file($d . '/index.html') && is_file($d . '/config.js') && is_dir($d . '/js')) {
            return realpath($d);
        }
    }
    return null;
}

const PAQUETE_CARPETAS = ['css', 'js', 'img', 'fonts', 'vendor'];
const PAQUETE_SUELTOS = ['index.html', 'config.js', 'manifest.webmanifest'];
const PAQUETE_EXT = '/\.(html|js|css|webmanifest|json|svg|png|jpg|webp|ico|woff2?)$/';

function archivos_app(string $dir): array
{
    $lista = [];
    foreach (PAQUETE_SUELTOS as $f) {
        if (is_file("{$dir}/{$f}")) {
            $lista[] = $f;
        }
    }
    foreach (PAQUETE_CARPETAS as $c) {
        if (!is_dir("{$dir}/{$c}")) {
            continue;
        }
        $it = new RecursiveIteratorIterator(new RecursiveDirectoryIterator("{$dir}/{$c}", FilesystemIterator::SKIP_DOTS));
        foreach ($it as $f) {
            $rel = substr($f->getPathname(), strlen($dir) + 1);
            if ($f->isFile() && preg_match(PAQUETE_EXT, $rel) && preg_match('#^[A-Za-z0-9_./\-]+$#', $rel)) {
                $lista[] = $rel;
            }
        }
    }
    sort($lista);
    return $lista;
}

function contenido_app(string $dir, string $rel): string
{
    $c = (string) file_get_contents("{$dir}/{$rel}");
    if ($rel === 'config.js') {
        // Dentro de Android la API está en este servidor, no junto a la app
        $c = preg_replace("/API_URL:\s*''/", "API_URL: '" . addslashes(api_base()) . "'", $c, 1);
    }
    return $c;
}

$dir = carpeta_app();
if (!$dir) {
    fallar('No se encontró la app en el servidor.', 404);
}
$cfg = (string) file_get_contents("{$dir}/config.js");
preg_match("/VERSION:\s*'([^']+)'/", $cfg, $v);
preg_match('/NATIVO_MIN:\s*(\d+)/', $cfg, $n);

if (isset($_GET['f'])) {
    $rel = (string) $_GET['f'];
    if (!in_array($rel, archivos_app($dir), true)) {
        fallar('Archivo no encontrado.', 404);
    }
    $c = contenido_app($dir, $rel);
    $tipos = ['html' => 'text/html', 'js' => 'text/javascript', 'css' => 'text/css', 'svg' => 'image/svg+xml', 'png' => 'image/png',
        'woff2' => 'font/woff2', 'webmanifest' => 'application/manifest+json'];
    header('Content-Type: ' . ($tipos[pathinfo($rel, PATHINFO_EXTENSION)] ?? 'application/octet-stream'));
    header('Content-Length: ' . strlen($c));
    header('Cache-Control: no-cache');
    header('X-Content-Type-Options: nosniff');
    echo $c;
    exit;
}

$archivos = [];
foreach (archivos_app($dir) as $rel) {
    $c = contenido_app($dir, $rel);
    $archivos[] = ['ruta' => $rel, 'sha256' => hash('sha256', $c), 'bytes' => strlen($c)];
}
header('Cache-Control: no-cache');
responder(['version' => $v[1] ?? '0', 'nativo_min' => (int) ($n[1] ?? 1), 'archivos' => $archivos]);
