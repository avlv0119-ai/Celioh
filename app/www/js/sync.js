// Cola de sincronización.
// Se dispara al abrir la app, al recuperar conexión (evento "online"), después
// de cada checada y periódicamente mientras haya pendientes. Manda TODAS las
// pendientes en un solo POST (en lotes de 100 si fueran muchas). El servidor
// ignora UUIDs repetidos, así que reintentar nunca duplica.

import { api } from './api.js';
import { kvGet, kvSet, pendientes, actualizarChecada, contarPendientes } from './db.js';
import { espejoColaNativa } from './nativo.js';
import { sincronizarAvisos } from './avisos.js';

const LOTE = 100;
const LOTE_BYTES = 1200000; // las selfies pesan: cada envío queda abajo de ~1.2 MB

/** Parte la cola en lotes por cantidad y por tamaño. */
function lotes(lista) {
  const out = [];
  let actual = [];
  let bytes = 0;
  for (const c of lista) {
    const b = c.payload.foto ? c.payload.foto.length : 0;
    if (actual.length && (actual.length >= LOTE || bytes + b > LOTE_BYTES)) { out.push(actual); actual = []; bytes = 0; }
    actual.push(c);
    bytes += b;
  }
  if (actual.length) out.push(actual);
  return out;
}
let enCurso = null;

export function sincronizar(motivo = 'manual') {
  if (!enCurso) {
    enCurso = ejecutar(motivo).finally(() => { enCurso = null; });
  }
  return enCurso;
}

async function ejecutar(motivo) {
  const sesion = await kvGet('sesion');
  const lista = await pendientes();
  const res = { motivo, enviadas: 0, rechazadas: 0, pendientes: lista.length, error: null, mensaje: '' };

  if (!sesion) return emitir({ ...res, error: 'sin_sesion' });
  if (sesion.vencida) return emitir({ ...res, error: 'sesion_vencida' });

  try {
    if (!lista.length) {
      await api('hora.php'); // solo refresca el ancla de hora
    }
    for (const lote of lotes(lista)) {
      const r = await api('empleado/sincronizar.php', {
        metodo: 'POST',
        cuerpo: { dispositivo_ms: Date.now(), pendientes: lista.length, checadas: lote.map((c) => c.payload) },
        timeout: 30000,
      });
      for (const x of r.resultados) {
        if (x.estado === 'registrada' || x.estado === 'duplicada') {
          await actualizarChecada(x.uuid, { estado: 'enviada', banderas: x.banderas || null, enviada_ms: Date.now(), error: null });
          res.enviadas++;
        } else if (x.uuid) {
          await actualizarChecada(x.uuid, { estado: 'rechazada', error: x.error || 'Rechazada por el servidor' });
          res.rechazadas++;
        }
      }
      if (r.expira_ms) await kvSet('sesion', { ...sesion, expira_ms: r.expira_ms });
    }
    await kvSet('ultima_sync_ms', Date.now());
  } catch (e) {
    res.error = e.sesionVencida ? 'sesion_vencida' : e.sinRed ? 'sin_red' : 'servidor';
    res.mensaje = e.message;
    if (e.sesionVencida) await kvSet('sesion', { ...sesion, vencida: true });
  }
  res.pendientes = await contarPendientes();
  espejoColaNativa().catch(() => {});
  if (!res.error) {
    sincronizarAvisos().then(() => espejoColaNativa()).catch(() => {});
  }
  return emitir(res);
}

function emitir(res) {
  self.dispatchEvent(new CustomEvent('celioh:sync', { detail: res }));
  return res;
}

/** Pide al navegador una sincronización en segundo plano (Chrome/Android). */
export async function pedirSyncFondo() {
  try {
    const reg = await navigator.serviceWorker.ready;
    if (reg.sync) await reg.sync.register('celioh-sync');
  } catch { /* no soportado (iPhone): se envía al volver a abrir la app */ }
}
