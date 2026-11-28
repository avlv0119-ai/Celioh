<?php
/**
 * Recibos de nómina (CFDI ya timbrados por tu sistema de nómina o tu contador).
 *
 * GET                       ?fecha_pago=AAAA-MM-DD&q=texto → { periodos: [...], fecha_pago, recibos: [...] }
 * GET    ?id=N&enlace=pdf|xml → { url }   (enlace firmado que vence en 15 minutos)
 * POST   JSON { simular: true, xmls: [ { nombre, xml } ] } → revisa sin guardar
 * POST   multipart: xml (archivo), pdf (archivo, opcional), lote → guarda un recibo
 * POST   JSON { accion: "notificar", lote } → aviso + notificación a quienes recibieron recibo
 * DELETE ?id=N { motivo }    → quita el recibo (por ejemplo, si se canceló ante el SAT)
 */
require __DIR__ . '/../lib/bootstrap.php';
require __DIR__ . '/../lib/archivos.php';
require __DIR__ . '/../lib/cfdi.php';
require __DIR__ . '/../lib/avisos.php';

$m = metodo('GET', 'POST', 'DELETE');
$admin = requerir_admin();
$org = (int) $admin['organizacion_id'];
$id = isset($_GET['id']) ? (int) $_GET['id'] : null;
@set_time_limit(120);

function recibo_de_org(int $id, int $org): array
{
    $r = fila('SELECT r.*, e.nombre AS empleado_nombre, e.numero_empleado FROM recibos_nomina r
                 JOIN empleados e ON e.id = r.empleado_id WHERE r.id = ? AND r.organizacion_id = ?', [$id, $org]);
    if (!$r) {
        fallar('Recibo no encontrado.', 404);
    }
    return $r;
}

function recibo_admin(array $r): array
{
    return recibo_publico($r) + [
        'empleado' => ['id' => (int) $r['empleado_id'], 'nombre' => $r['empleado_nombre'], 'numero' => $r['numero_empleado']],
        'retirado_ms' => $r['retirado_en'] ? ms_desde_utc($r['retirado_en']) : null,
        'retirado_motivo' => $r['retirado_motivo'],
    ];
}

/** Revisa un XML: datos, colaborador y si ya estaba. Nunca lanza: devuelve el error como texto. */
function revisar_xml(int $org, string $xml): array
{
    try {
        $c = leer_cfdi_nomina($xml);
    } catch (InvalidArgumentException $e) {
        return ['ok' => false, 'error' => $e->getMessage()];
    }
    $base = [
        'uuid' => $c['uuid'],
        'receptor' => ['rfc' => $c['receptor_rfc'], 'nombre' => $c['receptor_nombre'], 'curp' => $c['curp'], 'numero' => $c['num_empleado']],
        'emisor' => ['rfc' => $c['emisor_rfc'], 'nombre' => $c['emisor_nombre']],
        'fecha_pago' => $c['fecha_pago'], 'periodo_inicio' => $c['periodo_inicio'], 'periodo_fin' => $c['periodo_fin'],
        'neto' => $c['neto'], 'tipo_nomina' => $c['tipo_nomina'],
    ];
    $emp = empleado_de_recibo($org, $c);
    if (!$emp) {
        return ['ok' => false, 'error' => "No hay colaborador con RFC {$c['receptor_rfc']}" . ($c['num_empleado'] !== '' ? " ni N° {$c['num_empleado']}" : '')
            . '. Revisa su RFC en su ficha.'] + $base;
    }
    $previo = fila('SELECT id, retirado_en FROM recibos_nomina WHERE organizacion_id = ? AND uuid = ?', [$org, $c['uuid']]);
    return ['ok' => true, 'cfdi' => $c, 'duplicado' => $previo && !$previo['retirado_en'], 'restaurar' => $previo && $previo['retirado_en'] ? (int) $previo['id'] : null,
        'empleado' => ['id' => (int) $emp['id'], 'nombre' => $emp['nombre'], 'numero' => $emp['numero_empleado'], 'como' => $emp['como'], 'activo' => (bool) (int) $emp['activo']],
    ] + $base;
}

// ---------------------------------------------------------------------------
if ($m === 'GET' && $id !== null) {
    $r = recibo_de_org($id, $org);
    $tipo = ($_GET['enlace'] ?? '') === 'xml' ? 'xml' : 'pdf';
    if ($tipo === 'pdf' && !$r['archivo_pdf']) {
        fallar('Este recibo no tiene PDF; descarga el XML.', 404);
    }
    responder(['url' => enlace_firmado($id, $tipo, 'a' . $admin['id'])]);
}

if ($m === 'GET') {
    $periodos = filas(
        'SELECT fecha_pago, MIN(periodo_inicio) AS periodo_inicio, MAX(periodo_fin) AS periodo_fin, COUNT(*) AS recibos,
                SUM(visto_en IS NOT NULL) AS vistos, SUM(acuse_en IS NOT NULL) AS acuses, SUM(neto) AS neto
           FROM recibos_nomina WHERE organizacion_id = ? AND retirado_en IS NULL
          GROUP BY fecha_pago ORDER BY fecha_pago DESC LIMIT 120',
        [$org]
    );
    $fecha = fecha_ymd($_GET['fecha_pago'] ?? null) ?? ($periodos[0]['fecha_pago'] ?? null);
    $where = ['r.organizacion_id = ?'];
    $p = [$org];
    if (!empty($_GET['q'])) {
        $q = '%' . mb_substr(trim((string) $_GET['q']), 0, 60) . '%';
        $where[] = '(e.nombre LIKE ? OR e.numero_empleado LIKE ? OR r.receptor_rfc LIKE ? OR r.uuid LIKE ?)';
        array_push($p, $q, $q, $q, $q);
    } elseif ($fecha) {
        $where[] = 'r.fecha_pago = ?';
        $p[] = $fecha;
    }
    $recibos = filas(
        'SELECT r.*, e.nombre AS empleado_nombre, e.numero_empleado FROM recibos_nomina r JOIN empleados e ON e.id = r.empleado_id
          WHERE ' . implode(' AND ', $where) . ' ORDER BY r.retirado_en IS NOT NULL, r.fecha_pago DESC, e.nombre LIMIT 2000',
        $p
    );
    responder([
        'periodos' => array_map(fn($x) => [
            'fecha_pago' => $x['fecha_pago'], 'periodo_inicio' => $x['periodo_inicio'], 'periodo_fin' => $x['periodo_fin'],
            'recibos' => (int) $x['recibos'], 'vistos' => (int) $x['vistos'], 'acuses' => (int) $x['acuses'], 'neto' => (float) $x['neto'],
        ], $periodos),
        'fecha_pago' => $fecha,
        'recibos' => array_map('recibo_admin', $recibos),
    ]);
}

// ---------------------------------------------------------------------------
if ($m === 'POST' && $id === null) {
    $multipart = str_starts_with((string) ($_SERVER['CONTENT_TYPE'] ?? ''), 'multipart/form-data');

    // --- Guardar un recibo (XML + PDF) ---
    if ($multipart) {
        $xml = leer_subida('xml', XML_MAX_BYTES);
        $pdf = leer_subida('pdf', PDF_MAX_BYTES, false);
        if ($pdf !== null && !str_starts_with($pdf, '%PDF-')) {
            fallar('El archivo PDF no es válido.', 422, ['campo' => 'pdf']);
        }
        $lote = preg_match('/^[0-9a-f-]{36}$/', (string) ($_POST['lote'] ?? '')) ? (string) $_POST['lote'] : null;
        $rev = revisar_xml($org, $xml);
        if (!$rev['ok']) {
            fallar($rev['error'], 422);
        }
        if ($rev['duplicado']) {
            responder(['estado' => 'duplicado', 'uuid' => $rev['uuid']]);
        }
        $c = $rev['cfdi'];
        $archXml = guardar_archivo($org, 'recibos', $xml, 'xml');
        $archPdf = $pdf !== null ? guardar_archivo($org, 'recibos', $pdf, 'pdf') : null;
        $valores = [
            'empleado_id' => $rev['empleado']['id'], 'serie' => $c['serie'], 'folio' => $c['folio'],
            'emisor_rfc' => $c['emisor_rfc'], 'emisor_nombre' => $c['emisor_nombre'], 'receptor_rfc' => $c['receptor_rfc'],
            'tipo_nomina' => $c['tipo_nomina'], 'fecha_pago' => $c['fecha_pago'], 'periodo_inicio' => $c['periodo_inicio'],
            'periodo_fin' => $c['periodo_fin'], 'dias_pagados' => $c['dias_pagados'], 'total_percepciones' => $c['total_percepciones'],
            'total_deducciones' => $c['total_deducciones'], 'total_otros_pagos' => $c['total_otros_pagos'], 'neto' => $c['neto'],
            'detalle' => json_encode($c['detalle'], JSON_UNESCAPED_UNICODE), 'fecha_timbrado' => $c['fecha_timbrado'],
            'archivo_xml' => $archXml, 'archivo_pdf' => $archPdf, 'lote' => $lote, 'subido_por' => (int) $admin['id'],
        ];
        if ($rev['restaurar']) {
            // Se había quitado y lo vuelven a subir: se restaura con los archivos nuevos
            $set = implode(', ', array_map(fn($k) => "{$k} = ?", array_keys($valores)));
            q("UPDATE recibos_nomina SET {$set}, retirado_en = NULL, retirado_motivo = NULL, subido_en = UTC_TIMESTAMP() WHERE id = ?",
                array_merge(array_values($valores), [$rev['restaurar']]));
            $nuevoId = $rev['restaurar'];
            $estado = 'restaurado';
        } else {
            $cols = array_merge(['organizacion_id', 'uuid'], array_keys($valores));
            q('INSERT INTO recibos_nomina (' . implode(', ', $cols) . ') VALUES (' . implode(', ', array_fill(0, count($cols), '?')) . ')',
                array_merge([$org, $c['uuid']], array_values($valores)));
            $nuevoId = (int) db()->lastInsertId();
            $estado = 'creado';
        }
        responder(['estado' => $estado, 'recibo' => recibo_admin(recibo_de_org($nuevoId, $org))], 201);
    }

    $d = cuerpo_json();

    // --- Avisar a quienes recibieron recibo en esta subida ---
    if (($d['accion'] ?? '') === 'notificar') {
        $lote = (string) ($d['lote'] ?? '');
        $filas = filas(
            'SELECT empleado_id, fecha_pago, periodo_inicio, periodo_fin FROM recibos_nomina
              WHERE organizacion_id = ? AND lote = ? AND retirado_en IS NULL', [$org, $lote]);
        if (!$filas) {
            fallar('No hay recibos en esta subida.', 404);
        }
        $ids = array_values(array_unique(array_map(fn($f) => (int) $f['empleado_id'], $filas)));
        $activos = array_map('intval', array_column(filas(
            'SELECT id FROM empleados WHERE organizacion_id = ? AND activo = 1 AND id IN (' . implode(',', array_fill(0, count($ids), '?')) . ')',
            array_merge([$org], $ids)), 'id'));
        $fechas = array_unique(array_column($filas, 'fecha_pago'));
        $f = fn(string $ymd) => (new DateTimeImmutable($ymd))->format('d/m/Y');
        $periodo = count($fechas) === 1
            ? 'del ' . $f(min(array_column($filas, 'periodo_inicio'))) . ' al ' . $f(max(array_column($filas, 'periodo_fin'))) . ', pagado el ' . $f(reset($fechas))
            : 'de tu nómina';
        $titulo = 'Ya está tu recibo de nómina';
        $mensaje = "Tu recibo {$periodo} ya está disponible. Velo y descárgalo en Perfil → Recibos de nómina.";
        $push = ['enviados' => 0, 'entregados' => 0];
        $avisoId = null;
        if ($activos) {
            $avisoId = crear_aviso($org, ['titulo' => $titulo, 'mensaje' => $mensaje, 'categoria' => 'nomina', 'audiencia' => 'personas',
                'audiencia_detalle' => count($activos) . ' con recibo'], $activos, (int) $admin['id']);
            if (!empty($d['enviar_push'])) {
                $push = notificar_aviso($org, $avisoId, $activos, $titulo, $mensaje, null, './?recibos=1');
            }
        }
        auditar($org, 'admin', (int) $admin['id'], $admin['nombre'], 'recibo.subir', 'recibo', null, null, null,
            ['lote' => $lote, 'recibos' => count($filas), 'colaboradores' => count($ids), 'fechas_pago' => array_values($fechas)]);
        responder(['destinatarios' => count($activos), 'aviso_id' => $avisoId, 'push' => $push]);
    }

    // --- Revisar sin guardar ---
    if (!empty($d['simular'])) {
        $xmls = $d['xmls'] ?? [];
        if (!is_array($xmls) || count($xmls) > 200) {
            fallar('Manda de 1 a 200 XML por revisión.', 422);
        }
        $vistos = [];
        $res = [];
        foreach ($xmls as $x) {
            $r = revisar_xml($org, (string) ($x['xml'] ?? ''));
            unset($r['cfdi']);
            $r['nombre'] = mb_substr((string) ($x['nombre'] ?? ''), 0, 200);
            if ($r['ok'] && isset($vistos[$r['uuid']])) {
                $r = ['ok' => false, 'error' => "Repetido: es el mismo recibo que «{$vistos[$r['uuid']]}»."] + $r;
            }
            if (!empty($r['uuid'])) {
                $vistos[$r['uuid']] = $vistos[$r['uuid']] ?? $r['nombre'];
            }
            $res[] = $r;
        }
        responder(['resultados' => $res]);
    }
    fallar('Petición no válida.', 400);
}

// ---------------------------------------------------------------------------
if ($m === 'DELETE' && $id !== null) {
    $r = recibo_de_org($id, $org);
    $motivo = texto(cuerpo_json(), 'motivo', 255, true);
    q('UPDATE recibos_nomina SET retirado_en = UTC_TIMESTAMP(), retirado_motivo = ? WHERE id = ? AND retirado_en IS NULL', [$motivo, $id]);
    auditar($org, 'admin', (int) $admin['id'], $admin['nombre'], 'recibo.quitar', 'recibo', $id, $motivo,
        ['uuid' => $r['uuid'], 'colaborador' => $r['empleado_nombre'], 'fecha_pago' => $r['fecha_pago']], ['quitado' => true]);
    responder(['quitado' => true]);
}
fallar('Petición no válida.', 400);
