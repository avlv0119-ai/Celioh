// Cliente HTTP de la API (Hostinger). Toda respuesta trae servidor_ms y
// se usa como ancla del antitrampa.

import { registrarContacto } from './reloj.js';

export class ErrorApi extends Error {
  constructor(mensaje, status = 0, codigo = '', datos = null) {
    super(mensaje);
    this.status = status;
    this.codigo = codigo;
    this.datos = datos;
  }
  get sinRed() { return this.status === 0; }
  get sesionVencida() { return this.status === 401; }
}

let tokenActual = null;
export function usarToken(t) { tokenActual = t; }

export function urlApi(ruta) {
  return `${self.CELIOH.API_URL.replace(/\/+$/, '')}/${ruta}`;
}

export async function api(ruta, { metodo = 'GET', cuerpo, token = tokenActual, timeout = 20000 } = {}) {
  const control = new AbortController();
  const t = setTimeout(() => control.abort(), timeout);
  const t0 = performance.now();
  let r;
  try {
    r = await fetch(urlApi(ruta), {
      method: metodo,
      headers: {
        ...(cuerpo instanceof FormData ? {} : { 'Content-Type': 'application/json' }), // FormData pone su propio tipo
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: cuerpo instanceof FormData ? cuerpo : cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined,
      signal: control.signal,
      cache: 'no-store',
    });
  } catch (e) {
    throw new ErrorApi('Sin conexión con el servidor.', 0, e.name === 'AbortError' ? 'tiempo' : 'sin_red');
  } finally {
    clearTimeout(t);
  }
  const rtt = performance.now() - t0;
  let datos = null;
  try { datos = await r.json(); } catch { /* respuesta no JSON */ }
  if (datos && typeof datos.servidor_ms === 'number') {
    registrarContacto(datos.servidor_ms, rtt).catch(() => {});
  }
  if (!r.ok || !datos || datos.ok === false) {
    throw new ErrorApi((datos && datos.error) || `Error del servidor (${r.status}).`, r.status, datos && datos.codigo, datos);
  }
  return datos;
}
