// Integración con la app Android (Capacitor). En la web todo esto no hace nada.
//
// El background runner corre en un contexto aparte que NO puede leer
// IndexedDB, así que le copiamos la cola de pendientes (con el token y la URL
// de la API) a su almacén CapacitorKV. El runner la manda cada ~15 minutos
// aunque la app esté cerrada. Si una checada llega dos veces, el servidor la
// reconoce por su UUID y no la duplica.

import { esNativo, plugin } from './plataforma.js';
import { kvGet, pendientes } from './db.js';

const ETIQUETA_RUNNER = 'mx.celioh.sync';

export async function iniciarNativo({ alRecuperarRed }) {
  if (!esNativo) return;
  const Network = plugin('Network');
  if (Network) {
    try {
      await Network.addListener('networkStatusChange', (s) => { if (s.connected) alRecuperarRed(); });
    } catch (e) { console.warn('Network', e); }
  }
  const Runner = plugin('BackgroundRunner');
  if (Runner) {
    try {
      const p = await Runner.checkPermissions();
      if (p.notifications !== 'granted') await Runner.requestPermissions({ apis: ['notifications'] });
    } catch (e) { console.warn('BackgroundRunner permisos', e); }
  }
}

/** Copia la cola actual al runner. Se llama después de checar y de sincronizar. */
export async function espejoColaNativa() {
  if (!esNativo) return;
  const Runner = plugin('BackgroundRunner');
  if (!Runner) return;
  const [sesion, perfil, lista, avisos] = await Promise.all([kvGet('sesion'), kvGet('perfil'), pendientes(), kvGet('avisos')]);
  const ultimoAviso = avisos && avisos.lista.length ? Math.max(...avisos.lista.map((a) => a.id)) : 0;
  await Runner.dispatchEvent({
    label: ETIQUETA_RUNNER,
    event: 'celiohGuardarCola',
    details: {
      api_url: self.CELIOH.API_URL,
      token: sesion && !sesion.vencida ? sesion.token : '',
      checadas: lista.map((c) => ({ ...c.payload, origen: 'android_bg' })),
      corte: perfil ? perfil.corte : null,
      ultimo_aviso_id: ultimoAviso,
    },
  });
}

/** ¿Hay red según el sistema? (más confiable que navigator.onLine en Android). */
export async function hayRed() {
  if (!esNativo) return navigator.onLine;
  const Network = plugin('Network');
  if (!Network) return navigator.onLine;
  try { return (await Network.getStatus()).connected; } catch { return navigator.onLine; }
}
