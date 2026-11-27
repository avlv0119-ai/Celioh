<?php
/**
 * Antitrampa de hora.
 *
 * El teléfono puede checar sin internet, así que la hora de la checada es la
 * del dispositivo. Para detectar relojes manipulados, la app guarda un "ancla"
 * cada vez que habla con el servidor:
 *   ancla_servidor_ms     hora del servidor en ese contacto
 *   ancla_dispositivo_ms  hora del teléfono en ese mismo contacto
 *   ancla_perf_ms         performance.now() en ese contacto (solo si la app no se cerró)
 * y además manda performance.now() de la checada y la hora más alta que el
 * teléfono había visto (max_visto_ms).
 *
 * Nunca se rechaza una checada: solo se marca como sospechosa con su motivo.
 */
declare(strict_types=1);

/**
 * @param array    $c          checada tal como llegó (ts_ms, perf_ms, ancla, max_visto_ms)
 * @param int      $servidorMs hora del servidor al recibir
 * @param int|null $desfaseSync reloj del teléfono − servidor en el momento del envío
 * @param int      $tolMs      tolerancia en ms
 * @return array{0: bool, 1: string[]}
 */
function evaluar_hora(array $c, int $servidorMs, ?int $desfaseSync, int $tolMs): array
{
    $motivos = [];
    $ts = (int) $c['ts_ms'];
    $min = fn(int $ms) => round(abs($ms) / 60000, 1);

    // 1) Hora en el futuro respecto a la recepción en el servidor
    if ($ts > $servidorMs + $tolMs) {
        $motivos[] = 'Hora en el futuro (' . $min($ts - $servidorMs) . ' min después de recibirse)';
    }

    // 2) Reloj del teléfono desfasado al momento de enviar
    if ($desfaseSync !== null && abs($desfaseSync) > $tolMs) {
        $motivos[] = 'Reloj del teléfono desfasado ' . $min($desfaseSync) . ' min al sincronizar';
    }

    $ancla = $c['ancla'] ?? null;
    if (is_array($ancla) && isset($ancla['servidor_ms'], $ancla['dispositivo_ms'])) {
        $aSrv = (int) $ancla['servidor_ms'];
        $aDis = (int) $ancla['dispositivo_ms'];
        $offsetAncla = $aDis - $aSrv;

        // 3) La checada se tomó después del último contacto, así que su hora no puede ser anterior
        if ($ts < $aDis - $tolMs) {
            $motivos[] = 'Hora anterior al último contacto con el servidor (' . $min($aDis - $ts) . ' min antes)';
        }

        // 4) Tiempo transcurrido medido con performance.now() (reloj monotónico).
        //    Solo puede quedarse corto (si el teléfono se durmió), nunca adelantarse;
        //    por eso solo se marca cuando la hora del teléfono va DETRÁS de lo esperado.
        if (isset($ancla['perf_ms'], $c['perf_ms']) && $ancla['perf_ms'] !== null && $c['perf_ms'] !== null
            && (float) $c['perf_ms'] >= (float) $ancla['perf_ms']) {
            $esperado = $aDis + (int) round((float) $c['perf_ms'] - (float) $ancla['perf_ms']);
            if ($ts < $esperado - $tolMs) {
                $motivos[] = 'La hora del teléfono no cuadra con el tiempo transcurrido (' . $min($esperado - $ts) . ' min atrás)';
            }
        }

        // 5) El reloj cambió entre el último contacto y el envío
        if ($desfaseSync !== null && abs($desfaseSync - $offsetAncla) > $tolMs) {
            $motivos[] = 'El reloj del teléfono cambió ' . $min($desfaseSync - $offsetAncla) . ' min entre el último contacto y el envío';
        }
    }

    // 6) El teléfono ya había visto una hora mayor: el reloj retrocedió
    if (isset($c['max_visto_ms']) && is_numeric($c['max_visto_ms']) && $ts < (int) $c['max_visto_ms'] - $tolMs) {
        $motivos[] = 'El reloj del teléfono retrocedió ' . $min((int) $c['max_visto_ms'] - $ts) . ' min';
    }

    return [count($motivos) > 0, $motivos];
}
