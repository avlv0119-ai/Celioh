// Utilidades del Hub: API, formato, diálogos, avisos y componentes pequeños.

import { icono } from '../../js/iconos.js';

export { icono };

export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ------------------------------------------------------------------ sesión y API
const CLAVE = 'celioh_hub_sesion';

export function sesion() {
  try {
    const s = JSON.parse(sessionStorage.getItem(CLAVE) || 'null');
    if (s && s.expira_ms > Date.now()) return s;
  } catch { /* almacenamiento no disponible */ }
  return null;
}

export function guardarSesion(s) {
  try { sessionStorage.setItem(CLAVE, JSON.stringify(s)); } catch { /* */ }
}

export function borrarSesion() {
  try { sessionStorage.removeItem(CLAVE); } catch { /* */ }
}

export class ErrorApi extends Error {
  constructor(m, status, datos) { super(m); this.status = status; this.datos = datos; }
}

export async function api(ruta, { metodo = 'GET', cuerpo, timeout = 30000 } = {}) {
  const s = sesion();
  const control = new AbortController();
  const t = setTimeout(() => control.abort(), timeout);
  let r;
  try {
    r = await fetch(`${self.CELIOH.API_URL.replace(/\/+$/, '')}/${ruta}`, {
      method: metodo,
      // FormData (archivos) se manda tal cual: el navegador pone el multipart
      headers: { ...(cuerpo instanceof FormData ? {} : { 'Content-Type': 'application/json' }), ...(s ? { Authorization: `Bearer ${s.token}` } : {}) },
      body: cuerpo instanceof FormData ? cuerpo : cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined,
      signal: control.signal,
      cache: 'no-store',
    });
  } catch {
    throw new ErrorApi('No hay conexión con el servidor.', 0);
  } finally {
    clearTimeout(t);
  }
  let datos = null;
  try { datos = await r.json(); } catch { /* */ }
  if (r.status === 401 && ruta !== 'admin/sesion.php') {
    borrarSesion();
    self.dispatchEvent(new Event('hub:sesion-vencida'));
  }
  if (!r.ok || !datos || datos.ok === false) {
    throw new ErrorApi((datos && datos.error) || `Error del servidor (${r.status}).`, r.status, datos);
  }
  return datos;
}

/**
 * Achica una foto en el navegador antes de subirla (máx. 1600 px, JPEG) para que
 * llegue rápido a los teléfonos. Los GIF se mandan tal cual (pueden ser animados).
 */
export async function prepararImagen(archivo, lado = 1600) {
  if (!/^image\/(jpeg|png|webp|gif)$/.test(archivo.type)) throw new Error('Solo se aceptan imágenes JPG, PNG, WebP o GIF.');
  if (archivo.type === 'image/gif') {
    if (archivo.size > 6 * 1024 * 1024) throw new Error('El GIF pesa más de 6 MB.');
    return archivo;
  }
  const bmp = await createImageBitmap(archivo).catch(() => { throw new Error('No se pudo leer la imagen.'); });
  const escala = Math.min(1, lado / Math.max(bmp.width, bmp.height));
  const lienzo = document.createElement('canvas');
  lienzo.width = Math.round(bmp.width * escala);
  lienzo.height = Math.round(bmp.height * escala);
  const ctx = lienzo.getContext('2d');
  ctx.fillStyle = '#ffffff'; // fondo blanco para PNG con transparencia
  ctx.fillRect(0, 0, lienzo.width, lienzo.height);
  ctx.drawImage(bmp, 0, 0, lienzo.width, lienzo.height);
  bmp.close();
  const blob = await new Promise((ok) => lienzo.toBlob(ok, 'image/jpeg', 0.85));
  return new File([blob], archivo.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
}

/** Abre una URL firmada que devolvió la API (PDF/XML de recibos) en otra pestaña. */
export async function abrirEnlace(ruta) {
  const ventana = window.open('', '_blank');
  try {
    const { url } = await api(ruta);
    if (ventana) ventana.location.href = url; else location.href = url;
  } catch (e) {
    if (ventana) ventana.close();
    throw e;
  }
}

// ------------------------------------------------------------------ formato
export const ZONA = () => (sesion() && sesion().admin.organizacion.zona_horaria) || 'America/Monterrey';
const fmtCache = new Map();
function fmt(op, tz = ZONA()) {
  const k = tz + JSON.stringify(op);
  if (!fmtCache.has(k)) fmtCache.set(k, new Intl.DateTimeFormat('es-MX', { timeZone: tz, ...op }));
  return fmtCache.get(k);
}
export const fmtHora = (ms, tz) => fmt({ hour: 'numeric', minute: '2-digit', hour12: true }, tz).format(ms);
export const fmtHoraSeg = (ms, tz) => fmt({ hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }, tz).format(ms);
export const fmtFecha = (ms, tz) => fmt({ day: 'numeric', month: 'short', year: 'numeric' }, tz).format(ms).replace(/\./g, '');
export const fmtFechaLarga = (ms, tz) => fmt({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }, tz).format(ms);
export const fmtFechaHora = (ms, tz) => `${fmtFecha(ms, tz)}, ${fmtHora(ms, tz)}`;
export const fmtDiaCorto = (ymd) => new Intl.DateTimeFormat('es-MX', { weekday: 'short', timeZone: 'UTC' }).format(new Date(`${ymd}T12:00:00Z`)).replace('.', '');
export const fmtDiaMes = (ymd) => new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${ymd}T12:00:00Z`)).replace('.', '');
export function fechaLocal(ms, tz = ZONA()) {
  const p = fmt({ year: 'numeric', month: '2-digit', day: '2-digit' }, tz).formatToParts(ms);
  const g = (t) => p.find((x) => x.type === t).value;
  return `${g('year')}-${g('month')}-${g('day')}`;
}
export function sumarDias(ymd, n) {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function fmtHoras(ms) {
  const min = Math.round(Math.max(0, ms) / 60000);
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}
export const fmtNum = (n, dec = 0) => new Intl.NumberFormat('es-MX', { maximumFractionDigits: dec, minimumFractionDigits: dec }).format(n);
export function fmtRelativo(ms) {
  if (!ms) return 'Nunca';
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 60) return 'Hace un momento';
  if (s < 3600) return `Hace ${Math.floor(s / 60)} min`;
  if (s < 86400) return `Hace ${Math.floor(s / 3600)} h`;
  return `Hace ${Math.floor(s / 86400)} d`;
}
export const iniciales = (n) => String(n).replace(/\(.*?\)/g, '').trim().split(/\s+/).slice(0, 2).map((p) => p[0]).join('').toUpperCase();

export const TIPOS = {
  entrada: { etiqueta: 'Entrada', icono: 'log-in' },
  salida_comer: { etiqueta: 'Salida a comer', icono: 'utensils' },
  regreso_comer: { etiqueta: 'Regreso de comer', icono: 'undo' },
  salida: { etiqueta: 'Salida', icono: 'log-out' },
};
export const DIAS = ['', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
export const DIAS_CORTOS = ['', 'L', 'M', 'Mi', 'J', 'V', 'S', 'D'];

// ------------------------------------------------------------------ estados de checada
export function estadosChecada(c) {
  const b = c.banderas;
  const lista = [];
  if (b.anulada) lista.push({ clase: 'off', icono: 'ban', texto: 'Anulada' });
  if (b.sospechosa) lista.push({ clase: 'err', icono: 'alerta', texto: 'Sospechosa' });
  if (b.fuera_radio) lista.push({ clase: 'late', icono: 'map-pin', texto: 'Fuera de radio' });
  if (b.fuera_de_corte) lista.push({ clase: 'pend', icono: 'calendar-clock', texto: 'Fuera de corte' });
  if (b.corregida && !b.anulada) lista.push({ clase: 'neutral', icono: 'pencil', texto: 'Corregida' });
  if (b.agregada) lista.push({ clase: 'neutral', icono: 'circle-plus', texto: 'Agregada' });
  if (!lista.length) lista.push({ clase: 'ok', icono: 'circle-check', texto: 'Normal' });
  return lista;
}
export const badge = (e) => `<span class="badge badge--${e.clase}">${icono(e.icono)}${esc(e.texto)}</span>`;

// ------------------------------------------------------------------ avisos
export function aviso(mensaje, tipo = 'ok', ms = 4000) {
  const cont = document.getElementById('avisos');
  const el = document.createElement('div');
  el.className = `aviso aviso--${tipo}`;
  el.innerHTML = `${icono(tipo === 'error' ? 'alerta' : tipo === 'info' ? 'info' : 'circle-check', { tam: 20 })}<span>${esc(mensaje)}</span>`;
  cont.appendChild(el);
  requestAnimationFrame(() => el.classList.add('aviso--visible'));
  setTimeout(() => { el.classList.remove('aviso--visible'); setTimeout(() => el.remove(), 300); }, ms);
}

// ------------------------------------------------------------------ diálogos
/**
 * Abre un <dialog> modal. contenido: HTML. Devuelve { el, cerrar }.
 * El foco queda atrapado y Escape cierra (comportamiento nativo de <dialog>).
 */
export function dialogo(contenido, { titulo, ancho = 'md', alCerrar } = {}) {
  const d = document.createElement('dialog');
  d.className = `dialogo dialogo--${ancho}`;
  d.setAttribute('aria-labelledby', 'dialogo-titulo');
  d.innerHTML = `
    <div class="dialogo__cab">
      <h2 id="dialogo-titulo">${esc(titulo)}</h2>
      <button type="button" class="btn-icono" data-cerrar aria-label="Cerrar">${icono('x', { tam: 20 })}</button>
    </div>
    <div class="dialogo__cuerpo">${contenido}</div>`;
  document.body.appendChild(d);
  const cerrar = () => { if (d.open) d.close(); };
  d.addEventListener('close', () => { d.remove(); if (alCerrar) alCerrar(); });
  // Escape siempre cierra, aunque el foco esté en un componente que la intercepte (p. ej. el mapa)
  d.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); cerrar(); } }, true);
  d.addEventListener('click', (e) => {
    if (e.target.closest('[data-cerrar]')) cerrar();
    if (e.target === d) cerrar(); // clic en el fondo
  });
  d.showModal();
  return { el: d, cerrar };
}

/** Diálogo de confirmación con motivo opcional/obligatorio. Resuelve { ok, motivo }. */
export function confirmar({ titulo, texto, boton = 'Confirmar', peligro = false, pedirMotivo = false, motivoObligatorio = false }) {
  return new Promise((resolve) => {
    let resultado = { ok: false };
    const { el, cerrar } = dialogo(`
      <form class="form" novalidate>
        <p class="texto">${texto}</p>
        ${pedirMotivo ? `
          <label class="campo">
            <span class="campo__etiqueta">Motivo ${motivoObligatorio ? '' : '<span class="opcional">(opcional)</span>'}</span>
            <textarea class="campo__input" name="motivo" rows="3" maxlength="500" ${motivoObligatorio ? 'required minlength="5"' : ''}></textarea>
          </label>
          <p class="campo__error" role="alert"></p>` : ''}
        <div class="form__acciones">
          <button type="button" class="btn btn--terciario" data-cerrar>Cancelar</button>
          <button type="submit" class="btn ${peligro ? 'btn--peligro' : 'btn--primario'}">${esc(boton)}</button>
        </div>
      </form>`, { titulo, ancho: 'sm', alCerrar: () => resolve(resultado) });
    el.querySelector('form').addEventListener('submit', (e) => {
      e.preventDefault();
      const motivo = pedirMotivo ? e.target.motivo.value.trim() : '';
      if (motivoObligatorio && motivo.length < 5) {
        el.querySelector('.campo__error').textContent = 'Escribe un motivo claro (mínimo 5 caracteres).';
        return;
      }
      resultado = { ok: true, motivo };
      cerrar();
    });
  });
}

/** Muestra los errores de validación del servidor junto al campo correspondiente. */
export function mostrarErrorForm(form, e) {
  form.querySelectorAll('.campo--error').forEach((c) => c.classList.remove('campo--error'));
  const general = form.querySelector('.form__error');
  const campo = e.datos && e.datos.campo;
  const input = campo && form.querySelector(`[name="${campo}"]`);
  if (input) {
    input.closest('.campo')?.classList.add('campo--error');
    input.focus();
  }
  if (general) general.textContent = e.message;
}

// ------------------------------------------------------------------ estados vacíos y carga
export const cargando = (texto = 'Cargando…') => `<div class="estado-vacio" aria-busy="true">${icono('loader', { tam: 28, clase: 'spin' })}<p>${esc(texto)}</p></div>`;
export const vacio = (texto, ico = 'list') => `<div class="estado-vacio">${icono(ico, { tam: 28 })}<p>${esc(texto)}</p></div>`;
export const errorEstado = (texto) => `<div class="estado-vacio estado-vacio--error" role="alert">${icono('alerta', { tam: 28 })}<p>${esc(texto)}</p><button type="button" class="btn btn--terciario" data-reintentar>Reintentar</button></div>`;

export function paginacion(total, pagina, porPagina) {
  const paginas = Math.max(1, Math.ceil(total / porPagina));
  const desde = total ? (pagina - 1) * porPagina + 1 : 0;
  const hasta = Math.min(total, pagina * porPagina);
  return `
    <nav class="paginacion" aria-label="Paginación">
      <span>${fmtNum(desde)}–${fmtNum(hasta)} de ${fmtNum(total)}</span>
      <button type="button" class="btn-icono" data-pagina="${pagina - 1}" ${pagina <= 1 ? 'disabled' : ''} aria-label="Página anterior">${icono('chevron-left', { tam: 20 })}</button>
      <span class="paginacion__actual">Página ${pagina} de ${paginas}</span>
      <button type="button" class="btn-icono" data-pagina="${pagina + 1}" ${pagina >= paginas ? 'disabled' : ''} aria-label="Página siguiente">${icono('chevron-right', { tam: 20 })}</button>
    </nav>`;
}

/** Carga un script clásico una sola vez (SheetJS solo al exportar). */
const scripts = new Map();
export function cargarScript(src) {
  if (!scripts.has(src)) {
    scripts.set(src, new Promise((ok, mal) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = ok;
      s.onerror = () => { scripts.delete(src); mal(new Error(`No se pudo cargar ${src}`)); };
      document.head.appendChild(s);
    }));
  }
  return scripts.get(src);
}
