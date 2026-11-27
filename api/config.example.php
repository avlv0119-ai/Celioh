<?php
/**
 * Celioh. — Configuración del servidor
 *
 * 1. Copia este archivo como config.php (en la misma carpeta /api).
 * 2. Llena los datos. config.php está en .gitignore: NUNCA lo subas a GitHub.
 */
return [
    // Base de datos MySQL de Hostinger (hPanel → Bases de datos → MySQL)
    'db' => [
        'host'    => 'localhost',
        'nombre'  => 'u000000000_celioh',
        'usuario' => 'u000000000_celioh',
        'clave'   => 'CAMBIA-ESTA-CLAVE',
    ],

    // Orígenes que pueden llamar a la API (CORS). Sin "/" al final.
    //   - GitHub Pages:   https://TU-USUARIO.github.io
    //   - App Android:    https://localhost  (Capacitor)
    //   - Pruebas locales: http://localhost:8080
    'cors_origenes' => [
        'https://avlv0119-ai.github.io',
        'https://localhost',
        'http://localhost:8080',
    ],

    // Web Push (VAPID). Genera las llaves con:  php tools/generar_vapid.php
    'vapid' => [
        'publica' => '',
        'privada' => '',
        'sujeto'  => 'mailto:soporte@tu-dominio.com',
    ],

    // Face ID / huella en la PWA (WebAuthn).
    //   rp_id   = dominio donde vive la app, sin https:// ni ruta.
    //   origenes = URL de origen exacta de la app.
    'webauthn' => [
        'rp_id'    => 'avlv0119-ai.github.io',
        'origenes' => ['https://avlv0119-ai.github.io'],
    ],

    // Duración de sesiones
    'token_empleado_dias' => 30,   // se renueva con cada sincronización
    'token_admin_horas'   => 8,

    // true solo para pruebas: muestra el detalle de los errores
    'depuracion' => false,
];
