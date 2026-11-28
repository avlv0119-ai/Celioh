<?php
/**
 * Sedes con geocerca.
 * GET                         → lista (con número de colaboradores)
 * POST   { nombre, ciudad, latitud, longitud, radio_metros, zona_horaria }
 * PUT    ?id=N { …mismos campos }
 * DELETE ?id=N                → desactiva (si no tiene colaboradores de sitio)
 */
require __DIR__ . '/../lib/bootstrap.php';

$m = metodo('GET', 'POST', 'PUT', 'DELETE');
$admin = requerir_admin();
$org = (int) $admin['organizacion_id'];
$id = isset($_GET['id']) ? (int) $_GET['id'] : null;

function sede_json(array $s): array
{
    return [
        'id' => (int) $s['id'],
        'nombre' => $s['nombre'],
        'ciudad' => $s['ciudad'],
        'latitud' => (float) $s['latitud'],
        'longitud' => (float) $s['longitud'],
        'radio_metros' => (int) $s['radio_metros'],
        'zona_horaria' => $s['zona_horaria'],
        'pedir_foto' => !empty($s['pedir_foto']),
        'activo' => (bool) $s['activo'],
        'colaboradores' => isset($s['colaboradores']) ? (int) $s['colaboradores'] : null,
    ];
}

function campos_sede(array $d): array
{
    $tz = (string) ($d['zona_horaria'] ?? 'America/Monterrey');
    if (!in_array($tz, DateTimeZone::listIdentifiers(), true)) {
        fallar('Zona horaria inválida.', 422, ['campo' => 'zona_horaria']);
    }
    $lat = numero($d, 'latitud', -90, 90);
    $lng = numero($d, 'longitud', -180, 180);
    if ($lat === null || $lng === null) {
        fallar('Elige la ubicación de la sede en el mapa.', 422, ['campo' => 'latitud']);
    }
    $radio = numero($d, 'radio_metros', 20, 5000);
    return [
        'nombre' => texto($d, 'nombre', 120, true),
        'ciudad' => texto($d, 'ciudad', 120),
        'latitud' => round($lat, 7),
        'longitud' => round($lng, 7),
        'radio_metros' => (int) ($radio ?? 150),
        'zona_horaria' => $tz,
        'pedir_foto' => !empty($d['pedir_foto']) ? 1 : 0,
    ];
}

if ($m === 'GET') {
    $lista = filas(
        "SELECT s.*, (SELECT COUNT(*) FROM empleados e WHERE e.sede_id = s.id AND e.activo = 1) AS colaboradores
           FROM sedes s WHERE s.organizacion_id = ? AND s.activo = 1 ORDER BY s.nombre",
        [$org]
    );
    responder(['sedes' => array_map('sede_json', $lista)]);
}

if ($m === 'POST') {
    $c = campos_sede(cuerpo_json());
    q(
        'INSERT INTO sedes (organizacion_id, nombre, ciudad, latitud, longitud, radio_metros, zona_horaria, pedir_foto) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [$org, $c['nombre'], $c['ciudad'], $c['latitud'], $c['longitud'], $c['radio_metros'], $c['zona_horaria'], $c['pedir_foto']]
    );
    $nueva = fila('SELECT * FROM sedes WHERE id = ?', [db()->lastInsertId()]);
    auditar($org, 'admin', (int) $admin['id'], $admin['nombre'], 'sede.crear', 'sede', (int) $nueva['id'], null, null, sede_json($nueva));
    responder(['sede' => sede_json($nueva)], 201);
}

if ($id === null) {
    fallar('Falta ?id=', 400);
}
$antes = fila('SELECT * FROM sedes WHERE id = ? AND organizacion_id = ? AND activo = 1', [$id, $org]);
if (!$antes) {
    fallar('Sede no encontrada.', 404);
}

if ($m === 'PUT') {
    $d = cuerpo_json();
    $c = campos_sede($d);
    q(
        'UPDATE sedes SET nombre = ?, ciudad = ?, latitud = ?, longitud = ?, radio_metros = ?, zona_horaria = ?, pedir_foto = ? WHERE id = ? AND organizacion_id = ?',
        [$c['nombre'], $c['ciudad'], $c['latitud'], $c['longitud'], $c['radio_metros'], $c['zona_horaria'], $c['pedir_foto'], $id, $org]
    );
    $despues = fila('SELECT * FROM sedes WHERE id = ?', [$id]);
    auditar($org, 'admin', (int) $admin['id'], $admin['nombre'], 'sede.editar', 'sede', $id, texto($d, 'motivo', 500), sede_json($antes), sede_json($despues));
    responder(['sede' => sede_json($despues)]);
}

// DELETE
$enUso = (int) valor("SELECT COUNT(*) FROM empleados WHERE sede_id = ? AND activo = 1 AND modalidad = 'sitio'", [$id]);
if ($enUso > 0) {
    fallar("La sede tiene {$enUso} colaborador(es) de sitio. Reasígnalos antes de quitarla.", 409);
}
q('UPDATE sedes SET activo = 0 WHERE id = ? AND organizacion_id = ?', [$id, $org]);
q('UPDATE empleados SET sede_id = NULL WHERE sede_id = ? AND organizacion_id = ?', [$id, $org]);
auditar($org, 'admin', (int) $admin['id'], $admin['nombre'], 'sede.quitar', 'sede', $id, null, sede_json($antes), null);
responder(['quitada' => true]);
