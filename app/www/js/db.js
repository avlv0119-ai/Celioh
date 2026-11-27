// Almacenamiento local en IndexedDB (no localStorage).
//   kv:        sesión, perfil, ancla de hora, caché de historial y clima, etc.
//   checadas:  cada checada con su estado (pendiente | enviada | rechazada)
// El service worker y el runner de Android leen las mismas estructuras.

const NOMBRE = 'celioh';
const VERSION = 1;
let conexion = null;

function abrir() {
  if (conexion) return conexion;
  conexion = new Promise((resolve, reject) => {
    const req = indexedDB.open(NOMBRE, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      if (!db.objectStoreNames.contains('checadas')) {
        const s = db.createObjectStore('checadas', { keyPath: 'uuid' });
        s.createIndex('estado', 'estado');
        s.createIndex('ts_ms', 'ts_ms');
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => { db.close(); conexion = null; };
      resolve(db);
    };
    req.onerror = () => { conexion = null; reject(req.error); };
    req.onblocked = () => reject(new Error('La base local está bloqueada por otra pestaña.'));
  });
  return conexion;
}

function promesa(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tienda(nombre, modo = 'readonly') {
  const db = await abrir();
  return db.transaction(nombre, modo).objectStore(nombre);
}

// ---------------- kv ----------------
export async function kvGet(clave, defecto = null) {
  const v = await promesa((await tienda('kv')).get(clave));
  return v === undefined ? defecto : v;
}
export async function kvSet(clave, valor) {
  return promesa((await tienda('kv', 'readwrite')).put(valor, clave));
}
export async function kvDel(clave) {
  return promesa((await tienda('kv', 'readwrite')).delete(clave));
}

// ---------------- checadas ----------------
export async function guardarChecada(c) {
  return promesa((await tienda('checadas', 'readwrite')).put(c));
}

export async function obtenerChecada(uuid) {
  return promesa((await tienda('checadas')).get(uuid));
}

export async function actualizarChecada(uuid, cambios) {
  const db = await abrir();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('checadas', 'readwrite');
    const s = tx.objectStore('checadas');
    const r = s.get(uuid);
    r.onsuccess = () => {
      if (r.result) s.put({ ...r.result, ...cambios });
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function pendientes() {
  const lista = await promesa((await tienda('checadas')).index('estado').getAll('pendiente'));
  return lista.sort((a, b) => a.ts_ms - b.ts_ms);
}

export async function contarPendientes() {
  return promesa((await tienda('checadas')).index('estado').count('pendiente'));
}

export async function checadasDesde(ms) {
  const lista = await promesa((await tienda('checadas')).index('ts_ms').getAll(IDBKeyRange.lowerBound(ms)));
  return lista.sort((a, b) => a.ts_ms - b.ts_ms);
}

/** Borra checadas enviadas de hace más de N días (las pendientes nunca se borran). */
export async function limpiarAntiguas(dias = 60) {
  const limite = Date.now() - dias * 86400000;
  const db = await abrir();
  return new Promise((resolve) => {
    const tx = db.transaction('checadas', 'readwrite');
    const idx = tx.objectStore('checadas').index('ts_ms');
    idx.openCursor(IDBKeyRange.upperBound(limite)).onsuccess = (e) => {
      const cur = e.target.result;
      if (!cur) return;
      if (cur.value.estado !== 'pendiente') cur.delete();
      cur.continue();
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

/** Al cerrar sesión: borra todo menos las checadas pendientes. */
export async function borrarSesionLocal() {
  const db = await abrir();
  const conservar = ['empresa', 'numero', 'max_visto_ms'];
  await new Promise((resolve, reject) => {
    const tx = db.transaction('kv', 'readwrite');
    const s = tx.objectStore('kv');
    s.getAllKeys().onsuccess = (e) => {
      for (const k of e.target.result) if (!conservar.includes(k)) s.delete(k);
    };
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
}

/** Vacía las checadas locales (solo se usa al cerrar sesión sin pendientes). */
export async function vaciarChecadas() {
  return promesa((await tienda('checadas', 'readwrite')).clear());
}

export async function persistir() {
  try {
    if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist();
  } catch { /* sin soporte */ }
  return false;
}
