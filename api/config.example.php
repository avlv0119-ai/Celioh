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
    // Si la app y la API están en el mismo subdominio no hace falta agregarlo.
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
    //   Déjalo vacío si la app y la API están en el mismo subdominio (se detecta solo).
    //   Si la app vive en otro dominio (p. ej. GitHub Pages), escríbelo:
    //     'rp_id' => 'avlv0119-ai.github.io', 'origenes' => ['https://avlv0119-ai.github.io']
    'webauthn' => [
        'rp_id'    => '',
        'origenes' => [],
    ],

    // Duración de sesiones
    'token_empleado_dias' => 30,   // se renueva con cada sincronización
    'token_admin_horas'   => 8,

    // Carpeta donde se guardan imágenes de avisos y recibos de nómina (XML/PDF).
    // Vacío = api/archivos (la web no puede abrirla: se crea con su .htaccess).
    // Si tu hosting lo permite, usa una carpeta fuera de public_html, p. ej. '/home/u123456789/celioh-archivos'.
    'almacen' => '',

    // Clave para firmar los enlaces de descarga de recibos (vencen en 15 min).
    // Vacío = se deriva de tus otras claves. Si la cambias, los enlaces abiertos dejan de servir.
    'secreto' => '',

    // true solo para pruebas: muestra el detalle de los errores
    'depuracion' => false,
];
