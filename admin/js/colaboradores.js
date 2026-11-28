// Hub › Colaboradores: ficha completa, alta/edición/baja, importar y exportar Excel.

import {
  api, esc, icono, iniciales, fmtRelativo, fmtNum, dialogo, confirmar, aviso, mostrarErrorForm,
  cargando, vacio, errorEstado, cargarScript, fechaLocal, ZONA, sesion,
} from './comun.js';
import { catalogos, recargarCatalogos, ir } from './hub.js';
import { resumenHorario } from './horarios.js';
import { seccionGafete, montarSeccionGafete, verGafete } from './gafete.js';

// Columnas del Excel en el orden de tu archivo de personal
const COLUMNAS = [
  ['UNIDAD', 'unidad'], ['N° EMPLEADO', 'numero'], ['NOMBRE', 'nombre'], ['PUESTO', 'puesto'], ['SALARIO', 'salario'],
  ['FECHA DE INGRESO', 'fecha_ingreso'], ['NSS', 'nss'], ['RFC', 'rfc'], ['CURP', 'curp'], ['CORREO ELECTRONICO', 'correo'],
  ['CELULAR', 'celular'], ['CALLE', 'calle'], ['NUMERO', 'numero_domicilio'], ['COLONIA', 'colonia'], ['CP', 'cp'],
  ['TIPO DE SANGRE', 'tipo_sangre'], ['CONTACTO DE EMERGENCIA', 'emergencia_nombre'], ['TELEFONO DE EMERGENCIA', 'emergencia_telefono'],
];
const EXTRA_EXPORT = [['DEPARTAMENTO', 'departamento'], ['PERIODO SALARIO', 'salario_periodo']];

// Encabezados que reconocemos al importar (sin acentos, mayúsculas)
const ENCABEZADOS = {
  UNIDAD: 'unidad', SUCURSAL: 'unidad',
  'N EMPLEADO': 'numero', 'NO EMPLEADO': 'numero', 'NUM EMPLEADO': 'numero', 'NUMERO DE EMPLEADO': 'numero', 'NUMERO EMPLEADO': 'numero',
  'N DE EMPLEADO': 'numero', 'NO DE EMPLEADO': 'numero', 'NUM DE EMPLEADO': 'numero', 'NOMINA': 'numero', 'CLAVE': 'numero',
  NOMBRE: 'nombre', 'NOMBRE COMPLETO': 'nombre', PUESTO: 'puesto', DEPARTAMENTO: 'departamento', AREA: 'departamento',
  SALARIO: 'salario', SUELDO: 'salario', 'SALARIO DIARIO': 'salario', 'SALARIO MENSUAL': 'salario', 'SUELDO MENSUAL': 'salario',
  'PERIODO SALARIO': 'salario_periodo',
  'FECHA DE INGRESO': 'fecha_ingreso', 'FECHA INGRESO': 'fecha_ingreso', 'INGRESO': 'fecha_ingreso', 'FECHA DE ALTA': 'fecha_ingreso',
  NSS: 'nss', IMSS: 'nss', 'NUMERO DE SEGURO SOCIAL': 'nss', 'NO IMSS': 'nss', RFC: 'rfc', CURP: 'curp',
  'CORREO ELECTRONICO': 'correo', CORREO: 'correo', EMAIL: 'correo', 'E MAIL': 'correo',
  CELULAR: 'celular', TELEFONO: 'celular', 'TELEFONO CELULAR': 'celular', TEL: 'celular',
  CALLE: 'calle', DOMICILIO: 'calle', NUMERO: 'numero_domicilio', NUM: 'numero_domicilio', NO: 'numero_domicilio',
  'NUMERO EXTERIOR': 'numero_domicilio', 'NO EXT': 'numero_domicilio', 'NUM EXT': 'numero_domicilio',
  COLONIA: 'colonia', CP: 'cp', 'C P': 'cp', 'CODIGO POSTAL': 'cp',
  'TIPO DE SANGRE': 'tipo_sangre', SANGRE: 'tipo_sangre', 'GRUPO SANGUINEO': 'tipo_sangre', 'TIPO SANGUINEO': 'tipo_sangre',
  'CONTACTO DE EMERGENCIA': 'emergencia_nombre', 'EN CASO DE EMERGENCIA': 'emergencia_nombre', EMERGENCIA: 'emergencia_nombre',
  'TELEFONO DE EMERGENCIA': 'emergencia_telefono', 'TEL EMERGENCIA': 'emergencia_telefono', 'TELEFONO EMERGENCIA': 'emergencia_telefono',
};
const normalizar = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase()
  .replace(/[°º#.\-_/]/g, ' ').replace(/\s+/g, ' ').trim();

const PERIODOS = { mensual: 'Mensual', quincenal: 'Quincenal', semanal: 'Semanal', diario: 'Diario' };

export async function montar(cont, params) {
  const f = { q: params.q || '', bajas: params.bajas === '1', horario: params.horario || '', sede: params.sede || '' };
  cont.innerHTML = `
    <div class="pagina-cab">
      <div><h1>Colaboradores</h1><p>Ficha completa, modalidad, sede con geocerca, horario y PIN de cada persona.</p></div>
      <div class="filtros-linea">
        <button type="button" class="btn btn--terciario" data-importar>${icono('file-spreadsheet', { tam: 20 })}<span>Importar Excel</span></button>
        <button type="button" class="btn btn--terciario" data-exportar>${icono('download', { tam: 20 })}<span>Exportar Excel</span></button>
        <button type="button" class="btn btn--primario" data-nuevo>${icono('user-plus', { tam: 20 })}<span>Nuevo colaborador</span></button>
      </div>
    </div>
    <div class="filtros tarjeta filtros--simple">
      <label class="campo campo--buscar"><span class="campo__etiqueta">Buscar</span>
        <span class="campo__con-ico">${icono('search', { tam: 18 })}<input class="campo__input" type="search" name="q" value="${esc(f.q)}" placeholder="Nombre, número, puesto, unidad, RFC, CURP o NSS"></span></label>
      <label class="campo"><span class="campo__etiqueta">Horario</span>
        <select class="campo__input" name="horario"><option value="">Todos</option><option value="sin" ${f.horario === 'sin' ? 'selected' : ''}>Sin horario</option>
          ${catalogos.horarios.map((h) => `<option value="${h.id}" ${String(h.id) === f.horario ? 'selected' : ''}>${esc(h.nombre)}</option>`).join('')}</select></label>
      <label class="campo"><span class="campo__etiqueta">Sede</span>
        <select class="campo__input" name="sede"><option value="">Todas</option><option value="sin" ${f.sede === 'sin' ? 'selected' : ''}>De sitio sin sede</option>
          ${catalogos.sedes.map((s) => `<option value="${s.id}" ${String(s.id) === f.sede ? 'selected' : ''}>${esc(s.nombre)}</option>`).join('')}</select></label>
      <label class="check"><input type="checkbox" name="bajas" ${f.bajas ? 'checked' : ''}><span>Mostrar dados de baja</span></label>
    </div>
    <div data-sin-sede hidden></div>
    <section class="tarjeta tarjeta--tabla" data-tabla>${cargando()}</section>`;

  const tabla = cont.querySelector('[data-tabla]');
  const barra = cont.querySelector('[data-sin-sede]');
  let lista = [];

  // De sitio y sin sede: está guardado, pero la app no lo deja checar
  const sinSede = (e) => e.activo && e.modalidad === 'sitio' && !e.sede_id;
  const filtrados = () => lista.filter((e) => (!f.horario || (f.horario === 'sin' ? !e.horario_id : String(e.horario_id) === f.horario))
    && (!f.sede || (f.sede === 'sin' ? sinSede(e) : String(e.sede_id) === f.sede)));
  const actualizarUrl = () => {
    const q = { ...(f.q ? { q: f.q } : {}), ...(f.bajas ? { bajas: 1 } : {}), ...(f.horario ? { horario: f.horario } : {}), ...(f.sede ? { sede: f.sede } : {}) };
    history.replaceState(null, '', `#/colaboradores?${new URLSearchParams(q)}`);
  };

  async function cargar() {
    const q = { ...(f.q ? { q: f.q } : {}), ...(f.bajas ? { bajas: 1 } : {}) };
    actualizarUrl();
    try {
      lista = (await api(`admin/empleados.php?${new URLSearchParams(q)}`)).empleados;
      pintar();
    } catch (e) { tabla.innerHTML = errorEstado(e.message); }
  }

  function pintarBarra() {
    const n = lista.filter(sinSede).length;
    barra.hidden = !n;
    barra.innerHTML = n ? `
      <p class="nota nota--err nota--accion" role="status">${icono('triangulo', { tam: 18 })}
        <span><strong>${fmtNum(n)} ${n === 1 ? 'colaborador de sitio no tiene' : 'colaboradores de sitio no tienen'} sede</strong>
          y no ${n === 1 ? 'puede' : 'pueden'} checar hasta que se la asignes.</span>
        ${f.sede !== 'sin' ? '<button type="button" class="btn-chip" data-ver-sin-sede>Ver quiénes</button>' : ''}
        <button type="button" class="btn-chip" data-asignar-sede>${icono('map-pin', { tam: 16 })}Asignar sede</button>
      </p>` : '';
  }

  function pintar() {
    pintarBarra();
    const ls = filtrados();
    if (!ls.length) {
      tabla.innerHTML = vacio(f.q || f.horario || f.sede ? 'Nadie coincide con la búsqueda.' : 'Aún no hay colaboradores. Agrega el primero o importa tu Excel.', 'users');
      return;
    }
    tabla.innerHTML = `
      <div class="tabla-scroll"><table class="tabla">
        <caption class="sr-only">Colaboradores</caption>
        <thead><tr><th scope="col">Colaborador</th><th scope="col">Unidad / sede</th><th scope="col">Modalidad</th><th scope="col">Horario</th>
          <th scope="col">Sincronización</th><th scope="col">Seguridad</th><th scope="col"><span class="sr-only">Acciones</span></th></tr></thead>
        <tbody>${ls.map((e) => `
          <tr class="${e.activo ? '' : 'fila--anulada'}">
            <td><div class="persona"><span class="avatar avatar--chico">${esc(iniciales(e.nombre))}</span>
              <span><strong>${esc(e.nombre)}</strong><span class="sub">No. ${esc(e.numero_empleado)}${e.puesto ? ` · ${esc(e.puesto)}` : ''}</span></span></div></td>
            <td>${e.unidad ? esc(e.unidad) : '<span class="sub">—</span>'}${e.sede_nombre && e.sede_nombre !== e.unidad ? `<span class="sub">${icono('map-pin', { tam: 12 })} ${esc(e.sede_nombre)}</span>` : ''}
              ${sinSede(e) ? `<span class="sub"><span class="badge badge--err">${icono('triangulo')}Sin sede: no puede checar</span></span>` : ''}</td>
            <td>${e.modalidad === 'sitio'
              ? `<span class="badge badge--ok">${icono('edificio')}En sitio</span>`
              : `<span class="badge badge--pend">${icono('laptop')}Home office</span>`}</td>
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
              <button type="button" class="btn-icono" data-gafete="${e.id}" aria-label="Gafete de ${esc(e.nombre)}" title="Gafete">${icono('user-check', { tam: 18 })}</button>
              <button type="button" class="btn-icono" data-mas="${e.id}" aria-label="Más acciones para ${esc(e.nombre)}">${icono('ellipsis', { tam: 18 })}</button>
            </td>
          </tr>`).join('')}</tbody></table></div>
      <p class="tabla-pie">${fmtNum(ls.length)} ${ls.length === 1 ? 'colaborador' : 'colaboradores'}</p>`;
  }

  // ---------------------------------------------------------------- formulario
  function formulario(emp) {
    const esNuevo = !emp;
    const val = (k) => {
      const clave = k === 'numero' ? 'numero_empleado' : k;
      return esc(emp && emp[clave] != null ? emp[clave] : '');
    };
    const opSede = catalogos.sedes.map((s) => `<option value="${s.id}" ${emp && emp.sede_id === s.id ? 'selected' : ''}>${esc(s.nombre)} · ${s.radio_metros} m</option>`).join('');
    const opHor = catalogos.horarios.map((h) => `<option value="${h.id}" ${emp && emp.horario_id === h.id ? 'selected' : ''}>${esc(h.nombre)} · ${esc(resumenHorario(h))}</option>`).join('');
    const campo = (nombre, etiqueta, extra = '', ancho = '') => `
      <label class="campo ${ancho}"><span class="campo__etiqueta">${etiqueta}</span><input class="campo__input" name="${nombre}" value="${val(nombre)}" ${extra}></label>`;
    const { el, cerrar } = dialogo(`
      <form class="form ficha" novalidate>
        <fieldset class="ficha__seccion">
          <legend>${icono('user', { tam: 18 })} Datos laborales</legend>
          <div class="ficha__rejilla">
            ${campo('numero', 'N° de empleado', 'required maxlength="20" autocomplete="off"')}
            ${campo('nombre', 'Nombre completo', 'required maxlength="120" autocomplete="off"', 'ficha__doble')}
            ${campo('unidad', 'Unidad', 'maxlength="120"')}
            ${campo('puesto', 'Puesto', 'maxlength="120"')}
            ${campo('departamento', 'Departamento', 'maxlength="80"')}
            ${campo('fecha_ingreso', 'Fecha de ingreso', 'type="date"')}
            ${campo('salario', 'Salario (MXN)', 'type="number" min="0" step="0.01" inputmode="decimal"')}
            <label class="campo"><span class="campo__etiqueta">Periodo del salario</span>
              <select class="campo__input" name="salario_periodo">${Object.entries(PERIODOS).map(([k, t]) => `<option value="${k}" ${(emp && emp.salario_periodo === k) || (!emp?.salario_periodo && k === 'mensual') ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
          </div>
        </fieldset>

        <fieldset class="ficha__seccion">
          <legend>${icono('map-pin', { tam: 18 })} Dónde y cuándo checa</legend>
          <div class="opciones">
            <label class="opcion"><input type="radio" name="modalidad" value="sitio" ${!emp || emp.modalidad === 'sitio' ? 'checked' : ''}>
              <span>${icono('edificio', { tam: 20 })}<strong>En sitio</strong><small>Solo dentro del radio de su sede.</small></span></label>
            <label class="opcion"><input type="radio" name="modalidad" value="home_office" ${emp && emp.modalidad === 'home_office' ? 'checked' : ''}>
              <span>${icono('laptop', { tam: 20 })}<strong>Home office</strong><small>Desde cualquier lugar; igual se guarda su ubicación.</small></span></label>
          </div>
          <div class="ficha__rejilla ficha__rejilla--2">
            <label class="campo"><span class="campo__etiqueta">Sede <span class="opcional" data-sede-opcional></span></span>
              <select class="campo__input" name="sede_id"><option value="">Sin sede</option>${opSede}</select>
              <button type="button" class="enlace" data-ir-sedes>${icono('circle-plus', { tam: 16 })}Crear una sede en el mapa</button></label>
            <label class="campo"><span class="campo__etiqueta">Horario</span>
              <select class="campo__input" name="horario_id"><option value="">Sin horario</option>${opHor}</select>
              <button type="button" class="enlace" data-ir-horarios>${icono('circle-plus', { tam: 16 })}Crear un horario</button></label>
          </div>
        </fieldset>

        <fieldset class="ficha__seccion">
          <legend>${icono('shield-check', { tam: 18 })} Identificación <span class="opcional">· solo la ve RH</span></legend>
          <div class="ficha__rejilla">
            ${campo('nss', 'NSS (11 dígitos)', 'inputmode="numeric" maxlength="14" autocomplete="off"')}
            ${campo('rfc', 'RFC (13)', 'maxlength="15" autocomplete="off"')}
            ${campo('curp', 'CURP (18)', 'maxlength="20" autocomplete="off"', 'ficha__doble')}
          </div>
        </fieldset>

        <fieldset class="ficha__seccion">
          <legend>${icono('send', { tam: 18 })} Contacto y domicilio</legend>
          <div class="ficha__rejilla">
            ${campo('correo', 'Correo electrónico', 'type="email" maxlength="190" autocomplete="off"', 'ficha__doble')}
            ${campo('celular', 'Celular (10 dígitos)', 'type="tel" inputmode="tel" maxlength="16"')}
            ${campo('calle', 'Calle', 'maxlength="150"', 'ficha__doble')}
            ${campo('numero_domicilio', 'Número', 'maxlength="20"')}
            ${campo('colonia', 'Colonia', 'maxlength="120"', 'ficha__doble')}
            ${campo('cp', 'CP', 'inputmode="numeric" maxlength="5"')}
          </div>
        </fieldset>

        ${seccionGafete(emp)}

        <fieldset class="ficha__seccion">
          <legend>${icono('key-round', { tam: 18 })} Acceso a la app</legend>
          <div class="ficha__rejilla ficha__rejilla--2">
            <label class="campo"><span class="campo__etiqueta">${esNuevo ? 'PIN (4 a 6 dígitos)' : 'Nuevo PIN <span class="opcional">(vacío = conservar)</span>'}</span>
              <input class="campo__input campo__input--pin" name="pin" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="new-password" ${esNuevo ? 'required' : ''}></label>
            ${esNuevo ? '' : `<label class="campo"><span class="campo__etiqueta">Motivo del cambio <span class="opcional">(auditoría)</span></span>
              <input class="campo__input" name="motivo" maxlength="500"></label>`}
          </div>
        </fieldset>
        <p class="form__error" role="alert"></p>
        <div class="form__acciones">
          <button type="button" class="btn btn--terciario" data-cerrar>Cancelar</button>
          <button type="submit" class="btn btn--primario">${esNuevo ? 'Dar de alta' : 'Guardar cambios'}</button>
        </div>
      </form>`, { titulo: esNuevo ? 'Nuevo colaborador' : `Ficha de ${emp.nombre}`, ancho: 'lg' });
    const form = el.querySelector('form');
    const marcarSede = () => {
      const sitio = form.modalidad.value === 'sitio';
      el.querySelector('[data-sede-opcional]').textContent = sitio ? '(sin sede no podrá checar)' : '(opcional en home office)';
    };
    form.addEventListener('change', marcarSede);
    marcarSede();
    el.querySelector('[data-ir-sedes]').addEventListener('click', () => { cerrar(); ir('sedes', { nueva: 1 }); });
    el.querySelector('[data-ir-horarios]').addEventListener('click', () => { cerrar(); ir('horarios', { nuevo: 1 }); });
    montarSeccionGafete(el, emp);
    form.numero.focus();
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const ficha = {};
      for (const k of ['unidad', 'puesto', 'departamento', 'fecha_ingreso', 'salario', 'salario_periodo', 'nss', 'rfc', 'curp', 'correo', 'celular', 'calle', 'numero_domicilio', 'colonia', 'cp', 'tipo_sangre', 'emergencia_nombre', 'emergencia_telefono']) {
        ficha[k] = form[k].value.trim();
      }
      if (!ficha.salario) ficha.salario_periodo = '';
      const cuerpo = {
        numero: form.numero.value.trim(),
        nombre: form.nombre.value.trim(),
        modalidad: form.modalidad.value,
        sede_id: form.sede_id.value ? Number(form.sede_id.value) : null,
        horario_id: form.horario_id.value ? Number(form.horario_id.value) : null,
        ...ficha,
        ...(form.pin.value ? { pin: form.pin.value } : {}),
        ...(form.motivo && form.motivo.value.trim() ? { motivo: form.motivo.value.trim() } : {}),
      };
      try {
        const r = await api(esNuevo ? 'admin/empleados.php' : `admin/empleados.php?id=${emp.id}`, { metodo: esNuevo ? 'POST' : 'PUT', cuerpo });
        if (r.advertencia) aviso(`Guardado. ${r.advertencia}`, 'info', 7000);
        else aviso(esNuevo ? `${cuerpo.nombre} ya puede iniciar sesión con su número y PIN.` : 'Ficha guardada.');
        cerrar();
        await recargarCatalogos();
        cargar();
      } catch (ex) { mostrarErrorForm(form, ex); }
    });
  }

  // ---------------------------------------------------------------- asignar sede a varios
  function asignarSede() {
    const pend = lista.filter(sinSede);
    if (!catalogos.sedes.length) {
      const { el, cerrar } = dialogo(`
        <p class="texto">Aún no tienes sedes. Crea la primera en el mapa (nombre, ubicación y radio) y regresa aquí para asignarla.</p>
        <div class="form__acciones">
          <button type="button" class="btn btn--terciario" data-cerrar>Cancelar</button>
          <button type="button" class="btn btn--primario" data-ir-sedes>${icono('circle-plus', { tam: 18 })}Crear sede</button>
        </div>`, { titulo: 'Asignar sede' });
      el.querySelector('[data-ir-sedes]').addEventListener('click', () => { cerrar(); ir('sedes', { nueva: 1 }); });
      return;
    }
    // Agrupados por UNIDAD para asignar una sede distinta a cada grupo
    const grupos = new Map();
    for (const e of pend) {
      const u = (e.unidad || '').trim();
      if (!grupos.has(u)) grupos.set(u, []);
      grupos.get(u).push(e);
    }
    const orden = [...grupos.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], 'es'));
    const { el, cerrar } = dialogo(`
      <form class="form" novalidate>
        <p class="texto">Elige a quiénes y su sede. Podrán checar en cuanto abran la app con internet.</p>
        <fieldset class="campo"><legend class="campo__etiqueta">¿A quiénes?</legend>
          <div class="lista-check">
            ${orden.map(([u, ls], i) => `<label class="check"><input type="checkbox" name="grupo" value="${i}" ${orden.length === 1 ? 'checked' : ''}>
              <span>${u ? `Unidad <strong>${esc(u)}</strong>` : 'Sin unidad'} · ${fmtNum(ls.length)} ${ls.length === 1 ? 'colaborador' : 'colaboradores'}</span></label>`).join('')}
          </div>
        </fieldset>
        <label class="campo"><span class="campo__etiqueta">Sede</span>
          <select class="campo__input" name="sede_id"><option value="">Elige una sede</option>
            ${catalogos.sedes.map((s) => `<option value="${s.id}">${esc(s.nombre)} · ${s.radio_metros} m</option>`).join('')}</select>
          <button type="button" class="enlace" data-ir-sedes>${icono('circle-plus', { tam: 16 })}Crear una sede en el mapa</button></label>
        <p class="form__error" role="alert"></p>
        <div class="form__acciones">
          <button type="button" class="btn btn--terciario" data-cerrar>Cancelar</button>
          <button type="submit" class="btn btn--primario">${icono('map-pin', { tam: 18 })}<span data-texto>Asignar sede</span></button>
        </div>
      </form>`, { titulo: `Asignar sede · ${fmtNum(pend.length)} sin sede` });
    const form = el.querySelector('form');
    const ids = () => [...form.querySelectorAll('[name=grupo]:checked')].flatMap((c) => orden[Number(c.value)][1].map((e) => e.id));
    const boton = form.querySelector('[type=submit]');
    const actualizar = () => {
      const n = ids().length;
      form.querySelector('[data-texto]').textContent = n ? `Asignar sede a ${fmtNum(n)}` : 'Elige a quiénes';
      boton.disabled = !n;
    };
    form.addEventListener('change', actualizar);
    actualizar();
    el.querySelector('[data-ir-sedes]').addEventListener('click', () => { cerrar(); ir('sedes', { nueva: 1 }); });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const err = form.querySelector('.form__error');
      err.textContent = '';
      if (!form.sede_id.value) { err.textContent = 'Elige una sede.'; form.sede_id.focus(); return; }
      boton.disabled = true;
      try {
        const r = await api('admin/empleados.php', { metodo: 'POST', cuerpo: { accion: 'asignar_sede', ids: ids(), sede_id: Number(form.sede_id.value) } });
        const sede = catalogos.sedes.find((x) => x.id === Number(form.sede_id.value));
        aviso(`${fmtNum(r.actualizados)} ${r.actualizados === 1 ? 'colaborador ya tiene' : 'colaboradores ya tienen'} la sede ${sede ? sede.nombre : ''}.`);
        cerrar();
        await cargar();
        if (lista.some(sinSede)) asignarSede(); // quedan otras unidades por asignar
      } catch (ex) {
        mostrarErrorForm(form, ex);
        actualizar();
      }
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
          const r = await confirmar({ titulo: `Dar de baja a ${esc(emp.nombre)}`, texto: 'Se cerrarán sus sesiones y ya no podrá checar. Sus checadas y su ficha se conservan.', boton: 'Dar de baja', peligro: true, pedirMotivo: true });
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

  // ---------------------------------------------------------------- Excel
  async function libreria() {
    await cargarScript('vendor/xlsx.full.min.js');
    return self.XLSX;
  }

  async function exportar(boton) {
    boton.disabled = true;
    try {
      const XLSX = await libreria();
      const todos = (await api(`admin/empleados.php?${f.bajas ? 'bajas=1' : ''}`)).empleados;
      const filas = todos.map((e) => {
        const o = {};
        for (const [col, k] of [...COLUMNAS, ...EXTRA_EXPORT]) {
          o[col] = k === 'numero' ? e.numero_empleado : k === 'salario_periodo' ? (e.salario_periodo ? PERIODOS[e.salario_periodo] : '') : (e[k] ?? '');
        }
        o.MODALIDAD = e.modalidad === 'sitio' ? 'En sitio' : 'Home office';
        o.SEDE = e.sede_nombre || '';
        o.HORARIO = e.horario_nombre || '';
        o.ESTADO = e.activo ? 'Activo' : 'Baja';
        return o;
      });
      const hoja = XLSX.utils.json_to_sheet(filas);
      hoja['!cols'] = Object.keys(filas[0] || {}).map((k) => ({ wch: Math.max(12, k.length + 2) }));
      const libro = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(libro, hoja, 'Colaboradores');
      XLSX.writeFile(libro, `celioh-colaboradores-${fechaLocal(Date.now(), ZONA())}.xlsx`);
      aviso(`Excel listo: ${fmtNum(filas.length)} colaboradores.`);
    } catch (e) { aviso(e.message, 'error'); }
    boton.disabled = false;
  }

  async function plantilla() {
    const XLSX = await libreria();
    const ejemplo = {
      'UNIDAD': 'Sucursal Centro', 'N° EMPLEADO': '1050', 'NOMBRE': 'Nombre Apellido Apellido (EJEMPLO)', 'PUESTO': 'Cajero',
      'SALARIO': 9500, 'FECHA DE INGRESO': '2025-01-15', 'NSS': '12345678901', 'RFC': 'XAXX010101000', 'CURP': 'XEXX010101HNLXXXA4',
      'CORREO ELECTRONICO': 'correo@ejemplo.com', 'CELULAR': '8112345678', 'CALLE': 'Av. Juárez', 'NUMERO': '100', 'COLONIA': 'Centro', 'CP': '64000',
    };
    const hoja = XLSX.utils.json_to_sheet([ejemplo], { header: COLUMNAS.map(([c]) => c) });
    hoja['!cols'] = COLUMNAS.map(([c]) => ({ wch: Math.max(14, c.length + 2) }));
    const libro = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(libro, hoja, 'Colaboradores');
    XLSX.writeFile(libro, 'celioh-plantilla-colaboradores.xlsx');
  }

  /** Lee el archivo y devuelve filas con las claves de la API. */
  async function leerArchivo(archivo) {
    const XLSX = await libreria();
    const libro = XLSX.read(await archivo.arrayBuffer(), { type: 'array' });
    const hoja = libro.Sheets[libro.SheetNames[0]];
    const matriz = XLSX.utils.sheet_to_json(hoja, { header: 1, raw: true, defval: '' });
    // Busca la fila de encabezados (puede haber títulos arriba)
    let fila = -1;
    let mapa = [];
    for (let i = 0; i < Math.min(15, matriz.length); i++) {
      const m = matriz[i].map((c) => ENCABEZADOS[normalizar(c)] || null);
      if (m.includes('numero') && m.includes('nombre')) { fila = i; mapa = m; break; }
    }
    if (fila < 0) throw new Error('No encontramos los encabezados. El archivo debe tener al menos las columnas «N° EMPLEADO» y «NOMBRE».');
    const reconocidas = [...new Set(mapa.filter(Boolean))];
    const ignoradas = matriz[fila].filter((c, i) => String(c).trim() && !mapa[i]).map(String);
    const filas = [];
    for (const r of matriz.slice(fila + 1)) {
      if (!r.some((c) => String(c).trim() !== '')) continue;
      const o = {};
      mapa.forEach((k, i) => { if (k) o[k] = convertir(XLSX, k, r[i]); });
      filas.push(o);
    }
    return { filas, reconocidas, ignoradas };
  }

  function convertir(XLSX, k, v) {
    if (v === '' || v == null) return '';
    if (k === 'fecha_ingreso') {
      if (typeof v === 'number') {
        const d = XLSX.SSF.parse_date_code(v);
        return d ? `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}` : String(v);
      }
      const t = String(v).trim();
      let m = t.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})$/); // dd/mm/aaaa
      if (m) {
        const y = m[3].length === 2 ? `20${m[3]}` : m[3];
        return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
      }
      m = t.match(/^(\d{4})[/\-.](\d{1,2})[/\-.](\d{1,2})/);
      if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
      return t;
    }
    if (k === 'salario_periodo') {
      const p = normalizar(v).toLowerCase();
      return ['diario', 'semanal', 'quincenal', 'mensual'].includes(p) ? p : '';
    }
    if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(v);
    return String(v).trim();
  }

  function importar() {
    let datos = null;
    const { el, cerrar } = dialogo(`
      <div class="importar" data-paso="1">
        <section class="importar__paso" data-p="1">
          <p class="texto">Sube tu Excel de personal (.xlsx, .xls o .csv). Reconocemos estas columnas en cualquier orden:</p>
          <p class="importar__cols">${COLUMNAS.map(([c]) => `<code>${c}</code>`).join(' ')}</p>
          <p class="texto-sec">Si el <strong>N° EMPLEADO</strong> ya existe, se actualiza su ficha; las celdas vacías no borran nada. Si no existe, se crea con un PIN aleatorio.
            <button type="button" class="enlace" data-plantilla>${icono('download', { tam: 16 })}Descargar plantilla</button></p>
          <label class="soltar">
            <input type="file" name="archivo" accept=".xlsx,.xls,.csv" required>
            ${icono('file-spreadsheet', { tam: 32 })}<strong>Elige tu archivo</strong><span class="texto-sec" data-archivo>o arrástralo aquí</span>
          </label>
          <h3 class="subtitulo">Para los colaboradores nuevos</h3>
          <div class="ficha__rejilla ficha__rejilla--2">
            <fieldset class="campo"><legend class="campo__etiqueta">Modalidad</legend>
              <div class="segmento segmento--form">
                <label><input type="radio" name="modalidad" value="sitio" checked><span>En sitio</span></label>
                <label><input type="radio" name="modalidad" value="home_office"><span>Home office</span></label>
              </div></fieldset>
            <label class="campo"><span class="campo__etiqueta">El SALARIO del archivo es</span>
              <select class="campo__input" name="salario_periodo">${Object.entries(PERIODOS).map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select></label>
            <label class="campo"><span class="campo__etiqueta">Sede</span>
              <select class="campo__input" name="sede_id"><option value="">Ninguna</option>${catalogos.sedes.map((s) => `<option value="${s.id}">${esc(s.nombre)}</option>`).join('')}</select></label>
            <label class="campo"><span class="campo__etiqueta">Horario</span>
              <select class="campo__input" name="horario_id"><option value="">Sin horario</option>${catalogos.horarios.map((h) => `<option value="${h.id}">${esc(h.nombre)}</option>`).join('')}</select></label>
          </div>
          <label class="check"><input type="checkbox" name="sede_por_unidad" checked><span>Si la <strong>UNIDAD</strong> se llama igual que una sede, asignar esa sede (también a los que ya existen)</span></label>
          <p class="texto-sec">La sede elegida arriba también se asigna a los de sitio que ya existen y no tienen sede. Los de sitio que queden sin sede se importan igual,
            pero no podrán checar hasta que les asignes una.</p>
          <p class="form__error" role="alert"></p>
          <div class="form__acciones">
            <button type="button" class="btn btn--terciario" data-cerrar>Cancelar</button>
            <button type="button" class="btn btn--primario" data-revisar>${icono('eye', { tam: 18 })}Revisar archivo</button>
          </div>
        </section>
        <section class="importar__paso" data-p="2" hidden></section>
        <section class="importar__paso" data-p="3" hidden></section>
      </div>`, { titulo: 'Importar colaboradores desde Excel', ancho: 'xl' });
    const raiz = el.querySelector('.importar');
    const opciones = () => ({
      modalidad: raiz.querySelector('[name=modalidad]:checked').value,
      salario_periodo: raiz.querySelector('[name=salario_periodo]').value,
      sede_id: Number(raiz.querySelector('[name=sede_id]').value) || null,
      horario_id: Number(raiz.querySelector('[name=horario_id]').value) || null,
      sede_por_unidad: raiz.querySelector('[name=sede_por_unidad]').checked,
    });
    const mostrar = (n) => raiz.querySelectorAll('[data-p]').forEach((s) => { s.hidden = s.dataset.p !== String(n); });
    const inputArchivo = raiz.querySelector('[name=archivo]');
    inputArchivo.addEventListener('change', () => { raiz.querySelector('[data-archivo]').textContent = inputArchivo.files[0]?.name || 'o arrástralo aquí'; });
    raiz.querySelector('[data-plantilla]').addEventListener('click', plantilla);

    raiz.querySelector('[data-revisar]').addEventListener('click', async (e) => {
      const boton = e.currentTarget;
      const err = raiz.querySelector('[data-p="1"] .form__error');
      err.textContent = '';
      const archivo = inputArchivo.files[0];
      if (!archivo) { err.textContent = 'Elige un archivo.'; return; }
      boton.disabled = true;
      try {
        datos = await leerArchivo(archivo);
        if (!datos.filas.length) throw new Error('El archivo no tiene filas debajo de los encabezados.');
        const sim = await api('admin/empleados_importar.php', { metodo: 'POST', cuerpo: { simular: true, filas: datos.filas, opciones: opciones() }, timeout: 120000 });
        vistaPrevia(sim);
      } catch (ex) { err.textContent = ex.message; }
      boton.disabled = false;
    });

    function vistaPrevia(sim) {
      const p2 = raiz.querySelector('[data-p="2"]');
      const fila = (r) => {
        const o = datos.filas[r.fila - 1] || {};
        return `<tr class="${r.accion === 'error' ? 'fila--error' : ''}">
          <td class="num">${r.fila}</td>
          <td>${r.accion === 'crear' ? `<span class="badge badge--ok">${icono('circle-plus')}Nuevo</span>`
            : r.accion === 'actualizar' ? `<span class="badge badge--neutral">${icono('pencil')}Actualizar</span>`
            : `<span class="badge badge--err">${icono('alerta')}Error</span>`}${r.reactivar ? '<span class="sub">Está dado de baja: no se reactiva</span>' : ''}</td>
          <td>${esc(r.numero || '')}</td><td>${esc(r.nombre || '')}</td><td>${esc(o.puesto || '')}</td><td>${esc(o.unidad || '')}</td>
          <td>${r.errores.length ? `<ul class="errores">${r.errores.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}${(r.advertencias || []).length
            ? `<ul class="advertencias">${r.advertencias.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}</td></tr>`;
      };
      const conError = sim.resultados.filter((r) => r.accion === 'error');
      const conSinSede = sim.resultados.filter((r) => r.sin_sede);
      const unidades = sim.unidades_sin_sede || [];
      p2.innerHTML = `
        <div class="mosaico-mini">
          <div><strong>${fmtNum(sim.crear)}</strong><span>Nuevos</span></div>
          <div><strong>${fmtNum(sim.actualizar)}</strong><span>Se actualizarán</span></div>
          <div><strong>${fmtNum(sim.errores)}</strong><span>Con errores (se omiten)</span></div>
          ${sim.sin_sede ? `<div><strong>${fmtNum(sim.sin_sede)}</strong><span>Sin sede (no podrán checar aún)</span></div>` : ''}
        </div>
        <p class="texto-sec">Columnas reconocidas: ${datos.reconocidas.map((k) => `<code>${esc((COLUMNAS.concat(EXTRA_EXPORT).find(([, x]) => x === k) || [k])[0])}</code>`).join(' ')}
          ${datos.ignoradas.length ? `<br>Se ignoran: ${datos.ignoradas.map((c) => `<code>${esc(c)}</code>`).join(' ')}` : ''}</p>
        ${conError.length ? `<p class="nota nota--err">${icono('alerta', { tam: 18 })}<span>Corrige estas filas en tu Excel y vuelve a importarlo, o continúa sin ellas.</span></p>` : ''}
        ${sim.sin_sede ? `<p class="nota nota--info">${icono('map-pin', { tam: 18 })}<span>${unidades.length
          ? `Estas UNIDADES no se llaman igual que ninguna sede: ${unidades.slice(0, 12).map((u) => `<strong>${esc(u.unidad)}</strong> (${fmtNum(u.colaboradores)})`).join(', ')}${unidades.length > 12 ? ` y ${unidades.length - 12} más` : ''}.
             Si son lugares de trabajo, créalas en <strong>Sedes</strong> con ese mismo nombre y vuelve a importar el archivo: se asignan solas. `
          : ''}Puedes importar ya y asignarles sede después en <strong>Colaboradores → Asignar sede</strong>.</span></p>` : ''}
        <div class="chips" role="group" aria-label="Filtrar">
          <button type="button" class="chip" data-ver="todas" aria-pressed="true">Todas (${sim.resultados.length})</button>
          <button type="button" class="chip" data-ver="error" aria-pressed="false">Con errores (${conError.length})</button>
          ${conSinSede.length ? `<button type="button" class="chip" data-ver="sin_sede" aria-pressed="false">Sin sede (${conSinSede.length})</button>` : ''}
        </div>
        <div class="tabla-scroll importar__tabla">
          <table class="tabla tabla--compacta">
            <thead><tr><th scope="col" class="num">Fila</th><th scope="col">Acción</th><th scope="col">N°</th><th scope="col">Nombre</th><th scope="col">Puesto</th><th scope="col">Unidad</th><th scope="col">Problemas</th></tr></thead>
            <tbody data-filas>${sim.resultados.slice(0, 500).map(fila).join('')}</tbody>
          </table>
        </div>
        <p class="form__error" role="alert"></p>
        <div class="form__acciones">
          <button type="button" class="btn btn--terciario" data-volver>${icono('arrow-left', { tam: 18 })}Volver</button>
          <button type="button" class="btn btn--primario" data-confirmar ${sim.crear + sim.actualizar ? '' : 'disabled'}>${icono('check', { tam: 18 })}Importar ${fmtNum(sim.crear + sim.actualizar)} colaboradores</button>
        </div>`;
      mostrar(2);
      p2.querySelector('.chips').addEventListener('click', (e) => {
        const b = e.target.closest('[data-ver]');
        if (!b) return;
        p2.querySelectorAll('[data-ver]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        const ver = { error: conError, sin_sede: conSinSede }[b.dataset.ver] || sim.resultados;
        p2.querySelector('[data-filas]').innerHTML = ver.slice(0, 500).map(fila).join('');
      });
      p2.querySelector('[data-volver]').addEventListener('click', () => mostrar(1));
      p2.querySelector('[data-confirmar]').addEventListener('click', async (e) => {
        const boton = e.currentTarget;
        const texto = boton.innerHTML;
        boton.disabled = true;
        boton.innerHTML = `${icono('loader', { tam: 18, clase: 'spin' })}Importando…`;
        try {
          const r = await api('admin/empleados_importar.php', { metodo: 'POST', cuerpo: { simular: false, filas: datos.filas, opciones: opciones() }, timeout: 180000 });
          resultado(r);
        } catch (ex) {
          p2.querySelector('.form__error').textContent = ex.message;
          boton.disabled = false;
          boton.innerHTML = texto;
        }
      });
    }

    function resultado(r) {
      const p3 = raiz.querySelector('[data-p="3"]');
      p3.innerHTML = `
        <div class="resultado-import">
          <span class="kpi__ico kpi__ico--cel">${icono('circle-check', { tam: 28 })}</span>
          <h3>Importación terminada</h3>
          <p>${fmtNum(r.crear)} colaboradores nuevos · ${fmtNum(r.actualizar)} fichas actualizadas${r.errores ? ` · ${fmtNum(r.errores)} filas omitidas por errores` : ''}.</p>
        </div>
        ${r.sin_sede ? `<p class="nota nota--err">${icono('triangulo', { tam: 18 })}<span><strong>${fmtNum(r.sin_sede)} de sitio ${r.sin_sede === 1 ? 'quedó' : 'quedaron'} sin sede</strong>
          y no podrán checar hasta que se la asignes. Al cerrar, usa <strong>Asignar sede</strong> arriba de la lista.</span></p>` : ''}
        ${r.pines && r.pines.length ? `
          <p class="nota nota--err">${icono('key-round', { tam: 18 })}<span><strong>Descarga ahora los PIN iniciales.</strong> Por seguridad se guardan cifrados y no se pueden volver a ver.
            Entrégale a cada persona su número y su PIN; puede cambiarlo RH después.</span></p>
          <button type="button" class="btn btn--primario btn--grande" data-pines>${icono('download', { tam: 20 })}Descargar PIN iniciales (Excel)</button>` : ''}
        <div class="form__acciones"><button type="button" class="btn btn--terciario" data-cerrar>Cerrar</button></div>`;
      mostrar(3);
      p3.querySelector('[data-pines]')?.addEventListener('click', async () => {
        const XLSX = await libreria();
        const hoja = XLSX.utils.json_to_sheet(r.pines.map((p) => ({ 'N° EMPLEADO': p.numero, NOMBRE: p.nombre, PIN: p.pin, 'CÓDIGO DE EMPRESA': sesion().admin.organizacion.codigo })));
        hoja['!cols'] = [{ wch: 14 }, { wch: 36 }, { wch: 8 }, { wch: 20 }];
        const libro = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(libro, hoja, 'PIN iniciales');
        XLSX.writeFile(libro, `celioh-pines-${fechaLocal(Date.now(), ZONA())}.xlsx`);
      });
      recargarCatalogos().then(cargar);
    }
  }

  // ---------------------------------------------------------------- eventos
  let espera = null;
  cont.querySelector('[name=q]').addEventListener('input', (e) => {
    clearTimeout(espera);
    espera = setTimeout(() => { f.q = e.target.value.trim(); cargar(); }, 300);
  });
  cont.querySelector('[name=bajas]').addEventListener('change', (e) => { f.bajas = e.target.checked; cargar(); });
  cont.querySelector('[name=horario]').addEventListener('change', (e) => { f.horario = e.target.value; actualizarUrl(); pintar(); });
  cont.querySelector('[name=sede]').addEventListener('change', (e) => { f.sede = e.target.value; actualizarUrl(); pintar(); });
  cont.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if ('nuevo' in b.dataset) formulario(null);
    if ('importar' in b.dataset) importar();
    if ('exportar' in b.dataset) exportar(b);
    if (b.dataset.editar) formulario(lista.find((x) => x.id === Number(b.dataset.editar)));
    if (b.dataset.mas) menuMas(lista.find((x) => x.id === Number(b.dataset.mas)));
    if (b.dataset.gafete) verGafete(lista.find((x) => x.id === Number(b.dataset.gafete)));
    if ('reintentar' in b.dataset) cargar();
    if ('verSinSede' in b.dataset) { f.sede = 'sin'; cont.querySelector('[name=sede]').value = 'sin'; actualizarUrl(); pintar(); }
    if ('asignarSede' in b.dataset) asignarSede();
  });

  if (!catalogos.cargado) await recargarCatalogos();
  await cargar();
  if (params.nuevo) formulario(null);
  return null;
}

