<?php
/**
 * Administradores del Hub de la empresa (todos tienen acceso completo).
 * GET              → { administradores: [ { id, nombre, correo, activo, bloqueado, ultimo_acceso_ms, yo } ] }
 * POST             { nombre, correo, password }                  → alta
 * PUT  ?id=N       { nombre?, correo?, password?, activo?, desbloquear? }
 *                  Tu propia cuenta: para cambiar correo o contraseña manda también
 *                  password_actual; no puedes desactivarte a ti mismo.
 * Al cambiar la contraseña o desactivar a alguien se cierran sus sesiones
 * (en tu propia cuenta se conserva la sesión actual).
 */
require __DIR__ . '/../lib/bootstrap.php';

$m = metodo('GET', 'POST', 'PUT');
$admin = requerir_admin();
$org = (int) $admin['organizacion_id'];
$yo = (int) $admin['id'];

const PASSWORD_MIN = 8;

function admin_vista(array $a, int $yo): array
{
    return [
        'id' => (int) $a['id'],
        'nombre' => $a['nombre'],
        'correo' => $a['correo'],
        'activo' => (bool) (int) $a['activo'],
        'bloqueado' => minutos_bloqueado($a) > 0,
        'ultimo_acceso_ms' => !empty($a['ultimo_acceso']) ? ms_desde_utc($a['ultimo_acceso']) : null,
        'yo' => (int) $a['id'] === $yo,
    ];
}

function admin_de_org(int $id, int $org): array
{
    $a = fila('SELECT * FROM administradores WHERE id = ? AND organizacion_id = ?', [$id, $org]);
    if (!$a) {
        fallar('Administrador no encontrado.', 404);
    }
    return $a;
}

function correo_valido(array $d): string
{
    $c = strtolower((string) texto($d, 'correo', 190, true));
    if (!filter_var($c, FILTER_VALIDATE_EMAIL)) {
        fallar('Escribe un correo válido.', 422, ['campo' => 'correo']);
    }
    return $c;
}

function password_valida(array $d, string $campo = 'password'): string
{
    $p = (string) ($d[$campo] ?? '');
    if (mb_strlen($p) < PASSWORD_MIN) {
        fallar('La contraseña debe tener al menos ' . PASSWORD_MIN . ' caracteres.', 422, ['campo' => $campo]);
    }
    if (mb_strlen($p) > 200) {
        fallar('La contraseña es demasiado larga.', 422, ['campo' => $campo]);
    }
    return $p;
}

function correo_libre(string $correo, ?int $excepto = null): void
{
    if (valor('SELECT 1 FROM administradores WHERE correo = ?' . ($excepto ? ' AND id <> ?' : ''), $excepto ? [$correo, $excepto] : [$correo])) {
        fallar('Ese correo ya tiene una cuenta de administrador.', 409, ['campo' => 'correo']);
    }
}

/** Lo que se guarda en auditoría: nunca contraseñas ni hashes. */
function admin_auditable(array $a): array
{
    return ['nombre' => $a['nombre'], 'correo' => $a['correo'], 'activo' => (int) $a['activo']];
}

// ---------------------------------------------------------------------------
if ($m === 'GET') {
    $lista = filas(
        "SELECT a.*, (SELECT MAX(x.creado_en) FROM auditoria x
                       WHERE x.organizacion_id = a.organizacion_id AND x.accion = 'admin.iniciar_sesion' AND x.actor_id = a.id) AS ultimo_acceso
           FROM administradores a WHERE a.organizacion_id = ? ORDER BY a.activo DESC, a.nombre",
        [$org]
    );
    responder(['administradores' => array_map(fn($a) => admin_vista($a, $yo), $lista)]);
}

// ---------------------------------------------------------------------------
if ($m === 'POST') {
    $d = cuerpo_json();
    $nombre = (string) texto($d, 'nombre', 120, true);
    $correo = correo_valido($d);
    $password = password_valida($d);
    correo_libre($correo);
    q('INSERT INTO administradores (organizacion_id, correo, nombre, password_hash) VALUES (?, ?, ?, ?)',
        [$org, $correo, $nombre, password_hash($password, PASSWORD_DEFAULT)]);
    $nuevo = admin_de_org((int) db()->lastInsertId(), $org);
    auditar($org, 'admin', $yo, $admin['nombre'], 'administrador.crear', 'administrador', (int) $nuevo['id'], null, null, admin_auditable($nuevo));
    responder(['administrador' => admin_vista($nuevo, $yo)], 201);
}

// ---------------------------------------------------------------------------
$id = isset($_GET['id']) ? (int) $_GET['id'] : 0;
$antes = admin_de_org($id, $org);
$esYo = $id === $yo;
$d = cuerpo_json();
$set = [];
$p = [];
$passwordNueva = false;

if (array_key_exists('nombre', $d)) {
    $set[] = 'nombre = ?';
    $p[] = (string) texto($d, 'nombre', 120, true);
}
$correo = array_key_exists('correo', $d) ? correo_valido($d) : null;
if ($correo !== null && $correo === $antes['correo']) {
    $correo = null;
}
if (isset($d['password']) && $d['password'] !== '') {
    $passwordNueva = password_valida($d);
}
// En tu propia cuenta, cambiar correo o contraseña pide la contraseña actual
if ($esYo && ($correo !== null || $passwordNueva !== false)) {
    if (!password_verify((string) ($d['password_actual'] ?? ''), $antes['password_hash'])) {
        demora_login();
        fallar('La contraseña actual no es correcta.', 422, ['campo' => 'password_actual']);
    }
}
if ($correo !== null) {
    correo_libre($correo, $id);
    $set[] = 'correo = ?';
    $p[] = $correo;
}
if ($passwordNueva !== false) {
    $set[] = 'password_hash = ?';
    $p[] = password_hash($passwordNueva, PASSWORD_DEFAULT);
}
if (array_key_exists('activo', $d)) {
    $activo = $d['activo'] ? 1 : 0;
    if ($esYo && !$activo) {
        fallar('No puedes desactivar tu propia cuenta.', 422);
    }
    $set[] = 'activo = ?';
    $p[] = $activo;
}
if (!empty($d['desbloquear']) || $passwordNueva !== false) {
    $set[] = 'intentos_fallidos = 0, bloqueado_hasta = NULL';
}
if (!$set) {
    fallar('No hay cambios.', 422);
}
$p[] = $id;
q('UPDATE administradores SET ' . implode(', ', $set) . ' WHERE id = ?', $p);
$despues = admin_de_org($id, $org);

// Cerrar sesiones: contraseña cambiada o cuenta desactivada
if ($passwordNueva !== false || !(int) $despues['activo']) {
    if ($esYo) {
        q("DELETE FROM sesiones WHERE tipo = 'admin' AND usuario_id = ? AND id <> ?", [$id, (int) $admin['_sesion']['id']]);
    } else {
        q("DELETE FROM sesiones WHERE tipo = 'admin' AND usuario_id = ?", [$id]);
    }
}

$accion = 'administrador.editar';
if ((int) $antes['activo'] !== (int) $despues['activo']) {
    $accion = (int) $despues['activo'] ? 'administrador.reactivar' : 'administrador.desactivar';
} elseif (!empty($d['desbloquear']) && count($set) === 1) {
    $accion = 'administrador.desbloquear';
}
auditar($org, 'admin', $yo, $admin['nombre'], $accion, 'administrador', $id, null,
    admin_auditable($antes), admin_auditable($despues) + ($passwordNueva !== false ? ['contraseña' => 'cambiada'] : []));
responder(['administrador' => admin_vista($despues + ['ultimo_acceso' => null], $yo)]);
