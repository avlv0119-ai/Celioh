<?php
/** Datos que la app guarda para funcionar sin internet. */
declare(strict_types=1);

require_once __DIR__ . '/webauthn.php';

function sede_publica(?array $s): ?array
{
    if (!$s) {
        return null;
    }
    return [
        'id' => (int) $s['id'],
        'nombre' => $s['nombre'],
        'ciudad' => $s['ciudad'],
        'latitud' => (float) $s['latitud'],
        'longitud' => (float) $s['longitud'],
        'radio_metros' => (int) $s['radio_metros'],
        'zona_horaria' => $s['zona_horaria'],
        'pedir_foto' => !empty($s['pedir_foto']),
    ];
}

/**
 * Turno de cada día laboral: [dow => {entrada, salida, comida_min, cruza_medianoche}].
 * Si el horario no tiene "semana", todos sus días usan las horas base.
 */
function semana_de(array $h): array
{
    $semana = [];
    $json = !empty($h['semana']) ? json_decode((string) $h['semana'], true) : null;
    if (is_array($json)) {
        foreach ($json as $dow => $t) {
            $dow = (int) $dow;
            if ($dow < 1 || $dow > 7 || !is_array($t) || empty($t['entrada']) || empty($t['salida'])) {
                continue;
            }
            $semana[$dow] = [
                'entrada' => substr((string) $t['entrada'], 0, 5),
                'salida' => substr((string) $t['salida'], 0, 5),
                'comida_min' => (int) ($t['comida_min'] ?? 0),
            ];
        }
    }
    if (!$semana) {
        foreach (array_filter(explode(',', (string) $h['dias']), 'strlen') as $dow) {
            $semana[(int) $dow] = [
                'entrada' => substr((string) $h['hora_entrada'], 0, 5),
                'salida' => substr((string) $h['hora_salida'], 0, 5),
                'comida_min' => (int) $h['comida_min'],
            ];
        }
    }
    ksort($semana);
    foreach ($semana as &$t) {
        $t['cruza_medianoche'] = $t['salida'] <= $t['entrada'];
    }
    return $semana;
}

function horario_publico(?array $h): ?array
{
    if (!$h) {
        return null;
    }
    $semana = semana_de($h);
    $primero = $semana ? reset($semana) : ['entrada' => substr($h['hora_entrada'], 0, 5), 'salida' => substr($h['hora_salida'], 0, 5), 'comida_min' => (int) $h['comida_min'], 'cruza_medianoche' => false];
    $distintos = count(array_unique(array_map(fn($t) => $t['entrada'] . $t['salida'] . $t['comida_min'], $semana))) > 1;
    return [
        'id' => (int) $h['id'],
        'nombre' => $h['nombre'],
        // Campos base (compatibilidad): el turno del primer día laboral
        'hora_entrada' => $primero['entrada'],
        'hora_salida' => $primero['salida'],
        'comida_min' => $primero['comida_min'],
        'cruza_medianoche' => $primero['cruza_medianoche'],
        'dias' => array_keys($semana),
        'tolerancia_min' => (int) $h['tolerancia_min'],
        'semana' => (object) $semana,     // {"1": {...}, "6": {...}}
        'por_dia' => $distintos,          // true si algún día tiene horas distintas
    ];
}

/** ¿Se pide selfie al checar? En sitio: si su sede lo pide; en home office: si la empresa lo pide. */
function pide_foto(array $emp, ?array $sede, array $conf): bool
{
    if ($emp['modalidad'] === 'sitio') {
        return $sede && !empty($sede['pedir_foto']);
    }
    return ($conf['foto_home_office'] ?? '0') === '1';
}

function sede_de(array $emp): ?array
{
    if (empty($emp['sede_id'])) {
        return null;
    }
    return fila('SELECT * FROM sedes WHERE id = ? AND organizacion_id = ? AND activo = 1', [$emp['sede_id'], $emp['organizacion_id']]);
}

function datos_perfil(array $emp): array
{
    $sede = sede_de($emp);
    $horario = $emp['horario_id']
        ? fila('SELECT * FROM horarios WHERE id = ? AND organizacion_id = ?', [$emp['horario_id'], $emp['organizacion_id']])
        : null;
    $conf = config_org((int) $emp['organizacion_id']);
    $tzOrg = zona_valida($emp['org_zona'] ?? null);
    $tz = zona_valida($sede['zona_horaria'] ?? null, $tzOrg);
    $creds = filas('SELECT credencial_id FROM credenciales_biometricas WHERE empleado_id = ?', [$emp['id']]);

    return [
        'empleado' => [
            'id' => (int) $emp['id'],
            'numero' => $emp['numero_empleado'],
            'nombre' => $emp['nombre'],
            'departamento' => $emp['departamento'],
            'modalidad' => $emp['modalidad'],
            'puesto' => $emp['puesto'] ?? null,
            'unidad' => $emp['unidad'] ?? null,
            'fecha_ingreso' => $emp['fecha_ingreso'] ?? null,
        ],
        'organizacion' => ['codigo' => $emp['org_codigo'], 'nombre' => $emp['org_nombre']],
        'sede' => sede_publica($sede),
        'horario' => horario_publico($horario),
        'zona_horaria' => $tz,
        'politicas' => [
            'biometria' => $conf['biometria'],
            'pedir_foto' => pide_foto($emp, $sede, $conf),
            'precision_max_m' => (int) $conf['precision_max_m'],
            'tolerancia_reloj_min' => (int) $conf['tolerancia_reloj_min'],
        ],
        'corte' => info_corte($conf, $tzOrg),
        'push' => ['vapid_publica' => (string) cfg('vapid.publica', '')],
        'webauthn' => [
            'rp_id' => webauthn_rp_id(),
            'credenciales' => array_column($creds, 'credencial_id'),
        ],
    ];
}
