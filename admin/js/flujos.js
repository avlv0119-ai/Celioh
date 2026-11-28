// Hub › Avisos › Flujos: avisos que se mandan solos.
//  - Bienvenida a nuevo ingreso: una serie de avisos según los días desde su ingreso.
//  - Recurrente: cada día, semana o mes a una hora.

import { api, esc, icono, fmtFechaHora, fmtRelativo, dialogo, confirmar, aviso, mostrarErrorForm, cargando, errorEstado, prepararImagen, DIAS } from './comun.js';
import { catalogos } from './hub.js';
import { ANIMACIONES, animacionHtml } from '../../js/animaciones.js';
import { selectorAnimacion } from './avisos.js';

const PASOS_MAX = 10;
const IMAGENES_MAX = 4;

const PLANTILLAS = {
  bienvenida: {
    nombre: 'Bienvenida a nuevo ingreso', tipo: 'ingreso', hora: '09:00', audiencia: 'todos', enviar_push: true,
    pasos: [
      { dias_despues: 0, animacion: 'saludo', requiere_confirmacion: true, titulo: '¡Bienvenido a {empresa}, {nombre}!',
        mensaje: 'Nos da mucho gusto que te unas al equipo.\n\nDesde esta app vas a registrar tu entrada, tu comida y tu salida, y aquí te llegarán los avisos de Recursos Humanos.\n\nToca «Enterado» para confirmar que lo leíste.' },
      { dias_despues: 1, animacion: 'cohete', titulo: 'Cómo registrar tu entrada',
        mensaje: '1. Abre Celioh. al llegar.\n2. Toca «Registrar entrada».\n3. Confirma con tu huella o Face ID.\n\nSi no tienes internet no pasa nada: se guarda en tu teléfono y se envía sola al volver la señal.' },
      { dias_despues: 7, animacion: 'celebracion', titulo: '¡Cumpliste tu primera semana, {nombre}!',
        mensaje: 'Gracias por tu esfuerzo. Si tienes dudas sobre tu horario, tus checadas o tus recibos de nómina, acércate a Recursos Humanos.' },
    ],
  },
  semanal: {
    nombre: 'Inicio de semana', tipo: 'recurrente', frecuencia: 'semanal', dia: 1, hora: '08:45', audiencia: 'todos', enviar_push: true,
    pasos: [{ animacion: 'destellos', titulo: '¡Feliz inicio de semana!', mensaje: 'Recuerda registrar tu entrada al llegar y tu salida al irte. ¡Que tengas una gran semana!' }],
  },
};

const plural = (n, a, b) => `${n} ${n === 1 ? a : b}`;

function resumenCuando(f) {
  if (f.tipo === 'ingreso') {
    const dias = f.pasos.map((p) => p.dias_despues);
    const lista = dias.length > 1 ? `${dias.slice(0, -1).join(', ')} y ${dias[dias.length - 1]}` : String(dias[0] ?? 0);
    return `${plural(f.pasos.length, 'aviso', 'avisos')} · ${dias.length > 1 ? 'días' : 'día'} ${lista} desde su ingreso · ${f.hora}`;
  }
  if (f.frecuencia === 'diaria') return `Todos los días a las ${f.hora}`;
  if (f.frecuencia === 'semanal') return `Cada ${DIAS[f.dia].toLowerCase()} a las ${f.hora}`;
  return `El día ${f.dia} de cada mes a las ${f.hora}`;
}

export async function montarFlujos(contenedor, { pushConfigurado = false } = {}) {
  contenedor.innerHTML = `<div data-flujos>${cargando()}</div>`;
  const raiz = contenedor.querySelector('[data-flujos]');
  let flujos = [];

  async function cargar() {
    try {
      flujos = (await api('admin/flujos.php')).flujos;
      pintar();
    } catch (e) { raiz.innerHTML = errorEstado(e.message); }
  }

  const plantillasHtml = () => `
    <div class="plantillas">
      <button type="button" class="plantilla" data-plantilla="bienvenida">
        <span class="emoji" aria-hidden="true">👋</span><strong>Bienvenida a nuevo ingreso</strong>
        <span class="texto-sec">3 avisos: el día que entra, al día siguiente («cómo checar») y a la semana. Se ajusta a cada persona según su fecha de ingreso.</span>
      </button>
      <button type="button" class="plantilla" data-plantilla="semanal">
        <span class="emoji" aria-hidden="true">✨</span><strong>Recordatorio cada semana</strong>
        <span class="texto-sec">Un aviso cada lunes a las 8:45 para todo el equipo. Puedes cambiarlo a diario o mensual.</span>
      </button>
      <button type="button" class="plantilla" data-plantilla="">
        <span class="emoji" aria-hidden="true">＋</span><strong>Empezar desde cero</strong>
        <span class="texto-sec">Arma tu propio flujo.</span>
      </button>
    </div>`;

  function pintar() {
    raiz.innerHTML = `
      <div class="flujos-cab">
        <p>Avisos que se mandan solos: una <strong>bienvenida</strong> por pasos para cada nuevo ingreso o un aviso <strong>recurrente</strong>. Llegan a la bandeja y como notificación, sin que tengas que acordarte.</p>
        ${flujos.length ? `<button type="button" class="btn btn--primario" data-nuevo-flujo>${icono('circle-plus', { tam: 20 })}<span>Nuevo flujo</span></button>` : ''}
      </div>
      ${flujos.length ? `<div class="flujos-lista">${flujos.map(tarjeta).join('')}</div>` : `<h2 class="subtitulo">Empieza con una plantilla</h2>${plantillasHtml()}`}`;
  }

  function tarjeta(f) {
    return `
      <article class="tarjeta flujo-card ${f.activo ? '' : 'flujo-card--pausa'}">
        <span class="kpi__ico ${f.tipo === 'ingreso' ? 'kpi__ico--sol' : 'kpi__ico--lav'}">${icono(f.tipo === 'ingreso' ? 'user-plus' : 'refresh-cw', { tam: 22 })}</span>
        <div>
          <div class="aviso-card__cab">
            <h2>${esc(f.nombre)}</h2>
            <div class="badges">
              <span class="badge ${f.tipo === 'ingreso' ? 'badge--neutral' : 'badge--pend'}">${f.tipo === 'ingreso' ? 'Nuevo ingreso' : 'Recurrente'}</span>
              ${f.activo ? `<span class="badge badge--ok">${icono('circle-check')}Activo</span>` : `<span class="badge badge--off">${icono('ban')}En pausa</span>`}
            </div>
          </div>
          <p class="texto-sec">${esc(resumenCuando(f))} · Para: <strong>${esc(f.audiencia === 'todos' ? 'Todo el equipo' : f.audiencia_detalle || '')}</strong></p>
          <ul class="flujo-card__pasos">${f.pasos.map((p) => `
            <li title="${esc(p.titulo)}">${f.tipo === 'ingreso' ? `<b>Día ${p.dias_despues}</b>` : ''}${p.animacion ? `<span aria-hidden="true">${ANIMACIONES[p.animacion]?.emoji || ''}</span>` : ''}
              <span>${esc(p.titulo)}</span>${p.imagenes.length ? icono('square-plus', { tam: 14 }) : ''}</li>`).join('')}</ul>
          <p class="texto-sec" style="margin-top:8px">
            ${f.tipo === 'ingreso' ? `${icono('users', { tam: 14 })} ${plural(f.personas || 0, 'persona lo ha recibido', 'personas lo han recibido')}` : ''}
            ${f.proximo_ms ? `${icono('calendar-clock', { tam: 14 })} Próximo: ${esc(fmtFechaHora(f.proximo_ms))}` : ''}
            ${f.ultimo_envio_ms ? ` · Último envío ${esc(fmtRelativo(f.ultimo_envio_ms).toLowerCase())}` : ''}
          </p>
        </div>
        <div class="flujo-card__acciones">
          <button type="button" class="btn-chip" data-editar-flujo="${f.id}">${icono('pencil', { tam: 16 })}Editar</button>
          <button type="button" class="btn-chip" data-pausa-flujo="${f.id}">${icono(f.activo ? 'ban' : 'undo', { tam: 16 })}${f.activo ? 'Pausar' : 'Reanudar'}</button>
          <button type="button" class="btn-chip" data-borrar-flujo="${f.id}">${icono('trash', { tam: 16 })}Borrar</button>
        </div>
      </article>`;
  }

  // ---------------------------------------------------------------- editor
  function editor(base, existente = null) {
    const f = JSON.parse(JSON.stringify(base));
    f.pasos = (f.pasos || []).map((p) => ({ dias_despues: 0, importancia: 'normal', requiere_confirmacion: false, animacion: null, ...p, imagenes: (p.imagenes || []).map((i) => ({ ...i })) }));
    if (!f.pasos.length) f.pasos.push({ dias_despues: 0, titulo: '', mensaje: '', importancia: 'normal', imagenes: [] });
    const activos = catalogos.empleados.filter((e) => e.activo);
    const unidades = [...new Set(activos.map((e) => e.unidad).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
    const deptos = [...new Set(activos.map((e) => e.departamento).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
    let enfocado = 0;

    const { el, cerrar } = dialogo(`
      <form class="form avisos-form" novalidate>
        <div class="avisos-form__campos">
          <label class="campo"><span class="campo__etiqueta">Nombre del flujo</span>
            <input class="campo__input" name="nombre" maxlength="120" required value="${esc(f.nombre || '')}" placeholder="Ej.: Bienvenida a nuevo ingreso"></label>
          ${existente ? '' : `
          <fieldset class="campo"><legend class="campo__etiqueta">Tipo</legend>
            <div class="opciones">
              <label class="opcion"><input type="radio" name="tipo" value="ingreso" ${f.tipo !== 'recurrente' ? 'checked' : ''}>
                <span>${icono('user-plus', { tam: 20 })}<strong>Bienvenida a nuevo ingreso</strong><small>Avisos según los días desde la fecha de ingreso de cada persona.</small></span></label>
              <label class="opcion"><input type="radio" name="tipo" value="recurrente" ${f.tipo === 'recurrente' ? 'checked' : ''}>
                <span>${icono('refresh-cw', { tam: 20 })}<strong>Recurrente</strong><small>Un aviso cada día, semana o mes.</small></span></label>
            </div></fieldset>`}
          <div class="form__fila">
            <label class="campo"><span class="campo__etiqueta">¿Para quién?</span>
              <select class="campo__input" name="audiencia">
                <option value="todos" ${f.audiencia === 'todos' ? 'selected' : ''}>Todo el equipo</option>
                <option value="sede" ${f.audiencia === 'sede' ? 'selected' : ''}>Una sede</option>
                <option value="unidad" ${f.audiencia === 'unidad' ? 'selected' : ''}>Una unidad</option>
                <option value="departamento" ${f.audiencia === 'departamento' ? 'selected' : ''}>Un departamento</option>
              </select></label>
            <label class="campo" data-aud="sede" hidden><span class="campo__etiqueta">Sede</span>
              <select class="campo__input" name="sede_id">${catalogos.sedes.map((s) => `<option value="${s.id}" ${String(s.id) === String(f.audiencia_valor) ? 'selected' : ''}>${esc(s.nombre)}</option>`).join('')}</select></label>
            <label class="campo" data-aud="unidad" hidden><span class="campo__etiqueta">Unidad</span>
              <select class="campo__input" name="unidad">${unidades.map((u) => `<option ${u === f.audiencia_valor ? 'selected' : ''}>${esc(u)}</option>`).join('') || '<option value="">Nadie tiene unidad</option>'}</select></label>
            <label class="campo" data-aud="departamento" hidden><span class="campo__etiqueta">Departamento</span>
              <select class="campo__input" name="departamento">${deptos.map((d) => `<option ${d === f.audiencia_valor ? 'selected' : ''}>${esc(d)}</option>`).join('') || '<option value="">Nadie tiene departamento</option>'}</select></label>
          </div>
          <div class="form__fila" data-cuando></div>
          ${existente ? '' : `<label class="check" data-solo="ingreso"><input type="checkbox" name="incluir_recientes"><span><strong>Incluir a quienes ingresaron en los últimos 7 días</strong><br>
            <small class="texto-sec">Si no, empieza con quienes ingresen a partir de hoy.</small></span></label>`}
          <div class="campo"><span class="campo__etiqueta">Avisos del flujo</span>
            <p class="texto-sec">En el título y el mensaje puedes usar <code>{nombre}</code> (el nombre de la persona) y <code>{empresa}</code>.</p></div>
          <div class="pasos-editor" data-pasos></div>
          <button type="button" class="btn btn--terciario btn--chico" data-agregar-paso>${icono('circle-plus', { tam: 18 })}Agregar otro aviso</button>
          <label class="check"><input type="checkbox" name="enviar_push" ${f.enviar_push !== false ? 'checked' : ''}><span><strong>Enviar también notificación al teléfono</strong><br>
            <small class="texto-sec">${pushConfigurado ? 'iPhone: a quien activó «Recordatorios». Android: en su siguiente revisión.' : 'Web Push no está configurado: en iPhone solo llegará a la bandeja.'}</small></span></label>
          <p class="form__error" role="alert"></p>
        </div>
        <aside class="avisos-form__vista" aria-label="Vista previa">
          <p class="subtitulo" data-vista-cual>Así lo verán</p>
          <div class="telefono">
            <div class="telefono__bandeja">
              <div data-vista="anima"></div>
              <strong data-vista="titulo"></strong>
              <p data-vista="mensaje"></p>
              <img class="telefono__img" data-vista="imagen" alt="" hidden>
            </div>
          </div>
        </aside>
        <div class="form__acciones avisos-form__acciones">
          <button type="button" class="btn btn--terciario" data-cerrar>Cancelar</button>
          <button type="submit" class="btn btn--primario">${icono('check', { tam: 18 })}<span>${existente ? 'Guardar cambios' : 'Activar flujo'}</span></button>
        </div>
      </form>`, { titulo: existente ? `Editar «${existente.nombre}»` : 'Nuevo flujo', ancho: 'xl' });
    const form = el.querySelector('form');
    const tipo = () => existente ? existente.tipo : form.tipo.value;

    function pintarCuando() {
      const c = el.querySelector('[data-cuando]');
      if (tipo() === 'ingreso') {
        c.innerHTML = `<label class="campo"><span class="campo__etiqueta">Hora de envío</span><input class="campo__input" type="time" name="hora" value="${esc(f.hora || '09:00')}" required></label>`;
      } else {
        const fr = f.frecuencia || 'semanal';
        c.innerHTML = `
          <label class="campo"><span class="campo__etiqueta">Cada cuándo</span>
            <select class="campo__input" name="frecuencia">
              <option value="diaria" ${fr === 'diaria' ? 'selected' : ''}>Todos los días</option>
              <option value="semanal" ${fr === 'semanal' ? 'selected' : ''}>Cada semana</option>
              <option value="mensual" ${fr === 'mensual' ? 'selected' : ''}>Cada mes</option></select></label>
          ${fr === 'semanal' ? `<label class="campo"><span class="campo__etiqueta">Día</span><select class="campo__input" name="dia">${DIAS.slice(1).map((d, i) => `<option value="${i + 1}" ${Number(f.dia || 1) === i + 1 ? 'selected' : ''}>${d}</option>`).join('')}</select></label>` : ''}
          ${fr === 'mensual' ? `<label class="campo"><span class="campo__etiqueta">Día del mes</span><input class="campo__input" type="number" name="dia" min="1" max="28" value="${Number(f.dia) || 1}"></label>` : ''}
          <label class="campo"><span class="campo__etiqueta">Hora</span><input class="campo__input" type="time" name="hora" value="${esc(f.hora || '09:00')}" required></label>`;
      }
      el.querySelectorAll('[data-solo="ingreso"]').forEach((x) => { x.hidden = tipo() !== 'ingreso'; });
      el.querySelector('[data-agregar-paso]').hidden = tipo() !== 'ingreso' || f.pasos.length >= PASOS_MAX;
    }

    function leerPasos() {
      // También lo que ya se escribió en «cuándo» (se vuelve a pintar al cambiar los avisos)
      if (form.hora) f.hora = form.hora.value;
      if (form.frecuencia) f.frecuencia = form.frecuencia.value;
      if (form.dia) f.dia = Number(form.dia.value);
      el.querySelectorAll('[data-paso]').forEach((caja) => {
        const p = f.pasos[Number(caja.dataset.paso)];
        if (!p) return;
        p.titulo = caja.querySelector('[data-c=titulo]').value;
        p.mensaje = caja.querySelector('[data-c=mensaje]').value;
        p.dias_despues = Number(caja.querySelector('[data-c=dias]')?.value || 0);
        p.importancia = caja.querySelector('[data-c=importante]').checked ? 'importante' : 'normal';
        p.requiere_confirmacion = caja.querySelector('[data-c=confirmar]').checked;
        p.animacion = caja.querySelector(`[name=anim-${caja.dataset.paso}]:checked`)?.value || null;
      });
    }

    function pintarPasos() {
      const ingreso = tipo() === 'ingreso';
      if (!ingreso) f.pasos = f.pasos.slice(0, 1);
      el.querySelector('[data-pasos]').innerHTML = f.pasos.map((p, n) => `
        <section class="paso-editor" data-paso="${n}">
          <div class="paso-editor__cab">
            <strong>${ingreso ? `Aviso ${n + 1}` : 'Aviso'}</strong>
            ${ingreso ? `<label class="paso-editor__dia">Día <input class="campo__input" type="number" min="0" max="365" data-c="dias" value="${p.dias_despues}" aria-label="Días después de su ingreso"> después de su ingreso</label>` : ''}
            ${ingreso && f.pasos.length > 1 ? `<button type="button" class="btn-icono" data-quitar-paso="${n}" aria-label="Quitar aviso ${n + 1}">${icono('trash', { tam: 18 })}</button>` : ''}
          </div>
          <label class="campo"><span class="campo__etiqueta">Título</span><input class="campo__input" data-c="titulo" maxlength="120" value="${esc(p.titulo || '')}"></label>
          <label class="campo"><span class="campo__etiqueta">Mensaje</span><textarea class="campo__input" data-c="mensaje" rows="4" maxlength="2000">${esc(p.mensaje || '')}</textarea></label>
          <div class="campo"><span class="campo__etiqueta">Animación al abrirlo</span>${selectorAnimacion(`anim-${n}`, p.animacion || '')}</div>
          <div class="imagenes-aviso" data-imgs="${n}">${p.imagenes.map((i, k) => `
            <figure class="imagen-aviso">${i.url ? `<img src="${esc(i.url)}" alt="Imagen ${k + 1}">` : `<span class="imagen-aviso__carga">${icono('loader', { tam: 22, clase: 'spin' })}</span>`}
              ${i.url ? `<button type="button" class="btn-icono imagen-aviso__quitar" data-quitar-img="${n}:${k}" aria-label="Quitar imagen">${icono('x', { tam: 16 })}</button>` : ''}</figure>`).join('')}</div>
          <div class="filtros-linea">
            ${p.imagenes.length < IMAGENES_MAX ? `<label class="btn btn--terciario btn--chico subir-imagen">${icono('square-plus', { tam: 18 })}<span>Imágenes</span>
              <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" multiple data-subir="${n}" class="sr-only"></label>` : ''}
            <label class="check"><input type="checkbox" data-c="importante" ${p.importancia === 'importante' ? 'checked' : ''}><span>Importante</span></label>
            <label class="check"><input type="checkbox" data-c="confirmar" ${p.requiere_confirmacion ? 'checked' : ''}><span>Pedir «Enterado»</span></label>
          </div>
        </section>`).join('');
      pintarCuando();
      vista(true);
    }

    function vista(reanimar = false) {
      const p = f.pasos[Math.min(enfocado, f.pasos.length - 1)] || {};
      const caja = el.querySelector(`[data-paso="${Math.min(enfocado, f.pasos.length - 1)}"]`);
      const titulo = caja ? caja.querySelector('[data-c=titulo]').value : p.titulo;
      const mensaje = caja ? caja.querySelector('[data-c=mensaje]').value : p.mensaje;
      const anim = caja ? caja.querySelector(`[name=anim-${caja.dataset.paso}]:checked`)?.value : p.animacion;
      const ej = (t) => (t || '').replaceAll('{nombre}', tipo() === 'ingreso' ? 'Mariana' : 'equipo').replaceAll('{empresa}', 'tu empresa');
      el.querySelector('[data-vista-cual]').textContent = tipo() === 'ingreso' ? `Así lo verá (aviso ${Math.min(enfocado, f.pasos.length - 1) + 1}, día ${caja?.querySelector('[data-c=dias]')?.value ?? p.dias_despues ?? 0})` : 'Así lo verán';
      el.querySelector('[data-vista="titulo"]').textContent = ej(titulo) || 'Título del aviso';
      el.querySelector('[data-vista="mensaje"]').textContent = ej(mensaje) || 'Aquí aparecerá el mensaje.';
      const va = el.querySelector('[data-vista="anima"]');
      if (reanimar || va.dataset.a !== (anim || '')) { va.innerHTML = animacionHtml(anim); va.dataset.a = anim || ''; }
      const img = (p.imagenes || []).find((i) => i.url);
      const vi = el.querySelector('[data-vista="imagen"]');
      vi.hidden = !img;
      if (img && vi.src !== img.url) vi.src = img.url;
    }

    function pintarAudiencia() {
      el.querySelectorAll('[data-aud]').forEach((x) => { x.hidden = x.dataset.aud !== form.audiencia.value; });
    }

    form.addEventListener('focusin', (e) => {
      const caja = e.target.closest('[data-paso]');
      if (caja && Number(caja.dataset.paso) !== enfocado) { enfocado = Number(caja.dataset.paso); vista(true); }
    });
    form.addEventListener('input', () => vista());
    form.addEventListener('change', async (e) => {
      if (e.target.name === 'tipo') { leerPasos(); pintarPasos(); }
      if (e.target.name === 'frecuencia') { f.frecuencia = e.target.value; f.dia = e.target.value === 'semanal' ? 1 : e.target.value === 'mensual' ? 1 : null; f.hora = form.hora.value; pintarCuando(); }
      if (e.target.name === 'audiencia') pintarAudiencia();
      if (e.target.name && e.target.name.startsWith('anim-')) vista(true);
      if (e.target.dataset.subir !== undefined) {
        const n = Number(e.target.dataset.subir);
        leerPasos();
        const archivos = [...e.target.files].slice(0, IMAGENES_MAX - f.pasos[n].imagenes.length);
        const items = archivos.map(() => ({}));
        f.pasos[n].imagenes.push(...items);
        pintarPasos();
        await Promise.all(archivos.map(async (a, k) => {
          try {
            const fd = new FormData();
            fd.append('imagen', await prepararImagen(a));
            const r = await api('admin/archivos.php', { metodo: 'POST', cuerpo: fd, timeout: 120000 });
            Object.assign(items[k], { archivo: r.archivo, url: r.url });
          } catch (ex) {
            f.pasos[n].imagenes.splice(f.pasos[n].imagenes.indexOf(items[k]), 1);
            aviso(`${a.name}: ${ex.message}`, 'error', 6000);
          }
        }));
        leerPasos();
        pintarPasos();
      }
    });
    el.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if ('agregarPaso' in b.dataset) {
        leerPasos();
        const ultimo = f.pasos[f.pasos.length - 1];
        f.pasos.push({ dias_despues: (ultimo?.dias_despues || 0) + 7, titulo: '', mensaje: '', importancia: 'normal', imagenes: [] });
        enfocado = f.pasos.length - 1;
        pintarPasos();
        el.querySelector(`[data-paso="${enfocado}"] [data-c=titulo]`).focus();
      }
      if (b.dataset.quitarPaso) {
        leerPasos();
        f.pasos.splice(Number(b.dataset.quitarPaso), 1);
        enfocado = 0;
        pintarPasos();
      }
      if (b.dataset.quitarImg) {
        const [n, k] = b.dataset.quitarImg.split(':').map(Number);
        leerPasos();
        f.pasos[n].imagenes.splice(k, 1);
        pintarPasos();
      }
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      leerPasos();
      const err = form.querySelector('.form__error');
      err.textContent = '';
      if (f.pasos.some((p) => p.imagenes.some((i) => !i.archivo))) { err.textContent = 'Espera a que terminen de subir las imágenes.'; return; }
      const cuerpo = {
        nombre: form.nombre.value.trim(),
        tipo: tipo(),
        audiencia: form.audiencia.value,
        sede_id: Number(form.sede_id.value) || null,
        unidad: form.unidad.value,
        departamento: form.departamento.value,
        hora: form.hora.value,
        frecuencia: form.frecuencia ? form.frecuencia.value : null,
        dia: form.dia ? Number(form.dia.value) : null,
        enviar_push: form.enviar_push.checked,
        incluir_recientes: !!(form.incluir_recientes && form.incluir_recientes.checked),
        pasos: f.pasos.map((p) => ({ ...p, imagenes: p.imagenes.map((i) => i.archivo) })),
      };
      const boton = form.querySelector('button[type=submit]');
      boton.disabled = true;
      try {
        const r = existente
          ? await api(`admin/flujos.php?id=${existente.id}`, { metodo: 'PUT', cuerpo, timeout: 120000 })
          : await api('admin/flujos.php', { metodo: 'POST', cuerpo, timeout: 120000 });
        aviso(`${existente ? 'Flujo guardado' : 'Flujo activado'}${r.enviados ? ` · ${r.enviados === 1 ? 'se envió 1 aviso que ya tocaba' : `se enviaron ${r.enviados} avisos que ya tocaban`}` : ''}.`);
        cerrar();
        cargar();
      } catch (ex) {
        mostrarErrorForm(form, ex);
        boton.disabled = false;
      }
    });

    pintarAudiencia();
    pintarPasos();
    form.nombre.focus();
  }

  raiz.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if ('nuevoFlujo' in b.dataset) {
      const { el, cerrar } = dialogo(`<p class="texto">Elige una plantilla para empezar; podrás cambiar todo antes de activarla.</p>${plantillasHtml()}`, { titulo: 'Nuevo flujo', ancho: 'lg' });
      el.addEventListener('click', (ev) => {
        const p = ev.target.closest('[data-plantilla]');
        if (!p) return;
        cerrar();
        editor(PLANTILLAS[p.dataset.plantilla] || { tipo: 'ingreso', audiencia: 'todos', hora: '09:00', pasos: [] });
      });
    }
    if (b.dataset.plantilla !== undefined) editor(PLANTILLAS[b.dataset.plantilla] || { tipo: 'ingreso', audiencia: 'todos', hora: '09:00', pasos: [] });
    if ('reintentar' in b.dataset) cargar();
    const f = flujos.find((x) => x.id === Number(b.dataset.editarFlujo || b.dataset.pausaFlujo || b.dataset.borrarFlujo));
    if (!f) return;
    try {
      if (b.dataset.editarFlujo) editor(f, f);
      if (b.dataset.pausaFlujo) {
        await api(`admin/flujos.php?id=${f.id}`, { metodo: 'PUT', cuerpo: { activo: !f.activo } });
        aviso(f.activo ? 'Flujo en pausa: no se enviará nada hasta que lo reanudes.' : 'Flujo reanudado. Lo que tocó mientras estaba en pausa no se manda.');
        cargar();
      }
      if (b.dataset.borrarFlujo) {
        const c = await confirmar({ titulo: `Borrar «${f.nombre}»`, texto: 'Ya no se enviarán sus avisos. Los que ya llegaron se quedan en la bandeja de cada persona.', boton: 'Borrar flujo', peligro: true });
        if (!c.ok) return;
        await api(`admin/flujos.php?id=${f.id}`, { metodo: 'DELETE' });
        aviso('Flujo borrado.');
        cargar();
      }
    } catch (ex) { aviso(ex.message, 'error'); }
  });

  await cargar();
}

