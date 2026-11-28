<?php
/**
 * Prenómina: lo que el contador necesita para calcular la nómina de un periodo.
 *
 * Por persona y por día: días programados, trabajados, faltas, retardos, horas
 * trabajadas, horas extra (LFT art. 66–68: las primeras 9 de cada semana se
 * pagan dobles y las demás triples), días de descanso y festivos trabajados
 * (art. 73 y 75), domingos trabajados (prima dominical, art. 71) y ausencias
 * aprobadas (vacaciones, permisos con o sin goce, incapacidades, justificantes).
 *
 * Celioh no calcula dinero: entrega los conceptos y el contador los aplica.
 */
declare(strict_types=1);

require_once __DIR__ . '/checadas.php';
require_once __DIR__ . '/jornada.php';
require_once __DIR__ . '/calendario.php';

const EXTRA_SEMANA_DOBLES_MIN = 9 * 60;

/** Periodo por defecto: el último periodo cerrado por el corte de nómina. */
function periodo_cerrado(array $conf, string $tz): array
{
    $ahora = new DateTimeImmutable('now', new DateTimeZone('UTC'));
    $dia = (int) $conf['corte_dia'];
    $hora = (string) $conf['corte_hora'];
    $ult = corte_anterior($ahora, $dia, $hora, $tz);
    $pen = corte_anterior($ult->modify('-1 minute'), $dia, $hora, $tz);
    $zona = new DateTimeZone($tz);
    return [
        'desde' => $pen->setTimezone($zona)->modify('+1 day')->format('Y-m-d'),
        'hasta' => $ult->setTimezone($zona)->format('Y-m-d'),
    ];
}

/** Periodo en curso (todavía abierto). */
function periodo_actual(array $conf, string $tz): array
{
    $c = periodo_cerrado($conf, $tz);
    $zona = new DateTimeZone($tz);
    return [
        'desde' => (new DateTimeImmutable($c['hasta'], $zona))->modify('+1 day')->format('Y-m-d'),
        'hasta' => (new DateTimeImmutable($c['hasta'], $zona))->modify('+7 days')->format('Y-m-d'),
    ];
}

/**
 * Calcula la prenómina de una empresa entre dos fechas locales (incluidas).
 * $filtro: ['sede_id' => int, 'empleado_id' => int] opcional.
 */
function calcular_prenomina(int $org, string $desde, string $hasta, array $filtro = []): array
{
    $conf = config_org($org);
    $tzOrg = zona_valida((string) valor('SELECT zona_horaria FROM organizaciones WHERE id = ?', [$org]));
    $extraMin = max(0, (int) ($conf['extra_minimo_min'] ?? 30));
    $festivos = festivos_entre($desde, $hasta, (string) ($conf['festivos_extra'] ?? ''));
    $ahoraMs = (int) (microtime(true) * 1000);
    $hoy = (new DateTimeImmutable('now', new DateTimeZone($tzOrg)))->format('Y-m-d');

    $where = ['e.organizacion_id = ?', '(e.activo = 1 OR EXISTS (SELECT 1 FROM checadas x WHERE x.empleado_id = e.id AND x.fecha_local BETWEEN ? AND ?))'];
    $p = [$org, $desde, $hasta];
    if (!empty($filtro['sede_id'])) {
        $where[] = 'e.sede_id = ?';
        $p[] = (int) $filtro['sede_id'];
    }
    if (!empty($filtro['empleado_id'])) {
        $where[] = 'e.id = ?';
        $p[] = (int) $filtro['empleado_id'];
    }
    $empleados = filas(
        'SELECT e.*, s.nombre AS sede_nombre, s.zona_horaria AS sede_zona,
                h.id AS h_id, h.nombre AS h_nombre, h.hora_entrada, h.hora_salida, h.dias, h.tolerancia_min, h.comida_min, h.semana
           FROM empleados e LEFT JOIN sedes s ON s.id = e.sede_id LEFT JOIN horarios h ON h.id = e.horario_id
          WHERE ' . implode(' AND ', $where) . ' ORDER BY e.nombre',
        $p
    );

    // Checadas del periodo (un día de margen para los turnos que cruzan la medianoche)
    $margenDesde = (new DateTimeImmutable($desde))->modify('-1 day')->format('Y-m-d');
    $margenHasta = (new DateTimeImmutable($hasta))->modify('+1 day')->format('Y-m-d');
    $porEmpleado = [];
    foreach (checadas_efectivas(
        "c.organizacion_id = ? AND COALESCE(cr.fecha_local_nueva, c.fecha_local) BETWEEN ? AND ? AND (cr.accion IS NULL OR cr.accion <> 'anular')",
        [$org, $margenDesde, $margenHasta], 'c.empleado_id ASC, ocurrida_ef ASC'
    ) as $r) {
        $porEmpleado[(int) $r['empleado_id']][] = ['tipo' => $r['tipo_ef'], 'ms' => ms_desde_utc($r['ocurrida_ef']), 'fecha' => $r['fecha_ef']];
    }

    // Ausencias aprobadas que tocan el periodo
    $ausencias = [];
    foreach (filas(
        "SELECT * FROM solicitudes WHERE organizacion_id = ? AND estado = 'aprobada' AND tipo IN ('vacaciones','permiso','incapacidad','justificante')
            AND fecha_inicio <= ? AND fecha_fin >= ?",
        [$org, $hasta, $desde]
    ) as $s) {
        $ausencias[(int) $s['empleado_id']][] = $s;
    }

    $salida = [];
    foreach ($empleados as $e) {
        $tz = zona_valida($e['sede_zona'] ?? null, $tzOrg);
        $h = $e['h_id'] ? horario_publico([
            'id' => $e['h_id'], 'nombre' => $e['h_nombre'], 'hora_entrada' => $e['hora_entrada'], 'hora_salida' => $e['hora_salida'],
            'dias' => $e['dias'], 'tolerancia_min' => $e['tolerancia_min'], 'comida_min' => $e['comida_min'], 'semana' => $e['semana'],
        ]) : null;
        $tolerancia = $h ? (int) $h['tolerancia_min'] : 10;
        $semana = $h ? (array) $h['semana'] : [];

        // Jornadas por fecha programada
        $porFecha = [];
        foreach (calcular_jornadas($porEmpleado[(int) $e['id']] ?? [], $ahoraMs) as $j) {
            [$fechaProg, $diff] = evaluar_entrada((int) $j['inicio_ms'], $tz, $h);
            $f = $h ? $fechaProg : $j['fecha'];
            $porFecha[$f][] = $j + ['retardo_min' => $diff];
        }

        // Ausencias por día
        $ausDia = [];
        foreach ($ausencias[(int) $e['id']] ?? [] as $s) {
            $d = new DateTimeImmutable(max($s['fecha_inicio'], $desde));
            $fin = min($s['fecha_fin'], $hasta);
            for ($i = 0; $d->format('Y-m-d') <= $fin && $i < 400; $i++, $d = $d->modify('+1 day')) {
                $ausDia[$d->format('Y-m-d')][] = $s;
            }
        }

        $res = [
            'dias_programados' => 0, 'dias_trabajados' => 0, 'faltas' => 0, 'faltas_justificadas' => 0,
            'retardos' => 0, 'retardos_justificados' => 0, 'minutos_retardo' => 0,
            'horas_trabajadas' => 0.0, 'horas_extra_dobles' => 0.0, 'horas_extra_triples' => 0.0,
            'descansos_trabajados' => 0, 'festivos_trabajados' => 0, 'domingos_trabajados' => 0,
            'vacaciones' => 0, 'permisos_con_goce' => 0, 'permisos_sin_goce' => 0, 'incapacidad' => 0,
            'jornadas_incompletas' => 0,
        ];
        $dias = [];
        $extraSemana = []; // minutos extra ya contados por semana ISO
        $ingreso = $e['fecha_ingreso'] ?: null;
        $d = new DateTimeImmutable($desde);
        for ($i = 0; $d->format('Y-m-d') <= $hasta && $i < 400; $i++, $d = $d->modify('+1 day')) {
            $f = $d->format('Y-m-d');
            $dow = (int) $d->format('N');
            $turno = $h ? ($semana[$dow] ?? $semana[(string) $dow] ?? null) : null;
            $esFestivo = isset($festivos[$f]);
            $antesDeIngreso = $ingreso && $f < $ingreso;
            $programado = $turno && !$esFestivo && !$antesDeIngreso;
            $js = $porFecha[$f] ?? [];
            $trabajadoMs = array_sum(array_map(fn($j) => (int) $j['trabajado_ms'], $js));
            $trabajo = count($js) > 0;
            $minTrab = (int) round($trabajadoMs / 60000);
            $aus = $ausDia[$f] ?? [];
            $ausTipo = null;
            foreach (['incapacidad', 'vacaciones', 'permiso', 'justificante'] as $t) {
                foreach ($aus as $s) {
                    if ($s['tipo'] === $t && !($t === 'permiso' && $s['subtipo'] === 'horas')) {
                        $ausTipo = $ausTipo ?? $s;
                    }
                }
            }
            $dia = [
                'fecha' => $f, 'programado' => (bool) $programado, 'festivo' => $festivos[$f] ?? null,
                'entrada' => $js ? (int) $js[0]['inicio_ms'] : null, 'salida' => $js ? end($js)['fin_ms'] : null,
                'minutos_trabajados' => $minTrab, 'retardo_min' => null, 'extra_min' => 0, 'estado' => '', 'nota' => '',
            ];
            if ($js) {
                foreach ($js as $j) {
                    if ($j['incompleta'] || ($j['fin_ms'] === null && !$j['abierta'])) {
                        $res['jornadas_incompletas']++;
                        $dia['nota'] = 'Jornada sin salida';
                    }
                }
            }
            $res['horas_trabajadas'] += $trabajadoMs / 3600000;
            if ($programado) {
                $res['dias_programados']++;
            }

            if ($trabajo) {
                $res['dias_trabajados']++;
                if ($dow === 7) {
                    $res['domingos_trabajados']++;
                }
                if ($esFestivo) {
                    $res['festivos_trabajados']++;
                    $dia['estado'] = 'Festivo trabajado';
                } elseif (!$turno && $h) {
                    $res['descansos_trabajados']++;
                    $dia['estado'] = 'Descanso trabajado';
                } else {
                    $dia['estado'] = 'Asistencia';
                }
                // Retardo (solo días programados)
                $r = $js[0]['retardo_min'];
                if ($programado && $r !== null && $r > $tolerancia) {
                    $dia['retardo_min'] = (int) $r;
                    $justificado = array_filter($aus, fn($s) => $s['tipo'] === 'justificante' && $s['subtipo'] === 'retardo');
                    if ($justificado) {
                        $res['retardos_justificados']++;
                        $dia['nota'] = trim($dia['nota'] . ' Retardo justificado');
                    } else {
                        $res['retardos']++;
                        $res['minutos_retardo'] += (int) $r;
                    }
                }
                // Horas extra: lo trabajado de más en un día programado
                if ($programado) {
                    $extra = $minTrab - duracion_turno($turno);
                    if ($extra >= $extraMin) {
                        $sem = $d->format('o-W');
                        $ya = $extraSemana[$sem] ?? 0;
                        $dobles = max(0, min($extra, EXTRA_SEMANA_DOBLES_MIN - $ya));
                        $triples = $extra - $dobles;
                        $extraSemana[$sem] = $ya + $extra;
                        $res['horas_extra_dobles'] += $dobles / 60;
                        $res['horas_extra_triples'] += $triples / 60;
                        $dia['extra_min'] = $extra;
                    }
                }
            } elseif ($ausTipo) {
                $t = $ausTipo['tipo'];
                if ($programado || $t === 'incapacidad') {
                    if ($t === 'vacaciones' && $programado) {
                        $res['vacaciones']++;
                        $dia['estado'] = 'Vacaciones';
                    } elseif ($t === 'permiso' && $programado) {
                        $ausTipo['con_goce'] ? $res['permisos_con_goce']++ : $res['permisos_sin_goce']++;
                        $dia['estado'] = $ausTipo['con_goce'] ? 'Permiso con goce' : 'Permiso sin goce';
                    } elseif ($t === 'incapacidad') {
                        $res['incapacidad']++;
                        $dia['estado'] = 'Incapacidad';
                    } elseif ($t === 'justificante' && $programado) {
                        $res['faltas_justificadas']++;
                        $dia['estado'] = 'Falta justificada';
                    }
                }
            } elseif ($programado) {
                if ($f > $hoy) {
                    $dia['estado'] = 'Por venir';
                } elseif ($f === $hoy) {
                    $dia['estado'] = 'Hoy';
                } else {
                    $res['faltas']++;
                    $dia['estado'] = 'Falta';
                }
            } else {
                $dia['estado'] = $antesDeIngreso ? 'Antes de su ingreso' : ($esFestivo ? 'Festivo' : 'Descanso');
            }
            $dias[] = $dia;
        }
        foreach (['horas_trabajadas', 'horas_extra_dobles', 'horas_extra_triples'] as $k) {
            $res[$k] = round($res[$k], 2);
        }
        $salida[] = [
            'empleado' => [
                'id' => (int) $e['id'], 'numero' => $e['numero_empleado'], 'nombre' => $e['nombre'], 'rfc' => $e['rfc'], 'curp' => $e['curp'],
                'nss' => $e['nss'], 'departamento' => $e['departamento'], 'unidad' => $e['unidad'], 'puesto' => $e['puesto'],
                'sede' => $e['sede_nombre'], 'horario' => $h ? $h['nombre'] : null, 'activo' => (bool) $e['activo'],
                'salario' => $e['salario'] !== null ? (float) $e['salario'] : null, 'salario_periodo' => $e['salario_periodo'],
            ],
            'resumen' => $res,
            'dias' => $dias,
        ];
    }
    return [
        'desde' => $desde,
        'hasta' => $hasta,
        'festivos' => array_map(fn($f, $n) => ['fecha' => $f, 'nombre' => $n], array_keys($festivos), $festivos),
        'extra_minimo_min' => $extraMin,
        'empleados' => $salida,
    ];
}
