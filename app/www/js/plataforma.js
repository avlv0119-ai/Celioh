// Detección de plataforma: iPhone/iPad, PWA instalada, app Android (Capacitor).

export const esNativo = !!(self.Capacitor && typeof self.Capacitor.isNativePlatform === 'function' && self.Capacitor.isNativePlatform());

export const esIOS = /iPad|iPhone|iPod/.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export const esAndroid = /Android/i.test(navigator.userAgent);

export function esStandalone() {
  return (self.matchMedia && matchMedia('(display-mode: standalone)').matches)
    || (self.matchMedia && matchMedia('(display-mode: fullscreen)').matches)
    || navigator.standalone === true;
}

/** En iPhone, la app solo funciona instalada en la pantalla de inicio. */
export function debeInstalar() {
  if (new URLSearchParams(location.search).has('forzar-instalacion')) return true; // para revisar la pantalla en escritorio
  return esIOS && !esNativo && !esStandalone();
}

export const origenChecada = esNativo ? 'android' : 'pwa';

const plugins = new Map();

/**
 * Plugin nativo de Capacitor por nombre (o null en la web).
 * vendor/capacitor.js (núcleo de Capacitor, sin bundler) aporta registerPlugin.
 */
export function plugin(nombre) {
  if (!esNativo || !self.Capacitor || typeof self.Capacitor.registerPlugin !== 'function') return null;
  if (!plugins.has(nombre)) plugins.set(nombre, self.Capacitor.registerPlugin(nombre));
  return plugins.get(nombre);
}
