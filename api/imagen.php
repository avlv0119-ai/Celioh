<?php
/**
 * Imagen de un aviso: GET ?f=<org>/avisos/<año>/<nombre>.<ext>
 * El nombre es aleatorio (imposible de adivinar) y nunca cambia, así que el
 * teléfono la guarda para verla sin internet.
 */
require __DIR__ . '/lib/bootstrap.php';
require __DIR__ . '/lib/archivos.php';

metodo('GET');
$rel = (string) ($_GET['f'] ?? '');
$abs = preg_match('#^\d+/avisos/#', $rel) ? ruta_archivo($rel) : null;
if (!$abs) {
    http_response_code(404);
    exit;
}
$tipos = ['jpg' => 'image/jpeg', 'png' => 'image/png', 'webp' => 'image/webp', 'gif' => 'image/gif'];
$ext = pathinfo($abs, PATHINFO_EXTENSION);
header('Content-Type: ' . ($tipos[$ext] ?? 'application/octet-stream'));
header('Content-Length: ' . filesize($abs));
header('Cache-Control: public, max-age=31536000, immutable');
header('X-Content-Type-Options: nosniff');
header("Content-Security-Policy: default-src 'none'");
header('Cross-Origin-Resource-Policy: cross-origin');
readfile($abs);
