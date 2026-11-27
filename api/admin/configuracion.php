<?php
/**
 * Configuración de la empresa: corte de nómina, recordatorio, tolerancias y biometría.
 * GET → { configuracion, organizacion, servidor: { push, webauthn } }
 * PUT { corte_dia, corte_hora, recordatorio_hora, tolerancia_reloj_min, precision_max_m, biometria, nombre, zona_horaria }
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
$hora = $cambios['recordatorio_hora'] ?? $antes['configuracion']['recordatorio_hora'];
$corte = $cambios['corte_hora'] ?? $antes['configuracion']['corte_hora'];
if ($hora >= $corte) {
    fallar('El recordatorio debe ser antes de la hora del corte.', 422, ['campo' => 'recordatorio_hora']);
}

foreach ($cambios as $k => $v) {
    guardar_config($org, $k, $v);
}
if (isset($d['nombre'])) {
    q('UPDATE organizaciones SET nombre = ? WHERE id = ?', [texto($d, 'nombre', 150, true), $org]);
}
if (isset($d['zona_horaria'])) {
    if (!in_array($d['zona_horaria'], DateTimeZone::listIdentifiers(), true)) fallar('Zona horaria inválida.', 422, ['campo' => 'zona_horaria']);
    q('UPDATE organizaciones SET zona_horaria = ? WHERE id = ?', [$d['zona_horaria'], $org]);
}

$despues = vista_config($org);
auditar($org, 'admin', (int) $admin['id'], $admin['nombre'], 'configuracion.editar', 'configuracion', null,
    texto($d, 'motivo', 500), $antes['configuracion'] + ['organizacion' => $antes['organizacion']],
    $despues['configuracion'] + ['organizacion' => $despues['organizacion']]);
responder($despues);
