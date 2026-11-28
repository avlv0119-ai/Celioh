<?php
/**
 * Configuración de la empresa: corte de nómina, recordatorio, tolerancias y biometría.
 * GET → { configuracion, organizacion, servidor: { push, webauthn } }
 * PUT { corte_dia, corte_hora, recordatorio_hora, tolerancia_reloj_min, precision_max_m, biometria, nombre, codigo, zona_horaria }
 *
 * codigo: el que escriben los colaboradores al iniciar sesión (2 a 30 letras
 * minúsculas, números o guion). El anterior se sigue aceptando en el login.
 */
require __DIR__ . '/../lib/bootstrap.php';
require __DIR__ . '/../lib/webpush.php';

$m = metodo('GET', 'PUT');
$admin = requerir_admin();
$org = (int) $admin['organizacion_id'];

function vista_config(int $org): array
{
    $c = config_org($org);
    $o = fila('SELECT nombre, codigo, zona_horaria FROM organizaciones WHERE id = ?', [$org]);
    return [
        'configuracion' => [
            'corte_dia' => (int) $c['corte_dia'],
            'corte_hora' => $c['corte_hora'],
            'recordatorio_hora' => $c['recordatorio_hora'],
            'tolerancia_reloj_min' => (int) $c['tolerancia_reloj_min'],
            'precision_max_m' => (int) $c['precision_max_m'],
            'biometria' => $c['biometria'],
            'ultimo_recordatorio' => $c['ultimo_recordatorio'],
            'foto_home_office' => ($c['foto_home_office'] ?? '0') === '1',
            'extra_minimo_min' => (int) ($c['extra_minimo_min'] ?? 30),
            'festivos_extra' => array_values(array_filter(explode(',', (string) ($c['festivos_extra'] ?? '')))),
            'vacaciones_desde' => $c['vacaciones_desde'] ?? null,
        ],
        'corte' => info_corte($c, zona_valida($o['zona_horaria'])),
        'organizacion' => $o,
        'servidor' => [
            'push' => wp_configurado(),
            'webauthn_rp_id' => (string) cfg('webauthn.rp_id', ''),
        ],
    ];
}

if ($m === 'GET') {
    responder(vista_config($org));
}

$d = cuerpo_json();
$antes = vista_config($org);
$cambios = [];

if (isset($d['corte_dia'])) {
    $v = (int) $d['corte_dia'];
    if ($v < 1 || $v > 7) fallar('Día de corte inválido.', 422, ['campo' => 'corte_dia']);
    $cambios['corte_dia'] = (string) $v;
}
foreach (['corte_hora', 'recordatorio_hora'] as $k) {
    if (isset($d[$k])) {
        $v = hora_hhmm((string) $d[$k]);
        if (!$v) fallar('Hora inválida (HH:MM).', 422, ['campo' => $k]);
        $cambios[$k] = $v;
    }
}
if (isset($d['tolerancia_reloj_min'])) {
    $cambios['tolerancia_reloj_min'] = (string) (int) numero($d, 'tolerancia_reloj_min', 1, 120);
}
if (isset($d['precision_max_m'])) {
    $cambios['precision_max_m'] = (string) (int) numero($d, 'precision_max_m', 10, 1000);
}
if (isset($d['biometria'])) {
    if (!in_array($d['biometria'], ['opcional', 'requerida'], true)) fallar('Valor de biometría inválido.', 422, ['campo' => 'biometria']);
    $cambios['biometria'] = $d['biometria'];
}
if (isset($d['foto_home_office'])) {
    $cambios['foto_home_office'] = $d['foto_home_office'] ? '1' : '0';
}
if (isset($d['extra_minimo_min'])) {
    $cambios['extra_minimo_min'] = (string) (int) numero($d, 'extra_minimo_min', 0, 120);
}
if (isset($d['festivos_extra'])) {
    $fs = array_values(array_unique(array_filter(array_map(fn($f) => fecha_ymd((string) $f), (array) $d['festivos_extra']))));
    sort($fs);
    if (count($fs) > 20) {
        fallar('Máximo 20 días de descanso propios.', 422, ['campo' => 'festivos_extra']);
    }
    $cambios['festivos_extra'] = implode(',', $fs);
}
$hora = $cambios['recordatorio_hora'] ?? $antes['configuracion']['recordatorio_hora'];
$corte = $cambios['corte_hora'] ?? $antes['configuracion']['corte_hora'];
if ($hora >= $corte) {
    fallar('El recordatorio debe ser antes de la hora del corte.', 422, ['campo' => 'recordatorio_hora']);
}

// Código de login: se valida antes de guardar nada
$codigoNuevo = null;
if (isset($d['codigo'])) {
    $codigo = strtolower(trim((string) $d['codigo']));
    if (!preg_match(CODIGO_EMPRESA, $codigo)) {
        fallar('El código debe tener de 2 a 30 letras minúsculas, números o guion (sin espacios ni acentos).', 422, ['campo' => 'codigo']);
    }
    if ($codigo !== $antes['organizacion']['codigo']) {
        if (valor('SELECT 1 FROM organizaciones WHERE codigo = ? AND id <> ?', [$codigo, $org])) {
            fallar('Ese código ya lo usa otra empresa. Elige otro.', 409, ['campo' => 'codigo']);
        }
        $codigoNuevo = $codigo;
    }
}
$nombre = isset($d['nombre']) ? texto($d, 'nombre', 150, true) : null;
if (isset($d['zona_horaria']) && !in_array($d['zona_horaria'], DateTimeZone::listIdentifiers(), true)) {
    fallar('Zona horaria inválida.', 422, ['campo' => 'zona_horaria']);
}

foreach ($cambios as $k => $v) {
    guardar_config($org, $k, $v);
}
if ($nombre !== null) {
    q('UPDATE organizaciones SET nombre = ? WHERE id = ?', [$nombre, $org]);
}
if ($codigoNuevo !== null) {
    $actual = $antes['organizacion']['codigo'];
    q('UPDATE organizaciones SET codigo = ? WHERE id = ?', [$codigoNuevo, $org]);
    // El código anterior sigue entrando (sesiones que se renuevan, links viejos)
    $previos = array_filter(explode(',', (string) (config_org($org)['codigos_anteriores'] ?? '')));
    $previos = array_values(array_diff(array_unique(array_merge($previos, [$actual])), [$codigoNuevo]));
    while (strlen(implode(',', $previos)) > 255) {
        array_shift($previos);
    }
    guardar_config($org, 'codigos_anteriores', implode(',', $previos));
}
if (isset($d['zona_horaria'])) {
    q('UPDATE organizaciones SET zona_horaria = ? WHERE id = ?', [$d['zona_horaria'], $org]);
}

$despues = vista_config($org);
auditar($org, 'admin', (int) $admin['id'], $admin['nombre'], 'configuracion.editar', 'configuracion', null,
    texto($d, 'motivo', 500), $antes['configuracion'] + ['organizacion' => $antes['organizacion']],
    $despues['configuracion'] + ['organizacion' => $despues['organizacion']]);
responder($despues);
