// Hub › Colaboradores: alta, edición, baja y acciones de soporte.

import { api, esc, icono, iniciales, fmtRelativo, dialogo, confirmar, aviso, mostrarErrorForm, cargando, vacio, errorEstado, DIAS_CORTOS } from './comun.js';
import { catalogos, recargarCatalogos, ir } from './hub.js';

export async function montar(cont, params) {
  const f = { q: params.q || '', bajas: params.bajas === '1' };
  cont.innerHTML = `
    <div class="pagina-cab">
      <div><h1>Colaboradores</h1><p>Modalidad, sede con geocerca, horario y PIN de cada persona.</p></div>
      <div class="filtros-linea">
        <button type="button" class="btn btn--primario" data-nuevo>${icono('user-plus', { tam: 20 })}<span>Nuevo colaborador</span></button>
      </div>
    </div>
    <div class="filtros tarjeta filtros--simple">
      <label class="campo campo--buscar"><span class="campo__etiqueta">Buscar</span>
        <span class="campo__con-ico">${icono('search', { tam: 18 })}<input class="campo__input" type="search" name="q" value="${esc(f.q)}" placeholder="Nombre, número o departamento"></span></label>
      <label class="check"><input type="checkbox" name="bajas" ${f.bajas ? 'checked' : ''}><span>Mostrar dados de baja</span></label>
    </div>
    <section class="tarjeta tarjeta--tabla" data-tabla>${cargando()}</section>`;

  const tabla = cont.querySelector('[data-tabla]');
  let lista = [];

  async function cargar() {
    history.replaceState(null, '', `#/colaboradores?${new URLSearchParams({ ...(f.q ? { q: f.q } : {}), ...(f.bajas ? { bajas: 1 } : {}) })}`);
    try {
      const r = await api(`admin/empleados.php?${new URLSearchParams({ ...(f.q ? { q: f.q } : {}), ...(f.bajas ? { bajas: 1 } : {}) })}`);
      lista = r.empleados;
      pintar();
    } catch (e) { tabla.innerHTML = errorEstado(e.message); }
  }

  function pintar() {
    if (!lista.length) {
      tabla.innerHTML = vacio(f.q ? 'Nadie coincide con la búsqueda.' : 'Aún no hay colaboradores. Agrega el primero.', 'users');
      return;
    }
    tabla.innerHTML = `
      <div class="tabla-scroll"><table class="tabla">
        <caption class="sr-only">Colaboradores</caption>
        <thead><tr><th scope="col">Colaborador</th><th scope="col">Modalidad</th><th scope="col">Sede</th><th scope="col">Horario</th>
          <th scope="col">Sincronización</th><th scope="col">Seguridad</th><th scope="col"><span class="sr-only">Acciones</span></th></tr></thead>
        <tbody>${lista.map((e) => `
          <tr class="${e.activo ? '' : 'fila--anulada'}">
            <td><div class="persona"><span class="avatar avatar--chico">${esc(iniciales(e.nombre))}</span>
              <span><strong>${esc(e.nombre)}</strong><span class="sub">No. ${esc(e.numero_empleado)}${e.departamento ? ` · ${esc(e.departamento)}` : ''}</span></span></div></td>
            <td>${e.modalidad === 'sitio'
              ? `<span class="badge badge--ok">${icono('edificio')}En sitio</span>`
              : `<span class="badge badge--pend">${icono('laptop')}Home office</span>`}</td>
            <td>${e.sede_nombre ? esc(e.sede_nombre) : '<span class="sub">—</span>'}</td>
            <td>${e.horario_nombre ? esc(e.horario_nombre) : '<span class="sub">Sin horario</span>'}</td>
            <td>${esc(fmtRelativo(e.ultima_sincronizacion_ms))}${e.pendientes_reportadas ? `<span class="sub sub--err">${e.pendientes_reportadas} sin guardar</span>` : ''}</td>
            <td><div class="badges">
              ${e.biometrias ? `<span class="badge badge--neutral">${icono('scan-face')}Biometría</span>` : ''}
              ${e.notificaciones ? `<span class="badge badge--neutral">${icono('bell')}Avisos</span>` : ''}
              ${e.bloqueado ? `<span class="badge badge--err">${icono('lock')}Bloqueado</span>` : ''}
              ${!e.activo ? `<span class="badge badge--off">${icono('ban')}Baja</span>` : ''}
            </div></td>
            <td class="acciones-fila">
              <button type="button" class="btn-icono" data-editar="${e.id}" aria-label="Editar a ${esc(e.nombre)}">${icono('pencil', { tam: 18 })}</button>
              <button type="button" class="btn-icono" data-mas="${e.id}" aria-label="Más acciones para ${esc(e.nombre)}">${icono('ellipsis', { tam: 18 })}</button>
            </td>
          </tr>`).join('')}</tbody></table></div>`;
  }

  function formulario(emp) {
    const esNuevo = !emp;
    const opSede = catalogos.sedes.map((s) => `<option value="${s.id}" ${emp && emp.sede_id === s.id ? 'selected' : ''}>${esc(s.nombre)} · ${s.radio_metros} m</option>`).join('');
    const opHor = catalogos.horarios.map((h) => `<option value="${h.id}" ${emp && emp.horario_id === h.id ? 'selected' : ''}>${esc(h.nombre)} · ${h.hora_entrada}–${h.hora_salida} · ${h.dias.map((d) => DIAS_CORTOS[d]).join('')}</option>`).join('');
    const { el, cerrar } = dialogo(`
      <form class="form" novalidate>
        <div class="form__fila">
          <label class="campo"><span class="campo__etiqueta">Número de empleado</span>
            <input class="campo__input" name="numero" required maxlength="20" value="${esc(emp ? emp.numero_empleado : '')}" autocomplete="off"></label>
          <label class="campo campo--ancho"><span class="campo__etiqueta">Nombre completo</span>
            <input class="campo__input" name="nombre" required maxlength="120" value="${esc(emp ? emp.nombre : '')}" autocomplete="off"></label>
        </div>
        <label class="campo"><span class="campo__etiqueta">Departamento <span class="opcional">(opcional)</span></span>
          <input class="campo__input" name="departamento" maxlength="80" value="${esc(emp ? emp.departamento || '' : '')}"></label>
        <fieldset class="campo">
          <legend class="campo__etiqueta">Modalidad</legend>
          <div class="opciones">
            <label class="opcion"><input type="radio" name="modalidad" value="sitio" ${!emp || emp.modalidad === 'sitio' ? 'checked' : ''}>
              <span>${icono('edificio', { tam: 20 })}<strong>En sitio</strong><small>Solo puede checar dentro del radio de su sede.</small></span></label>
            <label class="opcion"><input type="radio" name="modalidad" value="home_office" ${emp && emp.modalidad === 'home_office' ? 'checked' : ''}>
              <span>${icono('laptop', { tam: 20 })}<strong>Home office</strong><small>Checa desde cualquier lugar; igual se guarda su ubicación.</small></span></label>
          </div>
        </fieldset>
        <div class="form__fila">
          <label class="campo"><span class="campo__etiqueta">Sede <span class="opcional" data-sede-opcional>(opcional en home office)</span></span>
            <select class="campo__input" name="sede_id"><option value="">Sin sede</option>${opSede}</select>
            <button type="button" class="enlace" data-ir-sedes>${icono('circle-plus', { tam: 16 })}Crear una sede en el mapa</button></label>
          <label class="campo"><span class="campo__etiqueta">Horario</span>
            <select class="campo__input" name="horario_id"><option value="">Sin horario</option>${opHor}</select></label>
        </div>
        <label class="campo"><span class="campo__etiqueta">${esNuevo ? 'PIN (4 a 6 dígitos)' : 'Nuevo PIN <span class="opcional">(déjalo vacío para conservarlo)</span>'}</span>
          <input class="campo__input campo__input--pin" name="pin" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="new-password" ${esNuevo ? 'required' : ''}></label>
        ${esNuevo ? '' : `<label class="campo"><span class="campo__etiqueta">Motivo del cambio <span class="opcional">(queda en la auditoría)</span></span>
          <input class="campo__input" name="motivo" maxlength="500"></label>`}
        <p class="form__error" role="alert"></p>
        <div class="form__acciones">
          <button type="button" class="btn btn--terciario" data-cerrar>Cancelar</button>
          <button type="submit" class="btn btn--primario">${esNuevo ? 'Dar de alta' : 'Guardar cambios'}</button>
        </div>
      </form>`, { titulo: esNuevo ? 'Nuevo colaborador' : `Editar a ${emp.nombre}`, ancho: 'md' });
    const form = el.querySelector('form');
    const marcarSede = () => {
      const sitio = form.modalidad.value === 'sitio';
      form.sede_id.required = sitio;
      el.querySelector('[data-sede-opcional]').textContent = sitio ? '(obligatoria: define la geocerca)' : '(opcional en home office)';
    };
    form.addEventListener('change', marcarSede);
    marcarSede();
    el.querySelector('[data-ir-sedes]').addEventListener('click', () => { cerrar(); ir('sedes', { nueva: 1 }); });
    form.numero.focus();
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const cuerpo = {
        numero: form.numero.value.trim(),
        nombre: form.nombre.value.trim(),
        departamento: form.departamento.value.trim(),
        modalidad: form.modalidad.value,
        sede_id: form.sede_id.value ? Number(form.sede_id.value) : null,
        horario_id: form.horario_id.value ? Number(form.horario_id.value) : null,
        ...(form.pin.value ? { pin: form.pin.value } : {}),
        ...(form.motivo && form.motivo.value.trim() ? { motivo: form.motivo.value.trim() } : {}),
      };
      try {
        await api(esNuevo ? 'admin/empleados.php' : `admin/empleados.php?id=${emp.id}`, { metodo: esNuevo ? 'POST' : 'PUT', cuerpo });
        aviso(esNuevo ? `${cuerpo.nombre} ya puede iniciar sesión con su número y PIN.` : 'Cambios guardados.');
        cerrar();
        await recargarCatalogos();
        cargar();
      } catch (ex) { mostrarErrorForm(form, ex); }
    });
  }

  function menuMas(emp) {
    const { el, cerrar } = dialogo(`
      <div class="menu-acciones">
        <button type="button" data-a="desbloquear">${icono('lock', { tam: 20 })}<span><strong>Desbloquear</strong><small>Si se bloqueó por PIN incorrecto.</small></span></button>
        <button type="button" data-a="restablecer_biometria">${icono('scan-face', { tam: 20 })}<span><strong>Restablecer Face ID / huella</strong><small>Por ejemplo, si cambió de teléfono.</small></span></button>
        <button type="button" data-a="cerrar_sesiones">${icono('log-out', { tam: 20 })}<span><strong>Cerrar sus sesiones</strong><small>Tendrá que volver a entrar con su PIN.</small></span></button>
        <button type="button" data-a="historial">${icono('calendar', { tam: 20 })}<span><strong>Ver sus checadas</strong><small>Abre Asistencia filtrada.</small></span></button>
        ${emp.activo
          ? `<button type="button" data-a="baja" class="peligro">${icono('ban', { tam: 20 })}<span><strong>Dar de baja</strong><small>Ya no podrá checar. Su historial se conserva.</small></span></button>`
          : `<button type="button" data-a="reactivar">${icono('undo', { tam: 20 })}<span><strong>Reactivar</strong><small>Podrá volver a checar.</small></span></button>`}
      </div>`, { titulo: emp.nombre, ancho: 'sm' });
    el.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-a]');
      if (!b) return;
      const a = b.dataset.a;
      cerrar();
      try {
        if (a === 'historial') return ir('asistencia', { empleado_id: emp.id, desde: '2000-01-01' });
        if (a === 'baja') {
          const r = await confirmar({ titulo: `Dar de baja a ${emp.nombre}`, texto: 'Se cerrarán sus sesiones y ya no podrá checar. Sus checadas se conservan.', boton: 'Dar de baja', peligro: true, pedirMotivo: true });
          if (!r.ok) return;
          await api(`admin/empleados.php?id=${emp.id}`, { metodo: 'DELETE', cuerpo: { motivo: r.motivo } });
          aviso('Colaborador dado de baja.');
        } else if (a === 'reactivar') {
          await api(`admin/empleados.php?id=${emp.id}`, { metodo: 'PUT', cuerpo: { activo: 1, motivo: 'Reactivación' } });
          aviso('Colaborador reactivado.');
        } else {
          await api(`admin/empleados.php?id=${emp.id}`, { metodo: 'POST', cuerpo: { accion: a } });
          aviso('Listo.');
        }
        await recargarCatalogos();
        cargar();
      } catch (ex) { aviso(ex.message, 'error'); }
    });
  }

  let espera = null;
  cont.querySelector('[name=q]').addEventListener('input', (e) => {
    clearTimeout(espera);
    espera = setTimeout(() => { f.q = e.target.value.trim(); cargar(); }, 300);
  });
  cont.querySelector('[name=bajas]').addEventListener('change', (e) => { f.bajas = e.target.checked; cargar(); });
  cont.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if ('nuevo' in b.dataset) formulario(null);
    if (b.dataset.editar) formulario(lista.find((x) => x.id === Number(b.dataset.editar)));
    if (b.dataset.mas) menuMas(lista.find((x) => x.id === Number(b.dataset.mas)));
    if ('reintentar' in b.dataset) cargar();
  });

  if (!catalogos.cargado) await recargarCatalogos();
  await cargar();
  if (params.nuevo) formulario(null);
  return null;
}
