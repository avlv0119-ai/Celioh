// Mis solicitudes: vacaciones (con saldo), permisos, incapacidades, justificantes
// y checadas olvidadas. La lista se guarda en el teléfono para verla sin internet;
// pedir algo nuevo necesita conexión (RH lo recibe al instante).

import { api } from './api.js';
import { kvGet, kvSet } from './db.js';
import { icono } from './iconos.js';
import { esc, abrirHoja, cerrarHoja, aviso, fmtRelativo } from './ui.js';
import { tomarFotoDocumento, blobDeDataUrl } from './selfie.js';

export const TIPOS_SOL = {
  vacaciones: { txt: 'Vacaciones', icono: 'tree-palm', ayuda: 'Días de descanso pagados', clase: 'sol' },
  permiso: { txt: 'Permiso', icono: 'calendar-clock', ayuda: 'Un trámite, una cita, un asunto personal', clase: 'cel' },
  incapacidad: { txt: 'Incapacidad', icono: 'stethoscope', ayuda: 'Con la foto de tu incapacidad del IMSS', clase: 'err' },
  justificante: { txt: 'Justificar', icono: 'file-check', ayuda: 'Un retardo, una falta o una salida temprano', clase: 'lav' },
  checada: { txt: 'Olvidé checar', icono: 'clock', ayuda: 'RH agrega la checada que te faltó', clase: 'lav' },
};
const SUBTIPOS = { retardo: 'Retardo', falta: 'Falta', salida_temprano: 'Salida temprano', entrada: 'Entrada', salida_comer: 'Salida a comer', regreso_comer: 'Regreso de comer', salida: 'Salida' };
const ESTADOS = { pendiente: ['pend', 'hourglass', 'En revisión'], aprobada: ['ok', 'circle-check', 'Aprobada'], rechazada: ['err', 'x', 'Rechazada'], cancelada: ['off', 'ban', 'Cancelada'] };

const fecha = (ymd, opc = { weekday: 'short', day: 'numeric', month: 'short' }) => new Intl.DateTimeFormat('es-MX', { ...opc, timeZone: 'UTC' }).format(new Date(`${ymd}T12:00:00Z`)).replace(/\./g, '');
const capital = (t) => t.charAt(0).toUpperCase() + t.slice(1);
/** «Lun 21 dic», «21 al 25 dic», «28 dic al 2 ene» (+ «, 9:30» si tiene hora). */
export const rango = (s) => {
  const dm = (ymd) => fecha(ymd, { day: 'numeric', month: 'short' });
  let txt;
  if (s.fecha_inicio === s.fecha_fin) txt = capital(fecha(s.fecha_inicio, { weekday: 'short' })) + ' ' + dm(s.fecha_inicio);
  else if (s.fecha_inicio.slice(0, 7) === s.fecha_fin.slice(0, 7)) txt = `${Number(s.fecha_inicio.slice(8))} al ${dm(s.fecha_fin)}`;
  else txt = `${dm(s.fecha_inicio)} al ${dm(s.fecha_fin)}`;
  return txt + (s.hora ? `, ${s.hora}` : '');
};
const dias = (n) => `${String(n).replace(/\.0$/, '')} ${n === 1 ? 'día' : 'días'}`;
const hoy = () => new Intl.DateTimeFormat('sv-SE').format(new Date());

// ------------------------------------------------------------------ datos
export async function misSolicitudes() {
  return (await kvGet('solicitudes')) || { solicitudes: [], vacaciones: null, festivos: [], ms: 0 };
}

export async function sincronizarSolicitudes() {
  const r = await api('empleado/solicitudes.php');
  const b = { solicitudes: r.solicitudes, vacaciones: r.vacaciones, festivos: r.festivos, ms: Date.now() };
  await kvSet('solicitudes', b);
  return b;
}

// ------------------------------------------------------------------ vista
export function vistaSolicitudes(E) {
  const d = E.solicitudesDatos || { solicitudes: [], vacaciones: null, festivos: [] };
  const v = d.vacaciones;
  const pendientes = d.solicitudes.filter((s) => s.estado === 'pendiente').length;
  return `
    <header class="cabecera cabecera--volver">
      <button type="button" class="volver" data-ir="perfil" aria-label="Volver a Perfil">${icono('arrow-left', { tam: 22 })}</button>
      <div><h1>Vacaciones y permisos</h1><p>${pendientes ? `${pendientes} en revisión` : 'Pide y revisa tus solicitudes'}</p></div>
    </header>
    ${!E.enLinea ? `<p class="nota nota--suave">${icono('wifi-off', { tam: 18 })}<span>Sin conexión: ves lo último guardado. Para pedir algo necesitas internet.</span></p>` : ''}
    ${v ? `
    <section class="tarjeta saldo-vac">
      <div class="saldo-vac__cab">
        <span class="saldo-vac__ico">${icono('tree-palm', { tam: 26 })}</span>
        <div><p class="saldo-vac__num"><strong class="num">${String(v.disponible).replace(/\.0$/, '')}</strong> ${v.disponible === 1 ? 'día' : 'días'}</p>
          <p class="saldo-vac__txt">de vacaciones disponibles${v.en_revision ? ` · ${dias(v.en_revision)} en revisión` : ''}</p></div>
      </div>
      ${v.sin_fecha_ingreso ? `<p class="nota nota--suave">${icono('info', { tam: 18 })}<span>RH aún no registra tu fecha de ingreso; tu saldo podría no estar completo.</span></p>`
        : v.proximo_aniversario ? `<p class="saldo-vac__prox">${icono('calendar-plus', { tam: 18 })}<span>El ${esc(fecha(v.proximo_aniversario.fecha, { day: 'numeric', month: 'long' }))} cumples ${v.proximo_aniversario.anio} ${v.proximo_aniversario.anio === 1 ? 'año' : 'años'} y se suman <strong>${v.proximo_aniversario.dias} días</strong>.</span></p>` : ''}
    </section>` : ''}
    <button type="button" class="cta cta--compacto" data-nueva-solicitud ${E.enLinea ? '' : 'disabled'}>${icono('plus', { tam: 22 })}<span>Pedir algo</span></button>
    <section class="tarjeta">
      <h2>Mis solicitudes</h2>
      ${d.solicitudes.length ? `<ul class="solicitudes">${d.solicitudes.map((s) => {
        const t = TIPOS_SOL[s.tipo];
        const [cl, ic, txt] = ESTADOS[s.estado];
        return `<li><button type="button" class="solicitud-item" data-solicitud="${s.id}">
          <span class="solicitud-item__ico solicitud-item__ico--${t.clase}">${icono(t.icono, { tam: 20 })}</span>
          <span class="solicitud-item__txt"><strong>${esc(t.txt === 'Justificar' ? 'Justificante' : t.txt)}</strong><span>${esc(rango(s))}</span></span>
          <span class="badge badge--${cl}">${icono(ic)}${txt}</span>
        </button></li>`;
      }).join('')}</ul>` : `<p class="vacio">${icono('inbox', { tam: 22 })} Aún no has pedido nada.</p>`}
    </section>
    ${d.festivos && d.festivos.length ? `
    <section class="tarjeta">
      <h2>Próximos días de descanso obligatorio</h2>
      <ul class="festivos">${d.festivos.map((f) => `<li><span class="num">${esc(capital(fecha(f.fecha, { weekday: 'short' })) + ' ' + fecha(f.fecha, { day: 'numeric', month: 'short' }))}</span><span>${esc(f.nombre)}</span></li>`).join('')}</ul>
    </section>` : ''}`;
}

/** Hoja con el detalle de una solicitud. ctx: { E, alCambiar() } */
export function mostrarSolicitud(id, ctx) {
  const d = ctx.E.solicitudesDatos;
  const s = d && d.solicitudes.find((x) => x.id === id);
  if (!s) return;
  const t = TIPOS_SOL[s.tipo];
  const [cl, ic, txt] = ESTADOS[s.estado];
  const h = abrirHoja(`
    <article class="detalle">
      <span class="aviso-hoja__ico solicitud-item__ico--${t.clase}">${icono(t.icono, { tam: 26 })}</span>
      <h2>${esc(s.tipo_txt)}</h2>
      <span class="badge badge--${cl}">${icono(ic)}${txt}</span>
      <dl class="datos">
        <div><dt>Fechas</dt><dd>${esc(rango(s))}</dd></div>
        ${s.subtipo && SUBTIPOS[s.subtipo] ? `<div><dt>${s.tipo === 'checada' ? 'Checada' : 'Qué'}</dt><dd>${esc(SUBTIPOS[s.subtipo])}</dd></div>` : ''}
        ${s.dias ? `<div><dt>Días</dt><dd>${esc(dias(s.dias))}${s.tipo === 'incapacidad' ? ' naturales' : ' laborables'}</dd></div>` : ''}
        ${s.con_goce !== null && s.tipo === 'permiso' ? `<div><dt>Sueldo</dt><dd>${s.con_goce ? 'Con goce de sueldo' : 'Sin goce de sueldo'}</dd></div>` : ''}
        ${s.motivo ? `<div><dt>Tu mensaje</dt><dd>${esc(s.motivo)}</dd></div>` : ''}
        ${s.respuesta ? `<div><dt>Respuesta de RH</dt><dd>${esc(s.respuesta)}</dd></div>` : ''}
        <div><dt>La pediste</dt><dd>${esc(fmtRelativo(s.creado_ms))}</dd></div>
      </dl>
      <div class="botones botones--columna">
        ${s.estado === 'pendiente' ? `<button type="button" class="btn btn--terciario" data-cancelar-sol>${icono('ban', { tam: 20 })}<span>Cancelar solicitud</span></button>` : ''}
        <button type="button" class="btn btn--primario" data-accion="cerrar-hoja">Cerrar</button>
      </div>
    </article>`, { etiqueta: s.tipo_txt });
  const b = h.el.querySelector('[data-cancelar-sol]');
  if (b) b.addEventListener('click', async () => {
    b.disabled = true;
    try {
      await api('empleado/solicitudes.php', { metodo: 'POST', cuerpo: { accion: 'cancelar', id } });
      ctx.E.solicitudesDatos = await sincronizarSolicitudes();
      cerrarHoja();
      aviso('Solicitud cancelada.', 'info');
      ctx.alCambiar();
    } catch (e) { aviso(e.sinRed ? 'Necesitas internet para cancelarla.' : e.message, 'pend'); b.disabled = false; }
  });
}

// ------------------------------------------------------------------ pedir
/** ctx: { E, alCambiar() } */
export function nuevaSolicitud(ctx, tipoInicial = null) {
  if (!tipoInicial) {
    const h = abrirHoja(`
      <div class="detalle">
        <h2>¿Qué necesitas?</h2>
        <ul class="tipos-sol">${Object.entries(TIPOS_SOL).map(([k, t]) => `
          <li><button type="button" class="tipo-sol" data-tipo-sol="${k}">
            <span class="solicitud-item__ico solicitud-item__ico--${t.clase}">${icono(t.icono, { tam: 22 })}</span>
            <span class="tipo-sol__txt"><strong>${t.txt}</strong><span>${t.ayuda}</span></span>${icono('chevron-right', { tam: 20 })}
          </button></li>`).join('')}</ul>
        <button type="button" class="btn btn--terciario btn--ancho" data-accion="cerrar-hoja">Cancelar</button>
      </div>`, { etiqueta: 'Nueva solicitud' });
    h.el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-tipo-sol]');
      if (!b) return;
      cerrarHoja();
      setTimeout(() => nuevaSolicitud(ctx, b.dataset.tipoSol), 280);
    });
    return;
  }
  const t = TIPOS_SOL[tipoInicial];
  const v = ctx.E.solicitudesDatos && ctx.E.solicitudesDatos.vacaciones;
  const unDia = ['justificante', 'checada'].includes(tipoInicial);
  const h = abrirHoja(`
    <form class="detalle form-sol" novalidate>
      <span class="aviso-hoja__ico solicitud-item__ico--${t.clase}">${icono(t.icono, { tam: 26 })}</span>
      <h2>${tipoInicial === 'justificante' ? 'Justificar' : tipoInicial === 'checada' ? 'Olvidé checar' : t.txt}</h2>
      ${tipoInicial === 'vacaciones' && v ? `<p class="ayuda">Tienes <strong>${dias(v.disponible)}</strong> disponibles.</p>` : ''}
      ${tipoInicial === 'justificante' ? `<label class="campo"><span class="campo__etiqueta">¿Qué quieres justificar?</span>
        <select class="campo__input" name="subtipo"><option value="retardo">Llegué tarde</option><option value="falta">Falté</option><option value="salida_temprano">Salí temprano</option></select></label>` : ''}
      ${tipoInicial === 'checada' ? `<label class="campo"><span class="campo__etiqueta">¿Qué checada te faltó?</span>
        <select class="campo__input" name="subtipo"><option value="entrada">Entrada</option><option value="salida_comer">Salida a comer</option><option value="regreso_comer">Regreso de comer</option><option value="salida">Salida</option></select></label>` : ''}
      ${tipoInicial === 'permiso' ? `<fieldset class="campo"><legend class="campo__etiqueta">¿Cuánto tiempo?</legend>
        <div class="segmento-app" role="radiogroup">
          <label><input type="radio" name="subtipo" value="dias" checked><span>Días completos</span></label>
          <label><input type="radio" name="subtipo" value="horas"><span>Unas horas</span></label></div></fieldset>` : ''}
      <div class="form-sol__fechas">
        <label class="campo"><span class="campo__etiqueta">${unDia ? 'Día' : 'Desde'}</span><input class="campo__input" type="date" name="fecha_inicio" value="${unDia ? hoy() : ''}" ${unDia ? `max="${hoy()}"` : ''} required></label>
        ${unDia ? '' : `<label class="campo" data-fin><span class="campo__etiqueta">Hasta</span><input class="campo__input" type="date" name="fecha_fin" required></label>`}
      </div>
      ${tipoInicial === 'checada' || tipoInicial === 'permiso' ? `<label class="campo" data-hora ${tipoInicial === 'permiso' ? 'hidden' : ''}><span class="campo__etiqueta">${tipoInicial === 'permiso' ? '¿A qué hora sales?' : 'Hora aproximada'}</span>
        <input class="campo__input" type="time" name="hora" value="${tipoInicial === 'checada' ? '09:00' : '15:00'}"></label>` : ''}
      <p class="ayuda" data-calculo aria-live="polite"></p>
      ${['incapacidad', 'justificante', 'permiso'].includes(tipoInicial) ? `
      <div class="doc-sol" data-doc>
        <p class="campo__etiqueta">${tipoInicial === 'incapacidad' ? 'Foto de tu incapacidad' : 'Comprobante (opcional)'}</p>
        <div class="doc-sol__vista" data-doc-vista hidden></div>
        <div class="doc-sol__botones" data-doc-botones>
          <button type="button" class="btn btn--secundario" data-doc-camara>${icono('camera', { tam: 20 })}<span>Tomar foto</span></button>
          <label class="btn btn--terciario doc-sol__elegir">${icono('upload', { tam: 20 })}<span>Elegir archivo</span>
            <input type="file" name="archivo" accept="image/*,application/pdf"></label>
        </div>
        <div data-doc-camara-caja></div>
      </div>` : ''}
      <label class="campo"><span class="campo__etiqueta">${tipoInicial === 'vacaciones' ? 'Mensaje para RH (opcional)' : tipoInicial === 'incapacidad' ? 'Comentario (opcional)' : 'Cuéntale a RH qué pasó'}</span>
        <textarea class="campo__input" name="motivo" rows="2" maxlength="500"></textarea></label>
      <p class="campo__error" role="alert"></p>
      <div class="botones">
        <button type="button" class="btn btn--terciario" data-accion="cerrar-hoja">Cancelar</button>
        <button type="submit" class="btn btn--primario">${icono('send', { tam: 20 })}<span>Enviar a RH</span></button>
      </div>
    </form>`, { etiqueta: t.txt });
  const form = h.el.querySelector('form');
  const calculo = form.querySelector('[data-calculo]');
  let documento = null; // { blob, nombre, vista }
  const caja = form.querySelector('[data-doc]');
  const mostrarDoc = () => {
    if (!caja) return;
    const vista = caja.querySelector('[data-doc-vista]');
    vista.hidden = !documento;
    vista.innerHTML = documento ? `${documento.vista ? `<img src="${documento.vista}" alt="Vista previa del documento">` : `<span class="doc-sol__pdf">${icono('file-text', { tam: 28 })}${esc(documento.nombre)}</span>`}
      <button type="button" class="btn btn--terciario btn--chico" data-doc-quitar>${icono('x', { tam: 16 })}Quitar</button>` : '';
    caja.querySelector('[data-doc-botones] [data-doc-camara] span').textContent = documento ? 'Tomar otra' : 'Tomar foto';
    if (documento) error.textContent = '';
  };
  if (caja) {
    caja.querySelector('[data-doc-camara]').addEventListener('click', async () => {
      const botones = caja.querySelector('[data-doc-botones]');
      botones.hidden = true;
      const r = await tomarFotoDocumento(caja.querySelector('[data-doc-camara-caja]'));
      botones.hidden = false;
      if (r && r.foto) { documento = { blob: blobDeDataUrl(r.foto), nombre: 'incapacidad.jpg', vista: r.foto }; mostrarDoc(); }
    });
    caja.addEventListener('click', (e) => {
      if (e.target.closest('[data-doc-quitar]')) { documento = null; form.archivo.value = ''; mostrarDoc(); }
    });
  }
  const error = form.querySelector('.campo__error');
  let consulta = 0;

  const calcular = async () => {
    const ini = form.fecha_inicio.value;
    const fin = form.fecha_fin ? form.fecha_fin.value || ini : ini;
    if (form.fecha_fin && ini && (!form.fecha_fin.value || form.fecha_fin.value < ini)) form.fecha_fin.value = ini;
    if (!ini || unDia || (tipoInicial === 'permiso' && form.subtipo.value === 'horas')) { calculo.textContent = ''; return; }
    const n = ++consulta;
    try {
      const r = await api(`empleado/solicitudes.php?calcular=1&fecha_inicio=${ini}&fecha_fin=${form.fecha_fin.value || ini}`);
      if (n !== consulta) return;
      const fest = r.festivos.length ? ` (${r.festivos.map((x) => x.nombre).join(', ')} no cuenta)` : '';
      calculo.textContent = tipoInicial === 'incapacidad'
        ? (r.naturales === 1 ? 'Es 1 día natural.' : `Son ${r.naturales} días naturales.`)
        : (r.dias === 1 ? `Es 1 día laborable${fest}.` : `Son ${r.dias} días laborables${fest}.`);
      if (tipoInicial === 'vacaciones' && v && r.dias > v.disponible) calculo.textContent += ` Solo tienes ${dias(v.disponible)}.`;
    } catch { calculo.textContent = ''; }
  };
  form.addEventListener('change', (e) => {
    if (['fecha_inicio', 'fecha_fin'].includes(e.target.name)) calcular();
    if (e.target.name === 'subtipo' && tipoInicial === 'permiso') {
      const horas = form.subtipo.value === 'horas';
      form.querySelector('[data-hora]').hidden = !horas;
      form.querySelector('[data-fin]').hidden = horas;
      calcular();
    }
    if (e.target.name === 'archivo') {
      const a = e.target.files[0];
      if (a) {
        documento = { blob: a, nombre: a.name, vista: a.type.startsWith('image/') ? URL.createObjectURL(a) : null };
        mostrarDoc();
      }
    }
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    error.textContent = '';
    const boton = form.querySelector('[type=submit]');
    const fd = new FormData();
    fd.set('tipo', tipoInicial);
    fd.set('fecha_inicio', form.fecha_inicio.value);
    const horas = tipoInicial === 'permiso' && form.subtipo.value === 'horas';
    fd.set('fecha_fin', form.fecha_fin && !horas ? form.fecha_fin.value : form.fecha_inicio.value);
    if (form.subtipo) fd.set('subtipo', form.subtipo.value);
    if (form.hora && (tipoInicial === 'checada' || horas)) fd.set('hora', form.hora.value);
    fd.set('motivo', form.motivo.value.trim());
    if (tipoInicial === 'incapacidad' && !documento) {
      error.textContent = 'Toma una foto de tu incapacidad (o elige el archivo).';
      return;
    }
    if (documento) {
      const a = documento.blob;
      if (a.size > 8 * 1024 * 1024 && !(a.type || '').startsWith('image/')) { error.textContent = 'El archivo pesa más de 8 MB.'; return; }
      fd.set('archivo', (a.type || '').startsWith('image/') ? await achicar(a) : a, documento.nombre.replace(/\.[a-z]+$/i, '') + ((a.type || '').startsWith('image/') ? '.jpg' : '.pdf'));
    }
    boton.disabled = true;
    boton.innerHTML = `${icono('loader', { tam: 20, clase: 'spin' })}<span>Enviando…</span>`;
    try {
      await api('empleado/solicitudes.php', { metodo: 'POST', cuerpo: fd, timeout: 60000 });
      ctx.E.solicitudesDatos = await sincronizarSolicitudes();
      cerrarHoja();
      aviso('Enviada. Te avisaremos cuando RH responda.', 'ok');
      ctx.alCambiar();
    } catch (ex) {
      error.textContent = ex.sinRed ? 'Sin conexión. Intenta cuando tengas internet.' : ex.message;
      const campo = ex.datos && ex.datos.campo && form.querySelector(`[name="${ex.datos.campo}"]`);
      if (campo) campo.focus();
      boton.disabled = false;
      boton.innerHTML = `${icono('send', { tam: 20 })}<span>Enviar a RH</span>`;
    }
  });
}

/** Fotos del teléfono (4–12 MB) → JPEG de 1600 px para que suban rápido con poca señal. */
async function achicar(archivo) {
  try {
    const bmp = await createImageBitmap(archivo);
    const escala = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * escala);
    c.height = Math.round(bmp.height * escala);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise((ok) => c.toBlob((b) => ok(b || archivo), 'image/jpeg', 0.82));
  } catch {
    return archivo;
  }
}
