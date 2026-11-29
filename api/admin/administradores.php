<?php
/**
 * Cuentas del Hub de la empresa, con su rol: Administrador (todo) o RH (el día a día,
 * sin configuración, administradores, sedes, respaldos ni auditoría).
 * GET              → { administradores: [ { id, nombre, correo, rol, invitado, activo, bloqueado, ultimo_acceso_ms, yo } ] }
 * POST             { nombre, correo, password, rol }             → alta. Si el correo ya tiene cuenta (en otra
 *                  empresa), no se crea otra: se le da acceso a esta empresa con ese rol.
 * DELETE ?id=N     → quita el acceso de una cuenta invitada (de otra empresa)
 * PUT  ?id=N       { nombre?, correo?, password?, activo?, desbloquear? }
 *                  Tu propia cuenta: para cambiar correo o contraseña manda también
 *                  password_actual; no puedes desactivarte a ti mismo.
 * Al cambiar la contraseña o desactivar a alguien se cierran sus sesiones
 * (en tu propia cuenta se conserva la sesión actual).
 */
require __DIR__ . '/../lib/bootstrap.php';

$m = metodo('GET', 'POST', 'PUT', 'DELETE');
$admin = requerir_admin();
$org = (int) $admin['organizacion_id'];
$yo = (int) $admin['id'];
// RH solo puede editar su propia cuenta («Mi cuenta»)
if ($admin['rol'] !== 'admin' && !($m === 'PUT' && (int) ($_GET['id'] ?? 0) === $yo)) {
    fallar('Solo un administrador puede ver y cambiar las cuentas del Hub.', 403, ['codigo' => 'sin_permiso']);
}

const PASSWORD_MIN = 8;

function admin_vista(array $a, int $yo): array
{
    return [
        'id' => (int) $a['id'],
        'nombre' => $a['nombre'],
        'correo' => $a['correo'],
        'activo' => (bool) (int) $a['activo'],
        'rol' => $a['rol_aqui'] ?? $a['rol'],
        'rol_txt' => ROLES_ADMIN[$a['rol_aqui'] ?? $a['rol']] ?? '',
        'invitado' => !empty($a['invitado']),
        'empresa_propia' => $a['empresa_propia_nombre'] ?? null,
        'dueno' => (bool) (int) ($a['superadmin'] ?? 0),
        'bloqueado' => minutos_bloqueado($a) > 0,
        'ultimo_acceso_ms' => !empty($a['ultimo_acceso']) ? ms_desde_utc($a['ultimo_acceso']) : null,
        'yo' => (int) $a['id'] === $yo,
    ];
}

/** Cuenta de esta empresa (propia o invitada). Tu propia cuenta siempre se encuentra («Mi cuenta»). */
function admin_de_org(int $id, int $org, int $yo = 0): array
{
    $a = fila(
        'SELECT a.*, IF(a.organizacion_id = ?, a.rol, ae.rol) AS rol_aqui, (a.organizacion_id <> ?) AS invitado, o.nombre AS empresa_propia_nombre
           FROM administradores a JOIN organizaciones o ON o.id = a.organizacion_id
           LEFT JOIN administrador_empresas ae ON ae.administrador_id = a.id AND ae.organizacion_id = ?
          WHERE a.id = ? AND (a.organizacion_id = ? OR ae.organizacion_id IS NOT NULL OR a.id = ?)',
        [$org, $org, $org, $id, $org, $yo]
    );
    if (!$a) {
        fallar('Administrador no encontrado.', 404);
    }
    return $a;
}

function rol_valido($v): string
{
    if (!isset(ROLES_ADMIN[$v])) {
        fallar('Elige el rol: Administrador o RH.', 422, ['campo' => 'rol']);
    }
    return $v;
}

/** Siempre debe quedar al menos un administrador activo en la empresa. */
function queda_otro_admin(int $org, int $sinId): bool
{
    return (bool) valor(
        "SELECT 1 FROM administradores a WHERE a.activo = 1 AND a.id <> ? AND (
            (a.organizacion_id = ? AND a.rol = 'admin')
            OR EXISTS (SELECT 1 FROM administrador_empresas x WHERE x.administrador_id = a.id AND x.organizacion_id = ? AND x.rol = 'admin'))
         LIMIT 1",
        [$sinId, $org, $org]
    );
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
    return ['nombre' => $a['nombre'], 'correo' => $a['correo'], 'activo' => (int) $a['activo'], 'rol' => $a['rol_aqui'] ?? $a['rol']];
}

// ---------------------------------------------------------------------------
if ($m === 'GET') {
    $lista = filas(
        "SELECT a.*, IF(a.organizacion_id = ?, a.rol, ae.rol) AS rol_aqui, (a.organizacion_id <> ?) AS invitado, o.nombre AS empresa_propia_nombre,
                (SELECT MAX(x.creado_en) FROM auditoria x
                  WHERE x.accion IN ('admin.iniciar_sesion', 'admin.entrar_empresa') AND x.actor_id = a.id) AS ultimo_acceso
           FROM administradores a JOIN organizaciones o ON o.id = a.organizacion_id
           LEFT JOIN administrador_empresas ae ON ae.administrador_id = a.id AND ae.organizacion_id = ?
          WHERE a.organizacion_id = ? OR ae.organizacion_id IS NOT NULL
          ORDER BY a.activo DESC, a.nombre",
        [$org, $org, $org, $org]
    );
    responder(['administradores' => array_map(fn($a) => admin_vista($a, $yo), $lista)]);
}

// ---------------------------------------------------------------------------
if ($m === 'POST') {
    $d = cuerpo_json();
    $correo = correo_valido($d);
    $rol = rol_valido($d['rol'] ?? 'admin');
    $existe = fila('SELECT id, organizacion_id FROM administradores WHERE correo = ?', [$correo]);
    if ($existe) {
        // Ya tiene cuenta en otra empresa: se le da acceso a esta (entra con su misma contraseña)
        if ((int) $existe['organizacion_id'] === $org || valor('SELECT 1 FROM administrador_empresas WHERE administrador_id = ? AND organizacion_id = ?', [$existe['id'], $org])) {
            fallar('Esa cuenta ya tiene acceso a esta empresa.', 409, ['campo' => 'correo']);
        }
        q('INSERT INTO administrador_empresas (administrador_id, organizacion_id, rol, creado_por) VALUES (?, ?, ?, ?)', [$existe['id'], $org, $rol, $yo]);
        $nuevo = admin_de_org((int) $existe['id'], $org);
        auditar($org, 'admin', $yo, $admin['nombre'], 'administrador.dar_acceso', 'administrador', (int) $nuevo['id'], null, null, admin_auditable($nuevo));
        responder(['administrador' => admin_vista($nuevo, $yo), 'ya_tenia_cuenta' => true], 201);
    }
    $nombre = (string) texto($d, 'nombre', 120, true);
    $password = password_valida($d);
    q('INSERT INTO administradores (organizacion_id, correo, nombre, rol, password_hash) VALUES (?, ?, ?, ?, ?)',
        [$org, $correo, $nombre, $rol, password_hash($password, PASSWORD_DEFAULT)]);
    $nuevo = admin_de_org((int) db()->lastInsertId(), $org);
    auditar($org, 'admin', $yo, $admin['nombre'], 'administrador.crear', 'administrador', (int) $nuevo['id'], null, null, admin_auditable($nuevo));
    responder(['administrador' => admin_vista($nuevo, $yo)], 201);
}

// ---------------------------------------------------------------------------
if ($m === 'DELETE') {
    $id = (int) ($_GET['id'] ?? 0);
    $a = admin_de_org($id, $org);
    if (empty($a['invitado'])) {
        fallar('Esta cuenta es de esta empresa: desactívala en lugar de quitarle el acceso.', 422);
    }
    if ($a['rol_aqui'] === 'admin' && !queda_otro_admin($org, $id)) {
        fallar('Debe quedar al menos un administrador en la empresa.', 422);
    }
    q('DELETE FROM administrador_empresas WHERE administrador_id = ? AND organizacion_id = ?', [$id, $org]);
    q("DELETE FROM sesiones WHERE tipo = 'admin' AND usuario_id = ? AND organizacion_id = ?", [$id, $org]);
    auditar($org, 'admin', $yo, $admin['nombre'], 'administrador.quitar_acceso', 'administrador', $id, null, admin_auditable($a), null);
    responder(['hecho' => true]);
}

// ---------------------------------------------------------------------------
$id = isset($_GET['id']) ? (int) $_GET['id'] : 0;
$antes = admin_de_org($id, $org, $yo);
$esYo = $id === $yo;
$d = cuerpo_json();
$set = [];
$p = [];
$passwordNueva = false;

// Rol en esta empresa
if (array_key_exists('rol', $d) && $d['rol'] !== $antes['rol_aqui']) {
    $rolNuevo = rol_valido($d['rol']);
    if ($esYo) {
        fallar('No puedes cambiar tu propio rol; pídeselo a otro administrador.', 422, ['campo' => 'rol']);
    }
    if ($rolNuevo !== 'admin' && !queda_otro_admin($org, $id)) {
        fallar('Debe quedar al menos un administrador en la empresa.', 422, ['campo' => 'rol']);
    }
    if (!empty($antes['invitado'])) {
        q('UPDATE administrador_empresas SET rol = ? WHERE administrador_id = ? AND organizacion_id = ?', [$rolNuevo, $id, $org]);
    } else {
        q('UPDATE administradores SET rol = ? WHERE id = ?', [$rolNuevo, $id]);
    }
    auditar($org, 'admin', $yo, $admin['nombre'], 'administrador.cambiar_rol', 'administrador', $id, null,
        ['rol' => $antes['rol_aqui']], ['rol' => $rolNuevo]);
    unset($d['rol']);
    if (!array_diff(array_keys($d), ['rol'])) {
        responder(['administrador' => admin_vista(admin_de_org($id, $org) + ['ultimo_acceso' => null], $yo)]);
    }
}
// Las cuentas invitadas se editan en su propia empresa (aquí solo su rol o quitarles el acceso)
if (!empty($antes['invitado']) && !$esYo && array_intersect(array_keys($d), ['nombre', 'correo', 'password', 'activo', 'desbloquear'])) {
    fallar('Esta cuenta es de ' . $antes['empresa_propia_nombre'] . '. Aquí solo puedes cambiar su rol o quitarle el acceso.', 422);
}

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
    if (!$activo && $antes['rol_aqui'] === 'admin' && !queda_otro_admin($org, $id)) {
        fallar('Debe quedar al menos un administrador en la empresa.', 422);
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
$despues = admin_de_org($id, $org, $yo);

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
