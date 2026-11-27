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

/** Administrador autenticado. Corta con 401/403. */
function requerir_admin(): array
{
    $s = sesion_valida('admin');
    $a = fila(
        'SELECT a.id, a.organizacion_id, a.correo, a.nombre, a.activo, o.nombre AS org_nombre, o.codigo AS org_codigo,
                o.zona_horaria AS org_zona
           FROM administradores a JOIN organizaciones o ON o.id = a.organizacion_id
          WHERE a.id = ? AND a.organizacion_id = ? AND o.activo = 1',
        [$s['usuario_id'], $s['organizacion_id']]
    );
    if (!$a || !(int) $a['activo']) {
        fallar('Tu cuenta de administrador está desactivada.', 403, ['codigo' => 'cuenta_inactiva']);
    }
    $a['_sesion'] = $s;
    return $a;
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
