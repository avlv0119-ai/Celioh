// Hub › Solicitudes: vacaciones, permisos, incapacidades, justificantes y checadas
// olvidadas que piden los colaboradores desde su app. RH aprueba o rechaza y la
// persona recibe la respuesta como aviso. También: saldos de vacaciones (LFT 2023).

import { api, esc, icono, iniciales, fmtNum, fmtFechaHora, fmtRelativo, dialogo, aviso, mostrarErrorForm, cargando, vacio, errorEstado, abrirEnlace, cargarScript } from './comun.js';
import { catalogos } from './hub.js';

export const TIPOS_SOL = {
  vacaciones: { txt: 'Vacaciones', icono: 'tree-palm', clase: 'kpi__ico--sol' },
  permiso: { txt: 'Permiso', icono: 'calendar-clock', clase: 'kpi__ico--cel' },
  incapacidad: { txt: 'Incapacidad', icono: 'stethoscope', clase: 'kpi__ico--err' },
  justificante: { txt: 'Justificante', icono: 'file-check', clase: 'kpi__ico--lav' },
  checada: { txt: 'Checada olvidada', icono: 'clock', clase: 'kpi__ico--lav' },
};
const SUBTIPOS = { retardo: 'Retardo', falta: 'Falta', salida_temprano: 'Salida temprano', entrada: 'Entrada', salida_comer: 'Salida a comer',
  regreso_comer: 'Regreso de comer', salida: 'Salida', dias: 'Días completos', horas: 'Por horas' };
const ESTADOS = {
  pendiente: { txt: 'Pendiente', clase: 'pend', icono: 'hourglass' },
  aprobada: { txt: 'Aprobada', clase: 'ok', icono: 'circle-check' },
  rechazada: { txt: 'Rechazada', clase: 'err', icono: 'x' },
  cancelada: { txt: 'Cancelada', clase: 'off', icono: 'ban' },
};
const mesCorto = (ymd) => new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${ymd}T12:00:00Z`)).replace('.', '');
const fechaLarga = (ymd) => new Intl.DateTimeFormat('es-MX', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${ymd}T12:00:00Z`)).replace(/\./g, '');
export const rangoTxt = (s) => (s.fecha_inicio === s.fecha_fin ? fechaLarga(s.fecha_inicio) : `${mesCorto(s.fecha_inicio)} – ${fechaLarga(s.fecha_fin)}`) + (s.hora ? `, ${s.hora}` : '');
export const diasTxt = (n) => `${fmtNum(n, n % 1 ? 1 : 0)} ${n === 1 ? 'día' : 'días'}`;
const hoyYmd = () => new Intl.DateTimeFormat('sv-SE').format(new Date());

export function detalleSolicitud(s) {
  const partes = [];
  if (s.subtipo && SUBTIPOS[s.subtipo] && s.tipo !== 'permiso') partes.push(SUBTIPOS[s.subtipo]);
  if (s.tipo === 'permiso' && s.subtipo === 'horas') partes.push(`Sale a las ${s.hora}`);
  if (s.dias) partes.push(s.tipo === 'incapacidad' ? `${diasTxt(s.dias)} naturales` : `${diasTxt(s.dias)} laborables`);
  if (s.con_goce !== null && s.tipo === 'permiso') partes.push(s.con_goce ? 'Con goce de sueldo' : 'Sin goce de sueldo');
  return partes.join(' · ');
}

export async function montar(cont, params) {
  const f = { vista: params.vista || 'pendiente', tipo: params.tipo || '', q: params.q || '' };
  cont.innerHTML = `
    <div class="pagina-cab">
      <div><h1>Solicitudes</h1><p>Lo que tu equipo pide desde la app: vacaciones, permisos, incapacidades, justificantes y checadas olvidadas. Al responder, a la persona le llega un aviso.</p></div>
      <div class="filtros-linea">
        <div class="segmento" role="group" aria-label="Vista">
          <button type="button" data-vista="pendiente" aria-pressed="${f.vista === 'pendiente'}">Por revisar <span class="chip__num" data-n-pend></span></button>
          <button type="button" data-vista="historial" aria-pressed="${f.vista === 'historial'}">Historial</button>
          <button type="button" data-vista="vacaciones" aria-pressed="${f.vista === 'vacaciones'}">Saldos de vacaciones</button>
        </div>
        <button type="button" class="btn btn--primario" data-registrar>${icono('calendar-plus', { tam: 20 })}<span>Registrar ausencia</span></button>
      </div>
    </div>
    <div data-filtros></div>
    <section data-lista>${cargando()}</section>`;
  const lista = cont.querySelector('[data-lista]');
  const filtros = cont.querySelector('[data-filtros]');
  let datos = null;

  function url() {
    history.replaceState(null, '', `#/solicitudes?${new URLSearchParams(Object.entries(f).filter(([, v]) => v))}`);
  }

  async function cargar() {
    url();
    cont.querySelectorAll('[data-vista]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.vista === f.vista)));
    if (f.vista === 'vacaciones') return cargarSaldos();
    filtros.innerHTML = f.vista === 'historial' ? `
      <div class="filtros tarjeta filtros--simple">
        <label class="campo"><span class="campo__etiqueta">Tipo</span><select class="campo__input" name="tipo">
          <option value="">Todos</option>${Object.entries(TIPOS_SOL).map(([k, t]) => `<option value="${k}" ${f.tipo === k ? 'selected' : ''}>${t.txt}</option>`).join('')}</select></label>
        <label class="campo campo--buscar"><span class="campo__etiqueta">Buscar</span>
          <span class="campo__con-ico">${icono('search', { tam: 18 })}<input class="campo__input" type="search" name="q" value="${esc(f.q)}" placeholder="Nombre o número"></span></label>
      </div>` : '';
    lista.innerHTML = cargando();
    try {
      const q = new URLSearchParams({ estado: f.vista === 'pendiente' ? 'pendiente' : 'todas', ...(f.tipo ? { tipo: f.tipo } : {}), ...(f.q ? { q: f.q } : {}) });
      datos = await api(`admin/solicitudes.php?${q}`);
      cont.querySelector('[data-n-pend]').textContent = datos.conteos.pendiente || '';
      f.vista === 'pendiente' ? pintarPendientes() : pintarHistorial();
    } catch (e) { lista.innerHTML = errorEstado(e.message); }
  }

  // ---------------------------------------------------------------- por revisar
  function pintarPendientes() {
    const ls = datos.solicitudes;
    if (!ls.length) {
      lista.innerHTML = `<div class="estado-vacio">${icono('circle-check', { tam: 32 })}<p><strong>Todo al día.</strong><br>No hay solicitudes por revisar.</p></div>`;
      return;
    }
    lista.innerHTML = `<div class="avisos-lista">${ls.map((s) => {
      const t = TIPOS_SOL[s.tipo];
      return `
      <article class="tarjeta aviso-card sol-card" data-id="${s.id}">
        <span class="kpi__ico ${t.clase}">${icono(t.icono, { tam: 22 })}</span>
        <div class="aviso-card__cuerpo">
          <div class="aviso-card__cab">
            <h2>${esc(t.txt)}: ${esc(rangoTxt(s))}</h2>
            <span class="texto-sec">${esc(fmtRelativo(s.creado_ms))}</span>
          </div>
          <div class="persona"><span class="avatar avatar--chico">${esc(iniciales(s.empleado.nombre))}</span>
            <span><strong>${esc(s.empleado.nombre)}</strong><span class="sub">No. ${esc(s.empleado.numero)}${s.empleado.departamento ? ` · ${esc(s.empleado.departamento)}` : ''}</span></span></div>
          ${detalleSolicitud(s) ? `<p class="texto-sec">${esc(detalleSolicitud(s))}</p>` : ''}
          ${s.motivo ? `<p class="aviso-card__msg">«${esc(s.motivo)}»</p>` : ''}
          <div class="aviso-card__acciones">
            ${s.tiene_archivo ? `<button type="button" class="btn btn--terciario btn--chico" data-doc="${s.id}">${icono(s.archivo_es_pdf ? 'file-text' : 'eye', { tam: 18 })}Ver documento</button>` : ''}
            ${s.tipo === 'vacaciones' ? `<button type="button" class="btn btn--terciario btn--chico" data-saldo="${s.empleado.id}">${icono('tree-palm', { tam: 18 })}Ver su saldo</button>` : ''}
            <span class="sol-card__espacio"></span>
            <button type="button" class="btn btn--terciario" data-rechazar="${s.id}">${icono('x', { tam: 18 })}Rechazar</button>
            <button type="button" class="btn btn--primario" data-aprobar="${s.id}">${icono('check', { tam: 18 })}Aprobar</button>
          </div>
        </div>
      </article>`;
    }).join('')}</div>`;
  }

  // ---------------------------------------------------------------- historial
  function pintarHistorial() {
    const ls = datos.solicitudes;
    if (!ls.length) { lista.innerHTML = vacio('No hay solicitudes con estos filtros.', 'inbox'); return; }
    lista.innerHTML = `<section class="tarjeta tarjeta--tabla"><div class="tabla-scroll"><table class="tabla">
      <caption class="sr-only">Historial de solicitudes</caption>
      <thead><tr><th scope="col">Colaborador</th><th scope="col">Solicitud</th><th scope="col">Fechas</th><th scope="col">Estado</th><th scope="col"><span class="sr-only">Acciones</span></th></tr></thead>
      <tbody>${ls.map((s) => {
        const t = TIPOS_SOL[s.tipo];
        const e = ESTADOS[s.estado];
        return `<tr>
          <td><div class="persona"><span class="avatar avatar--chico">${esc(iniciales(s.empleado.nombre))}</span>
            <span><strong>${esc(s.empleado.nombre)}</strong><span class="sub">No. ${esc(s.empleado.numero)}</span></span></div></td>
          <td><span class="tipo">${icono(t.icono, { tam: 18 })}${esc(t.txt)}</span><span class="sub">${esc(detalleSolicitud(s))}</span></td>
          <td>${esc(rangoTxt(s))}<span class="sub">Pedida ${esc(fmtFechaHora(s.creado_ms))}</span></td>
          <td><span class="badge badge--${e.clase}">${icono(e.icono)}${e.txt}</span>
            ${s.resuelto_ms && s.estado !== 'cancelada' ? `<span class="sub">${esc(s.resuelto_por || '')} · ${esc(fmtFechaHora(s.resuelto_ms))}</span>` : ''}
            ${s.respuesta ? `<span class="sub">«${esc(s.respuesta)}»</span>` : ''}</td>
          <td class="acciones-fila">
            ${s.tiene_archivo ? `<button type="button" class="btn-icono" data-doc="${s.id}" aria-label="Ver documento" title="Ver documento">${icono('file-text', { tam: 18 })}</button>` : ''}
            ${s.estado === 'pendiente' ? `<button type="button" class="btn btn--chico btn--primario" data-aprobar="${s.id}">Aprobar</button>` : ''}
          </td></tr>`;
      }).join('')}</tbody></table></div>
      <p class="tabla-pie">${fmtNum(ls.length)} ${ls.length === 1 ? 'solicitud' : 'solicitudes'}${ls.length >= 500 ? ' (las 500 más recientes)' : ''}</p></section>`;
  }

  // ---------------------------------------------------------------- resolver
  async function resolver(id, estado) {
    const s = datos.solicitudes.find((x) => x.id === id);
    const t = TIPOS_SOL[s.tipo];
    const aprobar = estado === 'aprobada';
    const { el, cerrar } = dialogo(`
      <form class="form" novalidate>
        <p class="texto"><strong>${esc(s.empleado.nombre)}</strong> pide <strong>${esc(t.txt.toLowerCase())}</strong>: ${esc(rangoTxt(s))}${detalleSolicitud(s) ? ` (${esc(detalleSolicitud(s))})` : ''}.</p>
        ${aprobar && s.tipo === 'checada' ? `<p class="nota nota--info">${icono('info', { tam: 18 })}<span>Al aprobarla se agrega la checada de <strong>${esc(SUBTIPOS[s.subtipo] || '')}</strong> a las ${esc(s.hora)} en su historial (marcada como «agregada por RH»).</span></p>` : ''}
        ${aprobar && s.tipo === 'permiso' ? `
          <fieldset class="opciones"><legend class="campo__etiqueta">El permiso es…</legend>
            <label class="opcion"><input type="radio" name="con_goce" value="1" checked><span><strong>Con goce de sueldo</strong></span></label>
            <label class="opcion"><input type="radio" name="con_goce" value="0"><span><strong>Sin goce de sueldo</strong></span></label>
          </fieldset>` : ''}
        <label class="campo"><span class="campo__etiqueta">${aprobar ? 'Mensaje para el colaborador <span class="opcional">(opcional)</span>' : 'Motivo del rechazo'}</span>
          <textarea class="campo__input" name="respuesta" rows="3" maxlength="500" ${aprobar ? '' : 'required'} placeholder="${aprobar ? '¡Que te vaya bien!' : 'Ese día tenemos inventario…'}"></textarea></label>
        <p class="form__error" role="alert"></p>
        <div class="form__acciones">
          <button type="button" class="btn btn--terciario" data-cerrar>Cancelar</button>
          <button type="submit" class="btn ${aprobar ? 'btn--primario' : 'btn--peligro'}">${aprobar ? 'Aprobar' : 'Rechazar'}</button>
        </div>
      </form>`, { titulo: aprobar ? `Aprobar ${t.txt.toLowerCase()}` : `Rechazar ${t.txt.toLowerCase()}`, ancho: 'sm' });
    const form = el.querySelector('form');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const boton = form.querySelector('[type=submit]');
      boton.disabled = true;
      const cuerpo = { accion: 'resolver', id, estado, respuesta: form.respuesta.value.trim(),
        ...(form.con_goce ? { con_goce: form.con_goce.value === '1' } : {}) };
      try {
        await api('admin/solicitudes.php', { metodo: 'POST', cuerpo });
        cerrar();
        aviso(aprobar ? 'Aprobada. Le avisamos al colaborador.' : 'Rechazada. Le avisamos al colaborador.');
        actualizarInsigniaSolicitudes();
        cargar();
      } catch (ex) {
        if (ex.datos && ex.datos.codigo === 'saldo_insuficiente') {
          form.querySelector('.form__error').innerHTML = `${esc(ex.message)} <button type="button" class="btn btn--chico btn--terciario" data-forzar>Aprobar de todos modos</button>`;
          form.querySelector('[data-forzar]').addEventListener('click', async () => {
            try {
              await api('admin/solicitudes.php', { metodo: 'POST', cuerpo: { ...cuerpo, forzar: true } });
              cerrar(); aviso('Aprobada. Le avisamos al colaborador.'); actualizarInsigniaSolicitudes(); cargar();
            } catch (ex2) { mostrarErrorForm(form, ex2); }
          });
        } else {
          mostrarErrorForm(form, ex);
        }
        boton.disabled = false;
      }
    });
  }

  // ---------------------------------------------------------------- registrar
  function registrar() {
    const emps = catalogos.empleados.filter((e) => e.activo);
    const { el, cerrar } = dialogo(`
      <form class="form" novalidate>
        <p class="texto-sec">Para lo que te entregan en papel (una incapacidad del IMSS) o lo que ya pasó. Queda aprobado y cuenta en la prenómina y en el saldo de vacaciones.</p>
        <label class="campo"><span class="campo__etiqueta">Colaborador</span>
          <select class="campo__input" name="empleado_id" required><option value="">Elige…</option>
            ${emps.map((e) => `<option value="${e.id}">${esc(e.nombre)} (No. ${esc(e.numero)})</option>`).join('')}</select></label>
        <label class="campo"><span class="campo__etiqueta">Tipo</span>
          <select class="campo__input" name="tipo">${Object.entries(TIPOS_SOL).map(([k, t]) => `<option value="${k}">${t.txt}</option>`).join('')}</select></label>
        <div class="form__fila">
          <label class="campo"><span class="campo__etiqueta">Desde</span><input class="campo__input" type="date" name="fecha_inicio" value="${hoyYmd()}" required></label>
          <label class="campo" data-solo="rango"><span class="campo__etiqueta">Hasta</span><input class="campo__input" type="date" name="fecha_fin" value="${hoyYmd()}"></label>
        </div>
        <label class="campo" data-solo="justificante" hidden><span class="campo__etiqueta">Justifica</span>
          <select class="campo__input" name="subtipo_j"><option value="falta">Falta</option><option value="retardo">Retardo</option><option value="salida_temprano">Salida temprano</option></select></label>
        <div class="form__fila" data-solo="checada" hidden>
          <label class="campo"><span class="campo__etiqueta">Checada</span><select class="campo__input" name="subtipo_c">
            <option value="entrada">Entrada</option><option value="salida_comer">Salida a comer</option><option value="regreso_comer">Regreso de comer</option><option value="salida">Salida</option></select></label>
          <label class="campo"><span class="campo__etiqueta">Hora</span><input class="campo__input" type="time" name="hora" value="09:00"></label>
        </div>
        <label class="check" data-solo="permiso" hidden><input type="checkbox" name="con_goce" checked><span>Con goce de sueldo</span></label>
        <label class="campo"><span class="campo__etiqueta">Motivo <span class="opcional">(opcional)</span></span>
          <input class="campo__input" name="motivo" maxlength="500" placeholder="Incapacidad folio…"></label>
        <p class="form__error" role="alert"></p>
        <div class="form__acciones"><button type="button" class="btn btn--terciario" data-cerrar>Cancelar</button>
          <button type="submit" class="btn btn--primario">Registrar</button></div>
      </form>`, { titulo: 'Registrar ausencia o checada', ancho: 'md' });
    const form = el.querySelector('form');
    const ver = () => {
      const t = form.tipo.value;
      form.querySelectorAll('[data-solo]').forEach((x) => {
        x.hidden = x.dataset.solo === 'rango' ? ['checada', 'justificante'].includes(t) : x.dataset.solo !== t;
      });
    };
    form.tipo.addEventListener('change', ver);
    ver();
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const t = form.tipo.value;
      const cuerpo = { accion: 'registrar', empleado_id: Number(form.empleado_id.value), tipo: t, fecha_inicio: form.fecha_inicio.value,
        fecha_fin: ['checada', 'justificante'].includes(t) ? form.fecha_inicio.value : form.fecha_fin.value,
        motivo: form.motivo.value.trim() || 'Registrada por RH',
        subtipo: t === 'justificante' ? form.subtipo_j.value : t === 'checada' ? form.subtipo_c.value : undefined,
        hora: t === 'checada' ? form.hora.value : undefined, con_goce: t === 'permiso' ? form.con_goce.checked : undefined };
      if (!cuerpo.empleado_id) { form.querySelector('.form__error').textContent = 'Elige al colaborador.'; return; }
      try {
        await api('admin/solicitudes.php', { metodo: 'POST', cuerpo });
        cerrar();
        aviso('Registrada.');
        cargar();
      } catch (ex) { mostrarErrorForm(form, ex); }
    });
  }

  // ---------------------------------------------------------------- saldos de vacaciones
  let saldos = null;
  async function cargarSaldos() {
    filtros.innerHTML = '';
    lista.innerHTML = cargando();
    try {
      saldos = await api('admin/vacaciones.php');
      const pend = (await api('admin/solicitudes.php?estado=pendiente')).conteos.pendiente;
      cont.querySelector('[data-n-pend]').textContent = pend || '';
      pintarSaldos();
    } catch (e) { lista.innerHTML = errorEstado(e.message); }
  }

  function pintarSaldos() {
    const q = (f.q || '').toLowerCase();
    const ls = saldos.saldos.filter((s) => !q || s.empleado.nombre.toLowerCase().includes(q) || s.empleado.numero.toLowerCase() === q);
    const sinIngreso = saldos.saldos.filter((s) => s.sin_fecha_ingreso).length;
    lista.innerHTML = `
      <div class="nota nota--info sol-nota">${icono('info', { tam: 20 })}<div>
        <p>Celioh suma los días de ley en cada aniversario (12 el primer año, 14 el segundo… <a class="enlace" href="#" data-tabla-ley>ver tabla</a>) a partir del
          <strong>${esc(fechaLarga(saldos.desde))}</strong>. Lo que cada persona traía antes, captúralo una vez con <strong>Capturar saldos</strong>.</p>
        ${sinIngreso ? `<p><strong>${sinIngreso} ${sinIngreso === 1 ? 'colaborador no tiene' : 'colaboradores no tienen'} fecha de ingreso</strong>: sin ella no se pueden sumar sus aniversarios (agrégala en su ficha).</p>` : ''}
      </div></div>
      <div class="filtros-linea sol-acciones">
        <label class="campo campo--buscar"><span class="sr-only">Buscar</span><span class="campo__con-ico">${icono('search', { tam: 18 })}<input class="campo__input" type="search" name="q_saldo" value="${esc(f.q)}" placeholder="Buscar colaborador"></span></label>
        <button type="button" class="btn btn--terciario" data-desde>${icono('calendar', { tam: 18 })}Cambiar fecha de inicio</button>
        <button type="button" class="btn btn--secundario" data-capturar>${icono('file-spreadsheet', { tam: 18 })}Capturar saldos</button>
      </div>
      <section class="tarjeta tarjeta--tabla"><div class="tabla-scroll"><table class="tabla">
        <caption class="sr-only">Saldos de vacaciones</caption>
        <thead><tr><th scope="col">Colaborador</th><th scope="col">Antigüedad</th><th scope="col" class="num">Saldo</th><th scope="col" class="num">En revisión</th>
          <th scope="col">Próximo aniversario</th><th scope="col"><span class="sr-only">Acciones</span></th></tr></thead>
        <tbody>${ls.map((s) => `<tr>
          <td><div class="persona"><span class="avatar avatar--chico">${esc(iniciales(s.empleado.nombre))}</span>
            <span><strong>${esc(s.empleado.nombre)}</strong><span class="sub">No. ${esc(s.empleado.numero)}${s.empleado.departamento ? ` · ${esc(s.empleado.departamento)}` : ''}</span></span></div></td>
          <td>${s.sin_fecha_ingreso ? '<span class="badge badge--late">Sin fecha de ingreso</span>' : `${s.antiguedad_anios} ${s.antiguedad_anios === 1 ? 'año' : 'años'}<span class="sub">Desde ${esc(mesCorto(s.empleado.fecha_ingreso))} ${s.empleado.fecha_ingreso.slice(0, 4)}</span>`}</td>
          <td class="num"><strong class="${s.saldo < 0 ? 'texto-err' : ''}">${esc(diasTxt(s.saldo))}</strong>${s.tomados ? `<span class="sub">${esc(diasTxt(s.tomados))} tomados</span>` : ''}</td>
          <td class="num">${s.en_revision ? esc(diasTxt(s.en_revision)) : '—'}</td>
          <td>${s.proximo_aniversario ? `${esc(fechaLarga(s.proximo_aniversario.fecha))}<span class="sub">+${s.proximo_aniversario.dias} días (año ${s.proximo_aniversario.anio})</span>` : '—'}</td>
          <td class="acciones-fila"><button type="button" class="btn btn--chico btn--terciario" data-saldo="${s.empleado.id}">${icono('pencil', { tam: 16 })}Detalle</button></td>
        </tr>`).join('')}</tbody></table></div>
        <p class="tabla-pie">${fmtNum(ls.length)} colaboradores activos</p></section>`;
    const buscar = lista.querySelector('[name=q_saldo]');
    buscar.addEventListener('input', () => { f.q = buscar.value.trim(); clearTimeout(pintarSaldos.t); pintarSaldos.t = setTimeout(() => { pintarSaldos(); const b = lista.querySelector('[name=q_saldo]'); b.focus(); b.setSelectionRange(b.value.length, b.value.length); }, 250); });
  }

  async function detalleSaldo(empId) {
    const { el, cerrar } = dialogo(cargando(), { titulo: 'Vacaciones', ancho: 'lg' });
    const cuerpo = el.querySelector('.dialogo__cuerpo');
    const pintar = async () => {
      const r = await api(`admin/vacaciones.php?empleado_id=${empId}`);
      const s = r.saldo;
      const emp = catalogos.empleados.find((e) => e.id === empId);
      el.querySelector('h2').textContent = `Vacaciones · ${emp ? emp.nombre : ''}`;
      cuerpo.innerHTML = `
        <div class="mosaico-mini mosaico-mini--kpi">
          <div><strong>${esc(diasTxt(s.saldo))}</strong><span>Saldo</span></div>
          <div><strong>${esc(diasTxt(s.en_revision))}</strong><span>En revisión</span></div>
          <div><strong>${s.antiguedad_anios} ${s.antiguedad_anios === 1 ? 'año' : 'años'}</strong><span>Antigüedad</span></div>
          <div><strong>${s.proximo_aniversario ? `+${s.proximo_aniversario.dias}` : '—'}</strong><span>${s.proximo_aniversario ? `El ${esc(fechaLarga(s.proximo_aniversario.fecha))}` : 'Próximo aniversario'}</span></div>
        </div>
        <h3 class="subtitulo">Movimientos</h3>
        ${s.movimientos.length || r.solicitudes.length ? `<table class="tabla tabla--compacta"><thead><tr><th>Fecha</th><th>Concepto</th><th class="num">Días</th></tr></thead><tbody>
          ${[...s.movimientos.map((m) => ({ f: m.fecha, c: m.concepto, d: m.dias })),
             ...r.solicitudes.filter((x) => x.estado === 'aprobada' && x.fecha_inicio >= s.desde).map((x) => ({ f: x.fecha_inicio, c: `Vacaciones: ${rangoTxt(x)}`, d: -x.dias }))]
            .sort((a, b) => (a.f < b.f ? 1 : -1)).map((m) => `<tr><td>${esc(fechaLarga(m.f))}</td><td>${esc(m.c)}</td><td class="num ${m.d < 0 ? 'texto-err' : ''}">${m.d > 0 ? '+' : ''}${fmtNum(m.d, m.d % 1 ? 1 : 0)}</td></tr>`).join('')}
        </tbody></table>` : vacio('Sin movimientos todavía.', 'tree-palm')}
        <form class="form form--linea sol-ajuste" novalidate>
          <h3 class="subtitulo">Ajustar saldo</h3>
          <div class="form__fila">
            <label class="campo"><span class="campo__etiqueta">Días (+ suma, − resta)</span><input class="campo__input" type="number" name="dias" step="0.5" min="-365" max="365" required placeholder="2"></label>
            <label class="campo"><span class="campo__etiqueta">Motivo</span><input class="campo__input" name="motivo" maxlength="255" required placeholder="Días pendientes del año anterior"></label>
          </div>
          <p class="form__error" role="alert"></p>
          <div class="form__acciones"><button type="button" class="btn btn--terciario" data-cerrar>Cerrar</button><button type="submit" class="btn btn--primario">Guardar ajuste</button></div>
        </form>`;
      cuerpo.querySelector('form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const form = e.target;
        try {
          await api('admin/vacaciones.php', { metodo: 'POST', cuerpo: { accion: 'ajustar', empleado_id: empId, dias: Number(form.dias.value), motivo: form.motivo.value.trim() } });
          aviso('Saldo ajustado.');
          await pintar();
          if (f.vista === 'vacaciones') cargarSaldos();
        } catch (ex) { mostrarErrorForm(form, ex); }
      });
    };
    try { await pintar(); } catch (e) { cuerpo.innerHTML = errorEstado(e.message); }
    return cerrar;
  }

  function tablaLey() {
    const filas = [[1, 12], [2, 14], [3, 16], [4, 18], [5, 20], ['6 a 10', 22], ['11 a 15', 24], ['16 a 20', 26], ['21 a 25', 28], ['26 a 30', 30], ['31 a 35', 32]];
    dialogo(`<p class="texto-sec">Ley Federal del Trabajo, artículo 76 (reforma de 2023). Los días se ganan al cumplir cada año de servicio.</p>
      <table class="tabla tabla--compacta"><thead><tr><th>Años de servicio</th><th class="num">Días de vacaciones</th></tr></thead>
      <tbody>${filas.map(([a, d]) => `<tr><td>${a}</td><td class="num">${d}</td></tr>`).join('')}</tbody></table>`, { titulo: 'Días de vacaciones por ley', ancho: 'sm' });
  }

  async function cambiarDesde() {
    const { el, cerrar } = dialogo(`
      <form class="form" novalidate>
        <p class="texto">Desde esta fecha Celioh suma los días de cada aniversario. Normalmente es el día que empezaron a usar Celioh para vacaciones.</p>
        <label class="campo"><span class="campo__etiqueta">Fecha</span><input class="campo__input" type="date" name="fecha" value="${esc(saldos.desde)}" max="${hoyYmd()}" required></label>
        <p class="nota nota--info">${icono('info', { tam: 18 })}<span>Si la cambias a una fecha anterior, se sumarán los aniversarios desde ahí: revisa que no se dupliquen con los saldos que ya capturaste.</span></p>
        <p class="form__error" role="alert"></p>
        <div class="form__acciones"><button type="button" class="btn btn--terciario" data-cerrar>Cancelar</button><button type="submit" class="btn btn--primario">Guardar</button></div>
      </form>`, { titulo: 'Fecha de inicio de vacaciones', ancho: 'sm' });
    el.querySelector('form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await api('admin/vacaciones.php', { metodo: 'POST', cuerpo: { accion: 'desde', fecha: e.target.fecha.value } });
        cerrar(); aviso('Fecha guardada.'); cargarSaldos();
      } catch (ex) { mostrarErrorForm(e.target, ex); }
    });
  }

  async function capturarSaldos() {
    const { el, cerrar } = dialogo(`
      <div class="importar">
        <section data-p="1">
          <p class="texto">1. Descarga la plantilla con tu personal y su saldo actual en Celioh.<br>2. En la columna <strong>Saldo</strong> escribe los días que le quedan a cada quien (puedes usar medios días: 3.5).<br>3. Súbela aquí.</p>
          <div class="form__acciones form__acciones--izq">
            <button type="button" class="btn btn--terciario" data-plantilla>${icono('download', { tam: 18 })}Descargar plantilla</button>
          </div>
          <label class="soltar"><input type="file" name="archivo" accept=".xlsx,.xls,.csv">${icono('upload', { tam: 32 })}<strong>Elige el archivo</strong><span class="texto-sec">Excel o CSV con las columnas Número y Saldo</span></label>
          <p class="form__error" role="alert"></p>
        </section>
        <section data-p="2" hidden></section>
      </div>`, { titulo: 'Capturar saldos de vacaciones', ancho: 'lg' });
    const err = el.querySelector('.form__error');
    el.querySelector('[data-plantilla]').addEventListener('click', async () => {
      await cargarScript('vendor/xlsx.full.min.js');
      const XLSX = self.XLSX;
      const filas = saldos.saldos.map((s) => ({ 'Número': s.empleado.numero, Nombre: s.empleado.nombre, 'Fecha de ingreso': s.empleado.fecha_ingreso || '', Saldo: s.saldo }));
      const libro = XLSX.utils.book_new();
      const hoja = XLSX.utils.json_to_sheet(filas);
      hoja['!cols'] = [{ wch: 10 }, { wch: 34 }, { wch: 16 }, { wch: 8 }];
      XLSX.utils.book_append_sheet(libro, hoja, 'Saldos');
      XLSX.writeFile(libro, 'celioh-saldos-vacaciones.xlsx');
    });
    el.querySelector('[name=archivo]').addEventListener('change', async (e) => {
      err.textContent = '';
      const archivo = e.target.files[0];
      if (!archivo) return;
      try {
        await cargarScript('vendor/xlsx.full.min.js');
        const XLSX = self.XLSX;
        const libro = XLSX.read(await archivo.arrayBuffer());
        const filas = XLSX.utils.sheet_to_json(libro.Sheets[libro.SheetNames[0]], { defval: '' });
        const norm = (k) => String(k).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
        const col = (fila, ...nombres) => { const k = Object.keys(fila).find((x) => nombres.includes(norm(x))); return k ? fila[k] : ''; };
        const datosFilas = filas.map((x) => ({ numero: String(col(x, 'numero', 'no', 'num', 'numero de empleado')).trim(), saldo: String(col(x, 'saldo', 'dias', 'saldo de vacaciones')).trim() }))
          .filter((x) => x.numero && x.saldo !== '');
        if (!datosFilas.length) { err.textContent = 'No encontré las columnas «Número» y «Saldo» con datos.'; return; }
        const sim = await api('admin/vacaciones.php', { metodo: 'POST', cuerpo: { accion: 'fijar', simular: true, filas: datosFilas } });
        const cambios = sim.filas.filter((x) => !x.error && x.cambio !== 0);
        const p2 = el.querySelector('[data-p="2"]');
        el.querySelector('[data-p="1"]').hidden = true;
        p2.hidden = false;
        p2.innerHTML = `
          <div class="mosaico-mini"><div><strong>${fmtNum(cambios.length)}</strong><span>Saldos cambian</span></div>
            <div><strong>${fmtNum(sim.filas.length - cambios.length - sim.errores)}</strong><span>Sin cambio</span></div>
            <div><strong>${fmtNum(sim.errores)}</strong><span>Con error</span></div></div>
          ${sim.errores ? `<ul class="errores">${sim.filas.filter((x) => x.error).map((x) => `<li>Fila ${x.fila} (${esc(x.numero)}): ${esc(x.error)}</li>`).join('')}</ul>` : ''}
          ${cambios.length ? `<div class="tabla-scroll"><table class="tabla tabla--compacta"><thead><tr><th>Colaborador</th><th class="num">Antes</th><th class="num">Después</th></tr></thead>
            <tbody>${cambios.map((x) => `<tr><td>${esc(x.nombre)} <span class="sub">No. ${esc(x.numero)}</span></td><td class="num">${fmtNum(x.antes, 1)}</td><td class="num"><strong>${fmtNum(x.despues, 1)}</strong></td></tr>`).join('')}</tbody></table></div>` : ''}
          <p class="form__error" role="alert"></p>
          <div class="form__acciones"><button type="button" class="btn btn--terciario" data-cerrar>Cancelar</button>
            <button type="button" class="btn btn--primario" data-confirmar ${cambios.length ? '' : 'disabled'}>Guardar ${fmtNum(cambios.length)} ${cambios.length === 1 ? 'saldo' : 'saldos'}</button></div>`;
        p2.querySelector('[data-confirmar]').addEventListener('click', async () => {
          try {
            await api('admin/vacaciones.php', { metodo: 'POST', cuerpo: { accion: 'fijar', filas: datosFilas } });
            cerrar(); aviso('Saldos guardados.'); cargarSaldos();
          } catch (ex) { p2.querySelector('.form__error').textContent = ex.message; }
        });
      } catch (ex) { err.textContent = ex.message; }
    });
  }

  // ---------------------------------------------------------------- eventos
  const alClic = (e) => {
    const b = e.target.closest('button, a');
    if (!b || !cont.contains(b)) return;
    if (b.dataset.vista) { f.vista = b.dataset.vista; f.q = ''; f.tipo = ''; cargar(); return; }
    if ('registrar' in b.dataset) return registrar();
    if (b.dataset.aprobar) return resolver(Number(b.dataset.aprobar), 'aprobada');
    if (b.dataset.rechazar) return resolver(Number(b.dataset.rechazar), 'rechazada');
    if (b.dataset.doc) return abrirEnlace(`admin/solicitudes.php?id=${b.dataset.doc}&archivo=1`).catch((ex) => aviso(ex.message, 'error'));
    if (b.dataset.saldo) return detalleSaldo(Number(b.dataset.saldo));
    if ('capturar' in b.dataset) return capturarSaldos();
    if ('desde' in b.dataset) return cambiarDesde();
    if ('tablaLey' in b.dataset) { e.preventDefault(); return tablaLey(); }
    if ('reintentar' in b.dataset) return cargar();
  };
  cont.addEventListener('click', alClic);
  cont.addEventListener('change', (e) => {
    if (e.target.name === 'tipo' && e.target.closest('[data-filtros]')) { f.tipo = e.target.value; cargar(); }
  });
  cont.addEventListener('input', (e) => {
    if (e.target.name === 'q' && e.target.closest('[data-filtros]')) { f.q = e.target.value.trim(); clearTimeout(alClic.t); alClic.t = setTimeout(cargar, 350); }
  });
  cargar();
}

/** Insignia del menú con las solicitudes por revisar. */
export async function actualizarInsigniaSolicitudes() {
  try {
    const r = await api('admin/solicitudes.php?estado=pendiente&tipo=__ninguno');
    const b = document.querySelector('[data-insignia="solicitudes"]');
    if (b) { b.textContent = r.conteos.pendiente || ''; b.hidden = !r.conteos.pendiente; }
  } catch { /* sin conexión */ }
}
