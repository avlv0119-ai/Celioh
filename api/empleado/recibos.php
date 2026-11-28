<?php
/**
 * Recibos de nómina del colaborador.
 * GET                       → { recibos: [...] }  (los últimos 3 años, sin los que RH quitó)
 * GET  ?id=N&enlace=pdf|xml → { url }  (enlace firmado que vence en 15 minutos)
 * POST { id, accion: "visto" | "acuse" } → marca que lo abrió / que lo recibió
 */
require __DIR__ . '/../lib/bootstrap.php';
require __DIR__ . '/../lib/archivos.php';
require __DIR__ . '/../lib/cfdi.php';

$m = metodo('GET', 'POST');
$emp = requerir_empleado();
$eid = (int) $emp['id'];

function mi_recibo(int $id, int $eid): array
{
    $r = fila('SELECT * FROM recibos_nomina WHERE id = ? AND empleado_id = ? AND retirado_en IS NULL', [$id, $eid]);
    if (!$r) {
        fallar('Recibo no encontrado.', 404);
    }
    return $r;
}

if ($m === 'POST') {
    $d = cuerpo_json();
    $r = mi_recibo((int) ($d['id'] ?? 0), $eid);
    $accion = (string) ($d['accion'] ?? '');
    if ($accion === 'acuse') {
        q('UPDATE recibos_nomina SET visto_en = COALESCE(visto_en, UTC_TIMESTAMP()), acuse_en = COALESCE(acuse_en, UTC_TIMESTAMP()) WHERE id = ?', [$r['id']]);
    } elseif ($accion === 'visto') {
        q('UPDATE recibos_nomina SET visto_en = COALESCE(visto_en, UTC_TIMESTAMP()) WHERE id = ?', [$r['id']]);
    } else {
        fallar('Acción no válida.', 400);
    }
    responder(['recibo' => recibo_publico(mi_recibo((int) $r['id'], $eid))]);
}

if (isset($_GET['id'])) {
    $r = mi_recibo((int) $_GET['id'], $eid);
    $tipo = ($_GET['enlace'] ?? '') === 'xml' ? 'xml' : 'pdf';
    if ($tipo === 'pdf' && !$r['archivo_pdf']) {
        fallar('Este recibo no tiene PDF; descarga el XML.', 404);
    }
    q('UPDATE recibos_nomina SET visto_en = COALESCE(visto_en, UTC_TIMESTAMP()) WHERE id = ?', [$r['id']]);
    responder(['url' => enlace_firmado((int) $r['id'], $tipo, 'e' . $eid)]);
}

$lista = filas(
    'SELECT * FROM recibos_nomina WHERE empleado_id = ? AND organizacion_id = ? AND retirado_en IS NULL
        AND fecha_pago > UTC_DATE() - INTERVAL 3 YEAR ORDER BY fecha_pago DESC, id DESC LIMIT 200',
    [$eid, $emp['organizacion_id']]
);
responder(['recibos' => array_map('recibo_publico', $lista)]);
