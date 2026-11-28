// Hub › Avisos: comunicados al equipo con acuse de lectura y notificación al teléfono.

import { api, esc, icono, iniciales, fmtFechaHora, fmtRelativo, fmtNum, dialogo, confirmar, aviso, mostrarErrorForm, cargando, vacio, errorEstado, prepararImagen } from './comun.js';
import { catalogos, recargarCatalogos } from './hub.js';
import { ANIMACIONES, animacionHtml } from '../../js/animaciones.js';

/** Selector de animación (lo usan los avisos y los flujos). */
export function selectorAnimacion(nombre, actual = '') {
  return `<div class="anim-opciones" role="radiogroup" aria-label="Animación al abrirlo">
    <label class="anim-opcion"><input type="radio" name="${nombre}" value="" ${!actual ? 'checked' : ''}><span><b aria-hidden="true">—</b>Ninguna</span></label>
    ${Object.entries(ANIMACIONES).map(([k, a]) => `<label class="anim-opcion"><input type="radio" name="${nombre}" value="${k}" ${actual === k ? 'checked' : ''}>
      <span><b aria-hidden="true">${a.emoji}</b>${a.nombre}</span></label>`).join('')}
  </div>`;
}

const IMAGENES_MAX = 4;
const AUDIENCIAS = {
  todos: { titulo: 'Todo el equipo', icono: 'users' },
  sede: { titulo: 'Una sede', icono: 'map-pin' },
  unidad: { titulo: 'Una unidad', icono: 'edificio' },
  departamento: { titulo: 'Un departamento', icono: 'list' },
  personas: { titulo: 'Personas específicas', icono: 'user' },
};

export async function montar(cont) {
  const estado = { categoria: 'aviso', avisos: [], pushConfigurado: false };
  cont.innerHTML = `
    <div class="pagina-cab">
      <div><h1>Avisos</h1><p>Llegan a la bandeja de cada colaborador aunque esté sin señal y, si lo eliges, como notificación en su teléfono.</p></div>
      <div class="filtros-linea">
        <div class="segmento" role="group" aria-label="Tipo de aviso">
          <button type="button" data-categoria="aviso" aria-pressed="true">Enviados</button>
          <button type="button" data-categoria="flujos" aria-pressed="false">Flujos</button>
          <button type="button" data-categoria="correccion" aria-pressed="false">Automáticos</button>
        </div>
        <button type="button" class="btn btn--primario" data-nuevo>${icono('megaphone', { tam: 20 })}<span>Nuevo aviso</span></button>
      </div>
    </div>
    <section data-lista>${cargando()}</section>`;
  const lista = cont.querySelector('[data-lista]');

  async function cargar() {
    if (estado.categoria === 'flujos') {
      const { montarFlujos } = await import('./flujos.js');
      return montarFlujos(lista, { pushConfigurado: estado.pushConfigurado });
    }
    try {
      const r = await api(`admin/avisos.php?categoria=${estado.categoria}`);
      estado.avisos = r.avisos;
      pintar();
    } catch (e) { lista.innerHTML = errorEstado(e.message); }
  }

  function pintar() {
    if (!estado.avisos.length) {
      lista.innerHTML = estado.categoria === 'aviso'
        ? vacio('Aún no has enviado avisos. Crea el primero con «Nuevo aviso».', 'megaphone')
        : vacio('Aquí aparecerán los avisos automáticos que recibe un colaborador cuando RH corrige una de sus checadas.', 'pencil');
      return;
    }
    lista.innerHTML = `<div class="avisos-lista">${estado.avisos.map(tarjeta).join('')}</div>`;
  }

  function tarjeta(a) {
    const leidoPct = a.destinatarios ? (a.leidos / a.destinatarios) * 100 : 0;
    const confPct = a.destinatarios ? (a.confirmados / a.destinatarios) * 100 : 0;
    const para = a.audiencia === 'todos' ? 'Todo el equipo' : a.audiencia_detalle || AUDIENCIAS[a.audiencia].titulo;
    return `
      <article class="tarjeta aviso-card ${a.retirado_ms ? 'aviso-card--retirado' : ''}">
        <span class="kpi__ico ${a.categoria === 'correccion' ? 'kpi__ico--lav' : a.importancia === 'importante' ? 'kpi__ico--err' : 'kpi__ico--cel'}">${icono(a.categoria === 'correccion' ? 'pencil' : 'megaphone', { tam: 22 })}</span>
        <div class="aviso-card__cuerpo">
          <div class="aviso-card__cab">
            <h2>${esc(a.titulo)}</h2>
            <div class="badges">
              ${a.importancia === 'importante' ? `<span class="badge badge--err">${icono('triangulo')}Importante</span>` : ''}
              ${a.requiere_confirmacion ? `<span class="badge badge--pend">${icono('check-check')}Pide confirmación</span>` : ''}
              ${a.retirado_ms ? `<span class="badge badge--off">${icono('ban')}Retirado</span>` : ''}
              ${a.expira_ms && !a.retirado_ms ? `<span class="badge badge--neutral">${icono('hourglass')}${a.expira_ms < Date.now() ? 'Vencido' : `Vence ${esc(fmtFechaHora(a.expira_ms).split(',')[0])}`}</span>` : ''}
            </div>
          </div>
          <p class="aviso-card__msg">${esc(a.mensaje)}</p>
          ${a.imagenes && a.imagenes.length ? `<div class="aviso-card__imgs">${a.imagenes.map((i) => `<img src="${esc(i.url)}" alt="" loading="lazy">`).join('')}</div>` : ''}
          <p class="texto-sec">Para: <strong>${esc(para)}</strong> · ${esc(a.autor || 'Sistema')} · ${esc(fmtRelativo(a.creado_ms).toLowerCase())}</p>
        </div>
        <div class="aviso-card__lectura">
          <div class="lectura">
            <span>Leído por <strong>${a.leidos} de ${a.destinatarios}</strong></span>
            <span class="medidor" role="meter" aria-label="Leído" aria-valuemin="0" aria-valuemax="${a.destinatarios}" aria-valuenow="${a.leidos}"><span style="width:${leidoPct}%"></span></span>
          </div>
          ${a.requiere_confirmacion ? `<div class="lectura">
            <span>Confirmado por <strong>${a.confirmados} de ${a.destinatarios}</strong></span>
            <span class="medidor medidor--lav" role="meter" aria-label="Confirmado" aria-valuemin="0" aria-valuemax="${a.destinatarios}" aria-valuenow="${a.confirmados}"><span style="width:${confPct}%"></span></span>
          </div>` : ''}
          <p class="texto-sec">${icono('bell', { tam: 16 })} ${a.push.enviados ? `Notificación entregada en ${a.push.entregados} de ${a.push.enviados} dispositivos` : 'Sin notificación push'}</p>
          <div class="aviso-card__acciones">
            <button type="button" class="btn-chip" data-detalle="${a.id}">${icono('eye', { tam: 16 })}Ver quién lo leyó</button>
            ${a.retirado_ms || a.categoria !== 'aviso' ? '' : `
              <button type="button" class="btn-chip" data-recordar="${a.id}">${icono('bell-ring', { tam: 16 })}Recordar</button>
              <button type="button" class="btn-chip" data-retirar="${a.id}">${icono('ban', { tam: 16 })}Retirar</button>`}
          </div>
        </div>
      </article>`;
  }

  // ---------------------------------------------------------------- redactar
  function redactar() {
    const activos = catalogos.empleados.filter((e) => e.activo);
    const departamentos = [...new Set(activos.map((e) => e.departamento).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
    const unidades = [...new Set(activos.map((e) => e.unidad).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
    const imagenes = []; // { archivo, url, subiendo }
    const { el, cerrar } = dialogo(`
      <form class="form avisos-form" novalidate>
        <div class="avisos-form__campos">
          <label class="campo"><span class="campo__etiqueta">Título <span class="opcional" data-cuenta="titulo">0/120</span></span>
            <input class="campo__input" name="titulo" maxlength="120" required placeholder="Ej.: Simulacro de evacuación el viernes"></label>
          <label class="campo"><span class="campo__etiqueta">Mensaje <span class="opcional" data-cuenta="mensaje">0/2000</span></span>
            <textarea class="campo__input" name="mensaje" rows="6" maxlength="2000" required placeholder="Escribe el aviso tal como lo leerá tu equipo."></textarea></label>
          <div class="campo"><span class="campo__etiqueta">Imágenes <span class="opcional">(hasta ${IMAGENES_MAX}: carteles, fotos, menús…)</span></span>
            <div class="imagenes-aviso" data-imagenes></div>
            <label class="btn btn--terciario btn--chico subir-imagen">${icono('square-plus', { tam: 18 })}<span>Agregar imágenes</span>
              <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" multiple data-subir-imagen class="sr-only"></label>
          </div>
          <fieldset class="campo"><legend class="campo__etiqueta">¿Para quién?</legend>
            <div class="opciones opciones--4 opciones--5">
              ${Object.entries(AUDIENCIAS).map(([k, a], i) => `
                <label class="opcion"><input type="radio" name="audiencia" value="${k}" ${i === 0 ? 'checked' : ''}>
                  <span>${icono(a.icono, { tam: 20 })}<strong>${a.titulo}</strong></span></label>`).join('')}
            </div>
          </fieldset>
          <div data-aud="sede" hidden><label class="campo"><span class="campo__etiqueta">Sede</span>
            <select class="campo__input" name="sede_id">${catalogos.sedes.map((s) => `<option value="${s.id}">${esc(s.nombre)}</option>`).join('')}</select></label></div>
          <div data-aud="unidad" hidden><label class="campo"><span class="campo__etiqueta">Unidad</span>
            <select class="campo__input" name="unidad">${unidades.map((u) => `<option>${esc(u)}</option>`).join('') || '<option value="">Ningún colaborador tiene unidad</option>'}</select></label></div>
          <div data-aud="departamento" hidden><label class="campo"><span class="campo__etiqueta">Departamento</span>
            <select class="campo__input" name="departamento">${departamentos.map((d) => `<option>${esc(d)}</option>`).join('') || '<option value="">Ningún colaborador tiene departamento</option>'}</select></label></div>
          <div data-aud="personas" hidden>
            <div class="campo"><span class="campo__etiqueta">Personas</span>
              <span class="campo__con-ico">${icono('search', { tam: 18 })}<input class="campo__input" type="search" data-filtrar placeholder="Buscar por nombre o número" aria-label="Buscar colaborador"></span></div>
            <ul class="lista-personas" role="group" aria-label="Colaboradores">
              ${activos.map((e) => `<li data-texto="${esc(`${e.nombre} ${e.numero_empleado}`.toLowerCase())}"><label class="check">
                <input type="checkbox" name="empleados" value="${e.id}"><span class="avatar avatar--chico">${esc(iniciales(e.nombre))}</span>
                <span>${esc(e.nombre)} <small class="texto-sec">· ${esc(e.numero_empleado)}${e.departamento ? ` · ${esc(e.departamento)}` : ''}</small></span></label></li>`).join('')}
            </ul>
          </div>
          <p class="nota nota--info" data-conteo>${icono('users', { tam: 18 })}<span></span></p>
          <div class="form__fila">
            <fieldset class="campo"><legend class="campo__etiqueta">Importancia</legend>
              <div class="segmento segmento--form">
                <label><input type="radio" name="importancia" value="normal" checked><span>Normal</span></label>
                <label><input type="radio" name="importancia" value="importante"><span>Importante</span></label>
              </div></fieldset>
            <label class="campo"><span class="campo__etiqueta">Vigencia</span>
              <select class="campo__input" name="vigencia_dias"><option value="0">Sin vencimiento</option><option value="1">1 día</option><option value="7">7 días</option><option value="30">30 días</option></select></label>
          </div>
          <div class="campo"><span class="campo__etiqueta">Animación al abrirlo <span class="opcional">(se ve en la app)</span></span>${selectorAnimacion('animacion')}</div>
          <label class="check"><input type="checkbox" name="requiere_confirmacion"><span><strong>Pedir confirmación de enterado</strong><br><small class="texto-sec">Cada persona toca «Enterado» y tú ves quién confirmó.</small></span></label>
          <label class="check"><input type="checkbox" name="enviar_push" checked><span><strong>Enviar notificación al teléfono</strong><br>
            <small class="texto-sec">${estado.pushConfigurado
              ? 'iPhone: a quien activó «Recordatorios». Android: en su siguiente revisión (~15 min).'
              : 'Web Push no está configurado (llaves VAPID): en iPhone solo aparecerá en la bandeja. Android lo notifica igual.'}</small></span></label>
          <p class="form__error" role="alert"></p>
        </div>
        <aside class="avisos-form__vista" aria-label="Vista previa">
          <p class="subtitulo">Así lo verán</p>
          <div class="telefono">
            <div class="telefono__notif">
              <span class="telefono__app">${icono('megaphone', { tam: 14 })} Celioh. · ahora</span>
              <strong data-vista="titulo">Título del aviso</strong>
              <span data-vista="corto">Primeras líneas del mensaje…</span>
            </div>
            <div class="telefono__bandeja">
              <div data-vista="anima"></div>
              <span class="badge badge--err" data-vista="importante" hidden>${icono('triangulo')}Importante</span>
              <strong data-vista="titulo2">Título del aviso</strong>
              <p data-vista="mensaje">Aquí aparecerá el mensaje completo.</p>
              <img class="telefono__img" data-vista="imagen" alt="" hidden>
              <span class="telefono__btn" data-vista="enterado" hidden>${icono('check-check', { tam: 16 })} Enterado</span>
            </div>
          </div>
        </aside>
        <div class="form__acciones avisos-form__acciones">
          <button type="button" class="btn btn--terciario" data-cerrar>Cancelar</button>
          <button type="submit" class="btn btn--primario">${icono('send', { tam: 18 })}<span>Enviar aviso</span></button>
        </div>
      </form>`, { titulo: 'Nuevo aviso', ancho: 'xl' });

    const form = el.querySelector('form');
    const destinatarios = () => {
      const aud = form.audiencia.value;
      if (aud === 'todos') return activos.length;
      if (aud === 'sede') return activos.filter((e) => String(e.sede_id) === form.sede_id.value).length;
      if (aud === 'departamento') return activos.filter((e) => e.departamento && e.departamento === form.departamento.value).length;
      if (aud === 'unidad') return activos.filter((e) => e.unidad && e.unidad === form.unidad.value).length;
      return form.querySelectorAll('[name=empleados]:checked').length;
    };
    const actualizar = () => {
      form.querySelectorAll('[data-aud]').forEach((d) => { d.hidden = d.dataset.aud !== form.audiencia.value; });
      const n = destinatarios();
      el.querySelector('[data-conteo] span').textContent = n
        ? `Lo recibirán ${n} ${n === 1 ? 'colaborador' : 'colaboradores'} activos.`
        : 'Nadie lo recibiría con esta selección.';
      const t = form.titulo.value.trim() || 'Título del aviso';
      const msg = form.mensaje.value.trim() || 'Aquí aparecerá el mensaje completo.';
      const imp = form.importancia.value === 'importante';
      el.querySelector('[data-vista="titulo"]').textContent = (imp ? '⚠ ' : '') + t;
      el.querySelector('[data-vista="titulo2"]').textContent = t;
      el.querySelector('[data-vista="corto"]').textContent = msg.length > 90 ? `${msg.slice(0, 88)}…` : msg;
      el.querySelector('[data-vista="mensaje"]').textContent = msg;
      el.querySelector('[data-vista="importante"]').hidden = !imp;
      el.querySelector('[data-vista="enterado"]').hidden = !form.requiere_confirmacion.checked;
      const primera = imagenes.find((i) => i.url);
      const vistaImg = el.querySelector('[data-vista="imagen"]');
      vistaImg.hidden = !primera;
      if (primera && vistaImg.src !== primera.url) vistaImg.src = primera.url;
      el.querySelector('[data-cuenta="titulo"]').textContent = `${form.titulo.value.length}/120`;
      el.querySelector('[data-cuenta="mensaje"]').textContent = `${form.mensaje.value.length}/2000`;
    };
    form.addEventListener('input', actualizar);
    form.addEventListener('change', actualizar);
    // La animación se vuelve a reproducir al elegirla
    form.addEventListener('change', (e) => {
      if (e.target.name === 'animacion') el.querySelector('[data-vista="anima"]').innerHTML = animacionHtml(e.target.value);
    });

    // Imágenes: se achican en el navegador y se suben al elegirlas
    const caja = el.querySelector('[data-imagenes]');
    const botonSubir = el.querySelector('.subir-imagen');
    const pintarImagenes = () => {
      caja.innerHTML = imagenes.map((i, n) => `
        <figure class="imagen-aviso ${i.subiendo ? 'imagen-aviso--subiendo' : ''}">
          ${i.url ? `<img src="${esc(i.url)}" alt="Imagen ${n + 1}">` : `<span class="imagen-aviso__carga">${icono('loader', { tam: 22, clase: 'spin' })}</span>`}
          ${i.subiendo ? '' : `<button type="button" class="btn-icono imagen-aviso__quitar" data-quitar-imagen="${n}" aria-label="Quitar imagen ${n + 1}">${icono('x', { tam: 16 })}</button>`}
        </figure>`).join('');
      botonSubir.hidden = imagenes.length >= IMAGENES_MAX;
      actualizar();
    };
    el.querySelector('[data-subir-imagen]').addEventListener('change', async (e) => {
      const archivos = [...e.target.files].slice(0, IMAGENES_MAX - imagenes.length);
      e.target.value = '';
      await Promise.all(archivos.map(async (archivo) => {
        const item = { subiendo: true };
        imagenes.push(item);
        pintarImagenes();
        try {
          const fd = new FormData();
          fd.append('imagen', await prepararImagen(archivo));
          const r = await api('admin/archivos.php', { metodo: 'POST', cuerpo: fd, timeout: 120000 });
          Object.assign(item, { subiendo: false, archivo: r.archivo, url: r.url });
        } catch (ex) {
          imagenes.splice(imagenes.indexOf(item), 1);
          aviso(`${archivo.name}: ${ex.message}`, 'error', 6000);
        }
        pintarImagenes();
      }));
    });
    caja.addEventListener('click', (e) => {
      const b = e.target.closest('[data-quitar-imagen]');
      if (!b) return;
      imagenes.splice(Number(b.dataset.quitarImagen), 1);
      pintarImagenes();
    });
    el.querySelector('[data-filtrar]').addEventListener('input', (e) => {
      const q = e.target.value.trim().toLowerCase();
      el.querySelectorAll('.lista-personas li').forEach((li) => { li.hidden = q && !li.dataset.texto.includes(q); });
    });
    actualizar();
    form.titulo.focus();

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const boton = form.querySelector('button[type=submit]');
      const cuerpo = {
        titulo: form.titulo.value.trim(),
        mensaje: form.mensaje.value.trim(),
        audiencia: form.audiencia.value,
        sede_id: Number(form.sede_id.value) || null,
        departamento: form.departamento.value,
        unidad: form.unidad.value,
        imagenes: imagenes.filter((i) => i.archivo).map((i) => i.archivo),
        empleados: [...form.querySelectorAll('[name=empleados]:checked')].map((x) => Number(x.value)),
        importancia: form.importancia.value,
        animacion: form.animacion.value || null,
        requiere_confirmacion: form.requiere_confirmacion.checked,
        enviar_push: form.enviar_push.checked,
        vigencia_dias: Number(form.vigencia_dias.value),
      };
      if (!cuerpo.titulo || !cuerpo.mensaje) {
        form.querySelector('.form__error').textContent = 'Escribe el título y el mensaje.';
        return;
      }
      if (imagenes.some((i) => i.subiendo)) {
        form.querySelector('.form__error').textContent = 'Espera a que terminen de subir las imágenes.';
        return;
      }
      boton.disabled = true;
      try {
        const r = await api('admin/avisos.php', { metodo: 'POST', cuerpo, timeout: 120000 });
        aviso(`Aviso enviado a ${r.destinatarios} ${r.destinatarios === 1 ? 'colaborador' : 'colaboradores'}${r.push.enviados ? ` · notificación entregada en ${r.push.entregados} dispositivos` : ''}.`);
        cerrar();
        estado.categoria = 'aviso';
        marcarSegmento();
        cargar();
      } catch (ex) {
        mostrarErrorForm(form, ex);
        boton.disabled = false;
      }
    });
  }

  // ---------------------------------------------------------------- detalle
  async function detalle(id) {
    const { el } = dialogo(cargando(), { titulo: 'Lectura del aviso', ancho: 'lg' });
    try {
      const r = await api(`admin/avisos.php?id=${id}`);
      const a = r.aviso;
      let filtro = 'todos';
      const pintarTabla = () => {
        const filas = r.destinatarios.filter((d) => filtro === 'todos' || (filtro === 'pendientes' ? !(a.requiere_confirmacion ? d.confirmado_ms : d.leido_ms) : d.leido_ms));
        el.querySelector('[data-tabla]').innerHTML = filas.length ? `
          <table class="tabla">
            <thead><tr><th scope="col">Colaborador</th><th scope="col">Sede</th><th scope="col">Estado</th><th scope="col">Notificaciones</th></tr></thead>
            <tbody>${filas.map((d) => `<tr>
              <td><div class="persona"><span class="avatar avatar--chico">${esc(iniciales(d.nombre))}</span><span><strong>${esc(d.nombre)}</strong><span class="sub">No. ${esc(d.numero)}${d.departamento ? ` · ${esc(d.departamento)}` : ''}</span></span></div></td>
              <td>${esc(d.sede || '—')}</td>
              <td>${d.confirmado_ms ? `<span class="badge badge--ok">${icono('check-check')}Enterado</span><span class="sub">${esc(fmtFechaHora(d.confirmado_ms))}</span>`
                : d.leido_ms ? `<span class="badge badge--neutral">${icono('mail-open')}Leído</span><span class="sub">${esc(fmtFechaHora(d.leido_ms))}</span>`
                : `<span class="badge badge--pend">${icono('mail')}Sin leer</span>`}</td>
              <td>${d.notificaciones ? `<span class="badge badge--neutral">${icono('bell')}Activas</span>` : '<span class="sub">Sin push (iPhone)</span>'}</td>
            </tr>`).join('')}</tbody></table>` : vacio('Nadie en este filtro.', 'users');
      };
      el.querySelector('.dialogo__cuerpo').innerHTML = `
        <div class="aviso-detalle">
          <h3>${esc(a.titulo)}</h3>
          <p class="aviso-detalle__msg">${esc(a.mensaje)}</p>
          ${a.imagenes && a.imagenes.length ? `<div class="aviso-card__imgs aviso-card__imgs--grandes">${a.imagenes.map((i) => `<a href="${esc(i.url)}" target="_blank" rel="noopener"><img src="${esc(i.url)}" alt=""></a>`).join('')}</div>` : ''}
          <p class="texto-sec">Enviado ${esc(fmtFechaHora(a.creado_ms))} por ${esc(a.autor || 'el sistema')} · Para: ${esc(a.audiencia === 'todos' ? 'Todo el equipo' : a.audiencia_detalle || '')}</p>
          <div class="mosaico-mini">
            <div><strong>${fmtNum(a.destinatarios)}</strong><span>Destinatarios</span></div>
            <div><strong>${fmtNum(a.leidos)}</strong><span>Lo leyeron</span></div>
            ${a.requiere_confirmacion ? `<div><strong>${fmtNum(a.confirmados)}</strong><span>Confirmaron</span></div>` : ''}
            <div><strong>${fmtNum(a.push.entregados)}</strong><span>Push entregados</span></div>
          </div>
          <div class="chips" role="group" aria-label="Filtrar">
            <button type="button" class="chip" data-f="todos" aria-pressed="true">Todos</button>
            <button type="button" class="chip" data-f="pendientes" aria-pressed="false">${a.requiere_confirmacion ? 'Sin confirmar' : 'Sin leer'}</button>
            <button type="button" class="chip" data-f="leidos" aria-pressed="false">Leídos</button>
          </div>
          <div class="tabla-scroll" data-tabla></div>
        </div>`;
      pintarTabla();
      el.querySelector('.chips').addEventListener('click', (e) => {
        const b = e.target.closest('[data-f]');
        if (!b) return;
        filtro = b.dataset.f;
        el.querySelectorAll('[data-f]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        pintarTabla();
      });
    } catch (e) { el.querySelector('.dialogo__cuerpo').innerHTML = errorEstado(e.message); }
  }

  function marcarSegmento() {
    cont.querySelectorAll('[data-categoria]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.categoria === estado.categoria)));
  }

  cont.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.categoria) { estado.categoria = b.dataset.categoria; marcarSegmento(); lista.innerHTML = cargando(); cargar(); }
    if ('nuevo' in b.dataset) redactar();
    if (b.dataset.detalle) detalle(b.dataset.detalle);
    if (b.dataset.recordar) {
      const a = estado.avisos.find((x) => x.id === Number(b.dataset.recordar));
      const r = await confirmar({ titulo: 'Recordar aviso', texto: `Se mandará otra notificación a quienes aún no ${a.requiere_confirmacion ? 'confirman' : 'leen'} «${esc(a.titulo)}».`, boton: 'Mandar recordatorio' });
      if (!r.ok) return;
      try {
        const x = await api(`admin/avisos.php?id=${a.id}`, { metodo: 'POST', cuerpo: { accion: 'recordar' }, timeout: 120000 });
        aviso(`Recordatorio enviado a ${x.personas} ${x.personas === 1 ? 'persona' : 'personas'} (${x.push.entregados} dispositivos).`);
        cargar();
      } catch (ex) { aviso(ex.message, 'error', 6000); }
    }
    if (b.dataset.retirar) {
      const a = estado.avisos.find((x) => x.id === Number(b.dataset.retirar));
      const r = await confirmar({ titulo: 'Retirar aviso', texto: `«${esc(a.titulo)}» dejará de verse en los teléfonos. Las lecturas registradas se conservan.`, boton: 'Retirar', peligro: true, pedirMotivo: true });
      if (!r.ok) return;
      try { await api(`admin/avisos.php?id=${a.id}`, { metodo: 'DELETE', cuerpo: { motivo: r.motivo } }); aviso('Aviso retirado.'); cargar(); } catch (ex) { aviso(ex.message, 'error'); }
    }
    if ('reintentar' in b.dataset) cargar();
  });

  if (!catalogos.cargado) await recargarCatalogos();
  try { estado.pushConfigurado = (await api('admin/configuracion.php')).servidor.push; } catch { /* */ }
  await cargar();
  return null;
}
