// Clima de la sede con Open-Meteo (gratis, sin llave). Si falla, la tarjeta
// queda en estado neutral y checar sigue funcionando.

import { kvGet, kvSet } from './db.js';

const VIGENCIA_MS = 30 * 60000;

const CODIGOS = [
  [[0], 'Despejado', 'sun', 'moon'],
  [[1, 2], 'Parcialmente nublado', 'cloud-sun', 'cloud-moon'],
  [[3], 'Nublado', 'cloud', 'cloud'],
  [[45, 48], 'Niebla', 'cloud-fog', 'cloud-fog'],
  [[51, 53, 55, 56, 57], 'Llovizna', 'cloud-drizzle', 'cloud-drizzle'],
  [[61, 63, 65, 66, 67, 80, 81, 82], 'Lluvia', 'cloud-rain', 'cloud-rain'],
  [[71, 73, 75, 77, 85, 86], 'Nieve', 'cloud-snow', 'cloud-snow'],
  [[95, 96, 99], 'Tormenta', 'cloud-lightning', 'cloud-lightning'],
];

export function describir(codigo, esDia) {
  for (const [lista, etiqueta, iconoDia, iconoNoche] of CODIGOS) {
    if (lista.includes(codigo)) {
      const e = codigo === 0 && esDia ? 'Soleado' : etiqueta;
      return { etiqueta: e, icono: esDia ? iconoDia : iconoNoche };
    }
  }
  return { etiqueta: 'Sin datos', icono: 'cloud' };
}

/** Devuelve { temperatura, etiqueta, icono, ms } o null. Usa caché de 30 min. */
export async function obtenerClima(lat, lng) {
  if (lat == null || lng == null) return null;
  const cache = await kvGet('clima');
  const mismaZona = cache && Math.abs(cache.lat - lat) < 0.05 && Math.abs(cache.lng - lng) < 0.05;
  if (mismaZona && Date.now() - cache.ms < VIGENCIA_MS) return cache;
  if (!navigator.onLine) return mismaZona ? cache : null;
  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(3)}&longitude=${lng.toFixed(3)}&current=temperature_2m,weather_code,is_day&timezone=auto`;
    const control = new AbortController();
    const t = setTimeout(() => control.abort(), 8000);
    const r = await fetch(url, { signal: control.signal });
    clearTimeout(t);
    if (!r.ok) throw new Error(String(r.status));
    const d = await r.json();
    const cur = d.current;
    const info = describir(cur.weather_code, cur.is_day === 1);
    const clima = { temperatura: Math.round(cur.temperature_2m), ...info, ms: Date.now(), lat, lng };
    await kvSet('clima', clima);
    return clima;
  } catch {
    return mismaZona ? cache : null;
  }
}

/** Momento del día para la tarjeta del cielo. */
export function momentoDelDia(minutosLocales) {
  const h = minutosLocales / 60;
  if (h >= 5 && h < 8) return 'amanecer';
  if (h >= 8 && h < 17.5) return 'dia';
  if (h >= 17.5 && h < 20) return 'atardecer';
  return 'noche';
}
