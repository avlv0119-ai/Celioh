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
    ];
}

function horario_publico(?array $h): ?array
{
    if (!$h) {
        return null;
    }
    $entrada = substr($h['hora_entrada'], 0, 5);
    $salida = substr($h['hora_salida'], 0, 5);
    return [
        'id' => (int) $h['id'],
        'nombre' => $h['nombre'],
        'hora_entrada' => $entrada,
        'hora_salida' => $salida,
        'dias' => array_map('intval', array_filter(explode(',', (string) $h['dias']), 'strlen')),
        'tolerancia_min' => (int) $h['tolerancia_min'],
        'comida_min' => (int) $h['comida_min'],
        'cruza_medianoche' => $salida <= $entrada,
    ];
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
        ],
        'organizacion' => ['codigo' => $emp['org_codigo'], 'nombre' => $emp['org_nombre']],
        'sede' => sede_publica($sede),
        'horario' => horario_publico($horario),
        'zona_horaria' => $tz,
        'politicas' => [
            'biometria' => $conf['biometria'],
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
