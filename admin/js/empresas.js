// Hub › Mis empresas: para quien tiene varias (y para el dueño, que ve todas).
// Cómo va cada empresa hoy, las checadas de todas juntas (con Excel), cambiar de
// empresa con un clic y, si eres el dueño, dar de alta empresas nuevas.

import { api, esc, icono, fmtNum, fmtFecha, fmtHora, fmtRelativo, dialogo, aviso, mostrarErrorForm, cargando, vacio, errorEstado, cargarScript,
  estadosChecada, badge, TIPOS, sesion, guardarSesion } from './comun.js';
import { cambiarEmpresa, refrescarMarco } from './hub.js';
import { mostrarAcceso } from './cuentas.js';

const ZONAS = ['America/Monterrey', 'America/Mexico_City', 'America/Merida', 'America/Cancun', 'America/Chihuahua', 'America/Mazatlan', 'America/Hermosillo', 'America/Tijuana'];
const hoyLocal = () => new Intl.DateTimeFormat('sv-SE').format(new Date());
const slug = (t) => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/s\.?\s*a\.?\s*(de\s*c\.?\s*v\.?)?/g, '')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30);

export async function montar(cont, params) {
  const f = { desde: params.desde || hoyLocal(), hasta: params.hasta || hoyLocal(), empresa: params.empresa || '', q: '' };
  const a = sesion().admin;
  let datos = null;
  cont.innerHTML = `
    <div class="pagina-cab">
      <div><h1>Mis empresas</h1><p>Cómo va cada empresa hoy y sus checadas juntas. Toca «Entrar» para trabajar en una.</p></div>
      ${a.superadmin ? `<div class="filtros-linea">
        <button type="button" class="btn btn--terciario" data-duenos>${icono('shield-check', { tam: 20 })}<span>Dueños</span></button>
        <button type="button" class="btn btn--primario" data-nueva-empresa>${icono('plus', { tam: 20 })}<span>Nueva empresa</span></button></div>` : ''}
    </div>
    <div data-totales></div>
    <section class="empresas-rejilla" data-empresas>${cargando()}</section>
    <section class="tarjeta tarjeta--tabla empresas-checadas">
      <div class="tarjeta__cab"><h2>${icono('clock', { tam: 22 })} Checadas de todas las empresas</h2>
        <button type="button" class="btn btn--secundario" data-excel>${icono('file-spreadsheet', { tam: 18 })}Exportar a Excel</button></div>
      <div class="filtros filtros--simple">
        <label class="campo"><span class="campo__etiqueta">Desde</span><input class="campo__input" type="date" name="desde" value="${esc(f.desde)}"></label>
        <label class="campo"><span class="campo__etiqueta">Hasta</span><input class="campo__input" type="date" name="hasta" value="${esc(f.hasta)}"></label>
        <label class="campo"><span class="campo__etiqueta">Empresa</span><select class="campo__input" name="empresa"><option value="">Todas</option></select></label>
        <label class="campo campo--buscar"><span class="campo__etiqueta">Buscar</span>
          <span class="campo__con-ico">${icono('search', { tam: 18 })}<input class="campo__input" type="search" name="q" placeholder="Nombre o número"></span></label>
      </div>
      <div data-checadas>${cargando()}</div>
    </section>`;
  const caja = cont.querySelector('[data-empresas]');
  const tabla = cont.querySelector('[data-checadas]');

  async function cargar() {
    try {
      datos = await api('admin/empresas.php');
      pintar();
    } catch (e) { caja.innerHTML = errorEstado(e.message); }
  }

  function pintar() {
    const ls = datos.empresas;
    const t = ls.reduce((s, e) => ({ col: s.col + e.colaboradores, hoy: s.hoy + e.checaron_hoy, trab: s.trab + e.trabajando, rev: s.rev + e.por_revisar, sol: s.sol + e.solicitudes }),
      { col: 0, hoy: 0, trab: 0, rev: 0, sol: 0 });
    cont.querySelector('[data-totales]').innerHTML = `
      <div class="mosaico-mini mosaico-mini--kpi">
        <div><strong>${fmtNum(ls.length)}</strong><span>${ls.length === 1 ? 'Empresa' : 'Empresas'}</span></div>
        <div><strong>${fmtNum(t.hoy)} <small>de ${fmtNum(t.col)}</small></strong><span>Checaron hoy</span></div>
        <div><strong>${fmtNum(t.trab)}</strong><span>Trabajando ahora</span></div>
        <div><strong>${fmtNum(t.rev)}</strong><span>Checadas por revisar</span></div>
        <div><strong>${fmtNum(t.sol)}</strong><span>Solicitudes por revisar</span></div>
      </div>`;
    const sel = cont.querySelector('[name=empresa]');
    sel.innerHTML = `<option value="">Todas</option>${ls.map((e) => `<option value="${e.id}" ${String(e.id) === f.empresa ? 'selected' : ''}>${esc(e.nombre)}</option>`).join('')}`;
    caja.innerHTML = ls.map((e) => {
      const pct = e.colaboradores ? Math.round((e.checaron_hoy / e.colaboradores) * 100) : 0;
      return `
      <article class="tarjeta empresa-card ${e.actual ? 'empresa-card--actual' : ''} ${e.activa ? '' : 'empresa-card--inactiva'}">
        <div class="empresa-card__cab">
          <span class="kpi__ico kpi__ico--cel">${icono('edificio', { tam: 22 })}</span>
          <div><h2>${esc(e.nombre)}</h2><p class="texto-sec">Código <span class="mono">${esc(e.codigo)}</span> · ${e.rol === 'admin' ? 'Administrador' : 'Recursos Humanos'}</p></div>
          ${e.actual ? `<span class="badge badge--ok">${icono('circle-check')}Estás aquí</span>` : ''}
        </div>
        <div class="lectura"><span>Checaron hoy <strong>${e.checaron_hoy} de ${e.colaboradores}</strong></span>
          <span class="medidor" role="meter" aria-label="Checaron hoy" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><span style="width:${pct}%"></span></span></div>
        <dl class="empresa-card__datos">
          <div><dt>Trabajando</dt><dd>${fmtNum(e.trabajando)}</dd></div>
          <div><dt>En comida</dt><dd>${fmtNum(e.en_comida)}</dd></div>
          <div><dt>Por revisar</dt><dd class="${e.por_revisar ? 'texto-err' : ''}">${fmtNum(e.por_revisar)}</dd></div>
          <div><dt>Solicitudes</dt><dd>${fmtNum(e.solicitudes)}</dd></div>
        </dl>
        <p class="texto-sec">${e.ultima_checada_ms ? `Última checada ${esc(fmtRelativo(e.ultima_checada_ms))}` : 'Sin checadas todavía'}</p>
        <div class="empresa-card__acciones">
          ${e.actual ? `<a class="btn btn--terciario" href="#/inicio">${icono('house', { tam: 18 })}Ir al inicio</a>`
            : `<button type="button" class="btn btn--primario" data-entrar="${e.id}" ${e.activa ? '' : 'disabled'}>${icono('log-in', { tam: 18 })}Entrar</button>`}
          <button type="button" class="btn btn--terciario" data-ver-checadas="${e.id}">${icono('clock', { tam: 18 })}Sus checadas</button>
        </div>
      </article>`;
    }).join('');
  }

  async function cargarChecadas() {
    tabla.innerHTML = cargando();
    history.replaceState(null, '', `#/empresas?${new URLSearchParams({ desde: f.desde, hasta: f.hasta, ...(f.empresa ? { empresa: f.empresa } : {}) })}`);
    try {
      const r = await api(`admin/empresas.php?${new URLSearchParams({ checadas: 1, desde: f.desde, hasta: f.hasta, ...(f.empresa ? { empresa_id: f.empresa } : {}), ...(f.q ? { q: f.q } : {}) })}`);
      if (!r.checadas.length) { tabla.innerHTML = vacio('No hay checadas en estas fechas.', 'clock'); return; }
      tabla.innerHTML = `<div class="tabla-scroll"><table class="tabla">
        <caption class="sr-only">Checadas de todas las empresas</caption>
        <thead><tr><th scope="col">Empresa</th><th scope="col">Colaborador</th><th scope="col">Checada</th><th scope="col">Fecha y hora</th><th scope="col">Sede</th><th scope="col">Estado</th></tr></thead>
        <tbody>${r.checadas.map((c) => `<tr>
          <td><strong>${esc(c.empresa.nombre)}</strong></td>
          <td>${esc(c.empleado.nombre)}<span class="sub">No. ${esc(c.empleado.numero)}</span></td>
          <td><span class="tipo">${icono(TIPOS[c.tipo].icono, { tam: 18 })}${esc(TIPOS[c.tipo].etiqueta)}</span></td>
          <td class="num">${esc(fmtHora(c.ocurrida_ms, c.zona_horaria))}<span class="sub">${esc(fmtFecha(c.ocurrida_ms, c.zona_horaria))}</span></td>
          <td>${c.sede ? esc(c.sede.nombre) : (c.modalidad === 'home_office' ? 'Home office' : '—')}</td>
          <td><div class="badges">${estadosChecada(c).map(badge).join('')}</div></td></tr>`).join('')}</tbody></table></div>
        <p class="tabla-pie">${r.total > r.checadas.length ? `${fmtNum(r.checadas.length)} más recientes de ${fmtNum(r.total)} · el Excel trae todas` : `${fmtNum(r.total)} ${r.total === 1 ? 'checada' : 'checadas'}`}</p>`;
    } catch (e) { tabla.innerHTML = errorEstado(e.message); }
  }

  async function excel(boton) {
    boton.disabled = true;
    try {
      const [r] = await Promise.all([
        api(`admin/empresas.php?${new URLSearchParams({ checadas: 1, todo: 1, desde: f.desde, hasta: f.hasta, ...(f.empresa ? { empresa_id: f.empresa } : {}), ...(f.q ? { q: f.q } : {}) })}`, { timeout: 120000 }),
        cargarScript('vendor/xlsx.full.min.js'),
      ]);
      const XLSX = self.XLSX;
      const filas = r.checadas.map((c) => ({
        Empresa: c.empresa.nombre, 'Número': c.empleado.numero, Colaborador: c.empleado.nombre, Departamento: c.empleado.departamento || '',
        Checada: TIPOS[c.tipo].etiqueta, Fecha: c.fecha_local, Hora: fmtHora(c.ocurrida_ms, c.zona_horaria), Sede: c.sede ? c.sede.nombre : '',
        Modalidad: c.modalidad === 'home_office' ? 'Home office' : 'Sitio', Estado: estadosChecada(c).map((x) => x.texto).join(', '),
        'Motivo de sospecha': c.motivo_sospecha || '',
      }));
      const libro = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(libro, XLSX.utils.json_to_sheet(filas), 'Checadas');
      XLSX.writeFile(libro, `celioh-checadas-empresas-${r.desde}-a-${r.hasta}.xlsx`);
      aviso(`Excel listo: ${fmtNum(filas.length)} checadas.`);
    } catch (e) { aviso(e.message, 'error'); }
    boton.disabled = false;
  }

  function nuevaEmpresa() {
    const { el, cerrar } = dialogo(`
      <form class="form" novalidate>
        <label class="campo"><span class="campo__etiqueta">Nombre de la empresa</span><input class="campo__input" name="nombre" required maxlength="150" placeholder="Comercial del Norte S.A. de C.V."></label>
        <div class="form__fila">
          <label class="campo"><span class="campo__etiqueta">Código para iniciar sesión</span><input class="campo__input" name="codigo" required maxlength="30" pattern="[a-z0-9\\-]{2,30}" autocapitalize="none" spellcheck="false"></label>
          <label class="campo"><span class="campo__etiqueta">Zona horaria</span><select class="campo__input" name="zona_horaria">${ZONAS.map((z) => `<option>${z}</option>`).join('')}</select></label>
        </div>
        <p class="texto-sec">Sus colaboradores escribirán el código en la app. Tú entras a esta empresa desde aquí con tu misma cuenta.</p>
        <fieldset class="ficha__seccion"><legend>${icono('user-plus', { tam: 18 })} Su administrador <span class="opcional">(opcional)</span></legend>
          <div class="form__fila">
            <label class="campo"><span class="campo__etiqueta">Nombre</span><input class="campo__input" name="admin_nombre" maxlength="120"></label>
            <label class="campo"><span class="campo__etiqueta">Correo</span><input class="campo__input" type="email" name="admin_correo" maxlength="190"></label>
          </div>
          <p class="texto-sec">Si ya tiene cuenta en otra empresa, se le da acceso con su misma contraseña. Si no, verás su contraseña al guardar.</p>
        </fieldset>
        <p class="form__error" role="alert"></p>
        <div class="form__acciones"><button type="button" class="btn btn--terciario" data-cerrar>Cancelar</button>
          <button type="submit" class="btn btn--primario">Crear empresa</button></div>
      </form>`, { titulo: 'Nueva empresa', ancho: 'md' });
    const form = el.querySelector('form');
    let codigoTocado = false;
    form.nombre.addEventListener('input', () => { if (!codigoTocado) form.codigo.value = slug(form.nombre.value); });
    form.codigo.addEventListener('input', () => { codigoTocado = true; form.codigo.value = form.codigo.value.toLowerCase().replace(/\s+/g, '-'); });
    form.nombre.focus();
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const r = await api('admin/empresas.php', { metodo: 'POST', cuerpo: { accion: 'crear', nombre: form.nombre.value.trim(), codigo: form.codigo.value.trim(),
          zona_horaria: form.zona_horaria.value, admin_nombre: form.admin_nombre.value.trim(), admin_correo: form.admin_correo.value.trim() } });
        cerrar();
        const ses = await api('admin/sesion.php');
        guardarSesion({ ...sesion(), admin: ses.admin });
        aviso(`Empresa «${r.empresa.nombre}» creada (código ${r.empresa.codigo}).`, 'ok', 6000);
        if (r.administrador && r.administrador.password) {
          mostrarAcceso({ titulo: 'Administrador de la empresa', nombre: form.admin_nombre.value.trim() || 'Administrador', correo: r.administrador.correo, password: r.administrador.password });
        }
        await refrescarMarco(); // el selector de empresas ya la incluye
      } catch (ex) { mostrarErrorForm(form, ex); }
    });
  }

  function duenos() {
    const { el, cerrar } = dialogo(`
      <form class="form" novalidate>
        <p class="texto">Un <strong>dueño</strong> ve todas las empresas, entra a cualquiera como administrador y puede crear empresas. Dáselo solo a quien deba tener ese control.</p>
        <label class="campo"><span class="campo__etiqueta">Correo de su cuenta del Hub</span><input class="campo__input" type="email" name="correo" required></label>
        <p class="form__error" role="alert"></p>
        <div class="form__acciones"><button type="button" class="btn btn--terciario" data-quitar>Quitar acceso de dueño</button>
          <button type="submit" class="btn btn--primario">Hacerlo dueño</button></div>
      </form>`, { titulo: 'Dueños de la plataforma', ancho: 'sm' });
    const form = el.querySelector('form');
    const enviar = async (valor) => {
      try {
        await api('admin/empresas.php', { metodo: 'POST', cuerpo: { accion: 'dueno', correo: form.correo.value.trim(), valor } });
        cerrar();
        aviso(valor ? 'Listo: ahora es dueño.' : 'Listo: ya no es dueño.');
      } catch (ex) { mostrarErrorForm(form, ex); }
    };
    form.addEventListener('submit', (e) => { e.preventDefault(); enviar(true); });
    el.querySelector('[data-quitar]').addEventListener('click', () => enviar(false));
  }

  cont.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.entrar) { b.disabled = true; try { await cambiarEmpresa(Number(b.dataset.entrar), 'inicio'); } catch (ex) { aviso(ex.message, 'error'); b.disabled = false; } }
    if (b.dataset.verChecadas) {
      f.empresa = b.dataset.verChecadas;
      cont.querySelector('[name=empresa]').value = f.empresa;
      cargarChecadas();
      cont.querySelector('.empresas-checadas').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    if ('excel' in b.dataset) excel(b);
    if ('nuevaEmpresa' in b.dataset) nuevaEmpresa();
    if ('duenos' in b.dataset) duenos();
    if ('reintentar' in b.dataset) { cargar(); cargarChecadas(); }
  });
  cont.addEventListener('change', (e) => {
    if (['desde', 'hasta', 'empresa'].includes(e.target.name)) { f[e.target.name] = e.target.value; cargarChecadas(); }
  });
  cont.addEventListener('input', (e) => {
    if (e.target.name === 'q') { f.q = e.target.value.trim(); clearTimeout(cont.t); cont.t = setTimeout(cargarChecadas, 350); }
  });
  cargar();
  cargarChecadas();
}
