<?php
/**
 * Archivos subidos: imágenes de avisos y recibos de nómina (XML/PDF).
 *
 * Se guardan en una carpeta que la web no puede abrir directamente
 * (config 'almacen', por defecto api/archivos). Las imágenes de avisos se
 * sirven con api/imagen.php (nombre aleatorio imposible de adivinar); los
 * recibos solo con un enlace firmado que vence en minutos (api/descarga.php).
 */
declare(strict_types=1);

const IMAGEN_MAX_BYTES = 6 * 1024 * 1024;
const IMAGEN_LADO_MAX = 2000;
const PDF_MAX_BYTES = 10 * 1024 * 1024;
const XML_MAX_BYTES = 2 * 1024 * 1024;
const ENLACE_MINUTOS = 15;
const RUTA_ARCHIVO = '#^\d+/(avisos|recibos|solicitudes|checadas|gafetes)/\d{4}/[a-f0-9]{32}\.(jpg|png|webp|gif|xml|pdf)$#';

/** Carpeta base del almacén (se crea con su .htaccess la primera vez). */
function almacen(): string
{
    $dir = rtrim((string) (cfg('almacen') ?: __DIR__ . '/../archivos'), '/');
    if (!is_dir($dir) && !@mkdir($dir, 0750, true) && !is_dir($dir)) {
        throw new RuntimeException('No se pudo crear la carpeta de archivos: ' . $dir);
    }
    $ht = $dir . '/.htaccess';
    if (!is_file($ht)) {
        @file_put_contents($ht, "# Celioh.: nada aquí se abre desde la web\nRequire all denied\nOptions -Indexes\n");
    }
    return $dir;
}

/** Guarda contenido y devuelve la ruta relativa «org/carpeta/año/aleatorio.ext». */
function guardar_archivo(int $orgId, string $carpeta, string $contenido, string $ext): string
{
    $rel = sprintf('%d/%s/%s/%s.%s', $orgId, $carpeta, gmdate('Y'), bin2hex(random_bytes(16)), $ext);
    $abs = almacen() . '/' . $rel;
    if (!is_dir(dirname($abs)) && !@mkdir(dirname($abs), 0750, true) && !is_dir(dirname($abs))) {
        throw new RuntimeException('No se pudo crear la carpeta para guardar el archivo.');
    }
    if (file_put_contents($abs, $contenido, LOCK_EX) === false) {
        throw new RuntimeException('No se pudo guardar el archivo.');
    }
    return $rel;
}

/** Ruta absoluta de un archivo del almacén, o null si el nombre no es válido o no existe. */
function ruta_archivo(?string $rel): ?string
{
    if (!$rel || !preg_match(RUTA_ARCHIVO, $rel)) {
        return null;
    }
    $abs = almacen() . '/' . $rel;
    return is_file($abs) ? $abs : null;
}

/** Contenido de un archivo subido en $_FILES[$campo], con errores legibles. */
function leer_subida(string $campo, int $maxBytes, bool $requerido = true): ?string
{
    $f = $_FILES[$campo] ?? null;
    if (!$f || ($f['error'] ?? UPLOAD_ERR_NO_FILE) === UPLOAD_ERR_NO_FILE) {
        if ($requerido) {
            fallar('Falta el archivo.', 422, ['campo' => $campo]);
        }
        return null;
    }
    if ($f['error'] === UPLOAD_ERR_INI_SIZE || $f['error'] === UPLOAD_ERR_FORM_SIZE) {
        fallar('El archivo pesa más de lo que permite el servidor.', 413, ['campo' => $campo]);
    }
    if ($f['error'] !== UPLOAD_ERR_OK || !is_uploaded_file($f['tmp_name'])) {
        fallar('No se pudo recibir el archivo. Intenta de nuevo.', 422, ['campo' => $campo]);
    }
    if ($f['size'] > $maxBytes) {
        fallar('El archivo pesa más de ' . round($maxBytes / 1048576) . ' MB.', 413, ['campo' => $campo]);
    }
    return (string) file_get_contents($f['tmp_name']);
}

/**
 * Valida una imagen y la vuelve a codificar (quita metadatos como la ubicación
 * GPS de la foto y cualquier contenido extra). Devuelve [contenido, ext, ancho, alto].
 */
function procesar_imagen(string $datos): array
{
    $info = @getimagesizefromstring($datos);
    $tipos = [IMAGETYPE_JPEG => 'jpg', IMAGETYPE_PNG => 'png', IMAGETYPE_WEBP => 'webp', IMAGETYPE_GIF => 'gif'];
    if (!$info || !isset($tipos[$info[2]])) {
        fallar('Solo se aceptan imágenes JPG, PNG, WebP o GIF.', 422, ['campo' => 'imagen']);
    }
    [$ancho, $alto] = $info;
    if ($ancho < 1 || $alto < 1 || $ancho * $alto > 40_000_000) {
        fallar('La imagen es demasiado grande.', 422, ['campo' => 'imagen']);
    }
    $ext = $tipos[$info[2]];
    // GIF se conserva tal cual (puede ser animado); las demás se recodifican con GD
    if ($ext === 'gif' || !function_exists('imagecreatefromstring')) {
        return [$datos, $ext, $ancho, $alto];
    }
    $img = @imagecreatefromstring($datos);
    if (!$img) {
        fallar('No se pudo leer la imagen.', 422, ['campo' => 'imagen']);
    }
    $escala = min(1, IMAGEN_LADO_MAX / max($ancho, $alto));
    if ($escala < 1) {
        $nuevo = imagescale($img, (int) round($ancho * $escala), (int) round($alto * $escala), IMG_BICUBIC);
        imagedestroy($img);
        $img = $nuevo;
        $ancho = imagesx($img);
        $alto = imagesy($img);
    }
    ob_start();
    if ($ext === 'png') {
        imagesavealpha($img, true);
        imagepng($img, null, 8);
    } elseif ($ext === 'webp' && function_exists('imagewebp')) {
        imagewebp($img, null, 85);
    } else {
        $ext = 'jpg';
        imagejpeg($img, null, 85);
    }
    $salida = (string) ob_get_clean();
    imagedestroy($img);
    return [$salida, $ext, $ancho, $alto];
}

/** URL pública de una imagen de aviso. */
function url_imagen(string $rel): string
{
    return api_base() . '/imagen.php?f=' . rawurlencode($rel);
}

/** URL de la carpeta /api tal como la llamó el navegador (http o https, con su dominio). */
function api_base(): string
{
    $https = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https';
    $script = str_replace('\\', '/', $_SERVER['SCRIPT_NAME'] ?? '/api/x.php');
    // /api/admin/x.php y /api/empleado/x.php → /api ; /api/x.php → /api
    $dir = dirname($script);
    if (preg_match('#/(admin|empleado|cron|tools)$#', $dir)) {
        $dir = dirname($dir);
    }
    return ($https ? 'https' : 'http') . '://' . ($_SERVER['HTTP_HOST'] ?? 'localhost') . rtrim($dir, '/');
}

// ---------------------------------------------------------------------------
// Enlaces firmados (descargas de recibos sin encabezado Authorization)
// ---------------------------------------------------------------------------
function clave_servidor(): string
{
    $s = (string) cfg('secreto', '');
    if ($s !== '') {
        return $s;
    }
    // Sin 'secreto' en config.php se deriva de datos que solo conoce el servidor
    return hash('sha256', 'celioh|' . cfg('db.clave') . '|' . cfg('db.usuario') . '|' . cfg('vapid.privada') . '|' . __DIR__);
}

function enlace_firmado(int $reciboId, string $tipo, string $quien): string
{
    $exp = time() + ENLACE_MINUTOS * 60;
    $firma = hash_hmac('sha256', "{$reciboId}|{$tipo}|{$exp}|{$quien}", clave_servidor());
    return api_base() . '/descarga.php?' . http_build_query(['r' => $reciboId, 't' => $tipo, 'e' => $exp, 'q' => $quien, 'f' => $firma]);
}

function verificar_enlace(int $reciboId, string $tipo, int $exp, string $quien, string $firma): bool
{
    if ($exp < time() || $exp > time() + ENLACE_MINUTOS * 60 + 60) {
        return false;
    }
    return hash_equals(hash_hmac('sha256', "{$reciboId}|{$tipo}|{$exp}|{$quien}", clave_servidor()), $firma);
}
