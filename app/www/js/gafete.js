// Gafete virtual: la credencial del colaborador. Se guarda en el teléfono y se ve
// sin internet. El QR abre una página de la empresa que confirma que la persona
// sigue activa (deja de valer si se da de baja o si RH repone el gafete).
// Lo usa la app (con reloj en vivo, para que no sirva una captura de pantalla)
// y el Hub (vista previa e impresión).

import qrcode from '../vendor/qrcode.js';
import { icono } from './iconos.js';

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const iniciales = (n) => String(n).replace(/\(.*?\)/g, '').trim().split(/\s+/).slice(0, 2).map((p) => p[0]).join('').toUpperCase();
const anio = (ymd) => (ymd ? ymd.slice(0, 4) : '');
/** «Celioh Demo S.A. de C.V.» + «.» sin punto doble. */
const conPunto = (t) => (/[.!?]$/.test(String(t).trim()) ? String(t).trim() : `${String(t).trim()}.`);
const telefono = (t) => (t && t.length === 10 ? `${t.slice(0, 2)} ${t.slice(2, 6)} ${t.slice(6)}` : t || '');

/**
 * SVG del QR, hecho para leerse con la cámara de otro teléfono: negro puro sobre
 * blanco, con el margen blanco de 4 módulos que pide el estándar y bordes nítidos.
 */
export function qrSvg(texto) {
  const q = qrcode(0, 'M');
  q.addData(texto);
  q.make();
  return q.createSvgTag({ cellSize: 4, margin: 16, scalable: true, alt: 'Código QR para verificar el gafete' })
    .replace('<svg ', '<svg shape-rendering="crispEdges" ');
}

/**
 * HTML del gafete. g: datos de la API (gafete).
 * opciones: { vivo: true (reloj y brillo animado), logo: svg del logo }
 */
export function tarjetaGafete(g, { vivo = false, logo = '' } = {}) {
  const area = [g.departamento, g.unidad].filter(Boolean).join(' · ');
  const foto = g.foto
    ? `<img class="gafete__foto" src="${esc(g.foto)}" alt="Foto de ${esc(g.nombre)}" width="300" height="300">`
    : `<span class="gafete__foto gafete__foto--ini" aria-hidden="true">${esc(iniciales(g.nombre))}</span>`;
  const qr = qrSvg(g.verificar_url);
  return `
    <div class="gafete ${vivo ? 'gafete--vivo' : ''}" data-gafete>
      <div class="gafete__cara gafete__frente" aria-label="Frente del gafete">
        <div class="gafete__banda">
          <span class="gafete__ranura" aria-hidden="true"></span>
          <span class="gafete__empresa">${esc(g.empresa)}</span>
        </div>
        ${foto}
        <div class="gafete__quien">
          <strong class="gafete__nombre">${esc(g.nombre)}</strong>
          ${g.puesto ? `<span class="gafete__puesto">${esc(g.puesto)}</span>` : ''}
          ${area ? `<span class="gafete__area">${esc(area)}</span>` : ''}
        </div>
        <div class="gafete__chips">
          <span><small>No.</small><b>${esc(g.numero)}</b></span>
          ${g.desde ? `<span><small>Desde</small><b>${esc(anio(g.desde))}</b></span>` : ''}
          ${g.tipo_sangre ? `<span class="gafete__sangre"><small>Sangre</small><b>${esc(g.tipo_sangre)}</b></span>` : ''}
        </div>
        <div class="gafete__qr" data-qr-grande title="Toca para verlo en grande">${qr}</div>
        <div class="gafete__pie">
          ${vivo ? `<span class="gafete__vigente"><span class="gafete__punto" aria-hidden="true"></span>Vigente</span>
            <span class="gafete__reloj num" data-gafete-reloj aria-live="off"></span>`
            : `<span class="gafete__vigente">Escanea el QR para verificar</span>`}
          <span class="gafete__marca">${logo || 'Celioh.'}</span>
        </div>
        ${vivo ? '<span class="gafete__brillo" aria-hidden="true"></span>' : ''}
      </div>
      <div class="gafete__cara gafete__reverso" aria-label="Reverso del gafete">
        <div class="gafete__banda gafete__banda--rev"><span class="gafete__ranura" aria-hidden="true"></span><span class="gafete__empresa">${esc(g.empresa)}</span></div>
        <div class="gafete__rev">
          <h3>En caso de emergencia</h3>
          ${g.emergencia ? `<p class="gafete__contacto"><strong>${esc(g.emergencia.nombre || 'Contacto')}</strong>
            ${g.emergencia.telefono ? `<a href="tel:${esc(g.emergencia.telefono)}" class="num">${icono('smartphone', { tam: 18 })}${esc(telefono(g.emergencia.telefono))}</a>` : ''}</p>`
            : '<p class="gafete__nota">Sin contacto registrado. Pídele a RH que lo agregue.</p>'}
          ${g.tipo_sangre ? `<p class="gafete__sangre-grande"><small>Tipo de sangre</small><b>${esc(g.tipo_sangre)}</b></p>` : ''}
          <div class="gafete__qr gafete__qr--rev" data-qr-grande title="Toca para verlo en grande">${qr}</div>
          <p class="gafete__nota">Este gafete es personal e intransferible. Si lo encuentras, comunícate con ${esc(conPunto(g.empresa))}</p>
        </div>
      </div>
    </div>`;
}

/** Reloj del gafete en vivo (segundos). Devuelve una función para detenerlo. */
export function relojGafete(raiz, tz) {
  const el = raiz.querySelector('[data-gafete-reloj]');
  if (!el) return () => {};
  const fmt = new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true, timeZone: tz });
  const tic = () => { el.textContent = fmt.format(Date.now()).replace(/\./g, ''); };
  tic();
  const t = setInterval(tic, 1000);
  return () => clearInterval(t);
}

/**
 * QR en grande a pantalla completa (blanco, sin animaciones encima), con el
 * nombre y el reloj en vivo para que se vea que no es una foto. Se cierra al tocar.
 */
export function mostrarQrGrande(g, tz) {
  const capa = document.createElement('div');
  capa.className = 'qr-grande';
  capa.setAttribute('role', 'dialog');
  capa.setAttribute('aria-modal', 'true');
  capa.setAttribute('aria-label', 'QR del gafete');
  capa.innerHTML = `
    <div class="qr-grande__qr">${qrSvg(g.verificar_url)}</div>
    <p class="qr-grande__nombre">${esc(g.nombre)}</p>
    <p class="qr-grande__reloj"><span class="gafete__punto" aria-hidden="true"></span><span data-gafete-reloj></span></p>
    <p class="qr-grande__ayuda">Sube el brillo al máximo · Toca para cerrar</p>`;
  document.body.appendChild(capa);
  const parar = relojGafete(capa, tz);
  const cerrar = () => { parar(); capa.remove(); document.removeEventListener('keydown', esc_); };
  const esc_ = (e) => { if (e.key === 'Escape') cerrar(); };
  capa.addEventListener('click', cerrar);
  document.addEventListener('keydown', esc_);
  capa.tabIndex = -1;
  capa.focus();
  return cerrar;
}
