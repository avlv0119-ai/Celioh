<?php
/**
 * Flujos automáticos de avisos.
 * GET              → { flujos: [...] }   (con pasos, envíos y próximo envío)
 * POST             { nombre, tipo, audiencia, sede_id|unidad|departamento, frecuencia, dia, hora,
 *                    enviar_push, incluir_recientes, pasos: [ { dias_despues, titulo, mensaje,
 *                    imagenes[], animacion, importancia, requiere_confirmacion } ] } → alta
 * PUT    ?id=N     { …mismos campos, activo }  → edición (los pasos se reemplazan)
 * POST   ?id=N     { accion: "ejecutar" } → revisa ahora qué toca enviar
 * DELETE ?id=N     → lo borra (los avisos ya enviados se conservan)
 *
 * En títulos y mensajes: {nombre} = nombre de la persona (bienvenida), {empresa}.
 */
require __DIR__ . '/../lib/bootstrap.php';
require __DIR__ . '/../lib/flujos.php';

$m = metodo('GET', 'POST', 'PUT', 'DELETE');
$admin = requerir_admin();
$org = (int) $admin['organizacion_id'];
$id = isset($_GET['id']) ? (int) $_GET['id'] : null;
@set_time_limit(120);

function flujo_de_org(int $id, int $org): array
{
    $f = fila('SELECT * FROM flujos WHERE id = ? AND organizacion_id = ?', [$id, $org]);
    if (!$f) {
        fallar('Flujo no encontrado.', 404);
    }
    return $f;
}

function flujo_vista(array $f): array
{
    $tz = new DateTimeZone(zona_valida((string) valor('SELECT zona_horaria FROM organizaciones WHERE id = ?', [$f['organizacion_id']])));
    $pasos = filas(
        'SELECT p.*, (SELECT COUNT(*) FROM flujo_envios x WHERE x.flujo_paso_id = p.id) AS envios
           FROM flujo_pasos p WHERE p.flujo_id = ? ORDER BY p.orden, p.id', [$f['id']]);
    $proximo = $f['tipo'] === 'recurrente' && (int) $f['activo']
        ? proxima_ocurrencia($f, new DateTimeImmutable('now', new DateTimeZone('UTC')), $tz) : null;
    $ultimo = valor('SELECT MAX(x.enviado_en) FROM flujo_envios x JOIN flujo_pasos p ON p.id = x.flujo_paso_id WHERE p.flujo_id = ?', [$f['id']]);
    return [
        'id' => (int) $f['id'],
        'nombre' => $f['nombre'],
        'tipo' => $f['tipo'],
        'activo' => (bool) (int) $f['activo'],
        'audiencia' => $f['audiencia'],
        'audiencia_valor' => $f['audiencia_valor'],
        'audiencia_detalle' => $f['audiencia_detalle'],
        'frecuencia' => $f['frecuencia'],
        'dia' => $f['dia'] !== null ? (int) $f['dia'] : null,
        'hora' => $f['hora'],
        'enviar_push' => (bool) (int) $f['enviar_push'],
        'activo_desde_ms' => ms_desde_utc($f['activo_desde']),
        'proximo_ms' => $proximo ? (int) $proximo->format('U') * 1000 : null,
        'ultimo_envio_ms' => $ultimo ? ms_desde_utc($ultimo) : null,
        'personas' => $f['tipo'] === 'ingreso'
            ? (int) valor("SELECT COUNT(DISTINCT x.clave) FROM flujo_envios x JOIN flujo_pasos p ON p.id = x.flujo_paso_id WHERE p.flujo_id = ?", [$f['id']])
            : null,
        'pasos' => array_map(fn($p) => [
            'id' => (int) $p['id'],
            'dias_despues' => (int) $p['dias_despues'],
            'titulo' => $p['titulo'],
            'mensaje' => $p['mensaje'],
            'imagenes' => array_map(fn($i, $j) => $i + ['archivo' => $j['archivo']], imagenes_publicas($p['imagenes']), $p['imagenes'] ? (json_decode($p['imagenes'], true) ?: []) : []),
            'animacion' => $p['animacion'],
            'importancia' => $p['importancia'],
            'requiere_confirmacion' => (bool) (int) $p['requiere_confirmacion'],
            'envios' => (int) $p['envios'],
        ], $pasos),
    ];
}

/** Valida el cuerpo y devuelve [campos del flujo, pasos]. */
function leer_flujo(array $d, int $org, ?array $antes): array
{
    $tipo = $antes['tipo'] ?? (($d['tipo'] ?? '') === 'recurrente' ? 'recurrente' : (($d['tipo'] ?? '') === 'ingreso' ? 'ingreso' : null));
    if (!$tipo) {
        fallar('Elige el tipo de flujo.', 422, ['campo' => 'tipo']);
    }
    $c = ['nombre' => (string) texto($d, 'nombre', 120, true), 'tipo' => $tipo];
    $aud = (string) ($d['audiencia'] ?? 'todos');
    if (!in_array($aud, ['todos', 'sede', 'unidad', 'departamento'], true)) {
        fallar('Elige a quién va dirigido.', 422, ['campo' => 'audiencia']);
    }
    $c['audiencia'] = $aud;
    $c['audiencia_valor'] = null;
    $c['audiencia_detalle'] = null;
    if ($aud === 'sede') {
        $s = fila('SELECT id, nombre FROM sedes WHERE id = ? AND organizacion_id = ? AND activo = 1', [(int) ($d['sede_id'] ?? 0), $org]);
        if (!$s) fallar('Elige una sede.', 422, ['campo' => 'sede_id']);
        $c['audiencia_valor'] = (string) $s['id'];
        $c['audiencia_detalle'] = $s['nombre'];
    } elseif ($aud === 'unidad') {
        $c['audiencia_valor'] = (string) texto($d, 'unidad', 120, true);
        $c['audiencia_detalle'] = 'Unidad ' . $c['audiencia_valor'];
    } elseif ($aud === 'departamento') {
        $c['audiencia_valor'] = (string) texto($d, 'departamento', 80, true);
        $c['audiencia_detalle'] = $c['audiencia_valor'];
    }
    $hora = hora_hhmm((string) ($d['hora'] ?? '09:00'));
    if (!$hora) fallar('Hora inválida.', 422, ['campo' => 'hora']);
    $c['hora'] = $hora;
    $c['frecuencia'] = null;
    $c['dia'] = null;
    if ($tipo === 'recurrente') {
        $fr = (string) ($d['frecuencia'] ?? '');
        if (!in_array($fr, ['diaria', 'semanal', 'mensual'], true)) fallar('Elige cada cuánto se envía.', 422, ['campo' => 'frecuencia']);
        $c['frecuencia'] = $fr;
        if ($fr === 'semanal') {
            $dia = (int) ($d['dia'] ?? 0);
            if ($dia < 1 || $dia > 7) fallar('Elige el día de la semana.', 422, ['campo' => 'dia']);
            $c['dia'] = $dia;
        } elseif ($fr === 'mensual') {
            $dia = (int) ($d['dia'] ?? 0);
            if ($dia < 1 || $dia > 28) fallar('Elige un día del mes entre 1 y 28.', 422, ['campo' => 'dia']);
            $c['dia'] = $dia;
        }
    }
    $c['enviar_push'] = !empty($d['enviar_push']) ? 1 : 0;

    $pasosIn = array_values((array) ($d['pasos'] ?? []));
    if (!$pasosIn) fallar('Agrega al menos un aviso al flujo.', 422, ['campo' => 'pasos']);
    if ($tipo === 'recurrente' && count($pasosIn) > 1) $pasosIn = [$pasosIn[0]];
    if (count($pasosIn) > FLUJO_PASOS_MAX) fallar('Máximo ' . FLUJO_PASOS_MAX . ' avisos por flujo.', 422, ['campo' => 'pasos']);
    $pasos = [];
    foreach ($pasosIn as $i => $p) {
        $n = $i + 1;
        if (!is_array($p)) fallar("Aviso {$n} inválido.", 422);
        $titulo = trim((string) ($p['titulo'] ?? ''));
        $mensaje = trim((string) ($p['mensaje'] ?? ''));
        if ($titulo === '' || $mensaje === '') fallar("Escribe el título y el mensaje del aviso {$n}.", 422, ['campo' => 'pasos']);
        if (mb_strlen($titulo) > AVISO_TITULO_MAX || mb_strlen($mensaje) > AVISO_MENSAJE_MAX) fallar("El aviso {$n} es demasiado largo.", 422, ['campo' => 'pasos']);
        $dias = (int) ($p['dias_despues'] ?? 0);
        if ($dias < 0 || $dias > 365) fallar("El aviso {$n} debe ser entre el día 0 y el 365.", 422, ['campo' => 'pasos']);
        $img = imagenes_de_aviso($org, $p['imagenes'] ?? []);
        $pasos[] = [
            'orden' => $i, 'dias_despues' => $tipo === 'ingreso' ? $dias : 0, 'titulo' => $titulo, 'mensaje' => $mensaje,
            'imagenes' => $img ? json_encode($img, JSON_UNESCAPED_SLASHES) : null,
            'animacion' => animacion_valida($p['animacion'] ?? null),
            'importancia' => ($p['importancia'] ?? '') === 'importante' ? 'importante' : 'normal',
            'requiere_confirmacion' => !empty($p['requiere_confirmacion']) ? 1 : 0,
        ];
    }
    if ($tipo === 'ingreso') {
        usort($pasos, fn($a, $b) => $a['dias_despues'] <=> $b['dias_despues']);
        foreach ($pasos as $i => &$p) { $p['orden'] = $i; }
        unset($p);
    }
    return [$c, $pasos];
}

/** Reemplaza los pasos conservando el historial de envíos de los que no cambiaron de día. */
function guardar_pasos(int $flujoId, array $pasos): void
{
    $previos = filas('SELECT id, dias_despues FROM flujo_pasos WHERE flujo_id = ? ORDER BY orden, id', [$flujoId]);
    $usados = [];
    foreach ($pasos as $p) {
        // Mismo día que un paso existente → se actualiza (no se vuelve a mandar a quien ya lo recibió)
        $match = null;
        foreach ($previos as $pr) {
            if (!isset($usados[$pr['id']]) && (int) $pr['dias_despues'] === $p['dias_despues']) { $match = (int) $pr['id']; break; }
        }
        $cols = array_keys($p);
        if ($match) {
            $usados[$match] = true;
            q('UPDATE flujo_pasos SET ' . implode(', ', array_map(fn($k) => "{$k} = ?", $cols)) . ' WHERE id = ?', array_merge(array_values($p), [$match]));
        } else {
            q('INSERT INTO flujo_pasos (flujo_id, ' . implode(', ', $cols) . ') VALUES (?, ' . implode(', ', array_fill(0, count($cols), '?')) . ')',
                array_merge([$flujoId], array_values($p)));
        }
    }
    foreach ($previos as $pr) {
        if (!isset($usados[$pr['id']])) q('DELETE FROM flujo_pasos WHERE id = ?', [$pr['id']]);
    }
}

// ---------------------------------------------------------------------------
if ($m === 'GET') {
    $lista = filas('SELECT * FROM flujos WHERE organizacion_id = ? ORDER BY activo DESC, id DESC', [$org]);
    responder(['flujos' => array_map('flujo_vista', $lista), 'push_configurado' => wp_configurado()]);
}

if ($m === 'POST' && $id === null) {
    $d = cuerpo_json();
    [$c, $pasos] = leer_flujo($d, $org, null);
    // «Incluir a quienes ingresaron en los últimos 7 días»: los pasos que les toquen se mandan ya
    $desde = !empty($d['incluir_recientes']) && $c['tipo'] === 'ingreso' ? ahora_utc('-7 days') : ahora_utc();
    $cols = array_merge(['organizacion_id', 'activo_desde', 'creado_por'], array_keys($c));
    q('INSERT INTO flujos (' . implode(', ', $cols) . ') VALUES (' . implode(', ', array_fill(0, count($cols), '?')) . ')',
        array_merge([$org, $desde, (int) $admin['id']], array_values($c)));
    $nuevo = (int) db()->lastInsertId();
    guardar_pasos($nuevo, $pasos);
    auditar($org, 'admin', (int) $admin['id'], $admin['nombre'], 'flujo.crear', 'flujo', $nuevo, null, null,
        ['nombre' => $c['nombre'], 'tipo' => $c['tipo'], 'audiencia' => $c['audiencia_detalle'] ?? 'Todos', 'avisos' => count($pasos)]);
    $enviados = ejecutar_flujos($org);
    responder(['flujo' => flujo_vista(flujo_de_org($nuevo, $org)), 'enviados' => $enviados], 201);
}

if ($id === null) {
    fallar('Falta ?id=', 400);
}
$f = flujo_de_org($id, $org);

if ($m === 'POST') {
    if ((cuerpo_json()['accion'] ?? '') !== 'ejecutar') fallar('Acción no válida.', 400);
    responder(['enviados' => ejecutar_flujos($org), 'flujo' => flujo_vista(flujo_de_org($id, $org))]);
}

if ($m === 'PUT') {
    $d = cuerpo_json();
    $set = [];
    $p = [];
    if (array_key_exists('activo', $d) && count($d) === 1) {
        // Pausar / reanudar. Al reanudar no se manda lo que tocó mientras estaba en pausa.
        $activo = $d['activo'] ? 1 : 0;
        q('UPDATE flujos SET activo = ?' . ($activo && !(int) $f['activo'] ? ', activo_desde = UTC_TIMESTAMP()' : '') . ' WHERE id = ?', [$activo, $id]);
        auditar($org, 'admin', (int) $admin['id'], $admin['nombre'], $activo ? 'flujo.reanudar' : 'flujo.pausar', 'flujo', $id, null,
            ['nombre' => $f['nombre']], ['activo' => $activo]);
        responder(['flujo' => flujo_vista(flujo_de_org($id, $org))]);
    }
    [$c, $pasos] = leer_flujo($d, $org, $f);
    q('UPDATE flujos SET ' . implode(', ', array_map(fn($k) => "{$k} = ?", array_keys($c))) . ' WHERE id = ?', array_merge(array_values($c), [$id]));
    guardar_pasos($id, $pasos);
    auditar($org, 'admin', (int) $admin['id'], $admin['nombre'], 'flujo.editar', 'flujo', $id, null,
        ['nombre' => $f['nombre']], ['nombre' => $c['nombre'], 'avisos' => count($pasos)]);
    responder(['flujo' => flujo_vista(flujo_de_org($id, $org)), 'enviados' => ejecutar_flujos($org)]);
}

// DELETE
q('DELETE FROM flujos WHERE id = ?', [$id]);
auditar($org, 'admin', (int) $admin['id'], $admin['nombre'], 'flujo.borrar', 'flujo', $id, null, ['nombre' => $f['nombre'], 'tipo' => $f['tipo']], null);
responder(['borrado' => true]);
