<?php
/**
 * Genera las llaves VAPID para Web Push.
 *   php tools/generar_vapid.php
 * Copia el resultado dentro de 'vapid' en config.php. Hazlo UNA sola vez:
 * si cambias las llaves, los teléfonos tendrán que volver a activar las notificaciones.
 */
if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit;
}
require __DIR__ . '/../lib/util.php';
require __DIR__ . '/../lib/webpush.php';

$k = wp_generar_llaves();
echo "Pega esto en api/config.php:\n\n";
echo "    'vapid' => [\n";
echo "        'publica' => '{$k['publica']}',\n";
echo "        'privada' => '{$k['privada']}',\n";
echo "        'sujeto'  => 'mailto:soporte@tu-dominio.com',\n";
echo "    ],\n\n";
echo "La llave privada es secreta: no la subas a GitHub ni la compartas.\n";
