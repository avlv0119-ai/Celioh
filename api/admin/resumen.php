<?php
/**
 * Indicadores del Inicio del Hub (todo calculado con datos reales).
 * GET ?semana=YYYY-MM-DD (cualquier día de la semana; defecto: hoy) &sede_id=N
 *
 * Definiciones:
 *   Asistencia  = días-colaborador programados con entrada ÷ días-colaborador programados
 *                 ya transcurridos (hoy cuenta solo después de la hora de entrada + tolerancia).
 *                 Los días no programados no cuentan en el denominador.
 *   Puntualidad = entradas dentro de la tolerancia ÷ entradas en días programados.
 *   Horas       = tiempo entre entrada y salida menos comidas, atribuido al día de la entrada.
 *   Presentes ahora es una foto del momento: no se mezcla con la asistencia.
 */
require __DIR__ . '/../lib/bootstrap.php';
require __DIR__ . '/../lib/checadas.php';
require __DIR__ . '/../lib/perfil.php';
require __DIR__ . '/../lib/jornada.php';

metodo('GET');
$admin = requerir_admin();
$org = (int) $admin['organizacion_id'];
$tzNombre = zona_valida($admin['org_zona']);
$tz = new DateTimeZone($tzNombre);
$ahora = new DateTimeImmutable('now', $tz);
$ahoraMs = servidor_ms();
$hoy = $ahora->format('Y-m-d');

$ref = fecha_ymd($_GET['semana'] ?? null) ?? $hoy;
$lunes = (new DateTimeImmutable($ref, $tz))->modify('-' . ((int) (new DateTimeImmutable($ref, $tz))->format('N') - 1) . ' days');
$dias = [];
for ($i = 0; $i < 7; $i++) {
    $dias[] = $lunes->modify("+{$i} days")->format('Y-m-d');
}
$lunesAnt = $lunes->modify('-7 days');
$sedeId = !empty($_GET['sede_id']) ? (int) $_GET['sede_id'] : null;

// Colaboradores activos
$pe = [$org];
$filtroSede = '';
if ($sedeId) {
    $filtroSede = ' AND e.sede_id = ?';
    $pe[] = $sedeId;
}
$empleados = filas(
    "SELECT e.id, e.nombre, e.numero_empleado, e.modalidad, e.sede_id, e.pendientes_reportadas, e.ultima_sincronizacion,
            h.id AS h_id, h.nombre AS h_nombre, h.hora_entrada, h.hora_salida, h.dias, h.tolerancia_min, h.comida_min, h.semana,
            COALESCE(s.zona_horaria, ?) AS tz
       FROM empleados e
       LEFT JOIN horarios h ON h.id = e.horario_id AND h.activo = 1
       LEFT JOIN sedes s ON s.id = e.sede_id AND s.activo = 1
      WHERE e.organizacion_id = ? AND e.activo = 1{$filtroSede}
      ORDER BY e.nombre",
    array_merge([$tzNombre], $pe)
);

// Checadas efectivas (sin anuladas) de la semana anterior a la actual (+1 día de margen para turnos nocturnos)
$desde = $lunesAnt->modify('-1 day')->format('Y-m-d');
$hasta = $lunes->modify('+7 days')->format('Y-m-d');
$pc = [$org, $desde, $hasta];
$sqlSede = '';
if ($sedeId) {
    $sqlSede = ' AND e.sede_id = ?';
    $pc[] = $sedeId;
}
$eventos = checadas_efectivas(
    "c.organizacion_id = ? AND COALESCE(cr.fecha_local_nueva, c.fecha_local) BETWEEN ? AND ?
     AND (cr.accion IS NULL OR cr.accion <> 'anular') AND e.activo = 1{$sqlSede}",
    $pc,
    'c.empleado_id ASC, ocurrida_ef ASC'
);
$porEmpleado = [];
foreach ($eventos as $r) {
    $porEmpleado[(int) $r['empleado_id']][] = [
        'tipo' => $r['tipo_ef'],
        'ms' => ms_desde_utc($r['ocurrida_ef']),
        'fecha' => $r['fecha_ef'],
    ];
}

$horasDia = array_fill_keys($dias, 0);
$totalSemana = 0;
$totalAnterior = 0;
$metaSemana = 0;
$metaALaFecha = 0;
$programados = 0;
$asistidos = 0;
$entradasProg = 0;
$aTiempo = 0;
$retardos = 0;
$hoyEstados = ['en_jornada' => 0, 'en_comida' => 0, 'termino' => 0, 'ausente' => 0, 'por_llegar' => 0, 'descanso' => 0];
$listaHoy = [];
$diaSemanaHoy = (int) $ahora->format('N');
$offsetHoy = (int) array_search($hoy, $dias, true);

foreach ($empleados as $e) {
    $h = $e['h_id'] ? horario_publico([
        'id' => $e['h_id'], 'nombre' => $e['h_nombre'], 'hora_entrada' => $e['hora_entrada'], 'hora_salida' => $e['hora_salida'],
        'dias' => $e['dias'], 'tolerancia_min' => $e['tolerancia_min'], 'comida_min' => $e['comida_min'], 'semana' => $e['semana'],
    ]) : null;
    $jornadas = calcular_jornadas($porEmpleado[(int) $e['id']] ?? [], $ahoraMs);

    // Atribución por día (usando la fecha programada de la entrada, para turnos nocturnos)
    $porFecha = [];
    foreach ($jornadas as $j) {
        [$fechaProg, $diff, $esProg] = evaluar_entrada((int) $j['inicio_ms'], $e['tz'], $h);
        $j['fecha_prog'] = $h ? $fechaProg : $j['fecha'];
        $j['retardo_min'] = $diff;
        $porFecha[$j['fecha_prog']][] = $j;
        if (in_array($j['fecha_prog'], $dias, true)) {
            $horasDia[$j['fecha_prog']] += $j['trabajado_ms'];
            $totalSemana += $j['trabajado_ms'];
        } elseif ($j['fecha_prog'] >= $lunesAnt->format('Y-m-d') && $j['fecha_prog'] <= $lunesAnt->modify("+{$offsetHoy} days")->format('Y-m-d')) {
            $totalAnterior += $j['trabajado_ms'];
        }
    }

    // Asistencia y puntualidad sobre días programados
    if ($h) {
        foreach ($dias as $f) {
            $turno = turno_del_dia($h, (int) (new DateTimeImmutable($f, $tz))->format('N'));
            if (!$turno) {
                continue;
            }
            $durMin = duracion_turno($turno);
            $metaSemana += $durMin * 60000;
            $inicioProg = (new DateTimeImmutable($f . ' ' . $turno['entrada'], new DateTimeZone($e['tz'])))->getTimestamp() * 1000
                + $h['tolerancia_min'] * 60000;
            if ($inicioProg > $ahoraMs) {
                continue; // aún no empieza
            }
            $metaALaFecha += $durMin * 60000;
            $programados++;
            if (!empty($porFecha[$f])) {
                $asistidos++;
                $entradasProg++;
                $primera = $porFecha[$f][0];
                if ($primera['retardo_min'] !== null && $primera['retardo_min'] <= $h['tolerancia_min']) {
                    $aTiempo++;
                } else {
                    $retardos++;
                }
            }
        }
    }

    // Estado de hoy (foto del momento)
    $abierta = null;
    foreach ($jornadas as $j) {
        if ($j['abierta']) $abierta = $j;
    }
    $tieneHoy = false;
    foreach ($jornadas as $j) {
        if (($j['fecha_prog'] ?? $j['fecha']) === $hoy || $j['fecha'] === $hoy) $tieneHoy = true;
    }
    if ($abierta) {
        $estado = $abierta['estado'] === 'comida' ? 'en_comida' : 'en_jornada';
    } elseif ($tieneHoy) {
        $estado = 'termino';
    } elseif ($h && ($turnoHoy = turno_del_dia($h, $diaSemanaHoy))) {
        $limite = (new DateTimeImmutable($hoy . ' ' . $turnoHoy['entrada'], new DateTimeZone($e['tz'])))->getTimestamp() * 1000 + $h['tolerancia_min'] * 60000;
        $estado = $ahoraMs > $limite ? 'ausente' : 'por_llegar';
    } else {
        $estado = 'descanso';
    }
    $hoyEstados[$estado]++;
    $listaHoy[] = ['id' => (int) $e['id'], 'nombre' => $e['nombre'], 'estado' => $estado];
}

// Por revisar en el periodo de corte actual (sin corrección)
$conf = config_org($org);
$corteAnt = corte_anterior(new DateTimeImmutable('now', new DateTimeZone('UTC')), (int) $conf['corte_dia'], (string) $conf['corte_hora'], $tzNombre);
$revisar = fila(
    "SELECT SUM(c.sospechosa) AS sospechosa, SUM(c.fuera_radio) AS fuera_radio, SUM(c.fuera_de_corte) AS fuera_de_corte, COUNT(*) AS total
       FROM checadas c
      WHERE c.organizacion_id = ? AND c.recibida_utc >= ? AND (c.sospechosa = 1 OR c.fuera_radio = 1 OR c.fuera_de_corte = 1)
        AND NOT EXISTS (SELECT 1 FROM correcciones x WHERE x.checada_id = c.id)",
    [$org, $corteAnt->format('Y-m-d H:i:s')]
);

// Sincronización
$inicioHoyUtc = $ahora->setTime(0, 0)->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d H:i:s');
$sinSync = 0;
foreach ($empleados as $e) {
    if ((int) $e['pendientes_reportadas'] > 0 || !$e['ultima_sincronizacion'] || $e['ultima_sincronizacion'] < $inicioHoyUtc) {
        $sinSync++;
    }
}

// Actividad reciente
$recientes = checadas_efectivas('c.organizacion_id = ?' . ($sedeId ? ' AND e.sede_id = ?' : ''), $sedeId ? [$org, $sedeId] : [$org], 'c.recibida_utc DESC, c.id DESC', 8);

$pct = fn($a, $b) => $b > 0 ? round($a * 100 / $b, 1) : null;
responder([
    'semana' => ['inicio' => $dias[0], 'fin' => $dias[6], 'dias' => $dias],
    'horas' => [
        'por_dia_ms' => array_values($horasDia),
        'total_ms' => $totalSemana,
        'anterior_ms' => $totalAnterior,
        'meta_semana_ms' => $metaSemana,
        'meta_a_la_fecha_ms' => $metaALaFecha,
        'cumplimiento_pct' => $pct($totalSemana, $metaALaFecha),
    ],
    'asistencia' => ['pct' => $pct($asistidos, $programados), 'asistidos' => $asistidos, 'programados' => $programados],
    'puntualidad' => ['pct' => $pct($aTiempo, $entradasProg), 'a_tiempo' => $aTiempo, 'retardos' => $retardos],
    'hoy' => ['estados' => $hoyEstados, 'colaboradores' => count($empleados), 'lista' => $listaHoy],
    'por_revisar' => array_map(fn($v) => (int) $v, $revisar ?: []),
    'sincronizacion' => ['sin_sincronizar_hoy' => $sinSync],
    'sin_sede' => (int) valor(
        "SELECT COUNT(*) FROM empleados WHERE organizacion_id = ? AND activo = 1 AND modalidad = 'sitio' AND sede_id IS NULL", [$org]
    ),
    'corte' => info_corte($conf, $tzNombre),
    'recientes' => array_map(fn($r) => formatear_checada($r, true), $recientes),
]);
