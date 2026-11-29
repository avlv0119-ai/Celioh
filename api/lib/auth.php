<?php
/**
 * Sesiones con token Bearer.
 * El token (32 bytes aleatorios) solo lo conoce el cliente; en la base se
 * guarda su SHA-256 junto con la fecha de expiración.
 */
declare(strict_types=1);

const MAX_INTENTOS = 5;
const MINUTOS_BLOQUEO = 15;

function nuevo_token(): string
{
    return rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
}

function crear_sesion(string $tipo, int $usuarioId, int $orgId, int $segundos): array
{
    $token = nuevo_token();
    $expira = ahora_utc("+{$segundos} seconds");
    q(
        'INSERT INTO sesiones (token_hash, tipo, usuario_id, organizacion_id, expira_en, user_agent, ultimo_uso)
         VALUES (?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())',
        [hash('sha256', $token), $tipo, $usuarioId, $orgId, $expira, substr($_SERVER['HTTP_USER_AGENT'] ?? '', 0, 255)]
    );
    // Limpieza oportunista de sesiones vencidas
    if (random_int(1, 50) === 1) {
        q('DELETE FROM sesiones WHERE expira_en < UTC_TIMESTAMP() - INTERVAL 7 DAY');
    }
    return ['token' => $token, 'expira_ms' => strtotime($expira . ' UTC') * 1000];
}

function token_de_peticion(): ?string
{
    $h = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
    if ($h === '' && function_exists('getallheaders')) {
        foreach (getallheaders() as $k => $v) {
            if (strtolower($k) === 'authorization') {
                $h = $v;
                break;
            }
        }
    }
    if (preg_match('/^Bearer\s+([A-Za-z0-9_\-]{20,100})$/', trim((string) $h), $m)) {
        return $m[1];
    }
    return null;
}

/** Devuelve la sesión válida del tipo indicado o corta con 401. */
function sesion_valida(string $tipo): array
{
    $token = token_de_peticion();
    if ($token === null) {
        fallar('Inicia sesión para continuar.', 401, ['codigo' => 'sin_sesion']);
    }
    $s = fila(
        'SELECT * FROM sesiones WHERE token_hash = ? AND tipo = ? LIMIT 1',
        [hash('sha256', $token), $tipo]
    );
    if (!$s) {
        fallar('Tu sesión no es válida. Inicia sesión de nuevo.', 401, ['codigo' => 'sesion_invalida']);
    }
    if (strtotime($s['expira_en'] . ' UTC') < time()) {
        fallar('Tu sesión venció. Inicia sesión de nuevo.', 401, ['codigo' => 'sesion_vencida']);
    }
    q('UPDATE sesiones SET ultimo_uso = UTC_TIMESTAMP() WHERE id = ?', [$s['id']]);
    return $s;
}

/** Empleado autenticado + su organización. Corta con 401/403. */
function requerir_empleado(): array
{
    $s = sesion_valida('empleado');
    $e = fila(
        'SELECT e.*, o.codigo AS org_codigo, o.nombre AS org_nombre, o.zona_horaria AS org_zona, o.activo AS org_activo
           FROM empleados e JOIN organizaciones o ON o.id = e.organizacion_id
          WHERE e.id = ? AND e.organizacion_id = ?',
        [$s['usuario_id'], $s['organizacion_id']]
    );
    if (!$e || !(int) $e['activo'] || !(int) $e['org_activo']) {
        fallar('Tu cuenta está dada de baja. Habla con tu administrador.', 403, ['codigo' => 'cuenta_inactiva']);
    }
    $e['_sesion'] = $s;
    return $e;
}

/** Roles dentro de una empresa. */
const ROLES_ADMIN = ['admin' => 'Administrador', 'rh' => 'Recursos Humanos'];

/**
 * Lo que RH no puede hacer (el administrador sí). Por archivo de la API y método;
 * '*' = cualquier método. Se revisa aquí, en el servidor, no solo en el menú del Hub.
 * (administradores.php y empresas.php revisan sus propios permisos.)
 */
const SOLO_ADMINISTRADOR = [
    'configuracion.php' => ['PUT', 'POST', 'DELETE'],
    'sedes.php' => ['POST', 'PUT', 'DELETE'],
    'sistema.php' => ['*'],
    'auditoria.php' => ['*'],
    'push_prueba.php' => ['*'],
];

/**
 * Rol de una cuenta en una empresa, o null si no tiene acceso.
 * Su empresa → su rol; empresas invitadas → el rol de la invitación; el dueño → administrador en todas.
 */
function rol_en_empresa(array $a, int $orgId): ?string
{
    if ((int) $a['organizacion_id'] === $orgId) {
        return $a['rol'] ?? 'admin';
    }
    $r = valor('SELECT rol FROM administrador_empresas WHERE administrador_id = ? AND organizacion_id = ?', [$a['id'], $orgId]);
    if ($r) {
        return (string) $r;
    }
    return !empty($a['superadmin']) ? 'admin' : null;
}

/** Empresas a las que puede entrar una cuenta: [{id, nombre, codigo, rol, activa}]. */
function empresas_de_admin(int $adminId): array
{
    $a = fila('SELECT id, organizacion_id, rol, superadmin FROM administradores WHERE id = ?', [$adminId]);
    if (!$a) {
        return [];
    }
    if (!empty($a['superadmin'])) {
        $ls = filas('SELECT id, nombre, codigo, activo FROM organizaciones ORDER BY nombre');
    } else {
        $ls = filas(
            'SELECT o.id, o.nombre, o.codigo, o.activo FROM organizaciones o
              WHERE o.id = ? OR o.id IN (SELECT organizacion_id FROM administrador_empresas WHERE administrador_id = ?)
              ORDER BY o.nombre',
            [$a['organizacion_id'], $a['id']]
        );
    }
    return array_map(fn($o) => ['id' => (int) $o['id'], 'nombre' => $o['nombre'], 'codigo' => $o['codigo'],
        'rol' => rol_en_empresa($a, (int) $o['id']), 'activa' => (bool) $o['activo']], $ls);
}

/**
 * Administrador autenticado en la empresa de su sesión (la que eligió en el Hub),
 * con su rol en esa empresa. Corta con 401/403.
 */
function requerir_admin(): array
{
    $s = sesion_valida('admin');
    $a = fila('SELECT id, organizacion_id, correo, nombre, rol, superadmin, activo FROM administradores WHERE id = ?', [$s['usuario_id']]);
    if (!$a || !(int) $a['activo']) {
        fallar('Tu cuenta de administrador está desactivada.', 403, ['codigo' => 'cuenta_inactiva']);
    }
    $org = (int) $s['organizacion_id'];
    $o = fila('SELECT nombre, codigo, zona_horaria, activo FROM organizaciones WHERE id = ?', [$org]);
    $rol = $o ? rol_en_empresa($a, $org) : null;
    if (!$o || $rol === null || (!(int) $o['activo'] && empty($a['superadmin']))) {
        fallar('Ya no tienes acceso a esta empresa.', 403, ['codigo' => 'sin_acceso_empresa']);
    }
    $a['empresa_propia'] = (int) $a['organizacion_id'];
    $a['organizacion_id'] = $org;
    $a['org_nombre'] = $o['nombre'];
    $a['org_codigo'] = $o['codigo'];
    $a['org_zona'] = $o['zona_horaria'];
    $a['rol'] = $rol;
    $a['superadmin'] = (bool) (int) $a['superadmin'];
    $a['_sesion'] = $s;

    // Permisos por rol
    $archivo = basename((string) ($_SERVER['SCRIPT_FILENAME'] ?? ''));
    $metodos = SOLO_ADMINISTRADOR[$archivo] ?? [];
    if ($rol !== 'admin' && $metodos && (in_array('*', $metodos, true) || in_array($_SERVER['REQUEST_METHOD'] ?? 'GET', $metodos, true))) {
        fallar('Tu rol (' . ROLES_ADMIN[$rol] . ') no puede hacer esto. Pídeselo a un administrador.', 403, ['codigo' => 'sin_permiso']);
    }
    return $a;
}

/** Lo que el Hub sabe de quien inició sesión (y de la empresa en la que está). */
function admin_publico(array $a): array
{
    return [
        'id' => (int) $a['id'],
        'nombre' => $a['nombre'],
        'correo' => $a['correo'],
        'rol' => $a['rol'] ?? 'admin',
        'rol_txt' => ROLES_ADMIN[$a['rol'] ?? 'admin'],
        'superadmin' => (bool) ($a['superadmin'] ?? false),
        'organizacion' => ['id' => (int) $a['organizacion_id'], 'nombre' => $a['org_nombre'], 'codigo' => $a['org_codigo'], 'zona_horaria' => $a['org_zona']],
        'empresas' => empresas_de_admin((int) $a['id']),
    ];
}

/** Corta si quien llama no es administrador de la empresa (para acciones sueltas). */
function exigir_rol_admin(array $a): void
{
    if ($a['rol'] !== 'admin') {
        fallar('Solo un administrador puede hacer esto.', 403, ['codigo' => 'sin_permiso']);
    }
}

function renovar_sesion(int $sesionId, int $segundos): int
{
    $expira = ahora_utc("+{$segundos} seconds");
    q('UPDATE sesiones SET expira_en = ? WHERE id = ?', [$expira, $sesionId]);
    return strtotime($expira . ' UTC') * 1000;
}

function cerrar_sesion(int $sesionId): void
{
    q('DELETE FROM sesiones WHERE id = ?', [$sesionId]);
}

/**
 * Bloqueo por intentos fallidos. $tabla es 'empleados' o 'administradores'.
 * Devuelve minutos restantes si está bloqueado, o 0.
 */
function minutos_bloqueado(array $cuenta): int
{
    if (empty($cuenta['bloqueado_hasta'])) {
        return 0;
    }
    $resta = strtotime($cuenta['bloqueado_hasta'] . ' UTC') - time();
    return $resta > 0 ? (int) ceil($resta / 60) : 0;
}

function registrar_fallo(string $tabla, int $id, int $intentosPrevios): int
{
    if (!in_array($tabla, ['empleados', 'administradores'], true)) {
        throw new InvalidArgumentException('Tabla inválida');
    }
    $intentos = $intentosPrevios + 1;
    if ($intentos >= MAX_INTENTOS) {
        q("UPDATE {$tabla} SET intentos_fallidos = 0, bloqueado_hasta = ? WHERE id = ?", [ahora_utc('+' . MINUTOS_BLOQUEO . ' minutes'), $id]);
        return 0;
    }
    q("UPDATE {$tabla} SET intentos_fallidos = ? WHERE id = ?", [$intentos, $id]);
    return MAX_INTENTOS - $intentos;
}

function limpiar_fallos(string $tabla, int $id): void
{
    if (!in_array($tabla, ['empleados', 'administradores'], true)) {
        throw new InvalidArgumentException('Tabla inválida');
    }
    q("UPDATE {$tabla} SET intentos_fallidos = 0, bloqueado_hasta = NULL WHERE id = ?", [$id]);
}

/** Pequeña espera aleatoria para que fallar no sea más rápido que acertar. */
function demora_login(): void
{
    usleep(random_int(150000, 350000));
}
