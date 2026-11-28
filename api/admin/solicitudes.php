<?php
/**
 * Solicitudes de los colaboradores (Hub).
 * GET  ?estado=pendiente|aprobada|rechazada|cancelada|todas&tipo=&q=&desde=&hasta=
 *      → { solicitudes, conteos }
 * GET  ?id=N&archivo=1 → { url } (enlace firmado al documento)
 * POST { accion: "resolver", id, estado: "aprobada"|"rechazada", respuesta, con_goce }
 * POST { accion: "registrar", empleado_id, tipo, fecha_inicio, fecha_fin, subtipo, hora, motivo, con_goce }
 *      → RH la captura ya aprobada (p. ej. una incapacidad que le entregaron en papel)
 */
require __DIR__ . '/../lib/bootstrap.php';
require __DIR__ . '/../lib/solicitudes.php';
require __DIR__ . '/../lib/checadas.php';
require __DIR__ . '/../lib/avisos.php';

$m = metodo('GET', 'POST');
$admin = requerir_admin();
$org = (int) $admin['organizacion_id'];
$aid = (int) $admin['id'];
$tzOrg = zona_valida($admin['org_zona']);

function solicitud_admin(int $id, int $org): array
{
    $r = fila(
        'SELECT s.*, e.nombre AS empleado_nombre, e.numero_empleado, e.departamento, e.unidad, a.nombre AS admin_nombre
           FROM solicitudes s JOIN empleados e ON e.id = s.empleado_id
           LEFT JOIN administradores a ON a.id = s.resuelto_por
          WHERE s.id = ? AND s.organizacion_id = ?',
        [$id, $org]
    );
    if (!$r) {
        fallar('Solicitud no encontrada.', 404);
    }
    return $r;
}

/** Al aprobar una checada olvidada se agrega la checada a su historial. */
function aplicar_checada(array $s, int $org, int $aid): int
{
    $emp = fila('SELECT e.*, o.zona_horaria AS org_zona FROM empleados e JOIN organizaciones o ON o.id = e.organizacion_id WHERE e.id = ?',
        [$s['empleado_id']]);
    $sede = sede_de($emp);
    $tz = zona_valida($sede['zona_horaria'] ?? null, zona_valida($emp['org_zona']));
    $local = DateTimeImmutable::createFromFormat('Y-m-d H:i', $s['fecha_inicio'] . ' ' . $s['hora'], new DateTimeZone($tz));
    if (!$local || $local->getTimestamp() > time() + 300) {
        fallar('La hora de esa checada todavía no llega.', 422);
    }
    return agregar_checada_admin($org, $emp, $sede, $s['subtipo'], $local, $tz,
        'Solicitud de checada olvidada: ' . ($s['motivo'] ?: 'sin motivo'), $aid);
}

if ($m === 'POST') {
    $d = cuerpo_json();
    $accion = (string) ($d['accion'] ?? '');

    if ($accion === 'resolver') {
        $s = solicitud_admin((int) ($d['id'] ?? 0), $org);
        $estado = (string) ($d['estado'] ?? '');
        if (!in_array($estado, ['aprobada', 'rechazada'], true)) {
            fallar('Elige aprobar o rechazar.', 422);
        }
        if ($s['estado'] !== 'pendiente') {
            fallar('Esta solicitud ya fue ' . ($s['estado'] === 'cancelada' ? 'cancelada por el colaborador' : $s['estado']) . '.', 409);
        }
        $respuesta = texto($d, 'respuesta', 500);
        if ($estado === 'rechazada' && (!$respuesta || mb_strlen($respuesta) < 4)) {
            fallar('Escribe el motivo del rechazo; el colaborador lo verá.', 422, ['campo' => 'respuesta']);
        }
        $conGoce = $s['tipo'] === 'permiso' ? (!empty($d['con_goce']) ? 1 : 0) : null;
        db()->beginTransaction();
        $checadaId = null;
        if ($estado === 'aprobada' && $s['tipo'] === 'checada') {
            $checadaId = aplicar_checada($s, $org, $aid);
        }
        if ($estado === 'aprobada' && $s['tipo'] === 'vacaciones') {
            // Revisa de nuevo el saldo por si cambió desde que la pidió
            $e = empleado_para_solicitud($org, (int) $s['empleado_id']);
            $hoy = (new DateTimeImmutable('now', new DateTimeZone($tzOrg)))->format('Y-m-d');
            $saldo = saldo_vacaciones($e, $hoy, vacaciones_desde($org, $tzOrg));
            if ((float) $s['dias'] > $saldo['saldo'] && empty($d['forzar'])) {
                db()->rollBack();
                fallar('Su saldo es de ' . fmt_dias($saldo['saldo']) . ' y pide ' . fmt_dias((float) $s['dias'])
                    . '. Ajusta su saldo en Vacaciones o apruébala de todos modos.', 409, ['codigo' => 'saldo_insuficiente']);
            }
        }
        q('UPDATE solicitudes SET estado = ?, respuesta = ?, con_goce = ?, resuelto_por = ?, resuelto_en = UTC_TIMESTAMP(), checada_id = ? WHERE id = ?',
            [$estado, $respuesta, $conGoce, $aid, $checadaId, $s['id']]);
        auditar($org, 'admin', $aid, $admin['nombre'], 'solicitud.' . ($estado === 'aprobada' ? 'aprobar' : 'rechazar'), 'solicitud',
            (int) $s['id'], $respuesta, ['estado' => 'pendiente'], ['estado' => $estado, 'con_goce' => $conGoce, 'checada_id' => $checadaId]);
        db()->commit();

        $tipoTxt = TIPOS_SOLICITUD[$s['tipo']];
        $fechas = fechas_solicitud_txt($s);
        $titulo = $estado === 'aprobada' ? "✓ Aprobada: {$tipoTxt} ({$fechas})" : "Rechazada: {$tipoTxt} ({$fechas})";
        $msg = $estado === 'aprobada'
            ? match ($s['tipo']) {
                'vacaciones' => '¡Disfruta tus vacaciones! Se descontaron ' . fmt_dias((float) $s['dias']) . ' de tu saldo.',
                'checada' => 'Agregamos tu checada a tu historial.',
                'permiso' => 'Tu permiso quedó ' . ($conGoce ? 'con goce de sueldo.' : 'sin goce de sueldo.'),
                default => 'RH ya la registró.',
            }
            : 'Motivo: ' . $respuesta;
        if ($estado === 'aprobada' && $respuesta) {
            $msg .= "\n\nRH: {$respuesta}";
        }
        aviso_automatico($org, (int) $s['empleado_id'], mb_substr($titulo, 0, AVISO_TITULO_MAX), $msg, $aid, 'solicitud', './?solicitudes=1');
        responder(['solicitud' => solicitud_publica(solicitud_admin((int) $s['id'], $org), true)]);
    }

    if ($accion === 'registrar') {
        $e = empleado_para_solicitud($org, (int) ($d['empleado_id'] ?? 0));
        if (!$e) {
            fallar('Colaborador no encontrado.', 404);
        }
        $hoy = (new DateTimeImmutable('now', new DateTimeZone($tzOrg)))->format('Y-m-d');
        // RH puede registrar con más libertad: no se revisa el saldo ni la anticipación
        $d['motivo'] = $d['motivo'] ?? 'Registrada por RH';
        $v = validar_solicitud($org, $e, $d, $hoy, true);
        db()->beginTransaction();
        q(
            "INSERT INTO solicitudes (organizacion_id, empleado_id, tipo, fecha_inicio, fecha_fin, dias, subtipo, hora, motivo, con_goce,
                estado, respuesta, resuelto_por, resuelto_en)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'aprobada', 'Registrada por RH', ?, UTC_TIMESTAMP())",
            [$org, $e['id'], $v['tipo'], $v['fecha_inicio'], $v['fecha_fin'], $v['dias'], $v['subtipo'], $v['hora'], $v['motivo'],
             $v['tipo'] === 'permiso' ? (!empty($d['con_goce']) ? 1 : 0) : null, $aid]
        );
        $id = (int) db()->lastInsertId();
        if ($v['tipo'] === 'checada') {
            $cid = aplicar_checada(fila('SELECT * FROM solicitudes WHERE id = ?', [$id]), $org, $aid);
            q('UPDATE solicitudes SET checada_id = ? WHERE id = ?', [$cid, $id]);
        }
        auditar($org, 'admin', $aid, $admin['nombre'], 'solicitud.registrar', 'solicitud', $id, $v['motivo'], null,
            ['empleado_id' => (int) $e['id'], 'tipo' => $v['tipo'], 'fecha_inicio' => $v['fecha_inicio'], 'fecha_fin' => $v['fecha_fin']]);
        db()->commit();
        responder(['solicitud' => solicitud_publica(solicitud_admin($id, $org), true)], 201);
    }
    fallar('Acción no válida.', 400);
}

if (isset($_GET['id'], $_GET['archivo'])) {
    $s = solicitud_admin((int) $_GET['id'], $org);
    if (!$s['archivo']) {
        fallar('Esta solicitud no tiene documento.', 404);
    }
    responder(['url' => enlace_firmado((int) $s['id'], 'sol', 'a' . $aid)]);
}

$where = ['s.organizacion_id = ?'];
$p = [$org];
$estado = (string) ($_GET['estado'] ?? 'pendiente');
if (in_array($estado, ['pendiente', 'aprobada', 'rechazada', 'cancelada'], true)) {
    $where[] = 's.estado = ?';
    $p[] = $estado;
}
if (isset(TIPOS_SOLICITUD[$_GET['tipo'] ?? ''])) {
    $where[] = 's.tipo = ?';
    $p[] = $_GET['tipo'];
}
if ($q = trim((string) ($_GET['q'] ?? ''))) {
    $where[] = '(e.nombre LIKE ? OR e.numero_empleado = ?)';
    array_push($p, '%' . $q . '%', $q);
}
if (!empty($_GET['empleado_id'])) {
    $where[] = 's.empleado_id = ?';
    $p[] = (int) $_GET['empleado_id'];
}
$desde = fecha_ymd($_GET['desde'] ?? null);
$hasta = fecha_ymd($_GET['hasta'] ?? null);
if ($desde && $hasta) {
    $where[] = 's.fecha_inicio <= ? AND s.fecha_fin >= ?';
    array_push($p, $hasta, $desde);
}
$lista = filas(
    'SELECT s.*, e.nombre AS empleado_nombre, e.numero_empleado, e.departamento, e.unidad, a.nombre AS admin_nombre
       FROM solicitudes s JOIN empleados e ON e.id = s.empleado_id
       LEFT JOIN administradores a ON a.id = s.resuelto_por
      WHERE ' . implode(' AND ', $where) . '
      ORDER BY ' . ($estado === 'pendiente' ? 's.creado_en ASC' : 's.creado_en DESC') . ' LIMIT 500',
    $p
);
$conteos = ['pendiente' => 0, 'aprobada' => 0, 'rechazada' => 0, 'cancelada' => 0];
foreach (filas('SELECT estado, COUNT(*) n FROM solicitudes WHERE organizacion_id = ? GROUP BY estado', [$org]) as $c) {
    $conteos[$c['estado']] = (int) $c['n'];
}
responder(['solicitudes' => array_map(fn($r) => solicitud_publica($r, true), $lista), 'conteos' => $conteos]);
