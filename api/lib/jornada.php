<?php
/**
 * Cálculo de jornadas (misma lógica que app/www/js/jornada.js).
 *
 * Una jornada empieza con "entrada" y termina con "salida". Se atribuye al
 * día de la entrada, así que los turnos que cruzan la medianoche cuentan
 * completos en el día en que empezaron. Las comidas no suman horas.
 */
declare(strict_types=1);

const JORNADA_ABIERTA_MAX_MS = 20 * 3600 * 1000;

/**
 * @param array $eventos [{tipo, ms, fecha}] de UN empleado, ordenados, sin anuladas
 * @return array lista de jornadas
 */
function calcular_jornadas(array $eventos, int $ahoraMs): array
{
    $jornadas = [];
    $cur = null;
    $cerrar = function (?array &$cur, bool $incompleta) use (&$jornadas) {
        if ($cur) {
            $cur['incompleta'] = $incompleta;
            $jornadas[] = $cur;
            $cur = null;
        }
    };
    $nueva = fn(array $ev) => [
        'fecha' => $ev['fecha'], 'inicio_ms' => $ev['ms'], 'fin_ms' => null, 'ultimo_ms' => $ev['ms'],
        'estado' => 'trabajando', 'trabajado_ms' => 0, 'comida_ms' => 0, 'abierta' => false, 'incompleta' => false,
        'eventos' => [],
    ];

    foreach ($eventos as $ev) {
        $ms = (int) $ev['ms'];
        switch ($ev['tipo']) {
            case 'entrada':
                if ($cur) {
                    $cerrar($cur, true);
                }
                $cur = $nueva($ev);
                break;
            case 'salida_comer':
                if (!$cur) { $cur = $nueva($ev); $cur['incompleta'] = true; $cur['estado'] = 'comida'; break; }
                if ($cur['estado'] === 'trabajando') { $cur['trabajado_ms'] += $ms - $cur['ultimo_ms']; }
                $cur['estado'] = 'comida';
                break;
            case 'regreso_comer':
                if (!$cur) { $cur = $nueva($ev); $cur['incompleta'] = true; break; }
                if ($cur['estado'] === 'comida') { $cur['comida_ms'] += $ms - $cur['ultimo_ms']; }
                $cur['estado'] = 'trabajando';
                break;
            case 'salida':
                if (!$cur) { $j = $nueva($ev); $j['fin_ms'] = $ms; $j['estado'] = 'terminada'; $j['eventos'][] = $ev; $j['incompleta'] = true; $jornadas[] = $j; continue 2; }
                if ($cur['estado'] === 'trabajando') { $cur['trabajado_ms'] += $ms - $cur['ultimo_ms']; }
                if ($cur['estado'] === 'comida') { $cur['comida_ms'] += $ms - $cur['ultimo_ms']; }
                $cur['fin_ms'] = $ms;
                $cur['estado'] = 'terminada';
                $cur['ultimo_ms'] = $ms;
                $cur['eventos'][] = $ev;
                $inc = $cur['incompleta'];
                $cerrar($cur, $inc);
                continue 2;
        }
        $cur['ultimo_ms'] = $ms;
        $cur['eventos'][] = $ev;
    }
    if ($cur) {
        if ($ahoraMs - $cur['ultimo_ms'] < JORNADA_ABIERTA_MAX_MS) {
            $cur['abierta'] = true;
            if ($cur['estado'] === 'trabajando') {
                $cur['trabajado_ms'] += max(0, $ahoraMs - $cur['ultimo_ms']);
            }
            $jornadas[] = $cur;
        } else {
            $cerrar($cur, true);
        }
    }
    return $jornadas;
}

function minutos_de(string $hhmm): int
{
    [$h, $m] = array_map('intval', explode(':', $hhmm));
    return $h * 60 + $m;
}

/** Turno de un día (1 = lunes … 7 = domingo) o null si no se trabaja. */
function turno_del_dia(array $horario, int $dow): ?array
{
    $sem = (array) $horario['semana'];
    return $sem[$dow] ?? $sem[(string) $dow] ?? null;
}

/** Duración programada del turno en minutos (sin comida). */
function duracion_turno(array $t): int
{
    return max(0, ((minutos_de($t['salida']) - minutos_de($t['entrada']) + 1440) % 1440) - (int) $t['comida_min']);
}

/**
 * Puntualidad de una entrada frente al horario del día que le corresponde.
 * Busca el turno más cercano (ayer, hoy o mañana) para los turnos que cruzan medianoche.
 * Devuelve [fecha_programada, minutos_vs_entrada (negativo = antes), es_dia_programado, turno].
 * Es retardo si los minutos superan la tolerancia del horario.
 */
function evaluar_entrada(int $entradaMs, string $tz, ?array $horario): array
{
    $local = utc_desde_ms($entradaMs)->setTimezone(new DateTimeZone($tz));
    $fecha = $local->format('Y-m-d');
    if (!$horario) {
        return [$fecha, null, false, null];
    }
    $min = (int) $local->format('H') * 60 + (int) $local->format('i');
    $mejor = null;
    foreach ([0, -1, 1] as $off) {
        $dia = $local->modify(($off >= 0 ? '+' : '') . $off . ' day');
        $t = turno_del_dia($horario, (int) $dia->format('N'));
        if (!$t) {
            continue;
        }
        $diff = $min - minutos_de($t['entrada']) - $off * 1440;
        if (abs($diff) <= 720 && ($mejor === null || abs($diff) < abs($mejor[1]))) {
            $mejor = [$dia->format('Y-m-d'), $diff, true, $t];
        }
    }
    return $mejor ?? [$fecha, null, false, null];
}
