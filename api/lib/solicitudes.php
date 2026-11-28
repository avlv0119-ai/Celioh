<?php
/**
 * Solicitudes del colaborador (vacaciones, permisos, incapacidades,
 * justificantes y checadas olvidadas) y saldo de vacaciones.
 *
 * Saldo de vacaciones = días que generan los aniversarios cumplidos desde que
 * la empresa empezó a llevarlas en Celioh (configuración «vacaciones_desde»)
 * + ajustes de RH (el saldo inicial de cada persona, días pagados…)
 * − vacaciones aprobadas desde esa fecha.
 */
declare(strict_types=1);

require_once __DIR__ . '/calendario.php';
require_once __DIR__ . '/archivos.php';

const TIPOS_SOLICITUD = [
    'vacaciones' => 'Vacaciones',
    'permiso' => 'Permiso',
    'incapacidad' => 'Incapacidad',
    'justificante' => 'Justificante',
    'checada' => 'Checada olvidada',
];
const SOLICITUD_DIAS_MAX = ['vacaciones' => 45, 'permiso' => 30, 'incapacidad' => 120, 'justificante' => 7, 'checada' => 1];
const SOLICITUD_ATRAS_MAX = 45;          // días hacia atrás que se puede pedir (incapacidad, justificante, checada)
const SOLICITUD_ADELANTE_MAX = 365;      // días hacia adelante (vacaciones, permiso)
const SOLICITUD_ARCHIVO_MAX = 8 * 1024 * 1024;

/** Fecha desde la que la empresa lleva las vacaciones en Celioh (se fija la primera vez). */
function vacaciones_desde(int $org, string $tz): string
{
    $conf = config_org($org);
    $v = fecha_ymd($conf['vacaciones_desde'] ?? null);
    if (!$v) {
        $v = (new DateTimeImmutable('now', new DateTimeZone($tz)))->format('Y-m-d');
        guardar_config($org, 'vacaciones_desde', $v);
    }
    return $v;
}

/** Saldo de vacaciones de una persona a la fecha $hoy. */
function saldo_vacaciones(array $emp, string $hoy, string $desde): array
{
    $ingreso = $emp['fecha_ingreso'] ?? null;
    $generados = 0;
    $historial = [];
    $antiguedad = 0;
    $proximo = null;
    if ($ingreso) {
        for ($n = 1; $n <= 60; $n++) {
            $an = aniversario($ingreso, $n);
            if ($an > $hoy) {
                $proximo = ['fecha' => $an, 'dias' => dias_vacaciones_por_anio($n), 'anio' => $n];
                break;
            }
            $antiguedad = $n;
            if ($an >= $desde) {
                $generados += dias_vacaciones_por_anio($n);
                $historial[] = ['fecha' => $an, 'dias' => dias_vacaciones_por_anio($n), 'concepto' => "Aniversario {$n}"];
            }
        }
    }
    $ajustes = filas('SELECT dias, motivo, creado_en FROM vacaciones_ajustes WHERE empleado_id = ? ORDER BY id', [$emp['id']]);
    $sumaAjustes = array_sum(array_map(fn($a) => (float) $a['dias'], $ajustes));
    $tomados = (float) valor(
        "SELECT COALESCE(SUM(dias), 0) FROM solicitudes WHERE empleado_id = ? AND tipo = 'vacaciones' AND estado = 'aprobada' AND fecha_inicio >= ?",
        [$emp['id'], $desde]
    );
    $enRevision = (float) valor(
        "SELECT COALESCE(SUM(dias), 0) FROM solicitudes WHERE empleado_id = ? AND tipo = 'vacaciones' AND estado = 'pendiente'",
        [$emp['id']]
    );
    $saldo = $generados + $sumaAjustes - $tomados;
    return [
        'saldo' => round($saldo, 1),
        'disponible' => round($saldo - $enRevision, 1),
        'generados' => $generados,
        'ajustes' => round($sumaAjustes, 1),
        'tomados' => round($tomados, 1),
        'en_revision' => round($enRevision, 1),
        'antiguedad_anios' => $antiguedad,
        'dias_por_anio_actual' => dias_vacaciones_por_anio(max(1, $antiguedad)),
        'proximo_aniversario' => $proximo,
        'desde' => $desde,
        'sin_fecha_ingreso' => !$ingreso,
        'movimientos' => array_merge(
            $historial,
            array_map(fn($a) => ['fecha' => substr($a['creado_en'], 0, 10), 'dias' => (float) $a['dias'], 'concepto' => $a['motivo']], $ajustes)
        ),
    ];
}

/** Colaborador con su horario y zona, para calcular días y saldos. */
function empleado_para_solicitud(int $org, int $empId): ?array
{
    return fila(
        'SELECT e.*, o.zona_horaria AS org_zona, h.dias AS h_dias, h.semana AS h_semana, h.hora_entrada AS h_entrada,
                h.hora_salida AS h_salida, h.comida_min AS h_comida, h.id AS h_id
           FROM empleados e JOIN organizaciones o ON o.id = e.organizacion_id
           LEFT JOIN horarios h ON h.id = e.horario_id
          WHERE e.id = ? AND e.organizacion_id = ?',
        [$empId, $org]
    );
}

function horario_de_empleado(array $e): ?array
{
    if (empty($e['h_id'])) {
        return null;
    }
    return ['dias' => $e['h_dias'], 'semana' => $e['h_semana'], 'hora_entrada' => $e['h_entrada'],
        'hora_salida' => $e['h_salida'], 'comida_min' => $e['h_comida']];
}

/**
 * Valida lo que manda la app y devuelve los datos listos para guardar.
 * $hoy es la fecha local de la persona. $rh: la captura RH (sin revisar saldo,
 * anticipación ni el límite de días hacia atrás; RH puede registrar hasta un año atrás).
 */
function validar_solicitud(int $org, array $emp, array $d, string $hoy, bool $rh = false): array
{
    $tipo = (string) ($d['tipo'] ?? '');
    if (!isset(TIPOS_SOLICITUD[$tipo])) {
        fallar('Elige qué quieres pedir.', 422, ['campo' => 'tipo']);
    }
    $ini = fecha_ymd($d['fecha_inicio'] ?? null);
    if (!$ini) {
        fallar('Elige la fecha.', 422, ['campo' => 'fecha_inicio']);
    }
    $fin = $tipo === 'checada' ? $ini : (fecha_ymd($d['fecha_fin'] ?? null) ?? $ini);
    if ($fin < $ini) {
        fallar('La fecha final no puede ser antes de la inicial.', 422, ['campo' => 'fecha_fin']);
    }
    $hoyDt = new DateTimeImmutable($hoy);
    $atras = $hoyDt->modify('-' . ($rh ? 366 : SOLICITUD_ATRAS_MAX) . ' days')->format('Y-m-d');
    $adelante = $hoyDt->modify('+' . SOLICITUD_ADELANTE_MAX . ' days')->format('Y-m-d');
    if ($ini < $atras) {
        fallar('Solo puedes pedir fechas de los últimos ' . SOLICITUD_ATRAS_MAX . ' días. Para algo anterior habla con RH.', 422, ['campo' => 'fecha_inicio']);
    }
    if ($fin > $adelante) {
        fallar('La fecha está demasiado lejos.', 422, ['campo' => 'fecha_fin']);
    }
    if (in_array($tipo, ['justificante', 'checada'], true) && $ini > $hoy) {
        fallar('Esa fecha todavía no llega.', 422, ['campo' => 'fecha_inicio']);
    }
    if (!$rh && $tipo === 'vacaciones' && $ini < $hoyDt->modify('-7 days')->format('Y-m-d')) {
        fallar('Las vacaciones se piden con anticipación. Si ya las tomaste, pide a RH que las registre.', 422, ['campo' => 'fecha_inicio']);
    }
    $naturales = (int) (new DateTimeImmutable($ini))->diff(new DateTimeImmutable($fin))->days + 1;
    if ($naturales > SOLICITUD_DIAS_MAX[$tipo]) {
        fallar('Son demasiados días para una sola solicitud (máximo ' . SOLICITUD_DIAS_MAX[$tipo] . ').', 422, ['campo' => 'fecha_fin']);
    }

    $conf = config_org($org);
    $semana = semana_laboral(horario_de_empleado($emp));
    $laborables = dias_laborables($ini, $fin, $semana, festivos_entre($ini, $fin, (string) ($conf['festivos_extra'] ?? '')));
    $dias = count($laborables);
    if ($tipo === 'incapacidad') {
        $dias = $naturales; // las incapacidades del IMSS cuentan días naturales
    }

    $out = [
        'tipo' => $tipo, 'fecha_inicio' => $ini, 'fecha_fin' => $fin, 'dias' => $dias,
        'subtipo' => null, 'hora' => null, 'con_goce' => null,
        'motivo' => texto($d, 'motivo', 500),
    ];

    if ($tipo === 'vacaciones') {
        if ($dias < 1) {
            fallar('En esas fechas no tienes días laborables (son descanso o festivos).', 422, ['campo' => 'fecha_inicio']);
        }
        $saldo = saldo_vacaciones($emp, $hoy, vacaciones_desde($org, zona_valida($emp['org_zona'] ?? null)));
        if (!$rh && $dias > $saldo['disponible']) {
            $txt = $saldo['disponible'] <= 0 ? 'No tienes días de vacaciones disponibles' : 'Solo tienes ' . fmt_dias($saldo['disponible']) . ' disponibles';
            fallar("{$txt} y esas fechas son " . fmt_dias($dias) . '. Si crees que es un error, habla con RH.', 422,
                ['campo' => 'fecha_fin', 'saldo' => $saldo['disponible']]);
        }
    }
    if ($tipo === 'permiso') {
        if (!$out['motivo'] || mb_strlen($out['motivo']) < 4) {
            fallar('Escribe el motivo del permiso.', 422, ['campo' => 'motivo']);
        }
        $out['subtipo'] = in_array($d['subtipo'] ?? '', ['dias', 'horas'], true) ? $d['subtipo'] : 'dias';
        if ($out['subtipo'] === 'horas') {
            $out['hora'] = hora_hhmm($d['hora'] ?? null);
            if (!$out['hora'] || $ini !== $fin) {
                fallar('Para un permiso por horas elige un solo día y la hora en que sales.', 422, ['campo' => 'hora']);
            }
            $out['dias'] = 0;
        }
    }
    if ($tipo === 'justificante') {
        $out['subtipo'] = in_array($d['subtipo'] ?? '', ['retardo', 'falta', 'salida_temprano'], true) ? $d['subtipo'] : null;
        if (!$out['subtipo']) {
            fallar('Elige qué quieres justificar.', 422, ['campo' => 'subtipo']);
        }
        if (!$out['motivo'] || mb_strlen($out['motivo']) < 4) {
            fallar('Cuéntale a RH qué pasó.', 422, ['campo' => 'motivo']);
        }
    }
    if ($tipo === 'checada') {
        $out['subtipo'] = in_array($d['subtipo'] ?? '', TIPOS_CHECADA, true) ? $d['subtipo'] : null;
        $out['hora'] = hora_hhmm($d['hora'] ?? null);
        if (!$out['subtipo']) {
            fallar('Elige qué checada olvidaste.', 422, ['campo' => 'subtipo']);
        }
        if (!$out['hora']) {
            fallar('Escribe la hora aproximada.', 422, ['campo' => 'hora']);
        }
        if (!$out['motivo'] || mb_strlen($out['motivo']) < 4) {
            fallar('Cuéntale a RH por qué no checaste.', 422, ['campo' => 'motivo']);
        }
        $out['dias'] = 0;
    }

    // No se enciman dos ausencias
    if (in_array($tipo, ['vacaciones', 'permiso', 'incapacidad'], true) && ($out['subtipo'] ?? '') !== 'horas') {
        $choque = fila(
            "SELECT tipo, fecha_inicio, fecha_fin FROM solicitudes
              WHERE empleado_id = ? AND estado IN ('pendiente','aprobada') AND tipo IN ('vacaciones','permiso','incapacidad')
                AND NOT (subtipo <=> 'horas') AND fecha_inicio <= ? AND fecha_fin >= ? LIMIT 1",
            [$emp['id'], $fin, $ini]
        );
        if ($choque) {
            fallar('Ya tienes ' . mb_strtolower(TIPOS_SOLICITUD[$choque['tipo']]) . ' del ' . $choque['fecha_inicio'] . ' al ' . $choque['fecha_fin']
                . ' que se encima con estas fechas.', 409, ['campo' => 'fecha_inicio']);
        }
    }
    return $out;
}

function fmt_dias(float $n): string
{
    $txt = rtrim(rtrim(number_format($n, 1, '.', ''), '0'), '.');
    return $txt . ($n == 1.0 ? ' día' : ' días');
}

/** Guarda el documento adjunto (foto o PDF) en el almacén privado. */
function guardar_documento_solicitud(int $org, string $datos): string
{
    if (strncmp($datos, '%PDF-', 5) === 0) {
        return guardar_archivo($org, 'solicitudes', $datos, 'pdf');
    }
    [$contenido, $ext] = procesar_imagen($datos);
    return guardar_archivo($org, 'solicitudes', $contenido, $ext);
}

/** Formato público de una solicitud. */
function solicitud_publica(array $r, bool $admin = false): array
{
    $out = [
        'id' => (int) $r['id'],
        'tipo' => $r['tipo'],
        'tipo_txt' => TIPOS_SOLICITUD[$r['tipo']] ?? $r['tipo'],
        'subtipo' => $r['subtipo'],
        'fecha_inicio' => $r['fecha_inicio'],
        'fecha_fin' => $r['fecha_fin'],
        'dias' => (float) $r['dias'],
        'hora' => $r['hora'],
        'con_goce' => $r['con_goce'] === null ? null : (bool) $r['con_goce'],
        'motivo' => $r['motivo'],
        'tiene_archivo' => (bool) $r['archivo'],
        'archivo_es_pdf' => $r['archivo'] ? str_ends_with($r['archivo'], '.pdf') : false,
        'estado' => $r['estado'],
        'respuesta' => $r['respuesta'],
        'creado_ms' => ms_desde_utc($r['creado_en']),
        'resuelto_ms' => $r['resuelto_en'] ? ms_desde_utc($r['resuelto_en']) : null,
    ];
    if ($admin) {
        $out['empleado'] = [
            'id' => (int) $r['empleado_id'], 'nombre' => $r['empleado_nombre'], 'numero' => $r['numero_empleado'],
            'departamento' => $r['departamento'] ?? null, 'unidad' => $r['unidad'] ?? null,
        ];
        $out['resuelto_por'] = $r['admin_nombre'] ?? null;
        $out['checada_id'] = $r['checada_id'] ? (int) $r['checada_id'] : null;
    }
    return $out;
}

/** Texto corto de las fechas: «12 – 16 ene» o «12 ene, 9:30». */
function fechas_solicitud_txt(array $s): string
{
    $meses = ['', 'ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
    $f = fn(string $ymd) => (int) substr($ymd, 8, 2) . ' ' . $meses[(int) substr($ymd, 5, 2)];
    $txt = $s['fecha_inicio'] === $s['fecha_fin'] ? $f($s['fecha_inicio']) : $f($s['fecha_inicio']) . ' al ' . $f($s['fecha_fin']);
    return $txt . ($s['hora'] ? ', ' . $s['hora'] : '');
}
