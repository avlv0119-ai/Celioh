<?php
/**
 * Solicitudes del colaborador.
 * GET                                      → { solicitudes, vacaciones (saldo), festivos (próximos) }
 * GET  ?calcular=1&tipo=&fecha_inicio=&fecha_fin= → { dias, festivos } (vista previa al elegir fechas)
 * GET  ?id=N&archivo=1                     → { url }  (enlace firmado a su documento)
 * POST multipart o JSON { tipo, fecha_inicio, fecha_fin, subtipo, hora, motivo } + archivo opcional
 * POST { accion: "cancelar", id }          → cancela una solicitud pendiente
 */
require __DIR__ . '/../lib/bootstrap.php';
require __DIR__ . '/../lib/solicitudes.php';

$m = metodo('GET', 'POST');
$emp = requerir_empleado();
$org = (int) $emp['organizacion_id'];
$eid = (int) $emp['id'];
$e = empleado_para_solicitud($org, $eid);
$sede = sede_de($emp);
$tz = zona_valida($sede['zona_horaria'] ?? null, zona_valida($emp['org_zona']));
$hoy = (new DateTimeImmutable('now', new DateTimeZone($tz)))->format('Y-m-d');
$conf = config_org($org);

if ($m === 'POST') {
    $multipart = str_starts_with((string) ($_SERVER['CONTENT_TYPE'] ?? ''), 'multipart/form-data');
    $d = $multipart ? $_POST : cuerpo_json();

    if (($d['accion'] ?? '') === 'cancelar') {
        $s = fila('SELECT * FROM solicitudes WHERE id = ? AND empleado_id = ?', [(int) ($d['id'] ?? 0), $eid]);
        if (!$s) {
            fallar('Solicitud no encontrada.', 404);
        }
        if ($s['estado'] !== 'pendiente') {
            fallar('Ya fue respondida; si necesitas cambiarla habla con RH.', 409);
        }
        q("UPDATE solicitudes SET estado = 'cancelada', resuelto_en = UTC_TIMESTAMP() WHERE id = ?", [$s['id']]);
        auditar($org, 'empleado', $eid, $emp['nombre'], 'solicitud.cancelar', 'solicitud', (int) $s['id'], null, null, null);
        responder(['solicitud' => solicitud_publica(fila('SELECT * FROM solicitudes WHERE id = ?', [$s['id']]))]);
    }

    // Límite sencillo: 20 solicitudes por día por persona
    if ((int) valor('SELECT COUNT(*) FROM solicitudes WHERE empleado_id = ? AND creado_en > UTC_TIMESTAMP() - INTERVAL 1 DAY', [$eid]) >= 20) {
        fallar('Ya enviaste muchas solicitudes hoy. Intenta mañana o habla con RH.', 429);
    }
    $v = validar_solicitud($org, $e, $d, $hoy);
    $datosArchivo = $multipart ? leer_subida('archivo', SOLICITUD_ARCHIVO_MAX, false) : null;
    if ($v['tipo'] === 'incapacidad' && !$datosArchivo) {
        fallar('Toma una foto de tu incapacidad del IMSS (o súbela en PDF).', 422, ['campo' => 'archivo']);
    }
    $archivo = $datosArchivo ? guardar_documento_solicitud($org, $datosArchivo) : null;
    q(
        'INSERT INTO solicitudes (organizacion_id, empleado_id, tipo, fecha_inicio, fecha_fin, dias, subtipo, hora, motivo, archivo)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [$org, $eid, $v['tipo'], $v['fecha_inicio'], $v['fecha_fin'], $v['dias'], $v['subtipo'], $v['hora'], $v['motivo'], $archivo]
    );
    $id = (int) db()->lastInsertId();
    auditar($org, 'empleado', $eid, $emp['nombre'], 'solicitud.crear', 'solicitud', $id, $v['motivo'], null,
        ['tipo' => $v['tipo'], 'fecha_inicio' => $v['fecha_inicio'], 'fecha_fin' => $v['fecha_fin'], 'dias' => $v['dias']]);
    responder(['solicitud' => solicitud_publica(fila('SELECT * FROM solicitudes WHERE id = ?', [$id]))], 201);
}

if (isset($_GET['calcular'])) {
    $ini = fecha_ymd($_GET['fecha_inicio'] ?? null);
    $fin = fecha_ymd($_GET['fecha_fin'] ?? null) ?? $ini;
    if (!$ini || $fin < $ini || (new DateTimeImmutable($ini))->diff(new DateTimeImmutable($fin))->days > 366) {
        responder(['dias' => 0, 'naturales' => 0, 'festivos' => []]);
    }
    $fest = festivos_entre($ini, $fin, (string) ($conf['festivos_extra'] ?? ''));
    $lab = dias_laborables($ini, $fin, semana_laboral(horario_de_empleado($e)), $fest);
    responder([
        'dias' => count($lab),
        'naturales' => (int) (new DateTimeImmutable($ini))->diff(new DateTimeImmutable($fin))->days + 1,
        'festivos' => array_map(fn($d, $n) => ['fecha' => $d, 'nombre' => $n], array_keys($fest), $fest),
    ]);
}

if (isset($_GET['id'], $_GET['archivo'])) {
    $s = fila('SELECT id, archivo FROM solicitudes WHERE id = ? AND empleado_id = ?', [(int) $_GET['id'], $eid]);
    if (!$s || !$s['archivo']) {
        fallar('Documento no encontrado.', 404);
    }
    responder(['url' => enlace_firmado((int) $s['id'], 'sol', 'e' . $eid)]);
}

$lista = filas('SELECT * FROM solicitudes WHERE empleado_id = ? ORDER BY id DESC LIMIT 100', [$eid]);
$hasta = (new DateTimeImmutable($hoy))->modify('+400 days')->format('Y-m-d');
$fest = festivos_entre($hoy, $hasta, (string) ($conf['festivos_extra'] ?? ''));
responder([
    'solicitudes' => array_map('solicitud_publica', $lista),
    'vacaciones' => array_diff_key(saldo_vacaciones($e, $hoy, vacaciones_desde($org, zona_valida($emp['org_zona']))), ['movimientos' => 1]),
    'festivos' => array_slice(array_map(fn($d, $n) => ['fecha' => $d, 'nombre' => $n], array_keys($fest), $fest), 0, 6),
    'hoy' => $hoy,
]);
