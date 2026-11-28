/*
 * Celioh. — Service worker
 *  - Guarda toda la app en caché para que abra sin señal.
 *  - Muestra las notificaciones Web Push (VAPID).
 *  - Background Sync (Chrome/Android): envía las pendientes aunque la app esté cerrada.
 *
 * Al publicar cambios, sube VERSION para que los teléfonos descarguen la app nueva.
 */
const VERSION = 'celioh-1.6.1';
importScripts('config.js');

const ARCHIVOS = [
  './',
  'index.html',
  'manifest.webmanifest',
  'config.js',
  'css/tokens.css',
  'css/app.css',
  'css/gafete.css',
  'fonts/manrope.woff2',
  'fonts/bricolage-grotesque.woff2',
  'fonts/dm-mono-400.woff2',
  'fonts/dm-mono-500.woff2',
  'img/logo.svg',
  'img/icons/favicon.svg',
  'img/icons/icon-192.png',
  'img/icons/icon-512.png',
  'img/icons/apple-touch-icon.png',
  'vendor/capacitor.js',
  'vendor/qrcode.js',
  'js/app.js',
  'js/actualizar.js',
  'js/animaciones.js',
  'js/avisos.js',
  'js/api.js',
  'js/biometria.js',
  'js/checar.js',
  'js/clima.js',
  'js/db.js',
  'js/encuestas.js',
  'js/gafete.js',
  'js/geo.js',
  'js/iconos.js',
  'js/jornada.js',
  'js/nativo.js',
  'js/plataforma.js',
  'js/push.js',
  'js/recibos.js',
  'js/reloj.js',
  'js/selfie.js',
  'js/solicitudes.js',
  'js/sync.js',
  'js/ui.js',
  'js/vistas.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(VERSION)
      .then((c) => c.addAll(ARCHIVOS.map((a) => new Request(a, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((ks) => Promise.all(ks.filter((k) => k.startsWith('celioh-') && k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Pide al servidor la versión vigente (con ETag casi siempre responde «sin cambios»).
// Nunca confiar en la caché HTTP del navegador: antes el hosting guardaba los .js
// hasta 7 días y el navegador podía seguir usando una versión vieja.
const revalidar = (req) => fetch(req.mode === 'navigate' ? req : new Request(req, { cache: 'no-cache' }));

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;       // API, clima, etc.: directo a la red
  const base = new URL('./', self.registration.scope).pathname;
  // Imágenes de avisos: nunca cambian (nombre aleatorio), se guardan para verlas sin internet
  if (url.pathname === base + 'api/imagen.php') {
    e.respondWith(caches.open('imagenes-celioh').then(async (c) => (await c.match(req, { ignoreVary: true }))
      || fetch(req).then((r) => { if (r.ok) c.put(req, r.clone()); return r; })));
    return;
  }
  if (url.pathname.startsWith(base + 'api/')) return;    // la API siempre va directo a la red
  if (url.pathname.startsWith(base + 'runners/')) return;
  // El Hub (y lo que pide: js/jornada.js, css/tokens.css, config.js…) nunca sale de la
  // caché de la app, que podría ser de otra versión: siempre del servidor.
  const esHub = url.pathname.startsWith(base + 'admin/')
    || (req.referrer || '').startsWith(new URL('admin/', self.registration.scope).href);
  if (esHub) {
    if (req.mode !== 'navigate') e.respondWith(revalidar(req));
    return;
  }

  // Cache first (la app funciona sin señal); en segundo plano se actualiza la copia.
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const esNavegacion = req.mode === 'navigate';
    const guardada = await cache.match(esNavegacion ? 'index.html' : req, { ignoreSearch: true });
    const red = revalidar(req).then((r) => {
      if (r.ok && !esNavegacion && r.type === 'basic') cache.put(req, r.clone());
      return r;
    }).catch(() => null);
    if (guardada) {
      e.waitUntil(red);
      return guardada;
    }
    const r = await red;
    return r || new Response('Sin conexión', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  })());
});

// ------------------------------------------------------------------ Web Push
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { cuerpo: e.data && e.data.text() }; }
  const titulo = d.titulo || 'Celioh.';
  e.waitUntil(self.registration.showNotification(titulo, {
    body: d.cuerpo || 'Abre Celioh. para enviar tus checadas.',
    icon: 'img/icons/icon-192.png',
    badge: 'img/icons/icon-192.png',
    tag: d.etiqueta || 'celioh',
    ...(d.imagen ? { image: d.imagen } : {}),
    data: { url: d.url || './' },
    lang: 'es-MX',
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const destino = new URL(e.notification.data && e.notification.data.url || './', self.registration.scope).href;
  e.waitUntil((async () => {
    const ventanas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const aviso = new URL(destino).searchParams.get('aviso');
    const recibos = new URL(destino).searchParams.has('recibos');
    const solicitudes = new URL(destino).searchParams.has('solicitudes');
    const encuesta = new URL(destino).searchParams.get('encuesta');
    for (const v of ventanas) {
      if (v.url.startsWith(self.registration.scope)) {
        await v.focus();
        v.postMessage(aviso ? { tipo: 'abrir-aviso', id: Number(aviso) } : recibos ? { tipo: 'abrir-recibos' }
          : solicitudes ? { tipo: 'abrir-solicitudes' } : encuesta ? { tipo: 'abrir-encuesta', id: Number(encuesta) } : { tipo: 'sincronizar' });
        return;
      }
    }
    await self.clients.openWindow(destino);
  })());
});

// ------------------------------------------------------------------ Background Sync
self.addEventListener('sync', (e) => {
  if (e.tag === 'celioh-sync') e.waitUntil(sincronizarDesdeSW());
});

function abrirDB() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open('celioh', 1);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      if (!db.objectStoreNames.contains('checadas')) {
        const s = db.createObjectStore('checadas', { keyPath: 'uuid' });
        s.createIndex('estado', 'estado');
        s.createIndex('ts_ms', 'ts_ms');
      }
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

const pedir = (req) => new Promise((ok, mal) => { req.onsuccess = () => ok(req.result); req.onerror = () => mal(req.error); });

async function sincronizarDesdeSW() {
  const db = await abrirDB();
  const sesion = await pedir(db.transaction('kv').objectStore('kv').get('sesion'));
  if (!sesion || sesion.vencida) return;
  const lista = await pedir(db.transaction('checadas').objectStore('checadas').index('estado').getAll('pendiente'));
  if (!lista.length) return;
  const r = await fetch(`${self.CELIOH.API_URL.replace(/\/+$/, '')}/empleado/sincronizar.php`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sesion.token}` },
    body: JSON.stringify({ dispositivo_ms: Date.now(), pendientes: lista.length, checadas: lista.map((c) => c.payload) }),
  });
  if (r.status === 401) return;
  if (!r.ok) throw new Error('Servidor no disponible'); // el navegador reintentará
  const datos = await r.json();
  const tx = db.transaction('checadas', 'readwrite');
  const s = tx.objectStore('checadas');
  for (const x of datos.resultados || []) {
    const c = await pedir(s.get(x.uuid));
    if (!c) continue;
    if (x.estado === 'registrada' || x.estado === 'duplicada') s.put({ ...c, estado: 'enviada', banderas: x.banderas || null, enviada_ms: Date.now() });
    else s.put({ ...c, estado: 'rechazada', error: x.error || 'Rechazada' });
  }
  await new Promise((ok) => { tx.oncomplete = ok; tx.onerror = ok; });
  const ventanas = await self.clients.matchAll({ type: 'window' });
  ventanas.forEach((v) => v.postMessage({ tipo: 'sincronizado' }));
}

self.addEventListener('message', (e) => {
  if (e.data && e.data.tipo === 'SKIP_WAITING') self.skipWaiting();
});
