<?php
/**
 * Celioh. — Arranque común de todos los endpoints.
 * Carga config.php, aplica CORS, conecta a MySQL y define helpers JSON.
 */
declare(strict_types=1);

define('CELIOH_API', true);
date_default_timezone_set('UTC');

// ---------------------------------------------------------------------------
// Configuración
// ---------------------------------------------------------------------------
(function () {
    $ruta = getenv('CELIOH_CONFIG') ?: __DIR__ . '/../config.php';
    if (!is_file($ruta)) {
        http_response_code(500);
        header('Content-Type: application/json; charset=utf-8');
        echo json_encode([
            'ok' => false,
            'error' => 'Falta api/config.php. Copia config.example.php como config.php y llénalo.',
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }
    $GLOBALS['CELIOH_CFG'] = require $ruta;
})();

/** Lee un valor de configuración con notación de puntos: cfg('db.host'). */
function cfg(string $clave, $defecto = null)
{
    $valor = $GLOBALS['CELIOH_CFG'];
    foreach (explode('.', $clave) as $parte) {
        if (!is_array($valor) || !array_key_exists($parte, $valor)) {
            return $defecto;
        }
        $valor = $valor[$parte];
    }
    return $valor;
}

require_once __DIR__ . '/db.php';
require_once __DIR__ . '/auth.php';
require_once __DIR__ . '/util.php';

// ---------------------------------------------------------------------------
// Respuestas JSON
// ---------------------------------------------------------------------------
function servidor_ms(): int
{
    return (int) floor(microtime(true) * 1000);
}

function responder(array $datos = [], int $codigo = 200): void
{
    if (PHP_SAPI === 'cli') {
        echo json_encode($datos, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT), "\n";
        return;
    }
    http_response_code($codigo);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Servidor-Ms: ' . servidor_ms());
    $datos = ['ok' => $codigo < 400] + $datos + ['servidor_ms' => servidor_ms()];
    echo json_encode($datos, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRESERVE_ZERO_FRACTION);
    exit;
}

/** Corta la petición con un error legible para el usuario. */
function fallar(string $mensaje, int $codigo = 400, array $extra = []): void
{
    responder(['error' => $mensaje] + $extra, $codigo);
}

/** Valida el método HTTP. */
function metodo(string ...$permitidos): string
{
    $m = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    if (!in_array($m, $permitidos, true)) {
        header('Allow: ' . implode(', ', $permitidos));
        fallar('Método no permitido.', 405);
    }
    return $m;
}

/** Cuerpo JSON de la petición (máximo 2 MB). */
function cuerpo_json(): array
{
    static $cache = null;
    if ($cache !== null) {
        return $cache;
    }
    $crudo = file_get_contents('php://input', false, null, 0, 2 * 1024 * 1024 + 1);
    if ($crudo === false || $crudo === '') {
        return $cache = [];
    }
    if (strlen($crudo) > 2 * 1024 * 1024) {
        fallar('La petición es demasiado grande.', 413);
    }
    $datos = json_decode($crudo, true);
    if (!is_array($datos)) {
        fallar('El cuerpo debe ser JSON válido.', 400);
    }
    return $cache = $datos;
}

// ---------------------------------------------------------------------------
// CORS: solo orígenes de la lista blanca de config.php
// ---------------------------------------------------------------------------
function aplicar_cors(): void
{
    if (PHP_SAPI === 'cli') {
        return;
    }
    $origen = $_SERVER['HTTP_ORIGIN'] ?? '';
    $permitidos = array_map(fn($o) => rtrim((string) $o, '/'), (array) cfg('cors_origenes', []));
    if ($origen !== '' && in_array(rtrim($origen, '/'), $permitidos, true)) {
        header('Access-Control-Allow-Origin: ' . $origen);
        header('Access-Control-Allow-Headers: Authorization, Content-Type');
        header('Access-Control-Allow-Methods: GET, POST, PUT, DELETE, OPTIONS');
        header('Access-Control-Expose-Headers: X-Servidor-Ms');
        header('Access-Control-Max-Age: 86400');
    }
    header('Vary: Origin');
    if (($_SERVER['REQUEST_METHOD'] ?? '') === 'OPTIONS') {
        http_response_code(204);
        exit;
    }
}

// ---------------------------------------------------------------------------
// Errores: nunca mostrar detalles internos salvo en modo depuración
// ---------------------------------------------------------------------------
set_error_handler(function (int $nivel, string $mensaje, string $archivo = '', int $linea = 0) {
    if (!(error_reporting() & $nivel)) {
        return false;
    }
    throw new ErrorException($mensaje, 0, $nivel, $archivo, $linea);
});

set_exception_handler(function (Throwable $e) {
    error_log('[celioh] ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine());
    // Columna o tabla inexistente: subieron código nuevo sin importar su migración
    if ($e instanceof PDOException && in_array((string) $e->getCode(), ['42S22', '42S02'], true) && PHP_SAPI !== 'cli') {
        responder([
            'error' => 'La base de datos no está actualizada. En phpMyAdmin importa las migraciones de api/migraciones/ que falten (por ejemplo 005_solicitudes_encuestas.sql).',
            'codigo' => 'migracion_pendiente',
        ], 500);
    }
    $extra = cfg('depuracion') ? ['detalle' => $e->getMessage(), 'donde' => basename($e->getFile()) . ':' . $e->getLine()] : [];
    if (PHP_SAPI === 'cli') {
        fwrite(STDERR, $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine() . "\n");
        exit(1);
    }
    responder(['error' => 'Error interno del servidor.'] + $extra, 500);
});

aplicar_cors();
