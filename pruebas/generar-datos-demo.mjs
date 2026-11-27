// Genera dos semanas de checadas DEMO usando la API real (login + sincronizar),
// igual que lo haría un teléfono. Útil para ver el Hub con datos.
//
//   CELIOH_API=http://127.0.0.1:8090/api node pruebas/generar-datos-demo.mjs
//
// Las checadas de días anteriores al último corte quedan «fuera de corte»
// (llegan tarde a propósito): es el comportamiento correcto.
import crypto from 'node:crypto';

const API = process.env.CELIOH_API || 'http://127.0.0.1:8090/api';
const TZ_OFFSET_MIN = -6 * 60; // America/Monterrey (sin horario de verano)

const EMPLEADOS = [
  { numero: '1001', pin: '1234', lat: 25.701, lng: -100.335, turno: [9, 0], comida: true },
  { numero: '1002', pin: '2345', lat: 25.644, lng: -100.287, turno: [9, 0], comida: true },
  { numero: '2001', pin: '3456', lat: 25.6695, lng: -100.3096, turno: [9, 0], comida: true },
  { numero: '2002', pin: '4567', lat: 25.7818, lng: -100.1882, turno: [22, 0], comida: true, nocturno: true },
];

async function llamar(ruta, cuerpo, token) {
  const r = await fetch(`${API}/${ruta}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(cuerpo),
  });
  const d = await r.json();
  if (!r.ok) throw new Error(`${ruta}: ${d.error}`);
  return d;
}

/** ms UTC de una fecha local de Monterrey. */
function msLocal(ymd, h, m) {
  const [y, mo, d] = ymd.split('-').map(Number);
  return Date.UTC(y, mo - 1, d, h, m) - TZ_OFFSET_MIN * 60000;
}

function diasHabiles(n) {
  const out = [];
  const hoy = new Date(Date.now() + TZ_OFFSET_MIN * 60000);
  for (let i = n; i >= 0; i--) {
    const d = new Date(hoy);
    d.setUTCDate(d.getUTCDate() - i);
    const dow = d.getUTCDay();
    if (dow >= 1 && dow <= 5) out.push(d.toISOString().slice(0, 10));
  }
  return out;
}

const azar = (a, b) => a + Math.floor(Math.random() * (b - a + 1));

for (const e of EMPLEADOS) {
  const { token } = await llamar('empleado/login.php', { empresa: 'demo', numero: e.numero, pin: e.pin });
  const checadas = [];
  const ahora = Date.now();
  for (const dia of diasHabiles(13)) {
    if (Math.random() < 0.08) continue; // falta ocasional
    const [h, m] = e.turno;
    const entrada = msLocal(dia, h, m) + azar(-8, 22) * 60000;
    const eventos = [['entrada', entrada]];
    if (e.nocturno) {
      eventos.push(['salida_comer', entrada + 4 * 3600000], ['regreso_comer', entrada + 4.5 * 3600000], ['salida', entrada + 8 * 3600000 + azar(0, 15) * 60000]);
    } else {
      const comida = msLocal(dia, 14, 0) + azar(-30, 30) * 60000;
      eventos.push(['salida_comer', comida], ['regreso_comer', comida + azar(45, 65) * 60000], ['salida', msLocal(dia, 18, 0) + azar(0, 25) * 60000]);
    }
    for (const [tipo, ts] of eventos) {
      if (ts > ahora) continue;
      checadas.push({
        uuid: crypto.randomUUID(), tipo, ts_ms: ts, perf_ms: null, ancla: null, max_visto_ms: null,
        lat: e.lat + (Math.random() - 0.5) * 0.0006, lng: e.lng + (Math.random() - 0.5) * 0.0006,
        precision: azar(6, 35), dentro_radio: true, verificacion: Math.random() < 0.6 ? 'pin' : 'ninguna', origen: 'pwa',
      });
    }
  }
  const r = await llamar('empleado/sincronizar.php', { dispositivo_ms: Date.now(), pendientes: checadas.length, checadas }, token);
  const est = r.resultados.reduce((a, x) => ({ ...a, [x.estado]: (a[x.estado] || 0) + 1 }), {});
  console.log(`${e.numero}: ${checadas.length} checadas →`, est);
}
