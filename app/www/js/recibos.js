// Recibos de nómina en la app. La lista (con su detalle) se guarda en el teléfono
// para verla sin internet; abrir el PDF/XML y confirmar de recibido necesitan red.

import { api } from './api.js';
import { kvGet, kvSet } from './db.js';

const VIGENCIA_ENLACE_MS = 12 * 60 * 1000; // el servidor los firma por 15 min
const enlaces = new Map(); // `${id}:${tipo}` → { url, ms }

export async function misRecibos() {
  return (await kvGet('recibos')) || { lista: [], ms: 0 };
}

export const sinVer = (lista) => lista.filter((r) => !r.visto_ms).length;

export async function sincronizarRecibos() {
  const r = await api('empleado/recibos.php');
  const b = { lista: r.recibos, ms: Date.now() };
  await kvSet('recibos', b);
  return b;
}

async function guardarRecibo(recibo) {
  const b = await misRecibos();
  const i = b.lista.findIndex((x) => x.id === recibo.id);
  if (i >= 0) b.lista[i] = recibo; else b.lista.unshift(recibo);
  await kvSet('recibos', b);
  return b;
}

export async function marcarVisto(id) {
  const r = await api('empleado/recibos.php', { metodo: 'POST', cuerpo: { id, accion: 'visto' } });
  return guardarRecibo(r.recibo);
}

export async function confirmarRecibido(id) {
  const r = await api('empleado/recibos.php', { metodo: 'POST', cuerpo: { id, accion: 'acuse' } });
  return guardarRecibo(r.recibo);
}

/** Enlace firmado para abrir el PDF o el XML (se reutiliza mientras no venza). */
export async function enlace(id, tipo) {
  const k = `${id}:${tipo}`;
  const previo = enlaces.get(k);
  if (previo && Date.now() - previo.ms < VIGENCIA_ENLACE_MS) return previo.url;
  const { url } = await api(`empleado/recibos.php?id=${id}&enlace=${tipo}`);
  enlaces.set(k, { url, ms: Date.now() });
  return url;
}

export const enlaceVigente = (id, tipo) => {
  const e = enlaces.get(`${id}:${tipo}`);
  return e && Date.now() - e.ms < VIGENCIA_ENLACE_MS ? e.url : null;
};
