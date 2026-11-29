<?php
/**
 * Descarga con enlace firmado (vence en 15 minutos). Así el archivo se abre
 * directo en el visor del teléfono o del navegador, sin encabezados especiales.
 * GET ?r=<id>&t=<tipo>&e=<vence>&q=<quién>&f=<firma>
 *   t = pdf | xml  → recibo de nómina (lo genera admin/recibos.php o empleado/recibos.php)
 *   t = sol        → documento de una solicitud (foto o PDF de la incapacidad, receta…)
 *   t = foto       → selfie de una checada (solo administradores)
 */
require __DIR__ . '/lib/bootstrap.php';
require __DIR__ . '/lib/archivos.php';

metodo('GET');
$id = (int) ($_GET['r'] ?? 0);
$tipo = in_array($_GET['t'] ?? '', ['pdf', 'xml', 'sol', 'foto'], true) ? $_GET['t'] : 'pdf';
$quien = (string) ($_GET['q'] ?? '');

function no_encontrado(string $txt, int $codigo = 404): void
{
    http_response_code($codigo);
    header('Content-Type: text/plain; charset=utf-8');
    echo $txt;
    exit;
}

if (!preg_match('/^[ae]\d+$/', $quien) || !verificar_enlace($id, $tipo, (int) ($_GET['e'] ?? 0), $quien, (string) ($_GET['f'] ?? ''))) {
    no_encontrado('El enlace venció o no es válido. Vuelve a abrirlo desde Celioh.', 403);
}
$quienId = (int) substr($quien, 1);
// Un administrador (de esa empresa, invitado a ella o el dueño) puede abrir sus archivos
$esAdminDe = function ($org) use ($quien, $quienId): bool {
    if ($quien[0] !== 'a') {
        return false;
    }
    $a = fila('SELECT id, organizacion_id, rol, superadmin FROM administradores WHERE id = ? AND activo = 1', [$quienId]);
    return $a && rol_en_empresa($a, (int) $org) !== null;
};

if ($tipo === 'sol') {
    $r = fila('SELECT s.*, e.numero_empleado FROM solicitudes s JOIN empleados e ON e.id = s.empleado_id WHERE s.id = ?', [$id]);
    $valido = $r && (($quien[0] === 'e' && $quienId === (int) $r['empleado_id']) || $esAdminDe($r['organizacion_id']));
    $rel = $valido ? $r['archivo'] : null;
    $nombre = $r ? sprintf('solicitud-%s-%s', preg_replace('/[^A-Za-z0-9_-]/', '', $r['numero_empleado']), $r['fecha_inicio']) : '';
} elseif ($tipo === 'foto') {
    $r = fila('SELECT c.foto, c.organizacion_id, c.fecha_local, e.numero_empleado FROM checadas c JOIN empleados e ON e.id = c.empleado_id WHERE c.id = ?', [$id]);
    $valido = $r && $esAdminDe($r['organizacion_id']);
    $rel = $valido ? $r['foto'] : null;
    $nombre = $r ? sprintf('checada-%s-%s', preg_replace('/[^A-Za-z0-9_-]/', '', $r['numero_empleado']), $r['fecha_local']) : '';
} else {
    $r = fila('SELECT r.*, e.numero_empleado FROM recibos_nomina r JOIN empleados e ON e.id = r.empleado_id
                WHERE r.id = ? AND r.retirado_en IS NULL', [$id]);
    // El enlace de un colaborador solo sirve para sus propios recibos; el de un admin, solo en su empresa
    $valido = $r && (($quien[0] === 'e' && $quienId === (int) $r['empleado_id']) || $esAdminDe($r['organizacion_id']));
    $rel = $valido ? ($tipo === 'pdf' ? $r['archivo_pdf'] : $r['archivo_xml']) : null;
    $nombre = $r ? sprintf('recibo-nomina-%s-%s', preg_replace('/[^A-Za-z0-9_-]/', '', $r['numero_empleado']), $r['fecha_pago']) : '';
}

$abs = ruta_archivo($rel);
if (!$abs) {
    no_encontrado('Archivo no encontrado.');
}
$ext = pathinfo($abs, PATHINFO_EXTENSION);
$tipos = ['pdf' => 'application/pdf', 'xml' => 'application/xml; charset=utf-8', 'jpg' => 'image/jpeg', 'png' => 'image/png',
    'webp' => 'image/webp', 'gif' => 'image/gif'];
header('Content-Type: ' . ($tipos[$ext] ?? 'application/octet-stream'));
header('Content-Length: ' . filesize($abs));
header(($ext === 'xml' ? 'Content-Disposition: attachment' : 'Content-Disposition: inline') . '; filename="' . $nombre . '.' . $ext . '"');
header('Cache-Control: private, no-store');
header('X-Content-Type-Options: nosniff');
header("Content-Security-Policy: default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox");
header('Referrer-Policy: no-referrer');
readfile($abs);
