<?php
/**
 * Calendario laboral: días de descanso obligatorio (LFT art. 74), días
 * laborables según el horario de cada persona y días de vacaciones por
 * antigüedad (LFT art. 76, reforma 2023 «vacaciones dignas»).
 */
declare(strict_types=1);

require_once __DIR__ . '/perfil.php';
require_once __DIR__ . '/jornada.php';

/** N-ésimo lunes de un mes («primer lunes de febrero», «tercer lunes de marzo»). */
function enesimo_lunes(int $anio, int $mes, int $n): string
{
    $d = new DateTimeImmutable(sprintf('%04d-%02d-01', $anio, $mes));
    $desfase = (8 - (int) $d->format('N')) % 7; // días hasta el primer lunes
    return $d->modify('+' . ($desfase + 7 * ($n - 1)) . ' days')->format('Y-m-d');
}

/**
 * Días de descanso obligatorio de un año: [Y-m-d => nombre].
 * Incluye el 1 de octubre de cada seis años (cambio de Presidente: 2024, 2030…)
 * y los días extra que la empresa capture en Configuración (festivos_extra).
 */
function festivos(int $anio, string $extra = ''): array
{
    $f = [
        "{$anio}-01-01" => 'Año Nuevo',
        enesimo_lunes($anio, 2, 1) => 'Día de la Constitución',
        enesimo_lunes($anio, 3, 3) => 'Natalicio de Benito Juárez',
        "{$anio}-05-01" => 'Día del Trabajo',
        "{$anio}-09-16" => 'Día de la Independencia',
        enesimo_lunes($anio, 11, 3) => 'Día de la Revolución',
        "{$anio}-12-25" => 'Navidad',
    ];
    if ($anio >= 2024 && ($anio - 2024) % 6 === 0) {
        $f["{$anio}-10-01"] = 'Transmisión del Poder Ejecutivo Federal';
    }
    foreach (array_filter(array_map('trim', explode(',', $extra))) as $d) {
        if (preg_match('/^' . $anio . '-\d{2}-\d{2}$/', $d)) {
            $f[$d] = $f[$d] ?? 'Día de descanso de la empresa';
        }
    }
    ksort($f);
    return $f;
}

/** Festivos entre dos fechas (incluidas). */
function festivos_entre(string $desde, string $hasta, string $extra = ''): array
{
    $out = [];
    for ($a = (int) substr($desde, 0, 4); $a <= (int) substr($hasta, 0, 4); $a++) {
        foreach (festivos($a, $extra) as $d => $n) {
            if ($d >= $desde && $d <= $hasta) {
                $out[$d] = $n;
            }
        }
    }
    return $out;
}

/** Semana laboral de una persona [dow => turno]; sin horario: lunes a viernes 9 a 6. */
function semana_laboral(?array $horario): array
{
    if ($horario) {
        $s = semana_de($horario);
        if ($s) {
            return $s;
        }
    }
    $t = ['entrada' => '09:00', 'salida' => '18:00', 'comida_min' => 60];
    return [1 => $t, 2 => $t, 3 => $t, 4 => $t, 5 => $t];
}

/** Días laborables entre dos fechas: los de su horario, sin festivos. */
function dias_laborables(string $desde, string $hasta, array $semana, array $festivos): array
{
    $dias = [];
    $d = new DateTimeImmutable($desde);
    $fin = new DateTimeImmutable($hasta);
    for ($i = 0; $d <= $fin && $i < 400; $i++, $d = $d->modify('+1 day')) {
        $ymd = $d->format('Y-m-d');
        if (isset($semana[(int) $d->format('N')]) && !isset($festivos[$ymd])) {
            $dias[] = $ymd;
        }
    }
    return $dias;
}

/** Días de vacaciones que da el año de servicio número $anio (LFT art. 76). */
function dias_vacaciones_por_anio(int $anio): int
{
    if ($anio < 1) {
        return 0;
    }
    if ($anio <= 5) {
        return 10 + 2 * $anio; // 12, 14, 16, 18, 20
    }
    return 22 + 2 * intdiv($anio - 6, 5); // 6–10: 22, 11–15: 24, 16–20: 26…
}

/** Aniversario número $n a partir de la fecha de ingreso (29 de febrero → 28 en años no bisiestos). */
function aniversario(string $ingreso, int $n): string
{
    [$a, $m, $d] = array_map('intval', explode('-', $ingreso));
    $anio = $a + $n;
    $ultimo = (int) (new DateTimeImmutable(sprintf('%04d-%02d-01', $anio, $m)))->format('t');
    return sprintf('%04d-%02d-%02d', $anio, $m, min($d, $ultimo));
}
