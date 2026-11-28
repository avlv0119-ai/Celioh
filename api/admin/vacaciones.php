<?php
/**
 * Saldos de vacaciones (Hub).
 * GET                       → { saldos: [...], desde, hoy }   (colaboradores activos)
 * GET ?empleado_id=N        → { saldo (con movimientos), solicitudes }
 * POST { accion: "ajustar", empleado_id, dias (+/-), motivo }
 * POST { accion: "fijar", filas: [{numero, saldo}], simular } → deja el saldo de cada quien en el número dado
 *      (para capturar los saldos con los que empiezan en Celioh)
 * POST { accion: "desde", fecha } → desde cuándo cuentan los aniversarios en Celioh
 */
require __DIR__ . '/../lib/bootstrap.php';
require __DIR__ . '/../lib/solicitudes.php';

$m = metodo('GET', 'POST');
$admin = requerir_admin();
$org = (int) $admin['organizacion_id'];
$aid = (int) $admin['id'];
$tz = zona_valida($admin['org_zona']);
$hoy = (new DateTimeImmutable('now', new DateTimeZone($tz)))->format('Y-m-d');
$desde = vacaciones_desde($org, $tz);

function empleados_saldo(int $org): array
{
    return filas(
        'SELECT e.*, o.zona_horaria AS org_zona FROM empleados e JOIN organizaciones o ON o.id = e.organizacion_id
          WHERE e.organizacion_id = ? AND e.activo = 1 ORDER BY e.nombre',
        [$org]
    );
}

if ($m === 'POST') {
    $d = cuerpo_json();
    $accion = (string) ($d['accion'] ?? '');

    if ($accion === 'ajustar') {
        $e = fila('SELECT * FROM empleados WHERE id = ? AND organizacion_id = ?', [(int) ($d['empleado_id'] ?? 0), $org]);
        if (!$e) {
            fallar('Colaborador no encontrado.', 404);
        }
        $dias = numero($d, 'dias', -365, 365);
        if (!$dias) {
            fallar('Escribe cuántos días sumar (o restar con «-»).', 422, ['campo' => 'dias']);
        }
        $dias = round($dias * 2) / 2; // medios días
        $motivo = (string) texto($d, 'motivo', 255, true);
        q('INSERT INTO vacaciones_ajustes (organizacion_id, empleado_id, dias, motivo, admin_id) VALUES (?, ?, ?, ?, ?)',
            [$org, $e['id'], $dias, $motivo, $aid]);
        auditar($org, 'admin', $aid, $admin['nombre'], 'vacaciones.ajustar', 'empleado', (int) $e['id'], $motivo, null, ['dias' => $dias]);
        responder(['saldo' => saldo_vacaciones($e, $hoy, $desde)]);
    }

    if ($accion === 'fijar') {
        $filas = is_array($d['filas'] ?? null) ? array_slice($d['filas'], 0, 5000) : [];
        $simular = !empty($d['simular']);
        $porNumero = [];
        foreach (empleados_saldo($org) as $e) {
            $porNumero[mb_strtolower(trim($e['numero_empleado']))] = $e;
        }
        $res = [];
        if (!$simular) {
            db()->beginTransaction();
        }
        foreach ($filas as $i => $f) {
            $num = mb_strtolower(trim((string) ($f['numero'] ?? '')));
            $saldoTxt = str_replace(',', '.', trim((string) ($f['saldo'] ?? '')));
            $e = $porNumero[$num] ?? null;
            if (!$e) {
                $res[] = ['fila' => $i + 2, 'numero' => $f['numero'] ?? '', 'error' => 'No hay un colaborador activo con ese número'];
                continue;
            }
            if (!is_numeric($saldoTxt) || (float) $saldoTxt < -60 || (float) $saldoTxt > 400) {
                $res[] = ['fila' => $i + 2, 'numero' => $e['numero_empleado'], 'nombre' => $e['nombre'], 'error' => 'El saldo no es un número válido'];
                continue;
            }
            $nuevo = round((float) $saldoTxt * 2) / 2;
            $actual = saldo_vacaciones($e, $hoy, $desde)['saldo'];
            $dif = round($nuevo - $actual, 1);
            $res[] = ['fila' => $i + 2, 'numero' => $e['numero_empleado'], 'nombre' => $e['nombre'], 'antes' => $actual, 'despues' => $nuevo, 'cambio' => $dif];
            if (!$simular && $dif != 0) {
                q('INSERT INTO vacaciones_ajustes (organizacion_id, empleado_id, dias, motivo, admin_id) VALUES (?, ?, ?, ?, ?)',
                    [$org, $e['id'], $dif, 'Saldo capturado por RH: ' . $nuevo . ' días', $aid]);
            }
        }
        if (!$simular) {
            $cambios = count(array_filter($res, fn($r) => !isset($r['error']) && $r['cambio'] != 0));
            auditar($org, 'admin', $aid, $admin['nombre'], 'vacaciones.fijar', 'organizacion', $org, null, null, ['colaboradores' => $cambios]);
            db()->commit();
        }
        responder(['filas' => $res, 'errores' => count(array_filter($res, fn($r) => isset($r['error']))), 'simular' => $simular]);
    }

    if ($accion === 'desde') {
        $f = fecha_ymd($d['fecha'] ?? null);
        if (!$f || $f > $hoy) {
            fallar('Elige una fecha de hoy o anterior.', 422, ['campo' => 'fecha']);
        }
        guardar_config($org, 'vacaciones_desde', $f);
        auditar($org, 'admin', $aid, $admin['nombre'], 'vacaciones.desde', 'organizacion', $org, null, ['desde' => $desde], ['desde' => $f]);
        responder(['desde' => $f]);
    }
    fallar('Acción no válida.', 400);
}

if (!empty($_GET['empleado_id'])) {
    $e = fila('SELECT * FROM empleados WHERE id = ? AND organizacion_id = ?', [(int) $_GET['empleado_id'], $org]);
    if (!$e) {
        fallar('Colaborador no encontrado.', 404);
    }
    $sols = filas("SELECT * FROM solicitudes WHERE empleado_id = ? AND tipo = 'vacaciones' ORDER BY fecha_inicio DESC LIMIT 50", [$e['id']]);
    responder(['saldo' => saldo_vacaciones($e, $hoy, $desde), 'solicitudes' => array_map('solicitud_publica', $sols)]);
}

$saldos = [];
foreach (empleados_saldo($org) as $e) {
    $s = saldo_vacaciones($e, $hoy, $desde);
    unset($s['movimientos']);
    $saldos[] = ['empleado' => ['id' => (int) $e['id'], 'nombre' => $e['nombre'], 'numero' => $e['numero_empleado'],
        'departamento' => $e['departamento'], 'unidad' => $e['unidad'], 'fecha_ingreso' => $e['fecha_ingreso']]] + $s;
}
responder(['saldos' => $saldos, 'desde' => $desde, 'hoy' => $hoy]);
