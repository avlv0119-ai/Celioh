// Actualización en vivo de la app Android (Capacitor), sin reinstalar el APK.
//
// 1. Al abrir la app (con internet) se pregunta al servidor qué versión tiene.
// 2. Si es más nueva, el plugin nativo la descarga a una carpeta propia y
//    revisa cada archivo con su huella (sha256).
// 3. La siguiente vez que se abre la app, se cambia a la versión nueva.
// 4. La versión nueva avisa «arranqué bien» (confirmar). Si no lo logra dos
//    veces seguidas, Android regresa solo a la versión que venía en el APK.
// En la web y en iPhone no hace nada: ahí el service worker ya actualiza solo.

import { esNativo, plugin } from './plataforma.js';
import { kvGet, kvSet } from './db.js';

/** Compara versiones «1.10.0» > «1.9.3». */
export function compararVersion(a, b) {
  const pa = String(a).split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  const pb = String(b).split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0) ? 1 : -1;
  }
  return 0;
}

const nativo = () => (esNativo ? plugin('CeliohNativo') : null);

/**
 * Al arrancar: si ya hay una versión nueva descargada, se cambia a ella
 * (la app se recarga). Devuelve true si se está cambiando.
 */
export async function aplicarActualizacionPendiente() {
  const N = nativo();
  if (!N) return false;
  try {
    const listo = await kvGet('paquete_listo');
    if (!listo || compararVersion(listo.version, self.CELIOH.VERSION) <= 0) return false;
    const est = await N.estado();
    if (est.fallido === listo.version) { await kvSet('paquete_listo', null); return false; }
    await kvSet('paquete_listo', null);
    await N.aplicarPaquete({ ruta: listo.ruta, version: listo.version });
    return true;
  } catch (e) {
    console.warn('Actualización', e);
    return false;
  }
}

/** La versión actual arrancó bien: Android ya no la deshace. */
export async function confirmarArranque() {
  const N = nativo();
  if (N) { try { await N.confirmar(); } catch { /* APK sin el plugin */ } }
}

/** Revisa y descarga en segundo plano (no estorba si falla o no hay red). */
export async function revisarActualizacion() {
  const N = nativo();
  if (!N || !navigator.onLine) return null;
  try {
    const est = await N.estado();
    const base = `${self.CELIOH.API_URL}/app_paquete.php`;
    const r = await fetch(base, { cache: 'no-store' });
    if (!r.ok) return null;
    const p = await r.json();
    if (compararVersion(p.version, self.CELIOH.VERSION) <= 0) return null;
    if ((p.nativo_min || 1) > est.nivel || est.fallido === p.version) return null;
    const listo = await kvGet('paquete_listo');
    if (listo && listo.version === p.version) return listo;
    const { ruta } = await N.descargarPaquete({ base, version: p.version, archivos: p.archivos.map(({ ruta: f, sha256 }) => ({ ruta: f, sha256 })) });
    const nuevo = { version: p.version, ruta };
    await kvSet('paquete_listo', nuevo);
    return nuevo;
  } catch (e) {
    console.warn('Actualización', e);
    return null;
  }
}
