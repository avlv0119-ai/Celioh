<?php
/**
 * Encuestas del colaborador.
 * GET              → { pendientes: [{id, titulo, descripcion, anonima, preguntas}], respondidas: [...] }
 * POST { id, respuestas: {id_pregunta: valor} } → guarda (una sola vez)
 * En las anónimas la respuesta se guarda sin nombre y solo con el día.
 */
require __DIR__ . '/../lib/bootstrap.php';
require __DIR__ . '/../lib/encuestas.php';

$m = metodo('GET', 'POST');
$emp = requerir_empleado();
$eid = (int) $emp['id'];
$org = (int) $emp['organizacion_id'];
$tz = zona_valida($emp['org_zona']);
$hoy = (new DateTimeImmutable('now', new DateTimeZone($tz)))->format('Y-m-d');

function encuesta_abierta(array $e, string $hoy): bool
{
    return $e['estado'] === 'activa' && (!$e['cierra_el'] || $e['cierra_el'] >= $hoy);
}

if ($m === 'POST') {
    $d = cuerpo_json();
    $e = fila('SELECT e.*, d.respondida_en FROM encuestas e JOIN encuesta_destinatarios d ON d.encuesta_id = e.id AND d.empleado_id = ?
                WHERE e.id = ? AND e.organizacion_id = ?', [$eid, (int) ($d['id'] ?? 0), $org]);
    if (!$e) {
        fallar('Encuesta no encontrada.', 404);
    }
    if ($e['respondida_en']) {
        fallar('Ya contestaste esta encuesta. ¡Gracias!', 409, ['codigo' => 'ya_respondida']);
    }
    if (!encuesta_abierta($e, $hoy)) {
        fallar('Esta encuesta ya cerró.', 409, ['codigo' => 'cerrada']);
    }
    $resp = validar_respuestas(json_decode($e['preguntas'], true) ?: [], $d['respuestas'] ?? null);
    db()->beginTransaction();
    // Se marca primero: si dos peticiones llegan juntas, solo una guarda
    $marcada = q('UPDATE encuesta_destinatarios SET respondida_en = UTC_TIMESTAMP() WHERE encuesta_id = ? AND empleado_id = ? AND respondida_en IS NULL',
        [$e['id'], $eid])->rowCount();
    if ($marcada !== 1) {
        db()->rollBack();
        fallar('Ya contestaste esta encuesta. ¡Gracias!', 409, ['codigo' => 'ya_respondida']);
    }
    q('INSERT INTO encuesta_respuestas (encuesta_id, empleado_id, respuestas, fecha) VALUES (?, ?, ?, ?)',
        [$e['id'], (int) $e['anonima'] ? null : $eid, json_encode($resp, JSON_UNESCAPED_UNICODE), $hoy]);
    db()->commit();
    responder(['ok' => true, 'anonima' => (bool) $e['anonima']]);
}

$todas = filas(
    'SELECT e.*, d.respondida_en FROM encuestas e JOIN encuesta_destinatarios d ON d.encuesta_id = e.id
      WHERE d.empleado_id = ? AND e.organizacion_id = ? ORDER BY e.id DESC LIMIT 50',
    [$eid, $org]
);
$pendientes = [];
$respondidas = [];
foreach ($todas as $e) {
    $base = ['id' => (int) $e['id'], 'titulo' => $e['titulo'], 'descripcion' => $e['descripcion'], 'anonima' => (bool) $e['anonima'],
        'cierra_el' => $e['cierra_el'], 'plantilla' => $e['plantilla'], 'aviso_id' => $e['aviso_id'] ? (int) $e['aviso_id'] : null];
    if ($e['respondida_en']) {
        $respondidas[] = $base + ['respondida_ms' => ms_desde_utc($e['respondida_en'])];
    } elseif (encuesta_abierta($e, $hoy)) {
        $pendientes[] = $base + ['preguntas' => json_decode($e['preguntas'], true) ?: []];
    }
}
responder(['pendientes' => $pendientes, 'respondidas' => $respondidas]);
