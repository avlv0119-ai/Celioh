// Hub › Encuestas: clima laboral (anónima), confirmaciones de asistencia y la
// NOM-035 (Guía de referencia I). Llegan a la app como aviso y se contestan ahí.

import { api, esc, icono, fmtNum, fmtFechaHora, dialogo, confirmar, aviso, mostrarErrorForm, cargando, vacio, errorEstado, cargarScript } from './comun.js';
import { catalogos } from './hub.js';

const TIPOS_P = { si_no: 'Sí / No', opcion: 'Una opción', varias: 'Varias opciones', escala: 'Escala del 1 al 5', texto: 'Respuesta escrita' };
const PLANTILLAS_UI = {
  nom035_guia1: { icono: 'shield-alert', clase: 'kpi__ico--err', titulo: 'NOM-035: acontecimientos traumáticos', texto: 'Guía de referencia I (obligatoria). Identifica quién necesita valoración clínica. Nunca es anónima.' },
  clima: { icono: 'heart-pulse', clase: 'kpi__ico--lav', titulo: 'Clima laboral', texto: '6 preguntas del 1 al 5 y una abierta. Anónima.' },
  evento: { icono: 'calendar-check', clase: 'kpi__ico--sol', titulo: 'Confirmar asistencia', texto: 'Para la posada, una junta o una capacitación: ¿vas?, acompañantes y comida.' },
  blanco: { icono: 'clipboard-list', clase: 'kpi__ico--cel', titulo: 'En blanco', texto: 'Arma tus propias preguntas.' },
};
const fechaCorta = (ymd) => new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${ymd}T12:00:00Z`)).replace(/\./g, '');

export async function montar(cont) {
  let encuestas = [];
  let plantillas = null;
  cont.innerHTML = `
    <div class="pagina-cab">
      <div><h1>Encuestas</h1><p>Pregúntale a tu equipo y ve los resultados al momento. Les llega como aviso y la contestan en su app. Incluye la NOM-035.</p></div>
      <div class="filtros-linea"><button type="button" class="btn btn--primario" data-nueva>${icono('plus', { tam: 20 })}<span>Nueva encuesta</span></button></div>
    </div>
    <section data-lista>${cargando()}</section>`;
  const lista = cont.querySelector('[data-lista]');

  async function cargar() {
    try {
      encuestas = (await api('admin/encuestas.php')).encuestas;
      pintar();
    } catch (e) { lista.innerHTML = errorEstado(e.message); }
  }

  function pintar() {
    if (!encuestas.length) {
      lista.innerHTML = `<div class="estado-vacio">${icono('clipboard-list', { tam: 32 })}<p><strong>Aún no hay encuestas.</strong><br>
        Empieza con la NOM-035 (es obligatoria) o una de clima laboral.</p>
        <button type="button" class="btn btn--primario" data-nueva>${icono('plus', { tam: 18 })}Nueva encuesta</button></div>`;
      return;
    }
    lista.innerHTML = `<div class="avisos-lista">${encuestas.map((e) => {
      const ui = PLANTILLAS_UI[e.plantilla] || PLANTILLAS_UI.blanco;
      const pct = e.destinatarios ? (e.respondidas / e.destinatarios) * 100 : 0;
      return `
      <article class="tarjeta aviso-card ${e.estado === 'cerrada' ? 'aviso-card--retirado' : ''}">
        <span class="kpi__ico ${ui.clase}">${icono(ui.icono, { tam: 22 })}</span>
        <div class="aviso-card__cuerpo">
          <div class="aviso-card__cab"><h2>${esc(e.titulo)}</h2>
            <div class="badges">
              ${e.anonima ? `<span class="badge badge--lav">${icono('eye-off')}Anónima</span>` : `<span class="badge badge--neutral">${icono('user')}Con nombre</span>`}
              ${e.estado === 'cerrada' ? `<span class="badge badge--off">${icono('lock')}Cerrada</span>` : `<span class="badge badge--ok">${icono('circle-dot')}Abierta</span>`}
              ${e.cierra_el && e.estado === 'activa' ? `<span class="badge badge--neutral">${icono('hourglass')}Cierra ${esc(fechaCorta(e.cierra_el))}</span>` : ''}
            </div></div>
          <p class="texto-sec">${fmtNum(e.preguntas)} ${e.preguntas === 1 ? 'pregunta' : 'preguntas'} · Para: ${esc(e.audiencia_detalle || 'Todo el equipo')} · Enviada ${esc(fmtFechaHora(e.creado_ms))}</p>
        </div>
        <div class="aviso-card__lectura">
          <div class="lectura"><span>Contestaron <strong>${e.respondidas} de ${e.destinatarios}</strong></span>
            <span class="medidor" role="meter" aria-label="Contestaron" aria-valuemin="0" aria-valuemax="${e.destinatarios}" aria-valuenow="${e.respondidas}"><span style="width:${pct}%"></span></span></div>
          <div class="aviso-card__acciones">
            <button type="button" class="btn-chip" data-resultados="${e.id}">${icono('chart-column', { tam: 16 })}Resultados</button>
            ${e.estado === 'activa' ? `<button type="button" class="btn-chip" data-recordar="${e.id}">${icono('bell-ring', { tam: 16 })}Recordar</button>
              <button type="button" class="btn-chip" data-cerrar-enc="${e.id}">${icono('lock', { tam: 16 })}Cerrar</button>`
              : `<button type="button" class="btn-chip" data-reabrir="${e.id}">${icono('lock-open', { tam: 16 })}Reabrir</button>`}
          </div>
        </div>
      </article>`;
    }).join('')}</div>`;
  }

  // ---------------------------------------------------------------- nueva
  async function nueva() {
    if (!plantillas) plantillas = (await api('admin/encuestas.php?plantillas=1')).plantillas;
    const { el, cerrar } = dialogo(`
      <p class="texto-sec">Elige con qué empezar:</p>
      <div class="plantillas">${Object.entries(PLANTILLAS_UI).map(([k, p]) => `
        <button type="button" class="plantilla" data-plantilla="${k}">
          <span class="kpi__ico ${p.clase}">${icono(p.icono, { tam: 22 })}</span>
          <strong>${esc(p.titulo)}</strong><span class="texto-sec">${esc(p.texto)}</span>
        </button>`).join('')}</div>`, { titulo: 'Nueva encuesta', ancho: 'lg' });
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-plantilla]');
      if (!b) return;
      cerrar();
      const k = b.dataset.plantilla;
      editor(k === 'blanco'
        ? { titulo: '', descripcion: '', anonima: true, plantilla: null, preguntas: [{ id: 'q1', tipo: 'opcion', texto: '', opciones: ['', ''], obligatoria: true }] }
        : JSON.parse(JSON.stringify(plantillas[k])));
    });
  }

  function editor(base) {
    const activos = catalogos.empleados.filter((x) => x.activo);
    const unidades = [...new Set(activos.map((x) => x.unidad).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
    const deptos = [...new Set(activos.map((x) => x.departamento).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
    const fija = base.plantilla === 'nom035_guia1'; // la Guía I no se edita: así la marca la norma
    let preguntas = base.preguntas;
    const { el, cerrar } = dialogo(`
      <form class="form" novalidate>
        <label class="campo"><span class="campo__etiqueta">Título</span><input class="campo__input" name="titulo" maxlength="120" required value="${esc(base.titulo)}"></label>
        <label class="campo"><span class="campo__etiqueta">Instrucciones <span class="opcional">(opcional)</span></span>
          <textarea class="campo__input" name="descripcion" rows="3" maxlength="2000">${esc(base.descripcion || '')}</textarea></label>
        ${fija ? `<p class="nota nota--info">${icono('shield-alert', { tam: 18 })}<span>Las 20 preguntas son las de la norma y no se pueden cambiar. Las secciones II a IV solo se preguntan si la persona contestó «sí» en la I.
          Las respuestas no son anónimas (hay que saber a quién canalizar), pero solo las ve RH.</span></p>` : `
        <label class="check"><input type="checkbox" name="anonima" ${base.anonima ? 'checked' : ''}><span><strong>Anónima</strong><br>
          <small class="texto-sec">No se guarda quién contestó qué. Los resultados se muestran desde 3 respuestas.</small></span></label>`}
        <fieldset class="opciones opciones--4"><legend class="campo__etiqueta">¿A quién?</legend>
          ${[['todos', 'Todo el equipo'], ['sede', 'Una sede'], ['unidad', 'Una unidad'], ['departamento', 'Un departamento']].map(([k, t], i) => `
            <label class="opcion"><input type="radio" name="audiencia" value="${k}" ${i === 0 ? 'checked' : ''}><span><strong>${t}</strong></span></label>`).join('')}
        </fieldset>
        <div data-aud="sede" hidden><label class="campo"><span class="campo__etiqueta">Sede</span><select class="campo__input" name="sede_id">${catalogos.sedes.map((s) => `<option value="${s.id}">${esc(s.nombre)}</option>`).join('')}</select></label></div>
        <div data-aud="unidad" hidden><label class="campo"><span class="campo__etiqueta">Unidad</span><select class="campo__input" name="unidad">${unidades.map((u) => `<option>${esc(u)}</option>`).join('') || '<option value="">Nadie tiene unidad</option>'}</select></label></div>
        <div data-aud="departamento" hidden><label class="campo"><span class="campo__etiqueta">Departamento</span><select class="campo__input" name="departamento">${deptos.map((u) => `<option>${esc(u)}</option>`).join('') || '<option value="">Nadie tiene departamento</option>'}</select></label></div>
        <div class="form__fila">
          <label class="campo"><span class="campo__etiqueta">Cierra el <span class="opcional">(opcional)</span></span><input class="campo__input" type="date" name="cierra_el"></label>
          <label class="check"><input type="checkbox" name="enviar_push" checked><span>Mandar notificación al teléfono</span></label>
        </div>
        <h3 class="subtitulo">Preguntas</h3>
        <div data-preguntas></div>
        ${fija ? '' : `<button type="button" class="btn btn--terciario" data-agregar>${icono('plus', { tam: 18 })}Agregar pregunta</button>`}
        <p class="form__error" role="alert"></p>
        <div class="form__acciones"><button type="button" class="btn btn--terciario" data-cerrar>Cancelar</button>
          <button type="submit" class="btn btn--primario">${icono('send', { tam: 18 })}Enviar encuesta</button></div>
      </form>`, { titulo: fija ? 'NOM-035 · Guía de referencia I' : 'Nueva encuesta', ancho: 'xl' });
    const form = el.querySelector('form');
    const caja = el.querySelector('[data-preguntas]');

    const leer = () => {
      if (fija) return;
      preguntas = [...caja.querySelectorAll('[data-p]')].map((d, i) => {
        const p = preguntas[i];
        const tipo = d.querySelector('[data-c=tipo]').value;
        return { ...p, tipo, texto: d.querySelector('[data-c=texto]').value,
          opciones: ['opcion', 'varias'].includes(tipo) ? d.querySelector('[data-c=opciones]').value.split('\n') : undefined,
          obligatoria: d.querySelector('[data-c=obligatoria]').checked };
      });
    };
    const pintarPreguntas = () => {
      if (fija) {
        let seccion = '';
        caja.innerHTML = `<ol class="lista-preguntas">${preguntas.map((p) => {
          const cab = p.seccion !== seccion ? `<li class="lista-preguntas__seccion">${esc(p.seccion)}</li>` : '';
          seccion = p.seccion;
          return `${cab}<li>${esc(p.texto)}</li>`;
        }).join('')}</ol>`;
        return;
      }
      caja.innerHTML = preguntas.map((p, i) => `
        <div class="paso-editor" data-p="${i}">
          <div class="paso-editor__cab"><strong>Pregunta ${i + 1}</strong>
            ${preguntas.length > 1 ? `<button type="button" class="btn-icono" data-quitar="${i}" aria-label="Quitar pregunta ${i + 1}">${icono('trash', { tam: 18 })}</button>` : ''}</div>
          ${p.seccion ? `<p class="texto-sec">${esc(p.seccion)}</p>` : ''}
          <div class="form__fila">
            <label class="campo"><span class="campo__etiqueta">Pregunta</span><input class="campo__input" data-c="texto" maxlength="300" value="${esc(p.texto)}" placeholder="¿…?"></label>
            <label class="campo"><span class="campo__etiqueta">Tipo de respuesta</span><select class="campo__input" data-c="tipo">
              ${Object.entries(TIPOS_P).map(([k, t]) => `<option value="${k}" ${p.tipo === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
          </div>
          ${['opcion', 'varias'].includes(p.tipo) ? `<label class="campo"><span class="campo__etiqueta">Opciones (una por renglón)</span>
            <textarea class="campo__input" data-c="opciones" rows="3">${esc((p.opciones || []).join('\n'))}</textarea></label>` : ''}
          <label class="check"><input type="checkbox" data-c="obligatoria" ${p.obligatoria !== false ? 'checked' : ''}><span>Obligatoria</span></label>
        </div>`).join('');
    };
    pintarPreguntas();
    const verAud = () => el.querySelectorAll('[data-aud]').forEach((d) => { d.hidden = d.dataset.aud !== form.audiencia.value; });
    form.addEventListener('change', (e) => {
      if (e.target.name === 'audiencia') verAud();
      if (e.target.dataset.c === 'tipo') { leer(); pintarPreguntas(); }
    });
    el.addEventListener('click', (e) => {
      if (e.target.closest('[data-agregar]')) {
        leer();
        preguntas.push({ id: `q${Date.now() % 100000}`, tipo: 'escala', texto: '', obligatoria: true });
        pintarPreguntas();
        caja.querySelector('[data-p]:last-child [data-c=texto]').focus();
      }
      const q = e.target.closest('[data-quitar]');
      if (q) { leer(); preguntas.splice(Number(q.dataset.quitar), 1); pintarPreguntas(); }
    });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      leer();
      const boton = form.querySelector('[type=submit]');
      boton.disabled = true;
      try {
        const r = await api('admin/encuestas.php', { metodo: 'POST', cuerpo: {
          titulo: form.titulo.value.trim(), descripcion: form.descripcion.value.trim(), plantilla: base.plantilla,
          anonima: fija ? false : form.anonima.checked, preguntas: preguntas.map((p) => ({ ...p, opciones: p.opciones && p.opciones.map((o) => o.trim()).filter(Boolean) })),
          audiencia: form.audiencia.value, sede_id: Number(form.sede_id.value), unidad: form.unidad.value, departamento: form.departamento.value,
          cierra_el: form.cierra_el.value || null, enviar_push: form.enviar_push.checked } });
        cerrar();
        aviso(`Encuesta enviada a ${fmtNum(r.encuesta.destinatarios)} ${r.encuesta.destinatarios === 1 ? 'persona' : 'personas'}.`);
        cargar();
      } catch (ex) { mostrarErrorForm(form, ex); boton.disabled = false; }
    });
  }

  // ---------------------------------------------------------------- resultados
  async function resultados(id) {
    const { el } = dialogo(cargando(), { titulo: 'Resultados', ancho: 'xl' });
    const cuerpo = el.querySelector('.dialogo__cuerpo');
    try {
      const r = await api(`admin/encuestas.php?id=${id}`);
      const e = r.encuesta;
      el.querySelector('h2').textContent = e.titulo;
      const barra = (n, total, etiqueta) => {
        const pct = total ? Math.round((n / total) * 100) : 0;
        return `<div class="resultado-barra"><span class="resultado-barra__txt">${esc(etiqueta)}</span>
          <span class="medidor" role="meter" aria-label="${esc(etiqueta)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><span style="width:${pct}%"></span></span>
          <span class="resultado-barra__n">${fmtNum(n)} · ${pct}%</span></div>`;
      };
      cuerpo.innerHTML = `
        <div class="mosaico-mini mosaico-mini--kpi">
          <div><strong>${fmtNum(e.respondidas)} <small>de ${fmtNum(e.destinatarios)}</small></strong><span>Contestaron</span></div>
          <div><strong>${e.anonima ? 'Anónima' : 'Con nombre'}</strong><span>${e.anonima ? 'Nadie sabe quién contestó qué' : 'Solo la ve RH'}</span></div>
          <div><strong>${e.estado === 'activa' ? 'Abierta' : 'Cerrada'}</strong><span>${e.cierra_el ? `Cierra el ${esc(fechaCorta(e.cierra_el))}` : 'Sin fecha de cierre'}</span></div>
        </div>
        ${r.nom035 ? `<section class="tarjeta tarjeta--sol nom035">
          <h3>${icono('shield-alert', { tam: 20 })} Requieren valoración clínica: ${fmtNum(r.nom035.requieren_valoracion.length)}</h3>
          ${r.nom035.requieren_valoracion.length ? `<ul class="lista-personas">${r.nom035.requieren_valoracion.map((p) => `<li><strong>${esc(p.nombre)}</strong> · No. ${esc(p.numero)}${p.departamento ? ` · ${esc(p.departamento)}` : ''}</li>`).join('')}</ul>
            <p class="texto-sec">La NOM-035 pide canalizarlos con un médico o psicólogo (del IMSS o particular) para su valoración. Trátalo con confidencialidad.</p>`
            : '<p class="texto-sec">Nadie, por ahora. Criterio de la norma: un «sí» en la sección I y además algún «sí» en la II, tres o más en la III o dos o más en la IV.</p>'}
        </section>` : ''}
        ${r.oculto_por_anonimato ? `<p class="nota nota--info">${icono('eye-off', { tam: 18 })}<span>Para cuidar el anonimato, los resultados se muestran cuando contesten al menos ${r.minimo_anonimato} personas.</span></p>` : ''}
        <div class="resultados">${r.resultados.map((p, i) => {
          let cont2 = '';
          if (p.tipo === 'texto') cont2 = p.textos.length ? `<ul class="respuestas-texto">${p.textos.map((t) => `<li>«${esc(t)}»</li>`).join('')}</ul>` : '<p class="texto-sec">Sin respuestas escritas.</p>';
          else if (p.tipo === 'escala') cont2 = `<p class="resultado-promedio"><strong>${p.promedio != null ? fmtNum(p.promedio, 1) : '—'}</strong> de 5 en promedio</p>`
            + ['5', '4', '3', '2', '1'].map((k) => barra(p.conteo[k], p.respuestas, k)).join('');
          else cont2 = Object.entries(p.conteo).map(([k, n]) => barra(n, p.respuestas, k === 'si' ? 'Sí' : k === 'no' ? 'No' : k)).join('');
          return `<article class="resultado">${p.seccion && (i === 0 || r.resultados[i - 1].seccion !== p.seccion) ? `<p class="texto-sec">${esc(p.seccion)}</p>` : ''}
            <h4>${i + 1}. ${esc(p.texto)}</h4><p class="texto-sec">${fmtNum(p.respuestas)} ${p.respuestas === 1 ? 'respuesta' : 'respuestas'}</p>${cont2}</article>`;
        }).join('')}</div>
        ${r.pendientes && r.pendientes.length ? `<details class="pendientes-enc"><summary>Faltan ${fmtNum(r.pendientes.length)} por contestar</summary>
          <ul class="lista-personas">${r.pendientes.map((p) => `<li>${esc(p.nombre)} · No. ${esc(p.numero)}</li>`).join('')}</ul></details>` : ''}
        <div class="form__acciones">
          <button type="button" class="btn btn--terciario" data-cerrar>Cerrar</button>
          <button type="button" class="btn btn--primario" data-excel ${r.oculto_por_anonimato ? 'disabled' : ''}>${icono('file-spreadsheet', { tam: 18 })}Exportar a Excel</button>
        </div>`;
      cuerpo.querySelector('[data-excel]').addEventListener('click', () => exportar(r));
    } catch (ex) { cuerpo.innerHTML = errorEstado(ex.message); }
  }

  async function exportar(r) {
    await cargarScript('vendor/xlsx.full.min.js');
    const XLSX = self.XLSX;
    const e = r.encuesta;
    const ps = e.preguntas_detalle;
    const resumen = r.resultados.flatMap((p, i) => (p.tipo === 'texto'
      ? p.textos.map((t) => ({ Pregunta: `${i + 1}. ${p.texto}`, Respuesta: t, Cantidad: 1, Porcentaje: '' }))
      : Object.entries(p.conteo).map(([k, n]) => ({ Pregunta: `${i + 1}. ${p.texto}`, Respuesta: k === 'si' ? 'Sí' : k === 'no' ? 'No' : k, Cantidad: n,
        Porcentaje: p.respuestas ? Math.round((n / p.respuestas) * 1000) / 10 : 0 }))));
    const individuales = (r.individuales || []).map((x) => {
      const fila = e.anonima ? {} : { 'Número': x.numero, Nombre: x.nombre, Departamento: x.departamento || '', Unidad: x.unidad || '', Fecha: x.fecha };
      ps.forEach((p, i) => { const v = x.respuestas[p.id]; fila[`${i + 1}. ${p.texto}`.slice(0, 250)] = v == null ? '' : Array.isArray(v) ? v.join(', ') : v === 'si' ? 'Sí' : v === 'no' ? 'No' : v; });
      return fila;
    });
    const libro = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(libro, XLSX.utils.json_to_sheet(resumen), 'Resumen');
    if (individuales.length) XLSX.utils.book_append_sheet(libro, XLSX.utils.json_to_sheet(individuales), 'Respuestas');
    if (r.nom035) XLSX.utils.book_append_sheet(libro, XLSX.utils.json_to_sheet(r.nom035.requieren_valoracion.map((p) => ({ 'Número': p.numero, Nombre: p.nombre, Departamento: p.departamento || '', 'Contestó el': p.fecha }))), 'Valoración clínica');
    XLSX.writeFile(libro, `celioh-encuesta-${e.id}.xlsx`);
  }

  cont.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    try {
      if ('nueva' in b.dataset) await nueva();
      if (b.dataset.resultados) await resultados(Number(b.dataset.resultados));
      if (b.dataset.recordar) {
        const r = await api('admin/encuestas.php', { metodo: 'POST', cuerpo: { accion: 'recordar', id: Number(b.dataset.recordar) } });
        aviso(r.pendientes ? `Recordatorio enviado a ${r.pendientes} ${r.pendientes === 1 ? 'persona' : 'personas'} (llegó a ${r.entregados} ${r.entregados === 1 ? 'teléfono' : 'teléfonos'}).` : 'Ya contestaron todos.');
      }
      if (b.dataset.cerrarEnc) {
        const c = await confirmar({ titulo: 'Cerrar encuesta', texto: 'Ya no se podrá contestar. Los resultados se conservan y puedes reabrirla.', boton: 'Cerrar encuesta' });
        if (!c.ok) return;
        await api('admin/encuestas.php', { metodo: 'POST', cuerpo: { accion: 'cerrar', id: Number(b.dataset.cerrarEnc) } });
        cargar();
      }
      if (b.dataset.reabrir) { await api('admin/encuestas.php', { metodo: 'POST', cuerpo: { accion: 'reabrir', id: Number(b.dataset.reabrir) } }); cargar(); }
      if ('reintentar' in b.dataset) cargar();
    } catch (ex) { aviso(ex.message, 'error'); }
  });
  cargar();
}
