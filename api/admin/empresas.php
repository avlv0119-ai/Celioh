<?php
/**
 * Mis empresas: para quien tiene acceso a varias (y para el dueño, que ve todas).
 * GET                                   → { empresas: [{id, nombre, rol, colaboradores, checaron_hoy, trabajando, por_revisar, solicitudes, ultima_checada_ms}] }
 * GET ?checadas=1&desde=&hasta=&empresa_id=&q=&todo=1 → checadas de todas las empresas juntas (con su empresa)
 * POST { accion: "entrar", organizacion_id }       → cambia la empresa de la sesión
 * POST { accion: "crear", nombre, codigo, zona_horaria, admin_nombre?, admin_correo? }   (solo el dueño)
 * POST { accion: "dueno", correo, valor }           → dar o quitar acceso de dueño a otra cuenta (solo el dueño)
 */
require __DIR__ . '/../lib/bootstrap.php';
require __DIR__ . '/../lib/checadas.php';

$m = metodo('GET', 'POST');
$admin = requerir_admin();
$aid = (int) $admin['id'];
$empresas = empresas_de_admin($aid);
$ids = array_column($empresas, 'id');
$porId = array_column($empresas, null, 'id');

function exigir_dueno(array $admin): void
{
    if (empty($admin['superadmin'])) {
        fallar('Solo el dueño de la plataforma puede hacer esto.', 403, ['codigo' => 'sin_permiso']);
    }
}

if ($m === 'POST') {
    $d = cuerpo_json();
    $accion = (string) ($d['accion'] ?? '');

    if ($accion === 'entrar') {
        $org = (int) ($d['organizacion_id'] ?? 0);
        if (!isset($porId[$org])) {
            fallar('No tienes acceso a esa empresa.', 403);
        }
        q('UPDATE sesiones SET organizacion_id = ? WHERE id = ?', [$org, $admin['_sesion']['id']]);
        auditar($org, 'admin', $aid, $admin['nombre'], 'admin.entrar_empresa', 'organizacion', $org);
        // Vuelve a leer la sesión ya en la otra empresa
        $_SERVER['SCRIPT_FILENAME'] = 'sesion.php';
        responder(['admin' => admin_publico(requerir_admin())]);
    }

    if ($accion === 'crear') {
        exigir_dueno($admin);
        $nombre = (string) texto($d, 'nombre', 150, true);
        $codigo = strtolower(trim((string) ($d['codigo'] ?? '')));
        if (!preg_match(CODIGO_EMPRESA, $codigo)) {
            fallar('El código solo puede tener minúsculas, números y guion (2 a 30).', 422, ['campo' => 'codigo']);
        }
        if (org_por_codigo($codigo)) {
            fallar('Ese código ya lo usa otra empresa.', 409, ['campo' => 'codigo']);
        }
        $zona = zona_valida((string) ($d['zona_horaria'] ?? ''));
        $correo = strtolower(trim((string) ($d['admin_correo'] ?? '')));
        if ($correo !== '' && !filter_var($correo, FILTER_VALIDATE_EMAIL)) {
            fallar('Escribe un correo válido para su administrador.', 422, ['campo' => 'admin_correo']);
        }
        $existente = $correo !== '' ? fila('SELECT id FROM administradores WHERE correo = ?', [$correo]) : null;
        db()->beginTransaction();
        q('INSERT INTO organizaciones (codigo, nombre, zona_horaria) VALUES (?, ?, ?)', [$codigo, $nombre, $zona]);
        $org = (int) db()->lastInsertId();
        foreach (CONFIG_DEFECTO as $k => $v) {
            guardar_config($org, $k, $v);
        }
        $password = null;
        if ($correo !== '' && $existente) {
            // Ya tiene cuenta (en otra empresa): se le da acceso como administrador
            q('INSERT IGNORE INTO administrador_empresas (administrador_id, organizacion_id, rol, creado_por) VALUES (?, ?, ?, ?)',
                [$existente['id'], $org, 'admin', $aid]);
        } elseif ($correo !== '') {
            $password = substr(strtr(base64_encode(random_bytes(12)), '+/', 'xk'), 0, 14);
            q('INSERT INTO administradores (organizacion_id, correo, nombre, rol, password_hash) VALUES (?, ?, ?, ?, ?)',
                [$org, $correo, (string) (texto($d, 'admin_nombre', 120) ?: 'Administrador'), 'admin', password_hash($password, PASSWORD_DEFAULT)]);
        }
        auditar($org, 'admin', $aid, $admin['nombre'], 'organizacion.crear', 'organizacion', $org, null, null,
            ['nombre' => $nombre, 'codigo' => $codigo, 'admin' => $correo ?: null]);
        db()->commit();
        responder(['empresa' => ['id' => $org, 'nombre' => $nombre, 'codigo' => $codigo],
            'administrador' => $correo !== '' ? ['correo' => $correo, 'password' => $password, 'ya_tenia_cuenta' => (bool) $existente] : null], 201);
    }

    if ($accion === 'dueno') {
        exigir_dueno($admin);
        $correo = strtolower(trim((string) ($d['correo'] ?? '')));
        $otro = fila('SELECT id, nombre, organizacion_id FROM administradores WHERE correo = ? AND activo = 1', [$correo]);
        if (!$otro) {
            fallar('No hay una cuenta activa con ese correo.', 404, ['campo' => 'correo']);
        }
        if ((int) $otro['id'] === $aid && empty($d['valor'])) {
            fallar('No puedes quitarte a ti mismo el acceso de dueño.', 422);
        }
        q('UPDATE administradores SET superadmin = ? WHERE id = ?', [!empty($d['valor']) ? 1 : 0, $otro['id']]);
        auditar((int) $otro['organizacion_id'], 'admin', $aid, $admin['nombre'], !empty($d['valor']) ? 'admin.dar_dueno' : 'admin.quitar_dueno',
            'administrador', (int) $otro['id']);
        responder(['hecho' => true]);
    }
    fallar('Acción no válida.', 400);
}

// ---------------------------------------------------------------------------
// Checadas de todas las empresas juntas
if (isset($_GET['checadas'])) {
    $filtro = !empty($_GET['empresa_id']) ? array_values(array_intersect($ids, [(int) $_GET['empresa_id']])) : $ids;
    if (!$filtro) {
        responder(['checadas' => [], 'total' => 0]);
    }
    $hoy = (new DateTimeImmutable('now', new DateTimeZone(zona_valida($admin['org_zona']))))->format('Y-m-d');
    $desde = fecha_ymd($_GET['desde'] ?? null) ?? $hoy;
    $hasta = fecha_ymd($_GET['hasta'] ?? null) ?? $hoy;
    if ($desde > $hasta) {
        [$desde, $hasta] = [$hasta, $desde];
    }
    $where = ['c.organizacion_id IN (' . implode(',', array_fill(0, count($filtro), '?')) . ')', 'COALESCE(cr.fecha_local_nueva, c.fecha_local) BETWEEN ? AND ?'];
    $p = array_merge($filtro, [$desde, $hasta]);
    if ($q = trim((string) ($_GET['q'] ?? ''))) {
        $where[] = '(e.nombre LIKE ? OR e.numero_empleado = ?)';
        array_push($p, '%' . $q . '%', $q);
    }
    $limite = !empty($_GET['todo']) ? 20000 : 500;
    $filas = checadas_efectivas(implode(' AND ', $where), $p, 'ocurrida_ef DESC', $limite);
    $total = (int) valor('SELECT COUNT(*) FROM checadas c JOIN empleados e ON e.id = c.empleado_id
        LEFT JOIN correcciones cr ON cr.id = (SELECT MAX(x.id) FROM correcciones x WHERE x.checada_id = c.id) WHERE ' . implode(' AND ', $where), $p);
    responder([
        'desde' => $desde, 'hasta' => $hasta, 'total' => $total,
        'checadas' => array_map(function ($r) use ($porId) {
            $c = formatear_checada($r, true);
            $c['empresa'] = ['id' => (int) $r['organizacion_id'], 'nombre' => $porId[(int) $r['organizacion_id']]['nombre'] ?? ''];
            return $c;
        }, $filas),
    ]);
}

// ---------------------------------------------------------------------------
// Panorama: cómo va cada empresa hoy
$salida = [];
foreach ($empresas as $e) {
    $org = $e['id'];
    $tz = zona_valida((string) valor('SELECT zona_horaria FROM organizaciones WHERE id = ?', [$org]));
    $hoy = (new DateTimeImmutable('now', new DateTimeZone($tz)))->format('Y-m-d');
    // Última checada de hoy de cada persona (sin funciones de ventana: compatible con MySQL 5.7)
    $ultimas = [];
    foreach (filas(
        "SELECT c.empleado_id, COALESCE(cr.tipo_nuevo, c.tipo) AS tipo
           FROM checadas c JOIN empleados em ON em.id = c.empleado_id AND em.activo = 1
           LEFT JOIN correcciones cr ON cr.id = (SELECT MAX(y.id) FROM correcciones y WHERE y.checada_id = c.id)
          WHERE c.organizacion_id = ? AND COALESCE(cr.fecha_local_nueva, c.fecha_local) = ? AND (cr.accion IS NULL OR cr.accion <> 'anular')
          ORDER BY COALESCE(cr.ocurrida_utc_nueva, c.ocurrida_utc)",
        [$org, $hoy]
    ) as $r) {
        $ultimas[(int) $r['empleado_id']] = ['tipo' => $r['tipo']];
    }
    $salida[] = $e + [
        'colaboradores' => (int) valor('SELECT COUNT(*) FROM empleados WHERE organizacion_id = ? AND activo = 1', [$org]),
        'checaron_hoy' => count($ultimas),
        'trabajando' => count(array_filter($ultimas, fn($u) => in_array($u['tipo'], ['entrada', 'regreso_comer'], true))),
        'en_comida' => count(array_filter($ultimas, fn($u) => $u['tipo'] === 'salida_comer')),
        'por_revisar' => (int) valor(
            "SELECT COUNT(*) FROM checadas c WHERE c.organizacion_id = ? AND (c.sospechosa = 1 OR c.fuera_radio = 1)
               AND c.recibida_utc > UTC_TIMESTAMP() - INTERVAL 7 DAY AND NOT EXISTS (SELECT 1 FROM correcciones x WHERE x.checada_id = c.id)",
            [$org]
        ),
        'solicitudes' => (int) valor("SELECT COUNT(*) FROM solicitudes WHERE organizacion_id = ? AND estado = 'pendiente'", [$org]),
        'ultima_checada_ms' => ($u = valor('SELECT MAX(recibida_utc) FROM checadas WHERE organizacion_id = ?', [$org])) ? ms_desde_utc($u) : null,
        'zona_horaria' => $tz,
        'actual' => $org === (int) $admin['organizacion_id'],
    ];
}
responder(['empresas' => $salida, 'dueno' => $admin['superadmin']]);
