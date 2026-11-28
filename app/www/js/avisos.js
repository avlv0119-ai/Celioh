// Avisos de RH en la app. Funcionan sin internet:
//  - la bandeja se guarda en IndexedDB (kv "avisos")
//  - "leído" y "enterado" se guardan en una cola (kv "avisos_marcas") y se
//    envían al sincronizar; el servidor las aplica de forma idempotente.

import { api } from './api.js';
import { kvGet, kvSet } from './db.js';

let enCurso = null;

export async function bandeja() {
  return (await kvGet('avisos')) || { lista: [], ms: 0 };
}

export function contarSinLeer(lista) {
  return lista.filter((a) => !a.leido_ms).length;
}

/** El aviso que debe destacarse en Inicio: importante o con confirmación pendiente. */
export function destacado(lista) {
  return lista.find((a) => (a.requiere_confirmacion && !a.confirmado_ms) || (a.importancia === 'importante' && !a.leido_ms)) || null;
}

/** Marca un aviso como leído (y opcionalmente "enterado") aunque no haya señal. */
export async function marcar(id, { confirmar = false } = {}) {
  const b = await bandeja();
  const a = b.lista.find((x) => x.id === id);
  if (!a) return;
  const ahora = Date.now();
  let cambio = false;
  if (!a.leido_ms) { a.leido_ms = ahora; cambio = true; }
  if (confirmar && a.requiere_confirmacion && !a.confirmado_ms) { a.confirmado_ms = ahora; cambio = true; }
  if (!cambio) return;
  await kvSet('avisos', b);
  const marcas = (await kvGet('avisos_marcas')) || [];
  const previa = marcas.find((m) => m.id === id);
  if (previa) previa.confirmar = previa.confirmar || confirmar;
  else marcas.push({ id, confirmar });
  await kvSet('avisos_marcas', marcas);
  avisar(b.lista);
  sincronizarAvisos().catch(() => {});
}

/** Envía las marcas pendientes y descarga la bandeja. */
export function sincronizarAvisos() {
  if (!enCurso) enCurso = ejecutar().finally(() => { enCurso = null; });
  return enCurso;
}

async function ejecutar() {
  const marcas = (await kvGet('avisos_marcas')) || [];
  if (marcas.length) {
    await api('empleado/avisos.php', { metodo: 'POST', cuerpo: { marcas } });
    // Solo se quitan las que se enviaron (pudieron llegar más mientras tanto)
    const ahora = (await kvGet('avisos_marcas')) || [];
    await kvSet('avisos_marcas', ahora.filter((m) => !marcas.some((x) => x.id === m.id && x.confirmar === m.confirmar)));
  }
  const r = await api('empleado/avisos.php');
  // Si quedó alguna marca sin enviar, se respeta en la copia local
  const pendientes = (await kvGet('avisos_marcas')) || [];
  for (const m of pendientes) {
    const a = r.avisos.find((x) => x.id === m.id);
    if (a) {
      a.leido_ms = a.leido_ms || Date.now();
      if (m.confirmar && a.requiere_confirmacion) a.confirmado_ms = a.confirmado_ms || Date.now();
    }
  }
  const b = { lista: r.avisos, ms: Date.now() };
  await kvSet('avisos', b);
  avisar(b.lista);
  precargarImagenes(b.lista).catch(() => {});
  return b;
}

/** Guarda las imágenes de los avisos en el teléfono para verlas sin internet. */
export const CACHE_IMAGENES = 'imagenes-celioh';
async function precargarImagenes(lista) {
  if (!('caches' in self)) return;
  const urls = [...new Set(lista.flatMap((a) => (a.imagenes || []).map((i) => i.url)))];
  if (!urls.length) return;
  const c = await caches.open(CACHE_IMAGENES);
  for (const u of urls) {
    if (await c.match(u, { ignoreVary: true })) continue;
    try {
      const r = await fetch(u, { mode: 'cors', credentials: 'omit' });
      if (r.ok) await c.put(u, r);
    } catch { /* sin red: se intenta en la siguiente sincronización */ }
  }
}

function avisar(lista) {
  self.dispatchEvent(new CustomEvent('celioh:avisos', { detail: { lista, sin_leer: contarSinLeer(lista) } }));
}
