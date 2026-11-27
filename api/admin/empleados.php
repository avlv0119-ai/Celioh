<?php
/**
 * Colaboradores de la empresa del administrador.
 * GET    ?q=texto&bajas=1                → lista
 * POST   { numero, nombre, departamento, modalidad, sede_id, horario_id, pin, …ficha }  → alta
 *        ficha: unidad, puesto, salario, salario_periodo, fecha_ingreso, nss, rfc, curp,
 *               correo, celular, calle, numero_domicilio, colonia, cp
 * PUT    ?id=N { …mismos campos; pin opcional; activo }                         → edición
 * DELETE ?id=N { motivo }                                                        → baja lógica
 * POST   ?id=N { accion: "restablecer_biometria" | "desbloquear" | "cerrar_sesiones" }
 * POST   { accion: "asignar_sede", ids: [N, …], sede_id }                       → sede a varios
 *
 * Un colaborador de sitio se puede guardar sin sede (por ejemplo, al importar el
 * Excel antes de dar de alta las sedes), pero no podrá checar hasta tener una.
 */
require __DIR__ . '/../lib/bootstrap.php';
require __DIR__ . '/../lib/colaboradores.php';

$m = metodo('GET', 'POST', 'PUT', 'DELETE');
$admin = requerir_admin();
$org = (int) $admin['organizacion_id'];
$id = isset($_GET['id']) ? (int) $_GET['id'] : null;

function empleado_de_org(int $id, int $org): array
{
    $e = fila('SELECT * FROM empleados WHERE id = ? AND organizacion_id = ?', [$id, $org]);
    if (!$e) {
        fallar('Colaborador no encontrado.', 404);
    }
    return $e;
}

function guardar_ficha(int $id, array $ficha): void
{
    if (!$ficha) {
        return;
    }
    $set = implode(', ', array_map(fn($k) => "{$k} = ?", array_keys($ficha)));
    q("UPDATE empleados SET {$set} WHERE id = ?", array_merge(array_values($ficha), [$id]));
}

function sin_secretos(array $e): array
{
    unset($e['pin_hash']);
    return $e;
}

/** Valida y normaliza los campos del formulario. */
function campos_empleado(array $d, int $org, bool $esAlta): array
{
    $c = [
        'numero_empleado' => texto($d, 'numero', 20, $esAlta),
        'nombre' => texto($d, 'nombre', 120, $esAlta),
        'departamento' => array_key_exists('departamento', $d) ? texto($d, 'departamento', 80) : '__igual__',
        'modalidad' => $d['modalidad'] ?? ($esAlta ? null : '__igual__'),
        'sede_id' => array_key_exists('sede_id', $d) ? ($d['sede_id'] ? (int) $d['sede_id'] : null) : '__igual__',
        'horario_id' => array_key_exists('horario_id', $d) ? ($d['horario_id'] ? (int) $d['horario_id'] : null) : '__igual__',
    ];
    if ($c['numero_empleado'] !== null && !preg_match('/^[A-Za-z0-9\-_.]{1,20}$/', $c['numero_empleado'])) {
        fallar('El número de empleado solo puede tener letras, números, guion, punto y guion bajo.', 422, ['campo' => 'numero']);
    }
    if ($c['modalidad'] !== '__igual__' && !in_array($c['modalidad'], ['home_office', 'sitio'], true)) {
        fallar('Modalidad inválida.', 422, ['campo' => 'modalidad']);
    }
    if (is_int($c['sede_id']) && !valor('SELECT 1 FROM sedes WHERE id = ? AND organizacion_id = ? AND activo = 1', [$c['sede_id'], $org])) {
        fallar('La sede no existe.', 422, ['campo' => 'sede_id']);
    }
    if (is_int($c['horario_id']) && !valor('SELECT 1 FROM horarios WHERE id = ? AND organizacion_id = ? AND activo = 1', [$c['horario_id'], $org])) {
        fallar('El horario no existe.', 422, ['campo' => 'horario_id']);
    }
    return $c;
}

// ---------------------------------------------------------------------------
if ($m === 'GET') {
    $where = ['e.organizacion_id = ?'];
    $p = [$org];
    if (empty($_GET['bajas'])) {
        $where[] = 'e.activo = 1';
    }
    if (!empty($_GET['q'])) {
        $where[] = '(e.nombre LIKE ? OR e.numero_empleado LIKE ? OR e.departamento LIKE ? OR e.puesto LIKE ? OR e.unidad LIKE ?
                     OR e.rfc LIKE ? OR e.curp LIKE ? OR e.nss LIKE ? OR e.correo LIKE ?)';
        $like = '%' . str_replace(['%', '_'], ['\%', '\_'], trim((string) $_GET['q'])) . '%';
        array_push($p, $like, $like, $like, $like, $like, $like, $like, $like, $like);
    }
    $lista = filas(
        'SELECT e.id, e.numero_empleado, e.nombre, e.departamento, e.modalidad, e.sede_id, e.horario_id, e.activo,
                e.unidad, e.puesto, e.salario, e.salario_periodo, e.fecha_ingreso, e.nss, e.rfc, e.curp, e.correo, e.celular,
                e.calle, e.numero_domicilio, e.colonia, e.cp,
                e.ultima_sincronizacion, e.pendientes_reportadas, e.bloqueado_hasta, e.creado_en,
                s.nombre AS sede_nombre, h.nombre AS horario_nombre,
                (SELECT COUNT(*) FROM credenciales_biometricas b WHERE b.empleado_id = e.id) AS biometrias,
                (SELECT COUNT(*) FROM suscripciones_push sp WHERE sp.empleado_id = e.id) AS notificaciones
           FROM empleados e
           LEFT JOIN sedes s ON s.id = e.sede_id
           LEFT JOIN horarios h ON h.id = e.horario_id
          WHERE ' . implode(' AND ', $where) . '
          ORDER BY e.activo DESC, e.nombre',
        $p
    );
    foreach ($lista as &$e) {
        foreach (['id', 'sede_id', 'horario_id', 'activo', 'pendientes_reportadas', 'biometrias', 'notificaciones'] as $k) {
            $e[$k] = $e[$k] === null ? null : (int) $e[$k];
        }
        $e['salario'] = $e['salario'] === null ? null : (float) $e['salario'];
        $e['ultima_sincronizacion_ms'] = $e['ultima_sincronizacion'] ? ms_desde_utc($e['ultima_sincronizacion']) : null;
        $e['bloqueado'] = minutos_bloqueado($e) > 0;
        unset($e['ultima_sincronizacion'], $e['bloqueado_hasta']);
    }
    responder(['empleados' => $lista]);
}

const AVISO_SIN_SEDE = 'Es de sitio y no tiene sede: no podrá checar hasta que le asignes una.';

// ---------------------------------------------------------------------------
// Asignar una sede a varios colaboradores a la vez
if ($m === 'POST' && $id === null && (cuerpo_json()['accion'] ?? '') === 'asignar_sede') {
    $d = cuerpo_json();
    $sede = (int) ($d['sede_id'] ?? 0);
    if ($sede <= 0 || !valor('SELECT 1 FROM sedes WHERE id = ? AND organizacion_id = ? AND activo = 1', [$sede, $org])) {
        fallar('Elige una sede.', 422, ['campo' => 'sede_id']);
    }
    $ids = array_values(array_unique(array_filter(array_map('intval', (array) ($d['ids'] ?? [])), fn($x) => $x > 0)));
    if (!$ids) {
        fallar('No elegiste colaboradores.', 422);
    }
    if (count($ids) > 2000) {
        fallar('Máximo 2000 colaboradores a la vez.', 413);
    }
    $marcas = implode(', ', array_fill(0, count($ids), '?'));
    $n = q("UPDATE empleados SET sede_id = ? WHERE organizacion_id = ? AND id IN ({$marcas})", array_merge([$sede, $org], $ids))->rowCount();
    auditar($org, 'admin', (int) $admin['id'], $admin['nombre'], 'empleado.asignar_sede', 'empleado', null, null, null,
        ['sede_id' => $sede, 'colaboradores' => $ids, 'actualizados' => $n]);
    responder(['actualizados' => $n]);
}

// ---------------------------------------------------------------------------
if ($m === 'POST' && $id === null) {
    $d = cuerpo_json();
    $c = campos_empleado($d, $org, true);
    $pin = (string) ($d['pin'] ?? '');
    if (!pin_valido($pin)) {
        fallar('El PIN debe tener de 4 a 6 dígitos.', 422, ['campo' => 'pin']);
    }
    if (valor('SELECT 1 FROM empleados WHERE organizacion_id = ? AND numero_empleado = ?', [$org, $c['numero_empleado']])) {
        fallar('Ya existe un colaborador con ese número.', 409, ['campo' => 'numero']);
    }
    $ficha = ficha_o_fallar($org, $d);
    q(
        'INSERT INTO empleados (organizacion_id, numero_empleado, nombre, departamento, pin_hash, modalidad, sede_id, horario_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [$org, $c['numero_empleado'], $c['nombre'], $c['departamento'], password_hash($pin, PASSWORD_DEFAULT),
         $c['modalidad'], is_int($c['sede_id']) ? $c['sede_id'] : null, is_int($c['horario_id']) ? $c['horario_id'] : null]
    );
    $nuevoId = (int) db()->lastInsertId();
    guardar_ficha($nuevoId, $ficha);
    $nuevo = empleado_de_org($nuevoId, $org);
    auditar($org, 'admin', (int) $admin['id'], $admin['nombre'], 'empleado.crear', 'empleado', (int) $nuevo['id'], null, null, sin_secretos($nuevo));
    $aviso = $nuevo['modalidad'] === 'sitio' && !$nuevo['sede_id'] ? ['advertencia' => AVISO_SIN_SEDE] : [];
    responder(['empleado' => sin_secretos($nuevo)] + $aviso, 201);
}

// ---------------------------------------------------------------------------
if ($id === null) {
    fallar('Falta ?id=', 400);
}
$antes = empleado_de_org($id, $org);

if ($m === 'POST') {
    $accion = (string) (cuerpo_json()['accion'] ?? '');
    if ($accion === 'restablecer_biometria') {
        q('DELETE FROM credenciales_biometricas WHERE empleado_id = ?', [$id]);
    } elseif ($accion === 'desbloquear') {
        limpiar_fallos('empleados', $id);
    } elseif ($accion === 'cerrar_sesiones') {
        q("DELETE FROM sesiones WHERE tipo = 'empleado' AND usuario_id = ?", [$id]);
    } else {
        fallar('Acción no válida.', 400);
    }
    auditar($org, 'admin', (int) $admin['id'], $admin['nombre'], 'empleado.' . $accion, 'empleado', $id);
    responder(['hecho' => true]);
}

if ($m === 'PUT') {
    $d = cuerpo_json();
    $c = campos_empleado($d, $org, false);
    $set = [];
    $p = [];
    foreach ($c as $col => $v) {
        if ($v === '__igual__' || ($v === null && in_array($col, ['numero_empleado', 'nombre'], true))) {
            continue;
        }
        $set[] = "{$col} = ?";
        $p[] = $v;
    }
    if ($c['numero_empleado'] !== null && $c['numero_empleado'] !== $antes['numero_empleado']
        && valor('SELECT 1 FROM empleados WHERE organizacion_id = ? AND numero_empleado = ? AND id <> ?', [$org, $c['numero_empleado'], $id])) {
        fallar('Ya existe un colaborador con ese número.', 409, ['campo' => 'numero']);
    }
    $ficha = ficha_o_fallar($org, $d, $id);
    foreach ($ficha as $col => $v) {
        $set[] = "{$col} = ?";
        $p[] = $v;
    }
    $pinCambiado = false;
    if (isset($d['pin']) && $d['pin'] !== '') {
        if (!pin_valido((string) $d['pin'])) {
            fallar('El PIN debe tener de 4 a 6 dígitos.', 422, ['campo' => 'pin']);
        }
        $set[] = 'pin_hash = ?';
        $p[] = password_hash((string) $d['pin'], PASSWORD_DEFAULT);
        $set[] = 'intentos_fallidos = 0, bloqueado_hasta = NULL';
        $pinCambiado = true;
    }
    if (isset($d['activo'])) {
        $set[] = 'activo = ?';
        $p[] = $d['activo'] ? 1 : 0;
    }
    if ($set) {
        $p[] = $id;
        $p[] = $org;
        q('UPDATE empleados SET ' . implode(', ', $set) . ' WHERE id = ? AND organizacion_id = ?', $p);
    }
    $despues = empleado_de_org($id, $org);
    $despuesAud = sin_secretos($despues) + ($pinCambiado ? ['pin' => 'cambiado'] : []);
    auditar($org, 'admin', (int) $admin['id'], $admin['nombre'], 'empleado.editar', 'empleado', $id,
        texto($d, 'motivo', 500), sin_secretos($antes), $despuesAud);
    $aviso = $despues['modalidad'] === 'sitio' && !$despues['sede_id'] && $despues['activo'] ? ['advertencia' => AVISO_SIN_SEDE] : [];
    responder(['empleado' => sin_secretos($despues)] + $aviso);
}

// DELETE = baja lógica (conserva su historial)
$d = cuerpo_json();
q('UPDATE empleados SET activo = 0 WHERE id = ? AND organizacion_id = ?', [$id, $org]);
q("DELETE FROM sesiones WHERE tipo = 'empleado' AND usuario_id = ?", [$id]);
q('DELETE FROM suscripciones_push WHERE empleado_id = ?', [$id]);
auditar($org, 'admin', (int) $admin['id'], $admin['nombre'], 'empleado.baja', 'empleado', $id, texto($d, 'motivo', 500), sin_secretos($antes), ['activo' => 0]);
responder(['baja' => true]);
