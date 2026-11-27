/*
 * Celioh. — Configuración de la app (la leen la página y el service worker).
 *
 * API_URL: dirección de la carpeta /api en Hostinger, SIN "/" al final.
 *          Ejemplo: "https://tu-dominio.com/api"
 * EMPRESA: código de empresa que se llena solo en el login (opcional).
 *          También se puede mandar en el link: https://…/Celioh/?empresa=demo
 *
 * Al cambiar algo aquí, sube también la versión en sw.js (VERSION) para que
 * los teléfonos descarguen la app nueva.
 */
self.CELIOH = {
  API_URL: 'https://TU-DOMINIO.com/api',
  EMPRESA: '',
  VERSION: '1.0.0',
};

// Pruebas en tu computadora: si abres la app en localhost, usa la API local.
if (self.location && /^(localhost|127\.0\.0\.1)$/.test(self.location.hostname) && self.location.port !== '') {
  self.CELIOH.API_URL = 'http://' + self.location.hostname + ':8090/api';
}
