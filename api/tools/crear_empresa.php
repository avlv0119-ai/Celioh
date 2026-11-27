<?php
/**
 * Da de alta una empresa nueva con su primer administrador.
 *
 *   php tools/crear_empresa.php --codigo=acme --nombre="Acme S.A. de C.V." \
 *       --correo=rh@acme.com --admin="Nombre del admin" --clave="Contraseña-segura" \
 *       [--zona=America/Monterrey]
 *
 * El código es lo que los empleados escriben al iniciar sesión.
 */
if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit;
}
require __DIR__ . '/../lib/bootstrap.php';

$o = getopt('', ['codigo:', 'nombre:', 'correo:', 'admin:', 'clave:', 'zona::']);
foreach (['codigo', 'nombre', 'correo', 'admin', 'clave'] as $k) {
    if (empty($o[$k])) {
        fwrite(STDERR, "Falta --{$k}. Revisa el encabezado de este archivo.\n");
        exit(1);
    }
}
$codigo = strtolower(trim($o['codigo']));
if (!preg_match('/^[a-z0-9\-]{2,30}$/', $codigo)) {
    fwrite(STDERR, "El código solo puede tener minúsculas, números y guiones (2 a 30).\n");
    exit(1);
}
if (strlen($o['clave']) < 10) {
    fwrite(STDERR, "La contraseña debe tener al menos 10 caracteres.\n");
    exit(1);
}
$zona = zona_valida($o['zona'] ?? null);

db()->beginTransaction();
q('INSERT INTO organizaciones (codigo, nombre, zona_horaria) VALUES (?, ?, ?)', [$codigo, $o['nombre'], $zona]);
$orgId = (int) db()->lastInsertId();
foreach (CONFIG_DEFECTO as $clave => $valor) {
    guardar_config($orgId, $clave, $valor);
}
q(
    'INSERT INTO administradores (organizacion_id, correo, nombre, password_hash) VALUES (?, ?, ?, ?)',
    [$orgId, strtolower(trim($o['correo'])), $o['admin'], password_hash($o['clave'], PASSWORD_DEFAULT)]
);
auditar($orgId, 'sistema', null, 'tools/crear_empresa.php', 'organizacion.crear', 'organizacion', $orgId);
db()->commit();

echo "Empresa «{$o['nombre']}» creada (código: {$codigo}, id: {$orgId}).\n";
echo "Administrador: {$o['correo']}\n";
