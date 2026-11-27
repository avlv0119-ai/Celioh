<?php
/**
 * Horarios fijos (turnos). Si la salida es menor que la entrada, cruza medianoche.
 * GET | POST { nombre, tolerancia_min, semana: { "1": {entrada, salida, comida_min}, … } }
 *            (o la forma uniforme: hora_entrada, hora_salida, dias: [1..7], comida_min)
 * PUT ?id=N | DELETE ?id=N
 */
require __DIR__ . '/../lib/bootstrap.php';
require __DIR__ . '/../lib/perfil.php';

$m = metodo('GET', 'POST', 'PUT', 'DELETE');
$admin = requerir_admin();
$org = (int) $admin['organizacion_id'];
$id = isset($_GET['id']) ? (int) $_GET['id'] : null;

/**
 * Acepta dos formas:
 *  - uniforme: { hora_entrada, hora_salida, dias: [1..7], comida_min }
 *  - por día:  { semana: { "1": {entrada, salida, comida_min}, "6": {...} } }
 */
function campos_horario(array $d): array
{
    $nombre = texto($d, 'nombre', 120, true);
    $tolerancia = (int) (numero($d, 'tolerancia_min', 0, 120) ?? 10);
    $semana = [];
    if (isset($d['semana']) && is_array($d['semana'])) {
        foreach ($d['semana'] as $dow => $t) {
            $dow = (int) $dow;
            if ($dow < 1 || $dow > 7 || !is_array($t)) {
                continue;
            }
            $entrada = hora_hhmm($t['entrada'] ?? null);
            $salida = hora_hhmm($t['salida'] ?? null);
            if (!$entrada || !$salida || $entrada === $salida) {
                fallar('Revisa las horas del ' . ['', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'][$dow] . ': entrada y salida deben ser distintas (HH:MM).', 422, ['campo' => 'semana']);
            }
            $comida = (int) ($t['comida_min'] ?? 0);
            if ($comida < 0 || $comida > 240) {
                fallar('La comida debe ser de 0 a 240 minutos.', 422, ['campo' => 'semana']);
            }
            $semana[$dow] = ['entrada' => $entrada, 'salida' => $salida, 'comida_min' => $comida];
        }
    } else {
        $entrada = hora_hhmm($d['hora_entrada'] ?? null);
        $salida = hora_hhmm($d['hora_salida'] ?? null);
        if (!$entrada || !$salida || $entrada === $salida) {
            fallar('Escribe una hora de entrada y una de salida distintas (HH:MM).', 422, ['campo' => 'hora_entrada']);
        }
        $comida = (int) (numero($d, 'comida_min', 0, 240) ?? 60);
        foreach ((array) ($d['dias'] ?? []) as $dow) {
            $dow = (int) $dow;
            if ($dow >= 1 && $dow <= 7) {
                $semana[$dow] = ['entrada' => $entrada, 'salida' => $salida, 'comida_min' => $comida];
            }
        }
    }
    if (!$semana) {
        fallar('Elige al menos un día laboral.', 422, ['campo' => 'dias']);
    }
    ksort($semana);
    $primero = reset($semana);
    return [
        'nombre' => $nombre,
        'hora_entrada' => $primero['entrada'],
        'hora_salida' => $primero['salida'],
        'dias' => implode(',', array_keys($semana)),
        'tolerancia_min' => $tolerancia,
        'comida_min' => $primero['comida_min'],
        'semana' => json_encode($semana, JSON_FORCE_OBJECT),
    ];
}

if ($m === 'GET') {
    $lista = filas(
        'SELECT h.*, (SELECT COUNT(*) FROM empleados e WHERE e.horario_id = h.id AND e.activo = 1) AS colaboradores
           FROM horarios h WHERE h.organizacion_id = ? AND h.activo = 1 ORDER BY h.hora_entrada',
        [$org]
    );
    responder(['horarios' => array_map(fn($h) => horario_publico($h) + ['colaboradores' => (int) $h['colaboradores']], $lista)]);
}

if ($m === 'POST') {
    $c = campos_horario(cuerpo_json());
    q(
        'INSERT INTO horarios (organizacion_id, nombre, hora_entrada, hora_salida, dias, tolerancia_min, comida_min, semana) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [$org, $c['nombre'], $c['hora_entrada'], $c['hora_salida'], $c['dias'], $c['tolerancia_min'], $c['comida_min'], $c['semana']]
    );
    $nuevo = fila('SELECT * FROM horarios WHERE id = ?', [db()->lastInsertId()]);
    auditar($org, 'admin', (int) $admin['id'], $admin['nombre'], 'horario.crear', 'horario', (int) $nuevo['id'], null, null, horario_publico($nuevo));
    responder(['horario' => horario_publico($nuevo)], 201);
}

if ($id === null) {
    fallar('Falta ?id=', 400);
}
$antes = fila('SELECT * FROM horarios WHERE id = ? AND organizacion_id = ? AND activo = 1', [$id, $org]);
if (!$antes) {
    fallar('Horario no encontrado.', 404);
}

if ($m === 'PUT') {
    $c = campos_horario(cuerpo_json());
    q(
        'UPDATE horarios SET nombre = ?, hora_entrada = ?, hora_salida = ?, dias = ?, tolerancia_min = ?, comida_min = ?, semana = ? WHERE id = ? AND organizacion_id = ?',
        [$c['nombre'], $c['hora_entrada'], $c['hora_salida'], $c['dias'], $c['tolerancia_min'], $c['comida_min'], $c['semana'], $id, $org]
    );
    $despues = fila('SELECT * FROM horarios WHERE id = ?', [$id]);
    auditar($org, 'admin', (int) $admin['id'], $admin['nombre'], 'horario.editar', 'horario', $id, null, horario_publico($antes), horario_publico($despues));
    responder(['horario' => horario_publico($despues)]);
}

q('UPDATE horarios SET activo = 0 WHERE id = ? AND organizacion_id = ?', [$id, $org]);
q('UPDATE empleados SET horario_id = NULL WHERE horario_id = ? AND organizacion_id = ?', [$id, $org]);
auditar($org, 'admin', (int) $admin['id'], $admin['nombre'], 'horario.quitar', 'horario', $id, null, horario_publico($antes), null);
responder(['quitado' => true]);
