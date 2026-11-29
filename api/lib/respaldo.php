<?php
/**
 * Respaldo de la base de datos: un archivo .sql.gz con la estructura y los datos
 * de todas las tablas (menos las sesiones), en la carpeta privada de archivos.
 * Lo hace el cron una vez al día y se guardan los últimos RESPALDOS_GUARDAR.
 * Las fotos, PDF y XML no van aquí: viven en api/archivos (respáldala aparte o
 * con los respaldos de Hostinger).
 */
declare(strict_types=1);

require_once __DIR__ . '/archivos.php';

const RESPALDOS_GUARDAR = 14;
const RESPALDO_CADA_HORAS = 24;
const RESPALDO_NOMBRE = '/^celioh-\d{8}-\d{6}\.sql\.gz$/';

function carpeta_respaldos(): string
{
    $dir = almacen() . '/respaldos';
    if (!is_dir($dir) && !@mkdir($dir, 0750, true) && !is_dir($dir)) {
        throw new RuntimeException('No se pudo crear la carpeta de respaldos.');
    }
    return $dir;
}

/** Lista de respaldos, del más reciente al más antiguo. */
function lista_respaldos(): array
{
    $out = [];
    foreach (glob(carpeta_respaldos() . '/celioh-*.sql.gz') ?: [] as $f) {
        if (preg_match(RESPALDO_NOMBRE, basename($f))) {
            $out[] = ['nombre' => basename($f), 'bytes' => filesize($f), 'creado_ms' => filemtime($f) * 1000];
        }
    }
    usort($out, fn($a, $b) => $b['creado_ms'] <=> $a['creado_ms']);
    return $out;
}

/** Crea un respaldo nuevo y borra los viejos. Devuelve su información. */
function crear_respaldo(): array
{
    $nombre = 'celioh-' . gmdate('Ymd-His') . '.sql.gz';
    $ruta = carpeta_respaldos() . '/' . $nombre;
    $tmp = $ruta . '.parcial';
    $gz = gzopen($tmp, 'wb6');
    if (!$gz) {
        throw new RuntimeException('No se pudo escribir el respaldo.');
    }
    $pdo = db();
    gzwrite($gz, "-- Respaldo de Celioh. " . gmdate('Y-m-d H:i:s') . " UTC\n-- Para restaurar: phpMyAdmin → tu base → Importar → este archivo.\n"
        . "SET NAMES utf8mb4;\nSET FOREIGN_KEY_CHECKS = 0;\nSET time_zone = '+00:00';\n\n");
    $tablas = $pdo->query('SHOW FULL TABLES')->fetchAll(PDO::FETCH_NUM);
    foreach ($tablas as [$tabla, $tipo]) {
        if ($tipo !== 'BASE TABLE') {
            continue;
        }
        $t = '`' . str_replace('`', '``', $tabla) . '`';
        $crear = $pdo->query("SHOW CREATE TABLE {$t}")->fetch(PDO::FETCH_NUM)[1];
        gzwrite($gz, "DROP TABLE IF EXISTS {$t};\n{$crear};\n\n");
        if ($tabla === 'sesiones') {
            continue; // los tokens no se respaldan: al restaurar todos vuelven a iniciar sesión
        }
        $st = $pdo->query("SELECT * FROM {$t}", PDO::FETCH_NUM);
        $lote = [];
        while ($fila = $st->fetch()) {
            $lote[] = '(' . implode(',', array_map(fn($v) => $v === null ? 'NULL' : $pdo->quote((string) $v), $fila)) . ')';
            if (count($lote) >= 200) {
                gzwrite($gz, "INSERT INTO {$t} VALUES\n" . implode(",\n", $lote) . ";\n");
                $lote = [];
            }
        }
        if ($lote) {
            gzwrite($gz, "INSERT INTO {$t} VALUES\n" . implode(",\n", $lote) . ";\n");
        }
        gzwrite($gz, "\n");
    }
    gzwrite($gz, "SET FOREIGN_KEY_CHECKS = 1;\n");
    gzclose($gz);
    rename($tmp, $ruta);
    foreach (array_slice(lista_respaldos(), RESPALDOS_GUARDAR) as $viejo) {
        @unlink(carpeta_respaldos() . '/' . $viejo['nombre']);
    }
    return ['nombre' => $nombre, 'bytes' => filesize($ruta), 'creado_ms' => filemtime($ruta) * 1000];
}

/** Respaldo si el último tiene más de un día. Lo llama el cron. */
function respaldo_si_toca(): ?array
{
    $ult = lista_respaldos()[0] ?? null;
    if ($ult && time() - $ult['creado_ms'] / 1000 < RESPALDO_CADA_HORAS * 3600 - 600) {
        return null;
    }
    return crear_respaldo();
}

/** Marca que el cron corrió (lo revisa la pantalla de salud del sistema). */
function latido_cron(string $via = 'comando'): void
{
    foreach (filas('SELECT id FROM organizaciones WHERE activo = 1') as $o) {
        guardar_config((int) $o['id'], 'cron_ultimo', (string) time());
        guardar_config((int) $o['id'], 'cron_via', $via . ' · PHP ' . PHP_VERSION);
    }
}

/** Clave del cron por URL (se deriva de la clave del servidor; no se guarda en ningún lado). */
function clave_cron(): string
{
    return substr(hash_hmac('sha256', 'celioh-cron-web', clave_servidor()), 0, 32);
}
