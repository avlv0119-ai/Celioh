<?php
/**
 * Descarga de un recibo de nómina con enlace firmado (lo genera
 * admin/recibos.php o empleado/recibos.php; vence en 15 minutos).
 * GET ?r=<id>&t=pdf|xml&e=<vence>&q=<quién>&f=<firma>
 * Así el PDF se abre directo en el visor del teléfono, sin encabezados especiales.
 */
require __DIR__ . '/lib/bootstrap.php';
require __DIR__ . '/lib/archivos.php';

metodo('GET');
$id = (int) ($_GET['r'] ?? 0);
$tipo = ($_GET['t'] ?? '') === 'xml' ? 'xml' : 'pdf';
$quien = (string) ($_GET['q'] ?? '');
if (!preg_match('/^[ae]\d+$/', $quien) || !verificar_enlace($id, $tipo, (int) ($_GET['e'] ?? 0), $quien, (string) ($_GET['f'] ?? ''))) {
    http_response_code(403);
    header('Content-Type: text/plain; charset=utf-8');
    echo 'El enlace venció o no es válido. Vuelve a abrir el recibo desde Celioh.';
    exit;
}
$r = fila('SELECT r.*, e.numero_empleado, e.organizacion_id AS emp_org FROM recibos_nomina r JOIN empleados e ON e.id = r.empleado_id
            WHERE r.id = ? AND r.retirado_en IS NULL', [$id]);
// El enlace de un colaborador solo sirve para sus propios recibos; el de un admin, solo en su empresa
$valido = $r && (
    ($quien[0] === 'e' && (int) substr($quien, 1) === (int) $r['empleado_id'])
    || ($quien[0] === 'a' && valor('SELECT 1 FROM administradores WHERE id = ? AND organizacion_id = ? AND activo = 1', [(int) substr($quien, 1), $r['organizacion_id']]))
);
$abs = $valido ? ruta_archivo($tipo === 'pdf' ? $r['archivo_pdf'] : $r['archivo_xml']) : null;
if (!$abs) {
    http_response_code(404);
    header('Content-Type: text/plain; charset=utf-8');
    echo 'Recibo no encontrado.';
    exit;
}
$nombre = sprintf('recibo-nomina-%s-%s.%s', preg_replace('/[^A-Za-z0-9_-]/', '', $r['numero_empleado']), $r['fecha_pago'], $tipo);
header('Content-Type: ' . ($tipo === 'pdf' ? 'application/pdf' : 'application/xml; charset=utf-8'));
header('Content-Length: ' . filesize($abs));
header(($tipo === 'pdf' ? 'Content-Disposition: inline' : 'Content-Disposition: attachment') . '; filename="' . $nombre . '"');
header('Cache-Control: private, no-store');
header('X-Content-Type-Options: nosniff');
header("Content-Security-Policy: default-src 'none'; sandbox");
header('Referrer-Policy: no-referrer');
readfile($abs);
