<?php
/**
 * Horarios fijos (turnos). Si la salida es menor que la entrada, cruza medianoche.
 * GET | POST { nombre, hora_entrada, hora_salida, dias: [1..7], tolerancia_min, comida_min }
 * PUT ?id=N | DELETE ?id=N
 */
require __DIR__ . '/../lib/bootstrap.php';
require __DIR__ . '/../lib/perfil.php';

$m = metodo('GET', 'POST', 'PUT', 'DELETE');
$admin = requerir_admin();
$org = (int) $admin['organizacion_id'];
$id = isset($_GET['id']) ? (int) $_GET['id'] : null;

function campos_horario(array $d): array
{
    $entrada = hora_hhmm($d['hora_entrada'] ?? null);
    $salida = hora_hhmm($d['hora_salida'] ?? null);
    if (!$entrada || !$salida || $entrada === $salida) {
        fallar('Escribe una hora de entrada y una de salida distintas (HH:MM).', 422, ['campo' => 'hora_entrada']);
    }
    $dias = array_values(array_unique(array_filter(array_map('intval', (array) ($d['dias'] ?? [])), fn($x) => $x >= 1 && $x <= 7)));
    sort($dias);
    if (!$dias) {
        fallar('Elige al menos un día laboral.', 422, ['campo' => 'dias']);
    }
    return [
        'nombre' => texto($d, 'nombre', 120, true),
        'hora_entrada' => $entrada,
        'hora_salida' => $salida,
        'dias' => implode(',', $dias),
        'tolerancia_min' => (int) (numero($d, 'tolerancia_min', 0, 120) ?? 10),
        'comida_min' => (int) (numero($d, 'comida_min', 0, 240) ?? 60),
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
        'INSERT INTO horarios (organizacion_id, nombre, hora_entrada, hora_salida, dias, tolerancia_min, comida_min) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [$org, $c['nombre'], $c['hora_entrada'], $c['hora_salida'], $c['dias'], $c['tolerancia_min'], $c['comida_min']]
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
        'UPDATE horarios SET nombre = ?, hora_entrada = ?, hora_salida = ?, dias = ?, tolerancia_min = ?, comida_min = ? WHERE id = ? AND organizacion_id = ?',
        [$c['nombre'], $c['hora_entrada'], $c['hora_salida'], $c['dias'], $c['tolerancia_min'], $c['comida_min'], $id, $org]
    );
    $despues = fila('SELECT * FROM horarios WHERE id = ?', [$id]);
    auditar($org, 'admin', (int) $admin['id'], $admin['nombre'], 'horario.editar', 'horario', $id, null, horario_publico($antes), horario_publico($despues));
    responder(['horario' => horario_publico($despues)]);
}

q('UPDATE horarios SET activo = 0 WHERE id = ? AND organizacion_id = ?', [$id, $org]);
q('UPDATE empleados SET horario_id = NULL WHERE horario_id = ? AND organizacion_id = ?', [$id, $org]);
auditar($org, 'admin', (int) $admin['id'], $admin['nombre'], 'horario.quitar', 'horario', $id, null, horario_publico($antes), null);
responder(['quitado' => true]);
