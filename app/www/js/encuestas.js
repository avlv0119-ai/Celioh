// Encuestas en la app: clima laboral, confirmaciones y NOM-035. Llegan como aviso;
// se contestan en una hoja, pregunta por pregunta (las condicionales aparecen solas).
// Contestar necesita internet.

import { api } from './api.js';
import { kvGet, kvSet } from './db.js';
import { icono } from './iconos.js';
import { esc, abrirHoja, cerrarHoja, aviso } from './ui.js';

export async function misEncuestas() {
  return (await kvGet('encuestas')) || { pendientes: [], respondidas: [], ms: 0 };
}

export async function sincronizarEncuestas() {
  const r = await api('empleado/encuestas.php');
  const b = { pendientes: r.pendientes, respondidas: r.respondidas, ms: Date.now() };
  await kvSet('encuestas', b);
  return b;
}

/** Tarjeta en Inicio cuando hay una encuesta por contestar. */
export function encuestaDestacada(E) {
  const e = E.encuestas && E.encuestas.pendientes[0];
  if (!e) return '';
  const n = E.encuestas.pendientes.length;
  return `
    <button type="button" class="aviso-destacado aviso-destacado--encuesta" data-encuesta="${e.id}">
      <span class="aviso-destacado__ico">${icono('clipboard-list', { tam: 22 })}</span>
      <span class="aviso-destacado__txt">
        <span class="aviso-destacado__etiqueta">${n > 1 ? `${n} encuestas por contestar` : 'Encuesta por contestar'}${e.anonima ? ' · anónima' : ''}</span>
        <strong>${esc(e.titulo)}</strong>
      </span>
      ${icono('chevron-right', { tam: 22 })}
    </button>`;
}

const visible = (p, r) => !p.mostrar_si || p.mostrar_si.preguntas.some((id) => r[id] === p.mostrar_si.valor);

function campoPregunta(p, i) {
  const nombre = `p_${p.id}`;
  let control = '';
  if (p.tipo === 'si_no') {
    control = `<div class="opciones-app opciones-app--2">${[['si', 'Sí'], ['no', 'No']].map(([v, t]) => `<label><input type="radio" name="${nombre}" value="${v}"><span>${t}</span></label>`).join('')}</div>`;
  } else if (p.tipo === 'opcion' || p.tipo === 'varias') {
    const tipo = p.tipo === 'opcion' ? 'radio' : 'checkbox';
    control = `<div class="opciones-app">${p.opciones.map((o) => `<label><input type="${tipo}" name="${nombre}" value="${esc(o)}"><span>${esc(o)}</span></label>`).join('')}</div>`;
  } else if (p.tipo === 'escala') {
    control = `<div class="escala-app" role="radiogroup" aria-label="Del 1 al 5">${[1, 2, 3, 4, 5].map((n) => `<label><input type="radio" name="${nombre}" value="${n}"><span>${n}</span></label>`).join('')}</div>
      <div class="escala-app__pie" aria-hidden="true"><span>Nada de acuerdo</span><span>Totalmente</span></div>`;
  } else {
    control = `<textarea class="campo__input" name="${nombre}" rows="3" maxlength="1000"></textarea>`;
  }
  return `<fieldset class="pregunta" data-pregunta="${esc(p.id)}">
    <legend><span class="pregunta__num">${i + 1}</span>${esc(p.texto)}${p.obligatoria ? '' : ' <span class="opcional">(opcional)</span>'}</legend>
    ${control}</fieldset>`;
}

/** Abre la encuesta. ctx: { E, alCambiar() } */
export async function abrirEncuesta(id, ctx) {
  let e = ctx.E.encuestas && ctx.E.encuestas.pendientes.find((x) => x.id === id);
  if (!e) {
    try { ctx.E.encuestas = await sincronizarEncuestas(); } catch { /* sin red */ }
    e = ctx.E.encuestas && ctx.E.encuestas.pendientes.find((x) => x.id === id);
  }
  if (!e) {
    const ya = ctx.E.encuestas && ctx.E.encuestas.respondidas.some((x) => x.id === id);
    aviso(ya ? 'Ya contestaste esta encuesta. ¡Gracias!' : 'Esta encuesta ya cerró.', 'info');
    return;
  }
  let seccion = '';
  const h = abrirHoja(`
    <form class="detalle encuesta-hoja" novalidate>
      <span class="aviso-hoja__ico">${icono('clipboard-list', { tam: 26 })}</span>
      <h2>${esc(e.titulo)}</h2>
      ${e.anonima ? `<span class="badge badge--lav">${icono('eye-off')}Anónima: nadie sabrá qué contestaste</span>` : ''}
      ${e.descripcion ? `<p class="aviso-hoja__msg">${esc(e.descripcion)}</p>` : ''}
      ${e.preguntas.map((p, i) => {
        const cab = p.seccion && p.seccion !== seccion ? `<p class="pregunta__seccion" data-seccion-de="${esc(p.id)}">${esc(p.seccion)}</p>` : '';
        if (p.seccion) seccion = p.seccion;
        return cab + campoPregunta(p, i);
      }).join('')}
      <p class="campo__error" role="alert"></p>
      <div class="botones">
        <button type="button" class="btn btn--terciario" data-accion="cerrar-hoja">Después</button>
        <button type="submit" class="btn btn--primario">${icono('send', { tam: 20 })}<span>Enviar</span></button>
      </div>
    </form>`, { etiqueta: e.titulo });
  const form = h.el.querySelector('form');
  const leer = () => {
    const r = {};
    for (const p of e.preguntas) {
      const n = `p_${p.id}`;
      if (p.tipo === 'varias') r[p.id] = [...form.querySelectorAll(`[name="${n}"]:checked`)].map((x) => x.value);
      else if (p.tipo === 'texto') r[p.id] = form.elements[n].value.trim();
      else { const x = form.querySelector(`[name="${n}"]:checked`); r[p.id] = x ? (p.tipo === 'escala' ? Number(x.value) : x.value) : null; }
    }
    return r;
  };
  const actualizar = () => {
    const r = leer();
    for (const p of e.preguntas) {
      const vis = visible(p, r);
      form.querySelector(`[data-pregunta="${CSS.escape(p.id)}"]`).hidden = !vis;
      const sec = form.querySelector(`[data-seccion-de="${CSS.escape(p.id)}"]`);
      if (sec) sec.hidden = !vis;
    }
  };
  actualizar();
  form.addEventListener('change', actualizar);
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const err = form.querySelector('.campo__error');
    const r = leer();
    const enviar = {};
    for (const p of e.preguntas) {
      if (!visible(p, enviar)) continue;
      const v = r[p.id];
      const vacio = v === null || v === '' || (Array.isArray(v) && !v.length);
      if (vacio && p.obligatoria) {
        err.textContent = `Falta contestar: «${p.texto}»`;
        form.querySelector(`[data-pregunta="${CSS.escape(p.id)}"]`).scrollIntoView({ block: 'center', behavior: 'smooth' });
        return;
      }
      if (!vacio) enviar[p.id] = v;
    }
    const boton = form.querySelector('[type=submit]');
    boton.disabled = true;
    try {
      await api('empleado/encuestas.php', { metodo: 'POST', cuerpo: { id: e.id, respuestas: enviar } });
      ctx.E.encuestas = await sincronizarEncuestas().catch(() => ({ ...ctx.E.encuestas, pendientes: ctx.E.encuestas.pendientes.filter((x) => x.id !== e.id) }));
      cerrarHoja();
      aviso('¡Gracias por contestar!', 'ok');
      ctx.alCambiar();
    } catch (ex) {
      err.textContent = ex.sinRed ? 'Sin conexión. Tus respuestas siguen aquí: intenta cuando tengas internet.' : ex.message;
      boton.disabled = false;
      if (ex.datos && ex.datos.codigo === 'ya_respondida') { ctx.E.encuestas = await sincronizarEncuestas().catch(() => ctx.E.encuestas); ctx.alCambiar(); }
    }
  });
}
