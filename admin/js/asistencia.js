// Hub › Asistencia: tabla de checadas con filtros, detalle, correcciones y Excel.

import {
  api, esc, icono, fmtFecha, fmtHora, fmtFechaHora, fmtNum, fechaLocal, sumarDias, estadosChecada, badge, TIPOS,
  dialogo, confirmar, aviso, mostrarErrorForm, cargando, vacio, errorEstado, paginacion, cargarScript, ZONA,
} from './comun.js';
import { catalogos, ir, recargarCatalogos } from './hub.js';
import { mapaChecada } from './mapa.js';
import { calcularJornadas } from '../../js/jornada.js';

const ESTADOS = [
  ['', 'Todas'],
  ['normal', 'Normales'],
  ['fuera_radio', 'Fuera de radio'],
  ['sospechosa', 'Sospechosas'],
  ['fuera_de_corte', 'Fuera de corte'],
  ['corregida', 'Corregidas'],
  ['anulada', 'Anuladas'],
  ['agregada', 'Agregadas'],
];
const VERIF = { biometria_web: 'Face ID / huella (firma)', biometria_nativa: 'Biometría Android', pin: 'PIN', ninguna: 'Sesión' };

export async function montar(cont, params) {
  const hoy = fechaLocal(Date.now(), ZONA());
  const f = {
    desde: params.desde && params.desde !== '2000-01-01' ? params.desde : params.desde === '2000-01-01' ? sumarDias(hoy, -30) : sumarDias(hoy, -6),
    hasta: params.hasta || hoy,
    empleado_id: params.empleado_id || '',
    sede_id: params.sede_id || '',
    estado: params.estado || '',
    orden: params.orden || 'reciente',
    pagina: Number(params.pagina || 1),
  };

  cont.innerHTML = `
    <div class="pagina-cab">
      <div><h1>Asistencia</h1><p>Checadas originales con su estado y correcciones auditadas.</p></div>
      <div class="filtros-linea">
        <button type="button" class="btn btn--terciario" data-agregar>${icono('circle-plus', { tam: 20 })}<span>Agregar checada</span></button>
        <button type="button" class="btn btn--primario" data-exportar>${icono('file-spreadsheet', { tam: 20 })}<span>Exportar a Excel</span></button>
      </div>
    </div>
    <form class="filtros tarjeta" data-filtros>
      <label class="campo"><span class="campo__etiqueta">Desde</span><input class="campo__input" type="date" name="desde" value="${f.desde}" max="${hoy}"></label>
      <label class="campo"><span class="campo__etiqueta">Hasta</span><input class="campo__input" type="date" name="hasta" value="${f.hasta}" max="${hoy}"></label>
      <label class="campo"><span class="campo__etiqueta">Colaborador</span>
        <select class="campo__input" name="empleado_id"><option value="">Todos</option>
          ${catalogos.empleados.map((e) => `<option value="${e.id}" ${String(e.id) === f.empleado_id ? 'selected' : ''}>${esc(e.nombre)}${e.activo ? '' : ' (baja)'}</option>`).join('')}
        </select></label>
      <label class="campo"><span class="campo__etiqueta">Sede</span>
        <select class="campo__input" name="sede_id"><option value="">Todas</option>
          ${catalogos.sedes.map((s) => `<option value="${s.id}" ${String(s.id) === f.sede_id ? 'selected' : ''}>${esc(s.nombre)}</option>`).join('')}
        </select></label>
      <label class="campo"><span class="campo__etiqueta">Orden</span>
        <select class="campo__input" name="orden">
          <option value="reciente" ${f.orden === 'reciente' ? 'selected' : ''}>Más recientes</option>
          <option value="antigua" ${f.orden === 'antigua' ? 'selected' : ''}>Más antiguas</option>
          <option value="empleado" ${f.orden === 'empleado' ? 'selected' : ''}>Por colaborador</option>
        </select></label>
    </form>
    <div class="chips" role="group" aria-label="Estado" data-chips></div>
    <section class="tarjeta tarjeta--tabla" data-tabla>${cargando()}</section>`;

  const tabla = cont.querySelector('[data-tabla]');
  const chips = cont.querySelector('[data-chips]');
  let datos = null;

  function sincronizarUrl() {
    const { pagina, ...resto } = f;
    history.replaceState(null, '', `#/asistencia?${new URLSearchParams({ ...resto, ...(pagina > 1 ? { pagina } : {}) })}`);
  }

  function consulta(extra = {}) {
    return new URLSearchParams(Object.fromEntries(Object.entries({ ...f, por_pagina: 25, ...extra }).filter(([, v]) => v !== '' && v != null))).toString();
  }

  async function cargar() {
    sincronizarUrl();
    tabla.setAttribute('aria-busy', 'true');
    try {
      datos = await api(`admin/checadas.php?${consulta()}`);
      pintarChips();
      pintarTabla();
    } catch (e) {
      tabla.innerHTML = errorEstado(e.message);
    }
    tabla.removeAttribute('aria-busy');
  }

  function pintarChips() {
    const c = datos.conteos;
    chips.innerHTML = ESTADOS.map(([id, txt]) => `
      <button type="button" class="chip" data-estado="${id}" aria-pressed="${f.estado === id}">
        ${esc(txt)} <span class="chip__num">${fmtNum(id ? c[id] || 0 : c.total || 0)}</span></button>`).join('');
  }

  function pintarTabla() {
    if (!datos.checadas.length) {
      tabla.innerHTML = vacio('No hay checadas con estos filtros.', 'calendar');
      return;
    }
    tabla.innerHTML = `
      <div class="tabla-scroll">
        <table class="tabla">
          <caption class="sr-only">Checadas del ${esc(datos.desde)} al ${esc(datos.hasta)}</caption>
          <thead><tr>
            <th scope="col">Fecha y hora</th><th scope="col">Colaborador</th><th scope="col">Tipo</th>
            <th scope="col">Sede</th><th scope="col" class="num">Distancia</th><th scope="col">Verificación</th><th scope="col">Estado</th><th scope="col"><span class="sr-only">Acciones</span></th>
          </tr></thead>
          <tbody>
            ${datos.checadas.map((c) => `
              <tr data-id="${c.id}" class="${c.banderas.anulada ? 'fila--anulada' : ''}">
                <td><strong class="num">${esc(fmtHora(c.ocurrida_ms, c.zona_horaria))}</strong><span class="sub">${esc(fmtFecha(c.ocurrida_ms, c.zona_horaria))}</span>
                  ${c.ocurrida_ms !== c.ocurrida_original_ms ? `<span class="sub">Original: ${esc(fmtHora(c.ocurrida_original_ms, c.zona_horaria))}</span>` : ''}</td>
                <td><strong>${esc(c.empleado.nombre)}</strong><span class="sub">No. ${esc(c.empleado.numero)}</span></td>
                <td><span class="tipo">${icono(TIPOS[c.tipo].icono, { tam: 18 })}${esc(TIPOS[c.tipo].etiqueta)}</span></td>
                <td>${c.sede ? esc(c.sede.nombre) : '<span class="sub">Sin sede</span>'}<span class="sub">${c.modalidad === 'sitio' ? 'En sitio' : 'Home office'}</span></td>
                <td class="num">${c.distancia_m == null ? '—' : `${fmtNum(c.distancia_m)} m`}${c.ubicacion && c.ubicacion.precision_m != null ? `<span class="sub">±${fmtNum(c.ubicacion.precision_m)} m</span>` : ''}</td>
                <td>${esc(VERIF[c.verificacion] || c.verificacion)}${c.biometria_valida === false ? '<span class="sub sub--err">Firma inválida</span>' : ''}</td>
                <td><div class="badges">${estadosChecada(c).map(badge).join('')}</div></td>
                <td><button type="button" class="btn-icono" data-detalle="${c.id}" aria-label="Ver detalle de la checada de ${esc(c.empleado.nombre)}">${icono('chevron-right', { tam: 20 })}</button></td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>
      ${paginacion(datos.total, datos.pagina, datos.por_pagina)}`;
  }

  // ---------------------------------------------------------------- detalle
  async function abrirDetalle(id) {
    const { el, cerrar } = dialogo(cargando(), { titulo: 'Detalle de la checada', ancho: 'lg' });
    try {
      const r = await api(`admin/checadas.php?id=${id}`);
      const c = r.checada;
      const tz = c.zona_horaria;
      el.querySelector('.dialogo__cuerpo').innerHTML = `
        <div class="detalle-grid">
          <div>
            <p class="detalle__quien"><strong>${esc(c.empleado.nombre)}</strong> · No. ${esc(c.empleado.numero)}${c.empleado.departamento ? ` · ${esc(c.empleado.departamento)}` : ''}</p>
            <p class="detalle__hora">${icono(TIPOS[c.tipo].icono, { tam: 24 })}<span>${esc(TIPOS[c.tipo].etiqueta)} · <span class="num">${esc(fmtHora(c.ocurrida_ms, tz))}</span></span></p>
            <p class="texto-sec">${esc(fmtFecha(c.ocurrida_ms, tz))} · ${esc(tz)}</p>
            <div class="badges">${estadosChecada(c).map(badge).join('')}</div>
            ${c.motivo_sospecha ? `<p class="nota nota--err">${icono('alerta', { tam: 18 })}<span>${esc(c.motivo_sospecha)}</span></p>` : ''}
            <dl class="datos">
              <div><dt>Hora del teléfono</dt><dd class="num">${esc(fmtFechaHora(c.ts_dispositivo_ms, tz))}</dd></div>
              ${c.ocurrida_ms !== c.ocurrida_original_ms || c.tipo !== c.tipo_original ? `<div><dt>Registro original</dt><dd>${esc(TIPOS[c.tipo_original].etiqueta)} · ${esc(fmtFechaHora(c.ocurrida_original_ms, tz))}</dd></div>` : ''}
              <div><dt>Recibida en el servidor</dt><dd class="num">${esc(fmtFechaHora(c.recibida_ms, tz))}</dd></div>
              ${c.desfase_sync_ms != null ? `<div><dt>Desfase del reloj al enviar</dt><dd class="num">${fmtNum(Math.round(c.desfase_sync_ms / 6000) / 10 || 0, 1)} min</dd></div>` : ''}
              <div><dt>Corte aplicable</dt><dd>${c.corte_aplicable_ms ? esc(fmtFechaHora(c.corte_aplicable_ms, tz)) : '—'}</dd></div>
              <div><dt>Verificación</dt><dd>${esc(VERIF[c.verificacion] || c.verificacion)}${c.biometria_valida === true ? ' · firma válida' : c.biometria_valida === false ? ' · firma inválida' : ''}</dd></div>
              <div><dt>Ubicación</dt><dd>${c.ubicacion ? `${c.ubicacion.lat.toFixed(5)}, ${c.ubicacion.lng.toFixed(5)} (±${fmtNum(c.ubicacion.precision_m || 0)} m)` : 'Sin ubicación'}</dd></div>
              ${c.ubicacion_simulada != null ? `<div><dt>GPS del teléfono</dt><dd>${c.ubicacion_simulada ? '<strong class="texto-err">Ubicación falsa (app de GPS simulado)</strong>' : 'Ubicación real (Android lo verificó)'}</dd></div>` : ''}
              <div><dt>Distancia a la sede</dt><dd>${c.distancia_m == null ? '—' : `${fmtNum(c.distancia_m)} m`}${c.dentro_radio_app === true && c.banderas.fuera_radio ? ' · el teléfono indicó que estaba dentro' : ''}</dd></div>
              <div><dt>Origen</dt><dd>${esc({ pwa: 'App web / iPhone', android: 'App Android', android_bg: 'Android en segundo plano', admin: 'Agregada en el Hub' }[c.origen] || c.origen)}</dd></div>
              <div><dt>Identificador</dt><dd class="mono">${esc(c.uuid)}</dd></div>
            </dl>
          </div>
          <div>
            ${c.tiene_foto ? `<figure class="selfie-hub" data-selfie><span class="texto-sec">${icono('loader', { tam: 18, clase: 'spin' })} Cargando foto…</span></figure>` : ''}
            <div class="mapa mapa--detalle" data-mapa></div>
            <h3 class="subtitulo">Historial de correcciones</h3>
            ${r.correcciones.length ? `<ol class="historial">${r.correcciones.map((h) => `
              <li><strong>${esc({ ajustar: 'Ajuste', anular: 'Anulación', agregar: 'Alta manual' }[h.accion])}</strong>
                ${h.tipo_nuevo ? ` → ${esc(TIPOS[h.tipo_nuevo].etiqueta)} ${h.ocurrida_ms ? esc(fmtFechaHora(h.ocurrida_ms, tz)) : ''}` : ''}
                <span class="sub">${esc(h.admin)} · ${esc(fmtFechaHora(h.en_ms, tz))}</span>
                <span class="sub">Motivo: ${esc(h.motivo)}</span></li>`).join('')}</ol>`
              : '<p class="texto-sec">Sin correcciones. El registro original está intacto.</p>'}
          </div>
        </div>
        <div class="form__acciones">
          ${c.banderas.anulada ? '' : `<button type="button" class="btn btn--peligro" data-anular>${icono('ban', { tam: 18 })}Anular</button>`}
          <button type="button" class="btn btn--primario" data-ajustar>${icono('pencil', { tam: 18 })}${c.banderas.anulada ? 'Restaurar con ajuste' : 'Ajustar'}</button>
        </div>`;
      if (c.tiene_foto) {
        api(`admin/checadas.php?id=${c.id}&foto=1`).then(({ url }) => {
          const fig = el.querySelector('[data-selfie]');
          if (fig) fig.innerHTML = `<img src="${esc(url)}" alt="Selfie de ${esc(c.empleado.nombre)} al checar" width="240" height="240"><figcaption class="texto-sec">Selfie al checar · solo la ve RH</figcaption>`;
        }).catch(() => { const fig = el.querySelector('[data-selfie]'); if (fig) fig.innerHTML = '<span class="texto-sec">No se pudo cargar la foto.</span>'; });
      }
      const sede = c.sede && catalogos.sedes.find((s) => s.id === c.sede.id);
      mapaChecada(el.querySelector('[data-mapa]'), c.ubicacion, sede);
      el.querySelector('[data-ajustar]').addEventListener('click', () => { cerrar(); formCorreccion({ accion: 'ajustar', checada: c }); });
      el.querySelector('[data-anular]')?.addEventListener('click', async () => {
        const res = await confirmar({ titulo: 'Anular checada', texto: 'La checada quedará sin efecto en reportes y Excel. El registro original se conserva y la acción queda en la auditoría.', boton: 'Anular', peligro: true, pedirMotivo: true, motivoObligatorio: true });
        if (!res.ok) return;
        try {
          await api('admin/correcciones.php', { metodo: 'POST', cuerpo: { accion: 'anular', checada_id: c.id, motivo: res.motivo } });
          aviso('Checada anulada.');
          cerrar();
          cargar();
        } catch (e) { aviso(e.message, 'error'); }
      });
    } catch (e) {
      el.querySelector('.dialogo__cuerpo').innerHTML = errorEstado(e.message);
    }
  }

  function formCorreccion({ accion, checada }) {
    const tz = checada ? checada.zona_horaria : ZONA();
    const ms = checada ? checada.ocurrida_ms : Date.now();
    const local = new Intl.DateTimeFormat('sv-SE', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(ms).replace(' ', 'T');
    const { el, cerrar } = dialogo(`
      <form class="form" novalidate>
        ${accion === 'agregar' ? `
          <label class="campo"><span class="campo__etiqueta">Colaborador</span>
            <select class="campo__input" name="empleado_id" required><option value="">Elige…</option>
              ${catalogos.empleados.filter((e) => e.activo).map((e) => `<option value="${e.id}">${esc(e.nombre)} · ${esc(e.numero_empleado)}</option>`).join('')}
            </select></label>`
          : `<p class="texto">${esc(checada.empleado.nombre)} · registro original: ${esc(TIPOS[checada.tipo_original].etiqueta)}, ${esc(fmtFechaHora(checada.ocurrida_original_ms, tz))}</p>`}
        <div class="form__fila">
          <label class="campo"><span class="campo__etiqueta">Tipo</span>
            <select class="campo__input" name="tipo">${Object.entries(TIPOS).map(([k, t]) => `<option value="${k}" ${checada && checada.tipo === k ? 'selected' : ''}>${t.etiqueta}</option>`).join('')}</select></label>
          <label class="campo"><span class="campo__etiqueta">Fecha y hora (${esc(tz)})</span>
            <input class="campo__input" type="datetime-local" name="fecha_hora" value="${local}" required></label>
        </div>
        <label class="campo"><span class="campo__etiqueta">Motivo</span>
          <textarea class="campo__input" name="motivo" rows="3" maxlength="500" required placeholder="Ej.: Olvidó checar; confirmado con su supervisor."></textarea></label>
        <p class="nota nota--info">${icono('shield-check', { tam: 18 })}<span>El registro original no se modifica. La corrección queda en el historial y en la auditoría con tu nombre.</span></p>
        <p class="form__error" role="alert"></p>
        <div class="form__acciones">
          <button type="button" class="btn btn--terciario" data-cerrar>Cancelar</button>
          <button type="submit" class="btn btn--primario">Guardar corrección</button>
        </div>
      </form>`, { titulo: accion === 'agregar' ? 'Agregar checada olvidada' : 'Ajustar checada', ancho: 'md' });
    const form = el.querySelector('form');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const cuerpo = {
        accion,
        tipo: form.tipo.value,
        fecha_hora: form.fecha_hora.value,
        motivo: form.motivo.value.trim(),
        ...(accion === 'agregar' ? { empleado_id: Number(form.empleado_id.value) } : { checada_id: checada.id }),
      };
      try {
        await api('admin/correcciones.php', { metodo: 'POST', cuerpo });
        aviso(accion === 'agregar' ? 'Checada agregada.' : 'Corrección guardada.');
        cerrar();
        cargar();
      } catch (ex) { mostrarErrorForm(form, ex); }
    });
  }

  // ---------------------------------------------------------------- Excel
  async function exportar(boton) {
    boton.disabled = true;
    const original = boton.innerHTML;
    boton.innerHTML = `${icono('loader', { tam: 20, clase: 'spin' })}<span>Preparando…</span>`;
    try {
      await cargarScript('vendor/xlsx.full.min.js');
      const r = await api(`admin/checadas.php?${consulta({ todo: 1, orden: 'empleado', pagina: '' })}`);
      const XLSX = self.XLSX;
      const filas = r.checadas.map((c) => {
        const tz = c.zona_horaria;
        return {
          'Fecha': fechaLocal(c.ocurrida_ms, tz),
          'Hora': fmtHora(c.ocurrida_ms, tz),
          'No. empleado': c.empleado.numero,
          'Colaborador': c.empleado.nombre,
          'Departamento': c.empleado.departamento || '',
          'Sede': c.sede ? c.sede.nombre : '',
          'Modalidad': c.modalidad === 'sitio' ? 'Sitio' : 'Home office',
          'Tipo': TIPOS[c.tipo].etiqueta,
          'Estado': estadosChecada(c).map((x) => x.texto).join(', '),
          'Motivo de sospecha': c.motivo_sospecha || '',
          'Selfie': c.tiene_foto ? 'Sí' : '',
          'Distancia a sede (m)': c.distancia_m == null ? '' : Math.round(c.distancia_m),
          'Precisión GPS (m)': c.ubicacion && c.ubicacion.precision_m != null ? Math.round(c.ubicacion.precision_m) : '',
          'Latitud': c.ubicacion ? c.ubicacion.lat : '',
          'Longitud': c.ubicacion ? c.ubicacion.lng : '',
          'Verificación': VERIF[c.verificacion] || c.verificacion,
          'Tipo original': TIPOS[c.tipo_original].etiqueta,
          'Hora original': fmtFechaHora(c.ocurrida_original_ms, tz),
          'Corrección': c.correccion ? `${c.correccion.accion} por ${c.correccion.por || ''}` : '',
          'Motivo de corrección': c.correccion ? c.correccion.motivo : '',
          'Recibida': fmtFechaHora(c.recibida_ms, tz),
          'Zona horaria': tz,
          'UUID': c.uuid,
        };
      });
      // Hoja de jornadas: horas por colaborador y día (sin anuladas), misma lógica que la app
      const porEmp = new Map();
      for (const c of r.checadas) {
        if (c.banderas.anulada) continue;
        if (!porEmp.has(c.empleado.id)) porEmp.set(c.empleado.id, { emp: c.empleado, tz: c.zona_horaria, eventos: [] });
        porEmp.get(c.empleado.id).eventos.push({ tipo: c.tipo, ms: c.ocurrida_ms });
      }
      const jornadas = [];
      for (const { emp, tz, eventos } of porEmp.values()) {
        eventos.sort((a, b) => a.ms - b.ms);
        for (const j of calcularJornadas(eventos, Date.now(), tz)) {
          jornadas.push({
            'Fecha': j.fecha, 'No. empleado': emp.numero, 'Colaborador': emp.nombre,
            'Entrada': fmtHora(j.inicio_ms, tz), 'Salida': j.fin_ms ? fmtHora(j.fin_ms, tz) : '',
            'Horas trabajadas': Math.round((j.trabajado_ms / 3600000) * 100) / 100,
            'Comida (min)': Math.round(j.comida_ms / 60000),
            'Estado': j.abierta ? 'En curso' : j.incompleta ? 'Registro incompleto' : 'Completa',
          });
        }
      }
      const libro = XLSX.utils.book_new();
      const h1 = XLSX.utils.json_to_sheet(filas);
      h1['!cols'] = Object.keys(filas[0] || { a: 1 }).map((k) => ({ wch: Math.max(10, k.length + 2) }));
      XLSX.utils.book_append_sheet(libro, h1, 'Checadas');
      const h2 = XLSX.utils.json_to_sheet(jornadas);
      h2['!cols'] = Object.keys(jornadas[0] || { a: 1 }).map((k) => ({ wch: Math.max(12, k.length + 2) }));
      XLSX.utils.book_append_sheet(libro, h2, 'Jornadas');
      XLSX.writeFile(libro, `celioh-checadas-${r.desde}-a-${r.hasta}.xlsx`);
      aviso(`Excel listo: ${fmtNum(filas.length)} checadas.`);
    } catch (e) {
      aviso(e.message, 'error');
    }
    boton.disabled = false;
    boton.innerHTML = original;
  }

  // ---------------------------------------------------------------- eventos
  cont.querySelector('[data-filtros]').addEventListener('change', (e) => {
    const form = e.currentTarget;
    f.desde = form.desde.value || f.desde;
    f.hasta = form.hasta.value || f.hasta;
    f.empleado_id = form.empleado_id.value;
    f.sede_id = form.sede_id.value;
    f.orden = form.orden.value;
    f.pagina = 1;
    cargar();
  });
  cont.addEventListener('click', (e) => {
    const b = e.target.closest('button, tr[data-id]');
    if (!b) return;
    if (b.dataset.estado !== undefined && b.classList.contains('chip')) { f.estado = b.dataset.estado; f.pagina = 1; cargar(); return; }
    if (b.dataset.pagina) { f.pagina = Number(b.dataset.pagina); cargar(); return; }
    if (b.dataset.detalle) { abrirDetalle(b.dataset.detalle); return; }
    if (b.tagName === 'TR') { abrirDetalle(b.dataset.id); return; }
    if ('agregar' in b.dataset) { formCorreccion({ accion: 'agregar' }); return; }
    if ('exportar' in b.dataset) { exportar(b); return; }
    if ('reintentar' in b.dataset) cargar();
  });

  if (!catalogos.cargado) await recargarCatalogos();
  await cargar();
  return null;
}

export { ir };
