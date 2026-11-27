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

/**
 * Puntualidad de una entrada frente al horario.
 * Devuelve [fecha_programada, minutos_vs_hora_entrada (negativo = antes), es_dia_programado].
 * Es retardo si los minutos superan la tolerancia del horario.
 */
function evaluar_entrada(int $entradaMs, string $tz, ?array $horario): array
{
    $local = utc_desde_ms($entradaMs)->setTimezone(new DateTimeZone($tz));
    $fecha = $local->format('Y-m-d');
    if (!$horario) {
        return [$fecha, null, false];
    }
    $diff = ((int) $local->format('H') * 60 + (int) $local->format('i')) - minutos_de($horario['hora_entrada']);
    if ($diff > 720) { $diff -= 1440; $fecha = $local->modify('+1 day')->format('Y-m-d'); }   // llegó antes de medianoche para el turno de mañana
    if ($diff <= -720) { $diff += 1440; $fecha = $local->modify('-1 day')->format('Y-m-d'); } // llegó después de medianoche para el turno de ayer
    $dia = (int) (new DateTimeImmutable($fecha, new DateTimeZone($tz)))->format('N');
    $programado = in_array($dia, $horario['dias'], true);
    return [$fecha, $diff, $programado];
}
