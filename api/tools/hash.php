<?php
/**
 * Genera el hash de un PIN o contraseña para insertarlo a mano en la base.
 *   php tools/hash.php 1234
 */
if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit;
}
if ($argc < 2) {
    fwrite(STDERR, "Uso: php tools/hash.php <pin-o-contraseña>\n");
    exit(1);
}
echo password_hash($argv[1], PASSWORD_DEFAULT), "\n";
