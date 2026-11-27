<?php
/**
 * Importación de colaboradores desde Excel (el Hub lee el archivo y manda las filas).
 *
 * POST {
 *   simular: true|false,        // true = solo valida y dice qué pasaría
 *   filas: [ { numero, nombre, departamento, unidad, puesto, salario, fecha_ingreso, nss, rfc, curp,
 *              correo, celular, calle, numero_domicilio, colonia, cp } ],
 *   opciones: { modalidad: "sitio"|"home_office", sede_id, horario_id,
 *               salario_periodo, sede_por_unidad: bool }
 * }
 * Si el número de empleado ya existe se ACTUALIZA su ficha (las celdas vacías no
 * borran datos). Si no existe se CREA con un PIN aleatorio de 4 dígitos que se
 * devuelve una sola vez para entregarlo a cada persona.
 *
 * Sede: la de su UNIDAD (si se llama igual que una sede) o la elegida. La elegida
 * también se asigna a los que ya existen, son de sitio y aún no tienen sede.
 * Un colaborador de sitio sin sede SÍ se importa (con advertencia): no podrá
 * checar hasta que se le asigne una. La respuesta trae `sin_sede` y las
 * `unidades_sin_sede` (UNIDADES que no se llaman como ninguna sede).
 */
require __DIR__ . '/../lib/bootstrap.php';
require __DIR__ . '/../lib/colaboradores.php';

const MAX_FILAS = 2000;

metodo('POST');
$admin = requerir_admin();
$org = (int) $admin['organizacion_id'];
@set_time_limit(180);

$d = cuerpo_json();
$simular = !empty($d['simular']);
$filas = $d['filas'] ?? [];
$op = is_array($d['opciones'] ?? null) ? $d['opciones'] : [];
if (!is_array($filas) || !$filas) {
    fallar('El archivo no tiene filas.', 422);
}
if (count($filas) > MAX_FILAS) {
    fallar('Máximo ' . MAX_FILAS . ' colaboradores por importación.', 413);
}

$modalidad = ($op['modalidad'] ?? 'home_office') === 'sitio' ? 'sitio' : 'home_office';
$sedeDefecto = !empty($op['sede_id']) ? (int) $op['sede_id'] : null;
if ($sedeDefecto && !valor('SELECT 1 FROM sedes WHERE id = ? AND organizacion_id = ? AND activo = 1', [$sedeDefecto, $org])) {
    fallar('La sede elegida no existe.', 422, ['campo' => 'sede_id']);
}
$horario = !empty($op['horario_id']) ? (int) $op['horario_id'] : null;
if ($horario && !valor('SELECT 1 FROM horarios WHERE id = ? AND organizacion_id = ? AND activo = 1', [$horario, $org])) {
    fallar('El horario elegido no existe.', 422, ['campo' => 'horario_id']);
}
$periodo = in_array($op['salario_periodo'] ?? '', ['diario', 'semanal', 'quincenal', 'mensual'], true) ? $op['salario_periodo'] : 'mensual';
$sedesPorNombre = [];
if (!empty($op['sede_por_unidad'])) {
    foreach (filas('SELECT id, nombre FROM sedes WHERE organizacion_id = ? AND activo = 1', [$org]) as $s) {
        $sedesPorNombre[mb_strtolower(trim($s['nombre']))] = (int) $s['id'];
    }
}

$existentes = [];
foreach (filas('SELECT id, numero_empleado, nombre, activo, modalidad, sede_id, unidad FROM empleados WHERE organizacion_id = ?', [$org]) as $e) {
    $existentes[$e['numero_empleado']] = $e;
}

$resultados = [];
$vistos = ['numero' => [], 'curp' => [], 'rfc' => [], 'nss' => []];
$plan = [];
$unidadesSinSede = [];

foreach ($filas as $i => $f) {
    $n = $i + 1;
    if (!is_array($f)) {
        $resultados[] = ['fila' => $n, 'accion' => 'error', 'errores' => ['Fila inválida.']];
        continue;
    }
    $errores = [];
    $numero = trim((string) ($f['numero'] ?? ''));
    $nombre = trim(preg_replace('/\s+/u', ' ', (string) ($f['nombre'] ?? '')));
    if ($numero === '') {
        $errores[] = 'Falta el número de empleado.';
    } elseif (!preg_match('/^[A-Za-z0-9\-_.]{1,20}$/', $numero)) {
        $errores[] = 'Número de empleado inválido (solo letras, números, guion, punto; máximo 20).';
    } elseif (isset($vistos['numero'][$numero])) {
        $errores[] = "Número repetido en el archivo (también en la fila {$vistos['numero'][$numero]}).";
    }
    $existe = $numero !== '' ? ($existentes[$numero] ?? null) : null;
    if ($nombre === '' && !$existe) {
        $errores[] = 'Falta el nombre.';
    } elseif (mb_strlen($nombre) > 120) {
        $errores[] = 'Nombre demasiado largo (máximo 120).';
    }
    $departamento = trim((string) ($f['departamento'] ?? ''));
    if (mb_strlen($departamento) > 80) {
        $errores[] = 'Departamento demasiado largo (máximo 80).';
    }

    // Solo las celdas con dato: las vacías no borran nada al actualizar
    $ficha = [];
    foreach (CAMPOS_FICHA as $k) {
        if (array_key_exists($k, $f) && trim((string) $f[$k]) !== '') {
            $ficha[$k] = $f[$k];
        }
    }
    if (isset($ficha['salario']) && !isset($ficha['salario_periodo'])) {
        $ficha['salario_periodo'] = $periodo;
    }
    [$valores, $errFicha] = validar_ficha($ficha);
    $errFicha += duplicados_ficha($org, $valores, $existe ? (int) $existe['id'] : null);
    foreach (['curp', 'rfc', 'nss'] as $k) {
        if (!empty($valores[$k])) {
            if (isset($vistos[$k][$valores[$k]])) {
                $errFicha[$k] = strtoupper($k) . " repetido en el archivo (fila {$vistos[$k][$valores[$k]]}).";
            }
        }
    }
    $errores = array_merge($errores, array_values($errFicha));

    // Sede: por unidad (si coincide) o la elegida
    $sede = null;
    if (!empty($valores['unidad']) && isset($sedesPorNombre[mb_strtolower($valores['unidad'])])) {
        $sede = $sedesPorNombre[mb_strtolower($valores['unidad'])];
    }
    if (!$existe) {
        $sede = $sede ?? $sedeDefecto;
    } elseif (!$sede && $sedeDefecto && $existe['modalidad'] === 'sitio' && !$existe['sede_id']) {
        $sede = $sedeDefecto;
    }
    // Sitio sin sede: se importa, pero no podrá checar hasta tener una
    $advertencias = [];
    $modalidadFinal = $existe ? $existe['modalidad'] : $modalidad;
    $sinSede = $modalidadFinal === 'sitio' && !($sede ?: ($existe['sede_id'] ?? null));
    if ($sinSede && !$errores) {
        $advertencias[] = 'Sin sede: no podrá checar hasta que le asignes una.';
        $unidad = $valores['unidad'] ?? ($existe['unidad'] ?? null);
        if ($unidad) {
            $unidadesSinSede[$unidad] = ($unidadesSinSede[$unidad] ?? 0) + 1;
        }
    }

    if ($numero !== '') $vistos['numero'][$numero] = $vistos['numero'][$numero] ?? $n;
    foreach (['curp', 'rfc', 'nss'] as $k) {
        if (!empty($valores[$k])) $vistos[$k][$valores[$k]] = $vistos[$k][$valores[$k]] ?? $n;
    }

    $accion = $errores ? 'error' : ($existe ? 'actualizar' : 'crear');
    $resultados[] = ['fila' => $n, 'numero' => $numero, 'nombre' => $nombre ?: ($existe['nombre'] ?? ''), 'accion' => $accion,
        'errores' => $errores, 'advertencias' => $advertencias, 'sin_sede' => $sinSede && !$errores,
        'reactivar' => $existe && !(int) $existe['activo']];
    if (!$errores) {
        $plan[] = ['existe' => $existe, 'numero' => $numero, 'nombre' => $nombre, 'valores' => $valores, 'sede' => $sede, 'departamento' => $departamento];
    }
}

$conteo = fn(string $a) => count(array_filter($resultados, fn($r) => $r['accion'] === $a));
$respuesta = [
    'simulacion' => $simular,
    'crear' => $conteo('crear'),
    'actualizar' => $conteo('actualizar'),
    'errores' => $conteo('error'),
    'sin_sede' => count(array_filter($resultados, fn($r) => !empty($r['sin_sede']))),
    'unidades_sin_sede' => (function () use ($unidadesSinSede) {
        arsort($unidadesSinSede);
        $l = [];
        foreach ($unidadesSinSede as $u => $c) {
            $l[] = ['unidad' => (string) $u, 'colaboradores' => $c];
        }
        return $l;
    })(),
    'resultados' => $resultados,
];
if ($simular || !$plan) {
    responder($respuesta);
}

// ---------------------------------------------------------------------------
db()->beginTransaction();
$pines = [];
foreach ($plan as $p) {
    $v = $p['valores'];
    if ($p['existe']) {
        $set = [];
        $params = [];
        if ($p['nombre'] !== '') { $set[] = 'nombre = ?'; $params[] = $p['nombre']; }
        if ($p['departamento'] !== '') { $set[] = 'departamento = ?'; $params[] = $p['departamento']; }
        if ($p['sede']) { $set[] = 'sede_id = ?'; $params[] = $p['sede']; }
        foreach ($v as $k => $val) { $set[] = "{$k} = ?"; $params[] = $val; }
        if ($set) {
            $params[] = $p['existe']['id'];
            q('UPDATE empleados SET ' . implode(', ', $set) . ' WHERE id = ?', $params);
        }
    } else {
        $pin = (string) random_int(1000, 9999);
        $cols = ['organizacion_id', 'numero_empleado', 'nombre', 'departamento', 'pin_hash', 'modalidad', 'sede_id', 'horario_id'];
        $params = [$org, $p['numero'], $p['nombre'], $p['departamento'] ?: null, password_hash($pin, PASSWORD_DEFAULT), $modalidad, $p['sede'], $horario];
        foreach ($v as $k => $val) { $cols[] = $k; $params[] = $val; }
        q('INSERT INTO empleados (' . implode(', ', $cols) . ') VALUES (' . implode(', ', array_fill(0, count($cols), '?')) . ')', $params);
        $pines[] = ['numero' => $p['numero'], 'nombre' => $p['nombre'], 'pin' => $pin];
    }
}
auditar($org, 'admin', (int) $admin['id'], $admin['nombre'], 'empleado.importar', 'empleado', null, null, null, [
    'creados' => $respuesta['crear'], 'actualizados' => $respuesta['actualizar'], 'con_errores' => $respuesta['errores'],
    'modalidad_nuevos' => $modalidad, 'sede_id' => $sedeDefecto, 'horario_id' => $horario,
]);
db()->commit();

responder($respuesta + ['pines' => $pines]);
