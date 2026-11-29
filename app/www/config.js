/*
 * Celioh. — Configuración de la app (la leen la página, el Hub y el service worker).
 *
 * API_URL: dirección de la carpeta /api, SIN "/" al final.
 *   - Vacío (''): la app busca la API en el mismo sitio, en la carpeta "api"
 *     de donde está este archivo. Es lo correcto si subiste todo (app + api)
 *     a la misma carpeta de tu subdominio de Hostinger.
 *   - Si la app vive en otro lado (GitHub Pages) o vas a compilar el APK de
 *     Android, escribe la dirección completa: 'https://celioh.tu-dominio.com/api'
 * EMPRESA: código de empresa que se llena solo en el login (opcional).
 *          También se puede mandar en el link: https://…/?empresa=demo
 *
 * Al cambiar algo aquí, sube también la versión en sw.js (VERSION) para que
 * los teléfonos descarguen la app nueva.
 */
self.CELIOH = {
  API_URL: '',
  EMPRESA: '',
  VERSION: '1.6.2',
  // Nivel de funciones nativas de Android que necesita esta versión (ver app/nativo/CeliohNativo.java).
  // Si lo subes, los teléfonos con un APK anterior no reciben la actualización en vivo hasta reinstalar.
  NATIVO_MIN: 1,
};

(function () {
  var c = self.CELIOH;
  // Pruebas en tu computadora: si abres la app en localhost con puerto, usa la API local.
  if (self.location && /^(localhost|127\.0\.0\.1)$/.test(self.location.hostname) && self.location.port !== '') {
    c.API_URL = 'http://' + self.location.hostname + ':8090/api';
    return;
  }
  if (!c.API_URL) {
    // Carpeta "api" junto a este archivo (sirve para la app, el Hub y el service worker)
    var base = (self.document && document.currentScript && document.currentScript.src) || self.location.href;
    c.API_URL = new URL('api', base).href;
  }
})();
