// GPS. Funciona sin internet (el GPS no necesita datos).
// Si la precisión es peor que el máximo (100 m por defecto), avisa y sigue
// intentando hasta mejorar o agotar el tiempo.

import { esNativo, plugin } from './plataforma.js';

export class ErrorGeo extends Error {
  constructor(codigo, mensaje) { super(mensaje); this.codigo = codigo; }
}

export function haversine(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const rad = (g) => (g * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

function traducirError(e) {
  const codigo = e && (e.code ?? e.codigo);
  const msg = String((e && e.message) || '');
  if (codigo === 1 || /denied|denegad|permission/i.test(msg)) {
    return new ErrorGeo('permiso', 'Celioh. no tiene permiso para usar tu ubicación.');
  }
  if (codigo === 3 || /timeout/i.test(msg)) {
    return new ErrorGeo('tiempo', 'El GPS tardó demasiado en responder.');
  }
  return new ErrorGeo('no_disponible', 'No se pudo obtener tu ubicación. Revisa que el GPS esté encendido.');
}

function aPosicion(p) {
  return {
    lat: p.coords.latitude,
    lng: p.coords.longitude,
    precision: Math.round(p.coords.accuracy * 10) / 10,
    ts: p.timestamp || Date.now(),
  };
}

/**
 * Busca una posición con precisión ≤ precisionMax.
 * onProgreso({ precision, intento }) se llama con cada lectura.
 * Resuelve { lat, lng, precision, precisa: boolean } con la mejor lectura.
 */
export function ubicacionPrecisa({ precisionMax = 100, tiempoMax = 25000, onProgreso = () => {} } = {}) {
  if (esNativo && plugin('Geolocation')) return ubicacionNativa({ precisionMax, tiempoMax, onProgreso });
  if (!('geolocation' in navigator)) {
    return Promise.reject(new ErrorGeo('no_disponible', 'Este teléfono no tiene GPS disponible.'));
  }
  return new Promise((resolve, reject) => {
    let mejor = null;
    let intento = 0;
    let terminado = false;
    const fin = (fn, v) => {
      if (terminado) return;
      terminado = true;
      navigator.geolocation.clearWatch(id);
      clearTimeout(limite);
      fn(v);
    };
    const id = navigator.geolocation.watchPosition(
      (p) => {
        intento++;
        const pos = aPosicion(p);
        if (!mejor || pos.precision < mejor.precision) mejor = pos;
        onProgreso({ precision: pos.precision, intento });
        if (pos.precision <= precisionMax) fin(resolve, { ...pos, precisa: true });
      },
      (e) => {
        if (e.code === 1 || !mejor) fin(reject, traducirError(e));
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: tiempoMax }
    );
    const limite = setTimeout(() => {
      if (mejor) fin(resolve, { ...mejor, precisa: false });
      else fin(reject, new ErrorGeo('tiempo', 'El GPS no respondió. Sal a un lugar abierto e intenta de nuevo.'));
    }, tiempoMax);
  });
}

async function ubicacionNativa({ precisionMax, tiempoMax, onProgreso }) {
  const G = plugin('Geolocation');
  try {
    const permiso = await G.checkPermissions();
    if (permiso.location !== 'granted') {
      const r = await G.requestPermissions({ permissions: ['location'] });
      if (r.location !== 'granted') throw new ErrorGeo('permiso', 'Celioh. no tiene permiso para usar tu ubicación.');
    }
  } catch (e) {
    if (e instanceof ErrorGeo) throw e;
  }
  const inicio = Date.now();
  let mejor = null;
  let intento = 0;
  while (Date.now() - inicio < tiempoMax) {
    try {
      const p = await G.getCurrentPosition({ enableHighAccuracy: true, timeout: 10000, maximumAge: 0 });
      intento++;
      const pos = aPosicion(p);
      if (!mejor || pos.precision < mejor.precision) mejor = pos;
      onProgreso({ precision: pos.precision, intento });
      if (pos.precision <= precisionMax) return { ...pos, precisa: true };
    } catch (e) {
      const err = traducirError(e);
      if (err.codigo === 'permiso') throw err;
      if (!mejor && Date.now() - inicio > tiempoMax - 2000) throw err;
    }
  }
  if (mejor) return { ...mejor, precisa: false };
  throw new ErrorGeo('tiempo', 'El GPS no respondió. Sal a un lugar abierto e intenta de nuevo.');
}

/** Última ubicación conocida para el clima (sin pedir permiso de nuevo). */
export function ubicacionRapida() {
  return new Promise((resolve) => {
    if (!('geolocation' in navigator)) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (p) => resolve(aPosicion(p)),
      () => resolve(null),
      { enableHighAccuracy: false, maximumAge: 30 * 60000, timeout: 5000 }
    );
  });
}
