<?php
/**
 * Gafete virtual: credencial del colaborador en su app (funciona sin internet)
 * con un QR que cualquiera puede escanear para confirmar que sigue activo.
 *
 * El QR lleva «id-versión-firma» (HMAC con la clave del servidor). Deja de valer
 * cuando la persona se da de baja o cuando RH «repone» el gafete (sube la versión),
 * por ejemplo si perdió el teléfono.
 */
declare(strict_types=1);

require_once __DIR__ . '/archivos.php';

const GAFETE_FOTO_LADO = 600;

function firma_gafete(int $empId, int $version): string
{
    return substr(b64url_encode(hash_hmac('sha256', "gafete|{$empId}|{$version}", clave_servidor(), true)), 0, 22);
}

function codigo_gafete(array $e): string
{
    return $e['id'] . '-' . (int) $e['gafete_version'] . '-' . firma_gafete((int) $e['id'], (int) $e['gafete_version']);
}

function url_verificar_gafete(array $e): string
{
    return api_base() . '/gafete.php?g=' . codigo_gafete($e);
}

/** Devuelve el colaborador del código si la firma es buena (aunque esté de baja), o null. */
function empleado_de_codigo(string $codigo): ?array
{
    if (!preg_match('/^(\d{1,10})-(\d{1,5})-([A-Za-z0-9_\-]{22})$/', $codigo, $m)) {
        return null;
    }
    if (!hash_equals(firma_gafete((int) $m[1], (int) $m[2]), $m[3])) {
        return null;
    }
    $e = fila('SELECT e.*, o.nombre AS org_nombre, o.activo AS org_activo FROM empleados e JOIN organizaciones o ON o.id = e.organizacion_id WHERE e.id = ?', [(int) $m[1]]);
    if (!$e) {
        return null;
    }
    $e['_version_qr'] = (int) $m[2];
    return $e;
}

/** Foto cuadrada (recorte al centro), sin metadatos, JPEG. */
function procesar_foto_gafete(string $datos): string
{
    [$contenido] = procesar_imagen($datos);
    $img = @imagecreatefromstring($contenido);
    if (!$img) {
        fallar('No se pudo leer la foto.', 422, ['campo' => 'foto']);
    }
    $w = imagesx($img);
    $h = imagesy($img);
    $lado = min($w, $h);
    $dest = imagecreatetruecolor(GAFETE_FOTO_LADO, GAFETE_FOTO_LADO);
    imagefill($dest, 0, 0, imagecolorallocate($dest, 255, 255, 255));
    // Un poco más arriba del centro: en las fotos de credencial la cara suele estar arriba
    $y = (int) max(0, min($h - $lado, ($h - $lado) * 0.3));
    imagecopyresampled($dest, $img, 0, 0, (int) (($w - $lado) / 2), $y, GAFETE_FOTO_LADO, GAFETE_FOTO_LADO, $lado, $lado);
    imagedestroy($img);
    ob_start();
    imagejpeg($dest, null, 84);
    imagedestroy($dest);
    return (string) ob_get_clean();
}

/** Foto del gafete como data URL (para guardarla en el teléfono), o null. */
function foto_gafete_data_url(?string $rel): ?string
{
    $abs = ruta_archivo($rel);
    return $abs ? 'data:image/jpeg;base64,' . base64_encode((string) file_get_contents($abs)) : null;
}

/** Datos del gafete (lo que se ve en la app y en la impresión). */
function datos_gafete(array $e, string $empresa, bool $conFoto = true): array
{
    return [
        'version' => (int) $e['gafete_version'],
        'empresa' => $empresa,
        'nombre' => $e['nombre'],
        'numero' => $e['numero_empleado'],
        'puesto' => $e['puesto'],
        'departamento' => $e['departamento'],
        'unidad' => $e['unidad'],
        'desde' => $e['fecha_ingreso'],
        'tipo_sangre' => $e['tipo_sangre'] ?? null,
        'emergencia' => !empty($e['emergencia_nombre']) || !empty($e['emergencia_telefono'])
            ? ['nombre' => $e['emergencia_nombre'], 'telefono' => $e['emergencia_telefono']] : null,
        'foto' => $conFoto ? foto_gafete_data_url($e['foto'] ?? null) : null,
        'tiene_foto' => !empty($e['foto']),
        'verificar_url' => url_verificar_gafete($e),
        'activo' => (bool) $e['activo'],
    ];
}
