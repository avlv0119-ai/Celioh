// Anclas de hora para el antitrampa.
//
// Cada vez que el servidor responde guardamos: su hora, la del teléfono y
// performance.now() (reloj monotónico que no cambia aunque muevan la hora).
// También recordamos la hora más alta que ha visto el teléfono: si el reloj
// retrocede, el servidor lo nota.

import { kvGet, kvSet } from './db.js';

export const PAGINA_ID = (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2));

let ancla = null;
let maxVisto = 0;
let ultimoGuardado = 0;

export async function iniciarReloj() {
  ancla = await kvGet('ancla');
  maxVisto = (await kvGet('max_visto_ms')) || 0;
  setInterval(tic, 1000);
}

function tic() {
  const ahora = Date.now();
  if (ahora > maxVisto) {
    maxVisto = ahora;
    if (ahora - ultimoGuardado > 30000) {
      ultimoGuardado = ahora;
      kvSet('max_visto_ms', maxVisto).catch(() => {});
    }
  }
}

/** Lo llama api.js con la hora del servidor y el tiempo de ida y vuelta. */
export async function registrarContacto(servidorMs, rttMs) {
  const dispositivo = Date.now();
  ancla = {
    servidor_ms: Math.round(servidorMs + rttMs / 2),
    dispositivo_ms: dispositivo,
    perf_ms: performance.now(),
    pagina_id: PAGINA_ID,
  };
  // Si el reloj del teléfono está bien, este momento es confiable: reiniciamos el máximo visto.
  if (Math.abs(dispositivo - ancla.servidor_ms) < 5 * 60000) {
    maxVisto = Math.max(dispositivo, ancla.servidor_ms);
    await kvSet('max_visto_ms', maxVisto);
  }
  await kvSet('ancla', ancla);
}

/** Datos antitrampa que viajan con cada checada. Devuelve el máximo visto ANTES de este momento. */
export function datosHora() {
  const maxAntes = maxVisto;
  tic();
  return {
    ts_ms: Date.now(),
    perf_ms: Math.round(performance.now() * 1000) / 1000,
    ancla: ancla ? {
      servidor_ms: ancla.servidor_ms,
      dispositivo_ms: ancla.dispositivo_ms,
      perf_ms: ancla.pagina_id === PAGINA_ID ? Math.round(ancla.perf_ms * 1000) / 1000 : null,
    } : null,
    max_visto_ms: maxAntes || null,
  };
}

/** Desfase del reloj del teléfono respecto al servidor (ms) en el último contacto. */
export function desfaseConocido() {
  return ancla ? ancla.dispositivo_ms - ancla.servidor_ms : 0;
}

export function ultimoContacto() {
  return ancla ? ancla.servidor_ms : null;
}
