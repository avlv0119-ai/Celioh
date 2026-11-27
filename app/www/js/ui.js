// Utilidades de interfaz: formato de fechas/horas, escape de HTML, avisos y hojas.

import { icono } from './iconos.js';

export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const LOCALE = 'es-MX';
const cacheFmt = new Map();
function fmt(tz, opciones) {
  const k = tz + JSON.stringify(opciones);
  if (!cacheFmt.has(k)) cacheFmt.set(k, new Intl.DateTimeFormat(LOCALE, { timeZone: tz || undefined, ...opciones }));
  return cacheFmt.get(k);
}

/** "9:05 a. m." */
export function fmtHora(ms, tz) {
  return fmt(tz, { hour: 'numeric', minute: '2-digit', hour12: true }).format(ms);
}

/** Partes de la hora para el reloj grande: { hm: "11:47", periodo: "a. m." } */
export function partesHora(ms, tz) {
  const p = fmt(tz, { hour: 'numeric', minute: '2-digit', hour12: true }).formatToParts(ms);
  const hm = p.filter((x) => ['hour', 'literal', 'minute'].includes(x.type)).map((x) => x.value).join('').trim();
  const periodo = p.filter((x) => x.type === 'dayPeriod').map((x) => x.value).join('').trim();
  return { hm: hm.replace(/\s+$/, ''), periodo };
}

/** "27 de noviembre" */
export function fmtDiaMes(ms, tz) {
  return fmt(tz, { day: 'numeric', month: 'long' }).format(ms);
}

/** "viernes, 27 de noviembre" */
export function fmtFechaLarga(ms, tz) {
  return fmt(tz, { weekday: 'long', day: 'numeric', month: 'long' }).format(ms);
}

/** "vie 27 nov" */
export function fmtFechaCorta(ms, tz) {
  return fmt(tz, { weekday: 'short', day: 'numeric', month: 'short' }).format(ms).replace(/\./g, '');
}

/** Fecha local YYYY-MM-DD en la zona horaria dada. */
export function fechaLocal(ms, tz) {
  const p = fmt(tz, { year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(ms);
  const g = (t) => p.find((x) => x.type === t).value;
  return `${g('year')}-${g('month')}-${g('day')}`;
}

/** Hora local en minutos desde medianoche. */
export function minutosLocal(ms, tz) {
  const p = fmt(tz, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(ms);
  return Number(p.find((x) => x.type === 'hour').value) * 60 + Number(p.find((x) => x.type === 'minute').value);
}

/** Día ISO de la semana (1 = lunes … 7 = domingo) de una fecha YYYY-MM-DD. */
export function diaSemana(ymd) {
  const d = new Date(`${ymd}T12:00:00Z`).getUTCDay();
  return d === 0 ? 7 : d;
}

export function sumarDias(ymd, n) {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Instante (ms) de una fecha "YYYY-MM-DD" y hora "HH:MM" locales en una zona horaria. */
export function msDeFechaHora(ymd, hhmm, tz) {
  const [y, mo, d] = ymd.split('-').map(Number);
  const [h, mi] = hhmm.split(':').map(Number);
  let ms = Date.UTC(y, mo - 1, d, h, mi);
  for (let i = 0; i < 2; i++) { // dos pasadas por si hay cambio de horario
    const minutosDesdeMedianoche = minutosLocal(ms, tz) + diasEntre(ymd, fechaLocal(ms, tz)) * 1440;
    ms += (h * 60 + mi - minutosDesdeMedianoche) * 60000;
  }
  return ms;
}
function diasEntre(a, b) {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
}

/** "7:45 h" */
export function fmtDuracion(ms) {
  const min = Math.max(0, Math.floor(ms / 60000));
  return `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')} h`;
}

/** "7 h 45 min" */
export function fmtDuracionLarga(ms) {
  const min = Math.max(0, Math.round(ms / 60000));
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

export function fmtRelativo(ms) {
  if (!ms) return 'nunca';
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 60) return 'hace un momento';
  if (s < 3600) return `hace ${Math.floor(s / 60)} min`;
  if (s < 86400) return `hace ${Math.floor(s / 3600)} h`;
  return `hace ${Math.floor(s / 86400)} d`;
}

export const NOMBRE_DIA = ['', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
export const DIA_CORTO = ['', 'L', 'M', 'Mi', 'J', 'V', 'S', 'D'];

export function resumenDias(dias) {
  const s = [...dias].sort().join(',');
  if (s === '1,2,3,4,5') return 'Lunes a viernes';
  if (s === '1,2,3,4,5,6') return 'Lunes a sábado';
  if (s === '1,2,3,4,5,6,7') return 'Todos los días';
  return dias.map((d) => DIA_CORTO[d]).join(', ');
}

export function hora12(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  const p = h < 12 ? 'a. m.' : 'p. m.';
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${p}`;
}

// ---------------------------------------------------------------- avisos
export function aviso(mensaje, tipo = 'info', ms = 3800) {
  const cont = document.getElementById('avisos');
  if (!cont) return;
  const el = document.createElement('div');
  const ico = { ok: 'circle-check', error: 'alerta', info: 'info', pend: 'cloud-upload' }[tipo] || 'info';
  el.className = `aviso aviso--${tipo}`;
  el.innerHTML = `${icono(ico, { tam: 20 })}<span>${esc(mensaje)}</span>`;
  cont.appendChild(el);
  requestAnimationFrame(() => el.classList.add('aviso--visible'));
  setTimeout(() => {
    el.classList.remove('aviso--visible');
    setTimeout(() => el.remove(), 300);
  }, ms);
}

// ---------------------------------------------------------------- hojas (bottom sheets)
let hojaAbierta = null;

/**
 * Abre una hoja modal. contenido: string HTML. Devuelve { el, cerrar }.
 * opciones.alCerrar se llama al cerrar. opciones.bloqueada evita cerrar tocando afuera.
 */
export function abrirHoja(contenido, { etiqueta = 'Diálogo', alCerrar, bloqueada = false } = {}) {
  cerrarHoja();
  const capa = document.getElementById('capa');
  const anterior = document.activeElement;
  capa.innerHTML = `
    <div class="hoja-fondo" data-cerrar="${bloqueada ? '' : '1'}"></div>
    <section class="hoja" role="dialog" aria-modal="true" aria-label="${esc(etiqueta)}" tabindex="-1">
      <div class="hoja__asa" aria-hidden="true"></div>
      <div class="hoja__contenido">${contenido}</div>
    </section>`;
  capa.hidden = false;
  document.body.classList.add('con-hoja');
  const el = capa.querySelector('.hoja');
  requestAnimationFrame(() => capa.classList.add('capa--visible'));
  const enfocable = el.querySelector('[autofocus], button, input, a[href]');
  (enfocable || el).focus({ preventScroll: true });

  const teclas = (e) => {
    if (e.key === 'Escape' && !bloqueada) cerrar();
    if (e.key === 'Tab') {
      const f = [...el.querySelectorAll('button:not([disabled]), input:not([disabled]), a[href], select, [tabindex="0"]')];
      if (!f.length) return;
      const [primero, ultimo] = [f[0], f[f.length - 1]];
      if (e.shiftKey && document.activeElement === primero) { ultimo.focus(); e.preventDefault(); }
      else if (!e.shiftKey && document.activeElement === ultimo) { primero.focus(); e.preventDefault(); }
    }
  };
  const clic = (e) => {
    if (e.target.dataset.cerrar === '1' || e.target.closest('[data-accion="cerrar-hoja"]')) cerrar();
  };
  document.addEventListener('keydown', teclas);
  capa.addEventListener('click', clic);

  function cerrar() {
    if (hojaAbierta !== control) return;
    hojaAbierta = null;
    document.removeEventListener('keydown', teclas);
    capa.removeEventListener('click', clic);
    capa.classList.remove('capa--visible');
    document.body.classList.remove('con-hoja');
    setTimeout(() => { if (!hojaAbierta) { capa.hidden = true; capa.innerHTML = ''; } }, 220);
    if (anterior && anterior.focus && document.contains(anterior)) anterior.focus({ preventScroll: true });
    if (alCerrar) alCerrar();
    self.dispatchEvent(new Event('celioh:hoja-cerrada'));
  }
  const control = { el, cerrar };
  hojaAbierta = control;
  return control;
}

export function cerrarHoja() {
  if (hojaAbierta) hojaAbierta.cerrar();
}

export function hayHoja() {
  return !!hojaAbierta;
}
