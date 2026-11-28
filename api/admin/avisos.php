<?php
/**
 * Avisos para los colaboradores.
 * GET                       → lista con conteos de lectura (?categoria=aviso|correccion)
 * GET    ?id=N              → detalle con cada destinatario (leído / confirmado)
 * POST   { titulo, mensaje, imagenes[] (rutas de admin/archivos.php), importancia,
 *          requiere_confirmacion, audiencia, sede_id | departamento | unidad | empleados[],
 *          enviar_push, vigencia_dias }
 * POST   ?id=N { accion: "recordar" } → push a quienes no lo han leído (o confirmado)
 * DELETE ?id=N { motivo }   → retira el aviso (deja de verse en los teléfonos)
 */
require __DIR__ . '/../lib/bootstrap.php';
require __DIR__ . '/../lib/avisos.php';
require __DIR__ . '/../lib/flujos.php';

$m = metodo('GET', 'POST', 'DELETE');
$admin = requerir_admin();
$org = (int) $admin['organizacion_id'];
$id = isset($_GET['id']) ? (int) $_GET['id'] : null;
@set_time_limit(120);

function aviso_de_org(int $id, int $org): array
{
    $a = fila('SELECT a.*, adm.nombre AS autor FROM avisos a LEFT JOIN administradores adm ON adm.id = a.creado_por
                WHERE a.id = ? AND a.organizacion_id = ?', [$id, $org]);
    if (!$a) {
        fallar('Aviso no encontrado.', 404);
    }
    return $a;
}

function aviso_admin(array $a): array
{
    return [
        'id' => (int) $a['id'],
        'titulo' => $a['titulo'],
        'mensaje' => $a['mensaje'],
        'imagenes' => imagenes_publicas($a['imagenes'] ?? null),
        'animacion' => $a['animacion'] ?? null,
        'importancia' => $a['importancia'],
        'requiere_confirmacion' => (bool) $a['requiere_confirmacion'],
        'categoria' => $a['categoria'],
        'audiencia' => $a['audiencia'],
        'audiencia_detalle' => $a['audiencia_detalle'],
        'autor' => $a['autor'] ?? null,
        'creado_ms' => ms_desde_utc($a['creado_en']),
        'expira_ms' => $a['expira_en'] ? ms_desde_utc($a['expira_en']) : null,
        'retirado_ms' => $a['retirado_en'] ? ms_desde_utc($a['retirado_en']) : null,
        'push' => ['enviados' => (int) $a['push_enviados'], 'entregados' => (int) $a['push_entregados']],
        'destinatarios' => isset($a['destinatarios']) ? (int) $a['destinatarios'] : null,
        'leidos' => isset($a['leidos']) ? (int) $a['leidos'] : null,
        'confirmados' => isset($a['confirmados']) ? (int) $a['confirmados'] : null,
    ];
}

// ---------------------------------------------------------------------------
if ($m === 'GET' && $id === null) {
    ejecutar_flujos_si_toca($org); // por si el cron no está configurado
    // «Automáticos» = correcciones de checadas, recibos de nómina y flujos
    $categorias = ($_GET['categoria'] ?? 'aviso') === 'correccion' ? ['correccion', 'nomina', 'flujo'] : ['aviso'];
    $lista = filas(
        'SELECT a.*, adm.nombre AS autor, COUNT(d.empleado_id) AS destinatarios,
                SUM(d.leido_en IS NOT NULL) AS leidos, SUM(d.confirmado_en IS NOT NULL) AS confirmados
           FROM avisos a
           LEFT JOIN administradores adm ON adm.id = a.creado_por
           LEFT JOIN avisos_destinatarios d ON d.aviso_id = a.id
          WHERE a.organizacion_id = ? AND a.categoria IN (' . implode(',', array_fill(0, count($categorias), '?')) . ')
          GROUP BY a.id
          ORDER BY a.id DESC
          LIMIT 100',
        array_merge([$org], $categorias)
    );
    responder(['avisos' => array_map('aviso_admin', $lista)]);
}

if ($m === 'GET') {
    $a = aviso_de_org($id, $org);
    $dest = filas(
        'SELECT e.id, e.nombre, e.numero_empleado, e.departamento, s.nombre AS sede, d.leido_en, d.confirmado_en,
                (SELECT COUNT(*) FROM suscripciones_push sp WHERE sp.empleado_id = e.id) AS notificaciones
           FROM avisos_destinatarios d
           JOIN empleados e ON e.id = d.empleado_id
           LEFT JOIN sedes s ON s.id = e.sede_id
          WHERE d.aviso_id = ?
          ORDER BY (d.leido_en IS NULL) DESC, e.nombre',
        [$id]
    );
    $a['destinatarios'] = count($dest);
    $a['leidos'] = count(array_filter($dest, fn($d) => $d['leido_en']));
    $a['confirmados'] = count(array_filter($dest, fn($d) => $d['confirmado_en']));
    responder([
        'aviso' => aviso_admin($a),
        'destinatarios' => array_map(fn($d) => [
            'id' => (int) $d['id'],
            'nombre' => $d['nombre'],
            'numero' => $d['numero_empleado'],
            'departamento' => $d['departamento'],
            'sede' => $d['sede'],
            'notificaciones' => (int) $d['notificaciones'] > 0,
            'leido_ms' => $d['leido_en'] ? ms_desde_utc($d['leido_en']) : null,
            'confirmado_ms' => $d['confirmado_en'] ? ms_desde_utc($d['confirmado_en']) : null,
        ], $dest),
    ]);
}

// ---------------------------------------------------------------------------
if ($m === 'POST' && $id === null) {
    $d = cuerpo_json();
    $titulo = (string) texto($d, 'titulo', AVISO_TITULO_MAX, true);
    $mensaje = (string) texto($d, 'mensaje', AVISO_MENSAJE_MAX, true);
    $importancia = ($d['importancia'] ?? 'normal') === 'importante' ? 'importante' : 'normal';
    $audiencia = (string) ($d['audiencia'] ?? '');
    if (!in_array($audiencia, ['todos', 'sede', 'departamento', 'unidad', 'personas'], true)) {
        fallar('Elige a quién va dirigido el aviso.', 422, ['campo' => 'audiencia']);
    }
    $detalle = null;
    $valor = null;
    if ($audiencia === 'sede') {
        $sede = fila('SELECT id, nombre FROM sedes WHERE id = ? AND organizacion_id = ? AND activo = 1', [(int) ($d['sede_id'] ?? 0), $org]);
        if (!$sede) fallar('Elige una sede.', 422, ['campo' => 'sede_id']);
        $valor = (int) $sede['id'];
        $detalle = $sede['nombre'];
    } elseif ($audiencia === 'departamento') {
        $valor = (string) texto($d, 'departamento', 80, true);
        $detalle = $valor;
    } elseif ($audiencia === 'unidad') {
        $valor = (string) texto($d, 'unidad', 120, true);
        $detalle = 'Unidad ' . $valor;
    } elseif ($audiencia === 'personas') {
        $valor = (array) ($d['empleados'] ?? []);
    }
    $ids = empleados_de_audiencia($org, $audiencia, $valor);
    if (!$ids) {
        fallar('Esa audiencia no tiene colaboradores activos.', 422, ['campo' => 'audiencia']);
    }
    if ($audiencia === 'personas') {
        $detalle = count($ids) === 1 ? (string) valor('SELECT nombre FROM empleados WHERE id = ?', [$ids[0]]) : count($ids) . ' personas';
    }
    $imagenes = imagenes_de_aviso($org, $d['imagenes'] ?? []);
    $vigencia = (int) ($d['vigencia_dias'] ?? 0);
    $expira = $vigencia > 0 ? ahora_utc('+' . min($vigencia, 365) . ' days') : null;

    $avisoId = crear_aviso($org, [
        'titulo' => $titulo,
        'mensaje' => $mensaje,
        'imagenes' => $imagenes,
        'animacion' => animacion_valida($d['animacion'] ?? null),
        'importancia' => $importancia,
        'requiere_confirmacion' => !empty($d['requiere_confirmacion']),
        'audiencia' => $audiencia,
        'audiencia_detalle' => $detalle,
        'expira_en' => $expira,
    ], $ids, (int) $admin['id']);
    auditar($org, 'admin', (int) $admin['id'], $admin['nombre'], 'aviso.enviar', 'aviso', $avisoId, null, null, [
        'titulo' => $titulo, 'audiencia' => $audiencia, 'detalle' => $detalle, 'destinatarios' => count($ids),
        'importancia' => $importancia, 'requiere_confirmacion' => !empty($d['requiere_confirmacion']), 'imagenes' => count($imagenes),
    ]);
    $push = ['enviados' => 0, 'entregados' => 0];
    if (!empty($d['enviar_push'])) {
        $push = notificar_aviso($org, $avisoId, $ids, ($importancia === 'importante' ? '⚠ ' : '') . $titulo, $mensaje,
            $imagenes ? url_imagen($imagenes[0]['archivo']) : null);
    }
    responder(['id' => $avisoId, 'destinatarios' => count($ids), 'push' => $push, 'push_configurado' => wp_configurado()], 201);
}

// ---------------------------------------------------------------------------
if ($id === null) {
    fallar('Falta ?id=', 400);
}
$a = aviso_de_org($id, $org);

if ($m === 'POST') {
    if ((cuerpo_json()['accion'] ?? '') !== 'recordar') {
        fallar('Acción no válida.', 400);
    }
    if ($a['retirado_en']) {
        fallar('El aviso está retirado.', 409);
    }
    if (!wp_configurado()) {
        fallar('Web Push no está configurado en el servidor. Los teléfonos Android lo reciben igual en su siguiente revisión.', 503);
    }
    $campo = (int) $a['requiere_confirmacion'] ? 'confirmado_en' : 'leido_en';
    $pendientes = array_map('intval', array_column(
        filas("SELECT empleado_id FROM avisos_destinatarios WHERE aviso_id = ? AND {$campo} IS NULL", [$id]),
        'empleado_id'
    ));
    if (!$pendientes) {
        fallar('Todos los destinatarios ya lo ' . ((int) $a['requiere_confirmacion'] ? 'confirmaron.' : 'leyeron.'), 409);
    }
    $push = notificar_aviso($org, $id, $pendientes, 'Recordatorio: ' . $a['titulo'], $a['mensaje']);
    auditar($org, 'admin', (int) $admin['id'], $admin['nombre'], 'aviso.recordar', 'aviso', $id, null, null, ['personas' => count($pendientes)]);
    responder(['personas' => count($pendientes), 'push' => $push]);
}

// DELETE = retirar
$d = cuerpo_json();
q('UPDATE avisos SET retirado_en = UTC_TIMESTAMP() WHERE id = ? AND organizacion_id = ? AND retirado_en IS NULL', [$id, $org]);
auditar($org, 'admin', (int) $admin['id'], $admin['nombre'], 'aviso.retirar', 'aviso', $id, texto($d, 'motivo', 500), ['titulo' => $a['titulo']], ['retirado' => true]);
responder(['retirado' => true]);
