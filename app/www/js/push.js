// Notificaciones Web Push (VAPID). En iPhone solo funcionan con la app
// instalada en la pantalla de inicio (iOS 16.4 o posterior).

import { api } from './api.js';
import { kvGet, kvSet, kvDel } from './db.js';
import { esNativo } from './plataforma.js';

function llaveAplicacion(base64) {
  const relleno = '='.repeat((4 - (base64.length % 4)) % 4);
  const crudo = atob((base64 + relleno).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(crudo, (c) => c.charCodeAt(0));
}

export function soportado() {
  return !esNativo && 'serviceWorker' in navigator && 'PushManager' in self && 'Notification' in self;
}

export async function estado() {
  if (!soportado()) return 'no_soportado';
  if (Notification.permission === 'denied') return 'bloqueado';
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    return sub && (await kvGet('push_activo')) ? 'activo' : 'inactivo';
  } catch {
    return 'inactivo';
  }
}

/** Debe llamarse desde un toque del usuario (iOS lo exige). */
export async function activar(vapidPublica) {
  if (!soportado()) throw new Error('Este teléfono no admite notificaciones web.');
  if (!vapidPublica) throw new Error('Las notificaciones aún no están configuradas en el servidor.');
  const permiso = await Notification.requestPermission();
  if (permiso !== 'granted') throw new Error('No diste permiso para enviar notificaciones.');
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: llaveAplicacion(vapidPublica) });
  }
  await api('empleado/push.php', { metodo: 'POST', cuerpo: sub.toJSON() });
  await kvSet('push_activo', true);
}

export async function desactivar() {
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) {
      try { await api('empleado/push.php', { metodo: 'DELETE', cuerpo: { endpoint: sub.endpoint } }); } catch { /* sin red */ }
      await sub.unsubscribe();
    }
  } finally {
    await kvDel('push_activo');
  }
}
