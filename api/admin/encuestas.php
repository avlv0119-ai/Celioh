<?php
/**
 * Encuestas (Hub).
 * GET                    → { encuestas: [...con avance] }
 * GET ?plantillas=1      → { plantillas }
 * GET ?id=N              → { encuesta, resultados, pendientes, nom035?, respuestas_exportar }
 * POST { titulo, descripcion, anonima, preguntas, audiencia, sede_id|unidad|departamento, cierra_el, enviar_push, plantilla }
 * POST { accion: "cerrar" | "reabrir" | "recordar", id }
 */
require __DIR__ . '/../lib/bootstrap.php';
require __DIR__ . '/../lib/avisos.php';
require __DIR__ . '/../lib/encuestas.php';

$m = metodo('GET', 'POST');
$admin = requerir_admin();
$org = (int) $admin['organizacion_id'];
$aid = (int) $admin['id'];
const ANONIMA_MINIMO = 3; // en las anónimas no se muestran resultados con menos respuestas

function encuesta_de(int $id, int $org): array
{
    $e = fila('SELECT * FROM encuestas WHERE id = ? AND organizacion_id = ?', [$id, $org]);
    if (!$e) {
        fallar('Encuesta no encontrada.', 404);
    }
    return $e;
}

function encuesta_lista(array $e): array
{
    $c = fila('SELECT COUNT(*) total, SUM(respondida_en IS NOT NULL) resp FROM encuesta_destinatarios WHERE encuesta_id = ?', [$e['id']]);
    return [
        'id' => (int) $e['id'],
        'titulo' => $e['titulo'],
        'descripcion' => $e['descripcion'],
        'plantilla' => $e['plantilla'],
        'anonima' => (bool) $e['anonima'],
        'audiencia' => $e['audiencia'],
        'audiencia_detalle' => $e['audiencia_detalle'],
        'estado' => $e['estado'],
        'cierra_el' => $e['cierra_el'],
        'preguntas' => count(json_decode($e['preguntas'], true) ?: []),
        'destinatarios' => (int) $c['total'],
        'respondidas' => (int) $c['resp'],
        'creado_ms' => ms_desde_utc($e['creado_en']),
    ];
}

if ($m === 'POST') {
    $d = cuerpo_json();
    $accion = (string) ($d['accion'] ?? '');
    if (in_array($accion, ['cerrar', 'reabrir'], true)) {
        $e = encuesta_de((int) ($d['id'] ?? 0), $org);
        q('UPDATE encuestas SET estado = ?, cierra_el = IF(? = 1, NULL, cierra_el) WHERE id = ?',
            [$accion === 'cerrar' ? 'cerrada' : 'activa', $accion === 'reabrir' ? 1 : 0, $e['id']]);
        auditar($org, 'admin', $aid, $admin['nombre'], 'encuesta.' . $accion, 'encuesta', (int) $e['id'], null, null, null);
        responder(['encuesta' => encuesta_lista(encuesta_de((int) $e['id'], $org))]);
    }
    if ($accion === 'recordar') {
        $e = encuesta_de((int) ($d['id'] ?? 0), $org);
        if ($e['estado'] !== 'activa') {
            fallar('La encuesta está cerrada.', 409);
        }
        $ids = array_map('intval', array_column(filas(
            'SELECT d.empleado_id FROM encuesta_destinatarios d JOIN empleados x ON x.id = d.empleado_id
              WHERE d.encuesta_id = ? AND d.respondida_en IS NULL AND x.activo = 1', [$e['id']]), 'empleado_id'));
        $r = $ids && wp_configurado()
            ? wp_enviar_a_empleados($org, $ids, ['titulo' => 'Recordatorio: ' . $e['titulo'], 'cuerpo' => 'Te falta contestar esta encuesta. Toma solo unos minutos.',
                'url' => './?encuesta=' . $e['id'], 'etiqueta' => 'encuesta-' . $e['id']], 'encuesta')
            : ['enviados' => 0, 'entregados' => 0];
        responder(['pendientes' => count($ids), 'entregados' => $r['entregados']]);
    }

    // Nueva encuesta
    $titulo = (string) texto($d, 'titulo', 120, true);
    $descripcion = texto($d, 'descripcion', 2000);
    $preguntas = validar_preguntas($d['preguntas'] ?? null);
    $plantilla = isset(plantillas_encuesta()[$d['plantilla'] ?? '']) ? $d['plantilla'] : null;
    $anonima = $plantilla === 'nom035_guia1' ? 0 : (!empty($d['anonima']) ? 1 : 0); // la Guía I identifica a quién valorar
    $audiencia = (string) ($d['audiencia'] ?? 'todos');
    if (!in_array($audiencia, ['todos', 'sede', 'departamento', 'unidad'], true)) {
        fallar('Elige a quién va dirigida.', 422, ['campo' => 'audiencia']);
    }
    $valor = null;
    $detalle = 'Todo el equipo';
    if ($audiencia === 'sede') {
        $s = fila('SELECT id, nombre FROM sedes WHERE id = ? AND organizacion_id = ?', [(int) ($d['sede_id'] ?? 0), $org]);
        if (!$s) {
            fallar('Elige la sede.', 422, ['campo' => 'sede_id']);
        }
        [$valor, $detalle] = [(int) $s['id'], 'Sede: ' . $s['nombre']];
    } elseif ($audiencia !== 'todos') {
        $valor = trim((string) ($d[$audiencia] ?? ''));
        if ($valor === '') {
            fallar('Elige ' . ($audiencia === 'unidad' ? 'la unidad' : 'el departamento') . '.', 422, ['campo' => $audiencia]);
        }
        $detalle = ($audiencia === 'unidad' ? 'Unidad: ' : 'Departamento: ') . $valor;
    }
    $ids = empleados_de_audiencia($org, $audiencia, $valor);
    if (!$ids) {
        fallar('No hay colaboradores activos en ese grupo.', 422, ['campo' => 'audiencia']);
    }
    $cierra = fecha_ymd($d['cierra_el'] ?? null);

    db()->beginTransaction();
    q('INSERT INTO encuestas (organizacion_id, titulo, descripcion, plantilla, anonima, preguntas, audiencia, audiencia_detalle, cierra_el, creado_por)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [$org, $titulo, $descripcion, $plantilla, $anonima, json_encode($preguntas, JSON_UNESCAPED_UNICODE), $audiencia, $detalle, $cierra, $aid]);
    $id = (int) db()->lastInsertId();
    foreach (array_chunk($ids, 500) as $lote) {
        $params = [];
        foreach ($lote as $e) {
            array_push($params, $id, $e);
        }
        q('INSERT IGNORE INTO encuesta_destinatarios (encuesta_id, empleado_id) VALUES ' . implode(',', array_fill(0, count($lote), '(?, ?)')), $params);
    }
    $mensaje = ($descripcion ? $descripcion . "\n\n" : '') . 'Toca «Contestar» para responderla' . ($anonima ? ' (es anónima).' : '.');
    $avisoId = crear_aviso($org, ['titulo' => '📋 ' . $titulo, 'mensaje' => $mensaje, 'categoria' => 'encuesta', 'audiencia' => $audiencia,
        'audiencia_detalle' => $detalle], $ids, $aid);
    q('UPDATE encuestas SET aviso_id = ? WHERE id = ?', [$avisoId, $id]);
    auditar($org, 'admin', $aid, $admin['nombre'], 'encuesta.crear', 'encuesta', $id, null, null,
        ['titulo' => $titulo, 'destinatarios' => count($ids), 'anonima' => (bool) $anonima]);
    db()->commit();
    if (!empty($d['enviar_push']) && wp_configurado()) {
        try {
            notificar_aviso($org, $avisoId, $ids, '📋 ' . $titulo, 'Tienes una encuesta nueva. Toma solo unos minutos.', null, './?encuesta=' . $id);
        } catch (Throwable $e) {
            error_log('[celioh encuesta push] ' . $e->getMessage());
        }
    }
    responder(['encuesta' => encuesta_lista(encuesta_de($id, $org))], 201);
}

if (isset($_GET['plantillas'])) {
    responder(['plantillas' => plantillas_encuesta()]);
}

if (isset($_GET['id'])) {
    $e = encuesta_de((int) $_GET['id'], $org);
    $preguntas = json_decode($e['preguntas'], true) ?: [];
    $filas = filas('SELECT r.empleado_id, r.respuestas, r.fecha, x.nombre, x.numero_empleado, x.departamento, x.unidad
                      FROM encuesta_respuestas r LEFT JOIN empleados x ON x.id = r.empleado_id
                     WHERE r.encuesta_id = ? ORDER BY ' . ((int) $e['anonima'] ? 'RAND()' : 'x.nombre'), [$e['id']]);
    $resps = array_map(fn($f) => json_decode($f['respuestas'], true) ?: [], $filas);
    $oculto = (int) $e['anonima'] && count($resps) < ANONIMA_MINIMO;
    $out = [
        'encuesta' => encuesta_lista($e) + ['preguntas_detalle' => $preguntas],
        'resultados' => $oculto ? [] : resultados_encuesta($preguntas, $resps),
        'oculto_por_anonimato' => $oculto,
        'minimo_anonimato' => ANONIMA_MINIMO,
    ];
    if (!(int) $e['anonima']) {
        $out['pendientes'] = array_map(fn($p) => ['nombre' => $p['nombre'], 'numero' => $p['numero_empleado']], filas(
            'SELECT x.nombre, x.numero_empleado FROM encuesta_destinatarios d JOIN empleados x ON x.id = d.empleado_id
              WHERE d.encuesta_id = ? AND d.respondida_en IS NULL ORDER BY x.nombre', [$e['id']]));
        $out['individuales'] = array_map(fn($f, $r) => ['nombre' => $f['nombre'], 'numero' => $f['numero_empleado'],
            'departamento' => $f['departamento'], 'unidad' => $f['unidad'], 'fecha' => $f['fecha'], 'respuestas' => $r], $filas, $resps);
    } elseif (!$oculto) {
        $out['individuales'] = array_map(fn($r) => ['respuestas' => $r], $resps); // sin nombre ni fecha
    }
    if ($e['plantilla'] === 'nom035_guia1') {
        $valorar = [];
        foreach ($filas as $i => $f) {
            if (nom035_requiere_valoracion($resps[$i])) {
                $valorar[] = ['nombre' => $f['nombre'], 'numero' => $f['numero_empleado'], 'departamento' => $f['departamento'], 'fecha' => $f['fecha']];
            }
        }
        $out['nom035'] = ['requieren_valoracion' => $valorar];
    }
    responder($out);
}

// Cierre automático por fecha
q("UPDATE encuestas SET estado = 'cerrada' WHERE organizacion_id = ? AND estado = 'activa' AND cierra_el IS NOT NULL AND cierra_el < ?",
    [$org, (new DateTimeImmutable('now', new DateTimeZone(zona_valida($admin['org_zona']))))->format('Y-m-d')]);
responder(['encuestas' => array_map('encuesta_lista', filas('SELECT * FROM encuestas WHERE organizacion_id = ? ORDER BY id DESC LIMIT 200', [$org]))]);
