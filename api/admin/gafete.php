<?php
/**
 * Gafete de un colaborador (Hub).
 * GET  ?empleado_id=N                   → { gafete }  (vista previa e impresión)
 * POST multipart: empleado_id, foto     → sube la foto (se recorta cuadrada, sin metadatos)
 * POST { accion: "quitar_foto", empleado_id }
 * POST { accion: "reponer", empleado_id } → el QR anterior deja de valer (perdió su teléfono, etc.)
 */
require __DIR__ . '/../lib/bootstrap.php';
require __DIR__ . '/../lib/gafete.php';

$m = metodo('GET', 'POST');
$admin = requerir_admin();
$org = (int) $admin['organizacion_id'];
$empresa = (string) valor('SELECT nombre FROM organizaciones WHERE id = ?', [$org]);

function empleado_gafete(int $id, int $org): array
{
    $e = fila('SELECT * FROM empleados WHERE id = ? AND organizacion_id = ?', [$id, $org]);
    if (!$e) {
        fallar('Colaborador no encontrado.', 404);
    }
    return $e;
}

if ($m === 'GET') {
    responder(['gafete' => datos_gafete(empleado_gafete((int) ($_GET['empleado_id'] ?? 0), $org), $empresa)]);
}

$multipart = str_starts_with((string) ($_SERVER['CONTENT_TYPE'] ?? ''), 'multipart/form-data');
$d = $multipart ? $_POST : cuerpo_json();
$e = empleado_gafete((int) ($d['empleado_id'] ?? 0), $org);
$aid = (int) $admin['id'];

if ($multipart) {
    $foto = procesar_foto_gafete((string) leer_subida('foto', IMAGEN_MAX_BYTES));
    $rel = guardar_archivo($org, 'gafetes', $foto, 'jpg');
    if ($viejo = ruta_archivo($e['foto'])) {
        @unlink($viejo);
    }
    q('UPDATE empleados SET foto = ? WHERE id = ?', [$rel, $e['id']]);
    auditar($org, 'admin', $aid, $admin['nombre'], 'gafete.foto', 'empleado', (int) $e['id']);
    responder(['gafete' => datos_gafete(empleado_gafete((int) $e['id'], $org), $empresa)]);
}

$accion = (string) ($d['accion'] ?? '');
if ($accion === 'quitar_foto') {
    if ($viejo = ruta_archivo($e['foto'])) {
        @unlink($viejo);
    }
    q('UPDATE empleados SET foto = NULL WHERE id = ?', [$e['id']]);
    auditar($org, 'admin', $aid, $admin['nombre'], 'gafete.quitar_foto', 'empleado', (int) $e['id']);
} elseif ($accion === 'reponer') {
    q('UPDATE empleados SET gafete_version = gafete_version + 1 WHERE id = ?', [$e['id']]);
    auditar($org, 'admin', $aid, $admin['nombre'], 'gafete.reponer', 'empleado', (int) $e['id'], texto($d, 'motivo', 255),
        ['version' => (int) $e['gafete_version']], ['version' => (int) $e['gafete_version'] + 1]);
} else {
    fallar('Acción no válida.', 400);
}
responder(['gafete' => datos_gafete(empleado_gafete((int) $e['id'], $org), $empresa)]);
