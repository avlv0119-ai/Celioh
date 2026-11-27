<?php
/**
 * Correcciones auditadas. La checada original NUNCA se modifica.
 * POST { checada_id, accion: "ajustar", tipo, fecha_hora: "YYYY-MM-DDTHH:MM", motivo }
 * POST { checada_id, accion: "anular", motivo }
 * POST { accion: "agregar", empleado_id, tipo, fecha_hora, motivo }   (checada olvidada)
 * La fecha_hora se interpreta en la zona horaria de la checada (o de la sede del colaborador).
 */
require __DIR__ . '/../lib/bootstrap.php';
require __DIR__ . '/../lib/checadas.php';
require __DIR__ . '/../lib/perfil.php';
require __DIR__ . '/../lib/avisos.php';

metodo('POST');
$admin = requerir_admin();
$org = (int) $admin['organizacion_id'];
$d = cuerpo_json();
$accion = (string) ($d['accion'] ?? '');
if (!in_array($accion, ['ajustar', 'anular', 'agregar'], true)) {
    fallar('Acción no válida.', 422);
}
$motivo = (string) texto($d, 'motivo', 500, true);
if (mb_strlen($motivo) < 5) {
    fallar('Escribe un motivo claro (mínimo 5 caracteres).', 422, ['campo' => 'motivo']);
}

function leer_fecha_hora(array $d, string $tz): DateTimeImmutable
{
    $v = (string) ($d['fecha_hora'] ?? '');
    if (!preg_match('/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/', $v)) {
        fallar('Fecha y hora inválidas.', 422, ['campo' => 'fecha_hora']);
    }
    $local = DateTimeImmutable::createFromFormat('Y-m-d\TH:i', $v, new DateTimeZone($tz));
    if (!$local) {
        fallar('Fecha y hora inválidas.', 422, ['campo' => 'fecha_hora']);
    }
    if ($local->getTimestamp() > time() + 300) {
        fallar('No se pueden registrar checadas en el futuro.', 422, ['campo' => 'fecha_hora']);
    }
    return $local;
}

function leer_tipo(array $d): string
{
    $t = (string) ($d['tipo'] ?? '');
    if (!in_array($t, TIPOS_CHECADA, true)) {
        fallar('Tipo de checada inválido.', 422, ['campo' => 'tipo']);
    }
    return $t;
}

db()->beginTransaction();

if ($accion === 'agregar') {
    $emp = fila(
        'SELECT e.*, o.zona_horaria AS org_zona FROM empleados e JOIN organizaciones o ON o.id = e.organizacion_id
          WHERE e.id = ? AND e.organizacion_id = ?',
        [(int) ($d['empleado_id'] ?? 0), $org]
    );
    if (!$emp) {
        fallar('Colaborador no encontrado.', 404);
    }
    $sede = sede_de($emp);
    $tz = zona_valida($sede['zona_horaria'] ?? null, zona_valida($emp['org_zona']));
    $tipo = leer_tipo($d);
    $local = leer_fecha_hora($d, $tz);
    $utc = $local->setTimezone(new DateTimeZone('UTC'));
    $conf = config_org($org);
    $corte = corte_siguiente($utc, (int) $conf['corte_dia'], (string) $conf['corte_hora'], zona_valida($emp['org_zona']));
    $uuid = sprintf('%s-%s-4%s-%s%s-%s', bin2hex(random_bytes(4)), bin2hex(random_bytes(2)), substr(bin2hex(random_bytes(2)), 1),
        dechex(8 + random_int(0, 3)), substr(bin2hex(random_bytes(2)), 1), bin2hex(random_bytes(6)));
    q(
        "INSERT INTO checadas (uuid, organizacion_id, empleado_id, sede_id, tipo, ocurrida_utc, zona_horaria, fecha_local,
            ts_dispositivo_ms, modalidad, fuera_radio, verificacion, sospechosa, fuera_de_corte, corte_aplicable_utc, origen, recibida_utc)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'ninguna', 0, ?, ?, 'admin', UTC_TIMESTAMP(3))",
        [$uuid, $org, $emp['id'], $sede['id'] ?? null, $tipo, $utc->format('Y-m-d H:i:s.v'), $tz, $local->format('Y-m-d'),
         (int) $utc->format('U') * 1000, $emp['modalidad'], time() > $corte->getTimestamp() ? 1 : 0, $corte->format('Y-m-d H:i:s')]
    );
    $checadaId = (int) db()->lastInsertId();
    q(
        'INSERT INTO correcciones (organizacion_id, checada_id, accion, tipo_nuevo, ocurrida_utc_nueva, fecha_local_nueva, motivo, admin_id)
         VALUES (?, ?, ?, NULL, NULL, NULL, ?, ?)',
        [$org, $checadaId, 'agregar', $motivo, $admin['id']]
    );
    $despues = ['empleado_id' => (int) $emp['id'], 'tipo' => $tipo, 'fecha_hora_local' => $local->format('Y-m-d H:i'), 'zona_horaria' => $tz];
    auditar($org, 'admin', (int) $admin['id'], $admin['nombre'], 'checada.agregar', 'checada', $checadaId, $motivo, null, $despues);
} else {
    $checadaId = (int) ($d['checada_id'] ?? 0);
    $actual = checadas_efectivas('c.id = ? AND c.organizacion_id = ?', [$checadaId, $org]);
    if (!$actual) {
        fallar('Checada no encontrada.', 404);
    }
    $actual = $actual[0];
    $antes = [
        'tipo' => $actual['tipo_ef'],
        'ocurrida_ms' => ms_desde_utc($actual['ocurrida_ef']),
        'anulada' => $actual['corr_accion'] === 'anular',
    ];
    if ($accion === 'anular') {
        q(
            'INSERT INTO correcciones (organizacion_id, checada_id, accion, motivo, admin_id) VALUES (?, ?, ?, ?, ?)',
            [$org, $checadaId, 'anular', $motivo, $admin['id']]
        );
        $despues = ['anulada' => true];
    } else {
        $tipo = leer_tipo($d);
        $local = leer_fecha_hora($d, $actual['zona_horaria']);
        $utc = $local->setTimezone(new DateTimeZone('UTC'));
        q(
            'INSERT INTO correcciones (organizacion_id, checada_id, accion, tipo_nuevo, ocurrida_utc_nueva, fecha_local_nueva, motivo, admin_id)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
            [$org, $checadaId, 'ajustar', $tipo, $utc->format('Y-m-d H:i:s.v'), $local->format('Y-m-d'), $motivo, $admin['id']]
        );
        $despues = ['tipo' => $tipo, 'ocurrida_ms' => (int) $utc->format('U') * 1000, 'fecha_hora_local' => $local->format('Y-m-d H:i')];
    }
    auditar($org, 'admin', (int) $admin['id'], $admin['nombre'], 'checada.' . $accion, 'checada', $checadaId, $motivo, $antes, $despues);
}

db()->commit();
$r = checadas_efectivas('c.id = ? AND c.organizacion_id = ?', [$checadaId, $org]);

// Aviso automático al colaborador: transparencia sobre cualquier cambio a su registro
$f = $r[0];
$tzAviso = $f['zona_horaria'];
$nombreTipo = ['entrada' => 'entrada', 'salida_comer' => 'salida a comer', 'regreso_comer' => 'regreso de comer', 'salida' => 'salida'];
$cuando = fn(string $mysqlUtc) => fecha_hora_es(ms_desde_utc($mysqlUtc), $tzAviso);
if ($accion === 'agregar') {
    aviso_de_correccion($org, (int) $f['empleado_id'], 'RH agregó una checada a tu registro',
        'Se registró tu ' . $nombreTipo[$f['tipo']] . ' del ' . $cuando($f['ocurrida_utc']) . ".\nMotivo: {$motivo}", (int) $admin['id']);
} elseif ($accion === 'anular') {
    aviso_de_correccion($org, (int) $f['empleado_id'], 'RH anuló una de tus checadas',
        'Tu ' . $nombreTipo[$f['tipo']] . ' del ' . $cuando($f['ocurrida_utc']) . " ya no cuenta. El registro original se conserva.\nMotivo: {$motivo}", (int) $admin['id']);
} else {
    aviso_de_correccion($org, (int) $f['empleado_id'], 'RH ajustó una de tus checadas',
        'Tu ' . $nombreTipo[$f['tipo']] . ' del ' . $cuando($f['ocurrida_utc']) . ' quedó como ' . $nombreTipo[$f['tipo_ef']]
        . ' del ' . $cuando($f['ocurrida_ef']) . ". El registro original se conserva.\nMotivo: {$motivo}", (int) $admin['id']);
}

responder(['checada' => formatear_checada($f, true)], 201);
