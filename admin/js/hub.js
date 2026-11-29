// Celioh. Hub — armazón: inicio de sesión, barra lateral, encabezado y rutas.

import { api, sesion, guardarSesion, borrarSesion, esc, icono, iniciales, aviso, fmtFechaLarga, fmtHora } from './comun.js';
import { abrirMiCuenta } from './cuentas.js';

// solo: 'admin' = RH no la ve (el servidor también se lo impide); varias: solo si tiene varias empresas o es dueño
const RUTAS = {
  empresas: { titulo: 'Mis empresas', icono: 'edificio', modulo: './empresas.js', varias: true },
  inicio: { titulo: 'Inicio', icono: 'house', modulo: './inicio.js' },
  asistencia: { titulo: 'Asistencia', icono: 'clock', modulo: './asistencia.js' },
  solicitudes: { titulo: 'Solicitudes', icono: 'inbox', modulo: './solicitudes.js' },
  prenomina: { titulo: 'Prenómina', icono: 'calculator', modulo: './prenomina.js' },
  avisos: { titulo: 'Avisos', icono: 'megaphone', modulo: './avisos.js' },
  encuestas: { titulo: 'Encuestas', icono: 'clipboard-list', modulo: './encuestas.js' },
  colaboradores: { titulo: 'Colaboradores', icono: 'users', modulo: './colaboradores.js' },
  horarios: { titulo: 'Horarios', icono: 'calendar-clock', modulo: './horarios.js' },
  sedes: { titulo: 'Sedes', icono: 'map-pin', modulo: './sedes.js' },
  nomina: { titulo: 'Recibos de nómina', icono: 'receipt', modulo: './nomina.js' },
  configuracion: { titulo: 'Configuración', icono: 'settings', modulo: './configuracion.js', solo: 'admin' },
  auditoria: { titulo: 'Auditoría', icono: 'scroll-text', modulo: './auditoria.js', solo: 'admin' },
};

/** ¿Esta cuenta (en la empresa actual) puede ver la ruta? */
export function puedeVer(id) {
  const r = RUTAS[id];
  const a = sesion() && sesion().admin;
  if (!r || !a) return false;
  if (r.solo === 'admin' && a.rol !== 'admin') return false;
  if (r.varias && !(a.superadmin || (a.empresas || []).length > 1)) return false;
  return true;
}
export const esAdmin = () => !!(sesion() && sesion().admin.rol === 'admin');

const raiz = document.getElementById('hub');
let LOGO = '';
let desmontar = null;

// Catálogos compartidos entre pantallas
export const catalogos = { sedes: [], horarios: [], empleados: [], cargado: false };

export async function recargarCatalogos() {
  const [s, h, e] = await Promise.all([api('admin/sedes.php'), api('admin/horarios.php'), api('admin/empleados.php?bajas=1')]);
  catalogos.sedes = s.sedes;
  catalogos.horarios = h.horarios;
  catalogos.empleados = e.empleados;
  catalogos.cargado = true;
  return catalogos;
}

export function ir(ruta, params = {}) {
  const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null)).toString();
  location.hash = `#/${ruta}${q ? `?${q}` : ''}`;
}

export function leerRuta() {
  const [ruta, q] = location.hash.replace(/^#\/?/, '').split('?');
  return { ruta: RUTAS[ruta] && puedeVer(ruta) ? ruta : 'inicio', params: Object.fromEntries(new URLSearchParams(q || '')) };
}

export function actualizarInsignia(n) {
  const b = raiz.querySelector('[data-insignia="asistencia"]');
  if (b) { b.textContent = n; b.hidden = !n; }
  const c = raiz.querySelector('.campana__punto');
  if (c) c.hidden = !n;
}

export function actualizarCorte(corte) {
  const el = raiz.querySelector('[data-corte]');
  if (el && corte) el.textContent = `Próximo corte: ${fmtFechaLarga(corte.siguiente_ms, corte.zona_horaria).split(',')[0]}, ${fmtHora(corte.siguiente_ms, corte.zona_horaria)}`;
}

// ------------------------------------------------------------------ arranque
async function iniciar() {
  try {
    LOGO = (await (await fetch('../img/logo.svg')).text()).replace('<svg ', '<svg aria-hidden="true" focusable="false" ');
  } catch { LOGO = '<span>Celioh.</span>'; }
  self.addEventListener('hub:sesion-vencida', () => mostrarLogin('Tu sesión venció. Vuelve a iniciar sesión.'));
  if (!sesion()) return mostrarLogin();
  try {
    const r = await api('admin/sesion.php');
    guardarSesion({ ...sesion(), admin: r.admin }); // rol y empresas al día
    await montarMarco();
  } catch (e) {
    if (e.status === 401) mostrarLogin();
    else raiz.innerHTML = `<main class="login"><div class="tarjeta login__form"><h1>No hay conexión</h1><p>${esc(e.message)}</p><button class="btn btn--primario" onclick="location.reload()">Reintentar</button></div></main>`;
  }
}

function mostrarLogin(mensaje = '') {
  if (desmontar) { desmontar(); desmontar = null; }
  document.title = 'Iniciar sesión · Celioh. Hub';
  raiz.innerHTML = `
    <main class="login">
      <div class="login__cielo" aria-hidden="true"></div>
      <div class="login__marca">
        <span class="logo logo--grande" role="img" aria-label="Celioh.">${LOGO}</span>
        <p>Hub de administración</p>
      </div>
      <form class="tarjeta login__form form" novalidate>
        <h1>Inicia sesión</h1>
        ${mensaje ? `<p class="nota nota--info">${icono('info', { tam: 18 })}<span>${esc(mensaje)}</span></p>` : ''}
        <label class="campo"><span class="campo__etiqueta">Correo</span>
          <input class="campo__input" type="email" name="correo" autocomplete="username" required></label>
        <label class="campo"><span class="campo__etiqueta">Contraseña</span>
          <input class="campo__input" type="password" name="password" autocomplete="current-password" required></label>
        <p class="form__error" role="alert"></p>
        <button type="submit" class="btn btn--primario btn--grande">${icono('log-in', { tam: 20 })}<span>Entrar</span></button>
      </form>
    </main>`;
  const form = raiz.querySelector('form');
  form.correo.focus();
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      const r = await api('admin/sesion.php', { metodo: 'POST', cuerpo: { correo: form.correo.value.trim(), password: form.password.value } });
      guardarSesion({ token: r.token, expira_ms: r.expira_ms, admin: r.admin });
      await montarMarco();
    } catch (ex) {
      form.querySelector('.form__error').textContent = ex.message;
      btn.disabled = false;
      form.password.select();
    }
  });
}

async function montarMarco() {
  const s = sesion();
  const a = s.admin;
  raiz.innerHTML = `
    <a class="saltar" href="#contenido">Saltar al contenido</a>
    <div class="marco">
      <aside class="lateral" id="lateral" aria-label="Menú principal">
        <div class="lateral__logo"><span class="logo" role="img" aria-label="Celioh.">${LOGO}</span><span class="lateral__hub">Hub</span></div>
        <nav class="lateral__nav">
          ${Object.entries(RUTAS).filter(([id]) => puedeVer(id)).map(([id, r]) => `
            <a href="#/${id}" class="lateral__item" data-ruta="${id}">
              ${icono(r.icono, { tam: 22 })}<span>${r.titulo}</span>
              ${['asistencia', 'solicitudes'].includes(id) ? `<span class="insignia" data-insignia="${id}" hidden></span>` : ''}
            </a>`).join('')}
        </nav>
        <div class="lateral__marca">
          <p>Tu tiempo,<br>en armonía.</p>
          <span class="lateral__corte" data-corte></span>
        </div>
      </aside>
      <div class="lateral-fondo" data-cerrar-menu></div>
      <div class="principal">
        <header class="barra">
          <button type="button" class="btn-icono barra__menu" aria-label="Abrir menú" aria-controls="lateral" aria-expanded="false" data-menu>${icono('menu', { tam: 22 })}</button>
          ${(a.empresas || []).length > 1 ? `
          <div class="selector-empresa">
            <button type="button" class="barra__empresa barra__empresa--boton" aria-haspopup="menu" aria-expanded="false" data-empresas>
              ${icono('edificio', { tam: 20 })}<span>${esc(a.organizacion.nombre)}</span>${icono('chevron-down', { tam: 16 })}</button>
            <div class="selector-empresa__lista" role="menu" hidden>
              <p class="selector-empresa__titulo">Cambiar de empresa</p>
              ${a.empresas.map((e) => `<button type="button" role="menuitemradio" aria-checked="${e.id === a.organizacion.id}" data-empresa="${e.id}" ${e.activa ? '' : 'disabled'}>
                <span><strong>${esc(e.nombre)}</strong><small>${e.rol === 'admin' ? 'Administrador' : 'Recursos Humanos'}${e.activa ? '' : ' · desactivada'}</small></span>
                ${e.id === a.organizacion.id ? icono('check', { tam: 18 }) : ''}</button>`).join('')}
              <a href="#/empresas" role="menuitem" class="selector-empresa__todas">${icono('chart-column', { tam: 18 })}Ver todas</a>
            </div>
          </div>` : `<div class="barra__empresa">${icono('edificio', { tam: 20 })}<span>${esc(a.organizacion.nombre)}</span></div>`}
          <form class="barra__buscar" role="search" data-buscar>
            <label class="sr-only" for="buscar">Buscar colaborador</label>
            ${icono('search', { tam: 18 })}
            <input id="buscar" type="search" placeholder="Buscar colaborador…" autocomplete="off">
          </form>
          <button type="button" class="btn-icono campana" aria-label="Checadas por revisar" data-campana>
            ${icono('bell', { tam: 22 })}<span class="campana__punto" hidden></span>
          </button>
          <div class="perfil-menu">
            <button type="button" class="perfil-menu__btn" aria-haspopup="menu" aria-expanded="false" data-perfil>
              <span class="avatar">${esc(iniciales(a.nombre))}</span>${icono('chevron-down', { tam: 18 })}
            </button>
            <div class="perfil-menu__lista" role="menu" hidden>
              <div class="perfil-menu__quien"><strong>${esc(a.nombre)}</strong><span>${esc(a.correo)}</span>
                <span class="badge badge--${a.rol === 'admin' ? 'cel' : 'lav'}">${a.superadmin ? 'Dueño · ' : ''}${esc(a.rol_txt || 'Administrador')}</span></div>
              <button type="button" role="menuitem" data-menu-cuenta>${icono('user', { tam: 18 })}Mi cuenta</button>
              <button type="button" role="menuitem" data-salir>${icono('log-out', { tam: 18 })}Cerrar sesión</button>
            </div>
          </div>
        </header>
        <main id="contenido" class="contenido" tabindex="-1"></main>
      </div>
    </div>`;

  if (!montarMarco.listo) {
    raiz.addEventListener('click', alClicMarco);
    self.addEventListener('hashchange', navegar);
    montarMarco.listo = true;
  }
  raiz.querySelector('[data-buscar]').addEventListener('submit', (e) => {
    e.preventDefault();
    ir('colaboradores', { q: e.target.querySelector('input').value.trim() });
  });
  try { await recargarCatalogos(); } catch (e) { aviso(e.message, 'error'); }
  navegar();
  // Insignia de "por revisar"
  api('admin/resumen.php').then((r) => { actualizarInsignia(r.por_revisar.total || 0); actualizarCorte(r.corte); }).catch(() => {});
  import('./solicitudes.js').then((m) => m.actualizarInsigniaSolicitudes());
}

/** Vuelve a dibujar el menú y el encabezado (p. ej. después de crear una empresa). */
export const refrescarMarco = () => montarMarco();

/** Cambia la empresa en la que trabaja el Hub (la sesión pasa a esa empresa). */
export async function cambiarEmpresa(id, ruta = 'inicio') {
  const r = await api('admin/empresas.php', { metodo: 'POST', cuerpo: { accion: 'entrar', organizacion_id: id } });
  guardarSesion({ ...sesion(), admin: r.admin });
  location.hash = `#/${puedeVer(ruta) ? ruta : 'inicio'}`;
  await montarMarco();
  aviso(`Ahora estás en ${r.admin.organizacion.nombre} (${r.admin.rol_txt}).`, 'info');
}

function alClicMarco(e) {
  const t = e.target;
  const selector = raiz.querySelector('.selector-empresa__lista');
  if (t.closest('[data-empresas]')) {
    const abrir = selector.hidden;
    selector.hidden = !abrir;
    t.closest('[data-empresas]').setAttribute('aria-expanded', String(abrir));
    return;
  }
  const emp = t.closest('[data-empresa]');
  if (emp) {
    selector.hidden = true;
    if (Number(emp.dataset.empresa) !== sesion().admin.organizacion.id) {
      cambiarEmpresa(Number(emp.dataset.empresa), leerRuta().ruta).catch((ex) => aviso(ex.message, 'error'));
    }
    return;
  }
  if (selector && !selector.hidden && !t.closest('.selector-empresa')) selector.hidden = true;
  if (t.closest('.selector-empresa__todas') && selector) selector.hidden = true;
  if (t.closest('[data-menu]')) return alternarMenu(true);
  if (t.closest('[data-cerrar-menu]') || t.closest('.lateral__item')) alternarMenu(false);
  if (t.closest('[data-campana]')) return ir('asistencia', { estado: 'sospechosa', desde: '2000-01-01' });
  const perfil = t.closest('[data-perfil]');
  const lista = raiz.querySelector('.perfil-menu__lista');
  if (perfil) {
    const abierto = lista.hidden;
    lista.hidden = !abierto;
    perfil.setAttribute('aria-expanded', String(abierto));
    if (abierto) lista.querySelector('[role=menuitem]').focus();
    return;
  }
  if (lista && !lista.hidden && (!t.closest('.perfil-menu__lista') || t.closest('[data-menu-cuenta]'))) {
    lista.hidden = true;
    raiz.querySelector('[data-perfil]').setAttribute('aria-expanded', 'false');
  }
  if (t.closest('[data-menu-cuenta]')) abrirMiCuenta();
  if (t.closest('[data-salir]')) salir();
}

function alternarMenu(abrir) {
  const m = raiz.querySelector('.marco');
  if (!m) return;
  m.classList.toggle('marco--menu', abrir);
  raiz.querySelector('[data-menu]').setAttribute('aria-expanded', String(abrir));
}

async function salir() {
  try { await api('admin/sesion.php', { metodo: 'DELETE' }); } catch { /* */ }
  borrarSesion();
  location.hash = '';
  location.reload();
}

async function navegar() {
  if (!sesion()) return;
  const { ruta, params } = leerRuta();
  const r = RUTAS[ruta];
  document.title = `${r.titulo} · Celioh. Hub`;
  raiz.querySelectorAll('.lateral__item').forEach((a) => {
    if (a.dataset.ruta === ruta) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  if (desmontar) { desmontar(); desmontar = null; }
  // Contenedor nuevo en cada pantalla: así no se acumulan los manejadores de la anterior
  const viejo = raiz.querySelector('#contenido');
  const cont = viejo.cloneNode(false);
  viejo.replaceWith(cont);
  try {
    const mod = await import(r.modulo);
    desmontar = (await mod.montar(cont, params)) || null;
  } catch (e) {
    console.error(e);
    cont.innerHTML = `<div class="estado-vacio estado-vacio--error">${icono('alerta', { tam: 28 })}<p>${esc(e.message)}</p></div>`;
  }
  cont.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

iniciar();
