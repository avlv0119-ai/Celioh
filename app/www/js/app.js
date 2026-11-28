// Celioh. Mobile — controlador principal.

import { icono } from './iconos.js';
import { esc, aviso, abrirHoja, cerrarHoja, hayHoja, fmtHora, fmtFechaLarga, partesHora, fmtDiaMes, fechaLocal, sumarDias } from './ui.js';
import { kvGet, kvSet, checadasDesde, contarPendientes, limpiarAntiguas, borrarSesionLocal, persistir, vaciarChecadas } from './db.js';
import { api, usarToken } from './api.js';
import { iniciarReloj, desfaseConocido } from './reloj.js';
import { sincronizar } from './sync.js';
import { estadoActual, unirEventos, TIPOS } from './jornada.js';
import { obtenerClima } from './clima.js';
import { ubicacionRapida } from './geo.js';
import * as bio from './biometria.js';
import * as push from './push.js';
import { debeInstalar, esNativo } from './plataforma.js';
import { aplicarActualizacionPendiente, confirmarArranque, revisarActualizacion } from './actualizar.js';
import { misSolicitudes, sincronizarSolicitudes, vistaSolicitudes, mostrarSolicitud, nuevaSolicitud } from './solicitudes.js';
import { misEncuestas, sincronizarEncuestas, abrirEncuesta } from './encuestas.js';
import { relojGafete, mostrarQrGrande } from './gafete.js';
import { iniciarNativo } from './nativo.js';
import { checar, estaOcupado } from './checar.js';
import { bandeja, marcar, sincronizarAvisos } from './avisos.js';
import { animacionHtml } from './animaciones.js';
import { misRecibos, sincronizarRecibos, marcarVisto, confirmarRecibido, enlace, enlaceVigente } from './recibos.js';
import {
  marco, vistaInicio, vistaJornada, vistaHistorial, vistaPerfil, vistaLogin, vistaInstalar, vistaAvisos, vistaRecibos, hojaRecibo, vistaGafete,
  estadoRegistro, rangoPeriodo, capitalizar,
} from './vistas.js';

const raiz = document.getElementById('app');
let LOGO = '';

// Estado de la app
const E = {
  perfil: null,
  sesion: null,
  tz: 'America/Monterrey',
  vista: 'inicio',
  enLinea: navigator.onLine,
  pendientes: 0,
  sincronizando: false,
  sesionVencida: false,
  ultimaSync: null,
  desfaseReloj: 0,
  locales: [],
  servidor: [],
  eventos: [],
  eventosHistorial: [],
  jornada: null,
  clima: null,
  periodo: 'semana',
  cargandoHistorial: false,
  historialCubre: true,
  biometria: null,
  bioDisponible: false,
  pushSoportado: push.soportado(),
  push: 'inactivo',
  checando: false,
  opcionesBio: null,
  avisos: [],
};

// ------------------------------------------------------------------ arranque
async function iniciar() {
  LOGO = await cargarLogo();

  if (debeInstalar()) {
    raiz.innerHTML = vistaInstalar(LOGO);
    return; // en Safari sin instalar no se puede checar
  }

  // Android: si ya se descargó una versión nueva, se cambia a ella (la app se recarga)
  if (await aplicarActualizacionPendiente()) { cambiandoVersion = true; return; }

  registrarServiceWorker();
  await iniciarReloj();

  const params = new URLSearchParams(location.search);
  if (params.get('empresa')) await kvSet('empresa', params.get('empresa').toLowerCase());

  E.sesion = await kvGet('sesion');
  E.perfil = await kvGet('perfil');
  if (!E.sesion || !E.perfil) {
    return mostrarLogin();
  }
  await entrar();
  if (params.has('sincronizar')) sincronizarAhora('notificacion');
  if (params.get('aviso')) abrirAvisoPorId(Number(params.get('aviso')));
  if (params.has('recibos')) ir('recibos');
  if (params.has('solicitudes')) ir('solicitudes');
  if (params.get('encuesta')) abrirEncuesta(Number(params.get('encuesta')), ctxModulos);
}

/**
 * Ya arrancó: Android conserva esta versión y busca si hay una más nueva.
 * (Si se está cambiando a la versión nueva no se confirma nada: la nueva lo
 * hace cuando arranque, así Android puede deshacerla si falla.)
 */
let cambiandoVersion = false;
function despuesDeArrancar() {
  if (cambiandoVersion) return;
  confirmarArranque();
  setTimeout(() => revisarActualizacion(), 8000);
}

/**
 * Sin zoom en la app (iPhone y Android). Tres capas, porque cada navegador
 * respeta una distinta:
 *  1. El viewport pide «user-scalable=no» (Android y la app de Capacitor).
 *  2. CSS «touch-action: pan-x pan-y» solo deja desplazar (Chrome y Safari ≥ 13).
 *  3. Safari en iOS ignora el viewport: se cancelan sus gestos de pellizco y,
 *     si algo llega a acercar la pantalla, se regresa a su tamaño.
 * El tamaño de letra que cada quien elige en su teléfono se sigue respetando.
 */
function bloquearZoom() {
  const cancelar = (e) => e.preventDefault();
  const opc = { passive: false };
  for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(ev, cancelar, opc);
  const dosDedos = (e) => { if (e.touches.length > 1 || (e.scale && e.scale !== 1)) e.preventDefault(); };
  document.addEventListener('touchstart', dosDedos, opc);
  document.addEventListener('touchmove', dosDedos, opc);
  // Doble toque en zonas sin botón (iOS antiguos que no respetan touch-action)
  let ultimo = 0;
  document.addEventListener('touchend', (e) => {
    const ahora = Date.now();
    if (ahora - ultimo < 300 && !e.target.closest('button, a, input, textarea, select, label, [role="button"]')) e.preventDefault();
    ultimo = ahora;
  }, opc);
  // Si aun así la pantalla quedó acercada, se restablece
  const meta = document.querySelector('meta[name="viewport"]');
  const vv = window.visualViewport;
  if (meta && vv) {
    const original = meta.content;
    vv.addEventListener('resize', () => {
      if (vv.scale <= 1.01) return;
      meta.content = original.replace('maximum-scale=1', 'maximum-scale=1.0001');
      requestAnimationFrame(() => { meta.content = original; });
    });
  }
}
bloquearZoom();

/**
 * Levanta la animación de arranque (index.html) cuando la primera pantalla ya
 * está lista y la animación cumplió su ~1 s. La entrada de la pantalla queda en
 * pausa hasta entonces, para que se vea al levantarse.
 */
const ARRANQUE_MIN_MS = 1150;   // primera vez del día
const ARRANQUE_RAPIDO_MS = 450; // las demás
async function terminarArranque() {
  const capa = document.getElementById('arranque');
  if (!capa || capa.classList.contains('arranque--sale')) return;
  const calmado = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const minimo = calmado ? 0 : document.body.classList.contains('arranque-rapido') ? ARRANQUE_RAPIDO_MS : ARRANQUE_MIN_MS;
  const falta = minimo - performance.now();
  if (falta > 0) await new Promise((r) => setTimeout(r, falta));
  raiz.removeAttribute('aria-busy');
  capa.classList.add('arranque--sale');
  document.body.classList.remove('arrancando');
  setTimeout(() => capa.remove(), 500);
}

async function cargarLogo() {
  try {
    const r = await fetch('img/logo.svg');
    const t = await r.text();
    return t.replace('<svg ', '<svg aria-hidden="true" focusable="false" ');
  } catch {
    return '<span class="logo-texto">Celioh.</span>';
  }
}

function registrarServiceWorker() {
  if (esNativo || !('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('sw.js').catch((e) => console.warn('SW', e));
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data && e.data.tipo === 'sincronizado') refrescar();
    if (e.data && e.data.tipo === 'sincronizar') sincronizarAhora('notificacion');
    if (e.data && e.data.tipo === 'abrir-aviso') abrirAvisoPorId(e.data.id);
    if (e.data && e.data.tipo === 'abrir-recibos') ir('recibos');
    if (e.data && e.data.tipo === 'abrir-solicitudes') { ir('solicitudes'); actualizarSolicitudes(); }
    if (e.data && e.data.tipo === 'abrir-encuesta') abrirEncuesta(e.data.id, ctxModulos);
  });
}

async function entrar() {
  usarToken(E.sesion.token);
  E.tz = E.perfil.zona_horaria || 'America/Monterrey';
  E.sesionVencida = !!E.sesion.vencida;
  E.servidor = ((await kvGet('historial')) || {}).checadas || [];
  E.biometria = await kvGet('biometria');
  E.ultimaSync = await kvGet('ultima_sync_ms');
  E.avisos = (await bandeja()).lista;
  E.recibos = (await misRecibos()).lista;
  E.solicitudesDatos = await misSolicitudes();
  E.encuestas = await misEncuestas();
  E.gafete = await kvGet('gafete');
  await recargarLocales();
  render();
  animarVista();

  escucharEventos();
  iniciarNativo({ alRecuperarRed: () => alCambiarRed(true) });
  bio.disponible().then((d) => { E.bioDisponible = d; if (E.vista === 'perfil') render(); });
  push.estado().then((p) => { E.push = p; });
  limpiarAntiguas().catch(() => {});

  // Al abrir: sincronizar y refrescar datos del servidor
  sincronizarAhora('apertura');
  refrescarPerfil();
  actualizarRecibos();
  actualizarSolicitudes();
  actualizarEncuestas();
  actualizarGafete();
  cargarHistorial(35);
  actualizarClima();
  setInterval(tic, 1000);
  setInterval(() => { if (E.pendientes > 0 && navigator.onLine && !E.sesionVencida) sincronizarAhora('reintento'); }, 60000);
  setInterval(() => { if (!hayHoja()) render(); }, 30000);
}

function escucharEventos() {
  self.addEventListener('online', () => alCambiarRed(true));
  self.addEventListener('offline', () => alCambiarRed(false));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      sincronizarAhora('visible');
      refrescar();
    }
  });
  self.addEventListener('celioh:sync', async (e) => {
    const r = e.detail;
    E.sincronizando = false;
    if (r.error === 'sesion_vencida') E.sesionVencida = true;
    if (r.error === 'sin_red') E.enLinea = false;
    else if (!r.error) { E.enLinea = true; E.ultimaSync = Date.now(); }
    E.desfaseReloj = desfaseConocido();
    if (r.enviadas > 0 && r.motivo !== 'checada') {
      aviso(`${r.enviadas} ${r.enviadas === 1 ? 'checada enviada' : 'checadas enviadas'}.`, 'ok');
      cargarHistorial(35);
    }
    if (r.rechazadas > 0) aviso('Una checada no se pudo registrar. Revisa tu historial.', 'error', 6000);
    await refrescar();
  });
  self.addEventListener('celioh:hoja-cerrada', () => { if (E.perfil) render(); });
  self.addEventListener('celioh:avisos', (e) => {
    const antes = E.avisos.filter((a) => !a.leido_ms).length;
    E.avisos = e.detail.lista;
    if (e.detail.sin_leer > antes && E.vista !== 'avisos') aviso(`Tienes ${e.detail.sin_leer} ${e.detail.sin_leer === 1 ? 'aviso nuevo' : 'avisos nuevos'}.`, 'info');
    if (!hayHoja()) render();
  });
  raiz.addEventListener('click', alClic);
  raiz.addEventListener('submit', alEnviar);
}

async function alCambiarRed(enLinea) {
  E.enLinea = enLinea;
  render();
  if (enLinea) {
    sincronizarAhora('online');
    cargarHistorial(35);
    actualizarClima();
  }
}

function sincronizarAhora(motivo) {
  E.sincronizando = true;
  renderBanners();
  return sincronizar(motivo);
}

async function recargarLocales() {
  E.locales = await checadasDesde(Date.now() - 62 * 86400000);
  E.pendientes = await contarPendientes();
  calcular();
}

function calcular() {
  const servidor = E.servidor;
  const todos = unirEventos(E.locales, servidor);
  E.eventosHistorial = todos;
  E.eventos = todos.filter((e) => !e.anulada && Date.now() - e.ms < 3 * 86400000);
  E.jornada = estadoActual(E.eventos, Date.now(), E.tz, E.perfil.horario);
}

async function refrescar() {
  await recargarLocales();
  if (!hayHoja()) render();
  else renderBanners();
}

async function refrescarPerfil() {
  try {
    const r = await api('empleado/perfil.php');
    E.perfil = r.perfil;
    E.tz = r.perfil.zona_horaria;
    await kvSet('perfil', r.perfil);
    await recordarEmpresa(r.perfil);
    await kvSet('sesion', { ...E.sesion, expira_ms: r.expira_ms });
    E.desfaseReloj = desfaseConocido();
    // Si la credencial biométrica se borró en el servidor (p. ej. RH la restableció), se apaga aquí también
    if (E.biometria && E.biometria.tipo === 'web' && !r.perfil.webauthn.credenciales.includes(E.biometria.credencial_id)) {
      await bio.desactivar();
      E.biometria = null;
    }
    calcular();
    if (!hayHoja()) render();
  } catch (e) {
    if (e.sesionVencida) { E.sesionVencida = true; await kvSet('sesion', { ...E.sesion, vencida: true }); render(); }
  }
}

async function cargarHistorial(dias, desde, hasta) {
  if (!navigator.onLine) { E.historialCubre = false; return; }
  const hoy = fechaLocal(Date.now(), E.tz);
  desde = desde || sumarDias(hoy, -dias);
  hasta = hasta || hoy;
  E.cargandoHistorial = E.vista === 'historial';
  try {
    const r = await api(`empleado/historial.php?desde=${desde}&hasta=${hasta}`);
    const previo = (await kvGet('historial')) || { checadas: [] };
    const mapa = new Map(previo.checadas.map((c) => [c.uuid, c]));
    // Lo que el servidor manda para el rango reemplaza a lo guardado de ese rango
    for (const [k, c] of mapa) if (c.fecha_local >= desde && c.fecha_local <= hasta) mapa.delete(k);
    for (const c of r.checadas) mapa.set(c.uuid, c);
    const lista = [...mapa.values()].filter((c) => c.ocurrida_ms > Date.now() - 100 * 86400000);
    await kvSet('historial', { checadas: lista, ms: Date.now() });
    E.servidor = lista;
    E.historialCubre = true;
  } catch (e) {
    E.historialCubre = false;
    if (e.sesionVencida) E.sesionVencida = true;
  }
  E.cargandoHistorial = false;
  calcular();
  if (!hayHoja()) render();
}

async function actualizarClima() {
  let lat = E.perfil.sede && E.perfil.sede.latitud;
  let lng = E.perfil.sede && E.perfil.sede.longitud;
  if (lat == null) {
    const u = (await kvGet('ultima_ubicacion')) || (await ubicacionRapida());
    if (u) ({ lat, lng } = u);
  }
  const c = await obtenerClima(lat, lng);
  E.clima = c;
  if (E.vista === 'inicio' && !hayHoja()) render();
}

// ------------------------------------------------------------------ render
let detenerReloj = null;
function render() {
  if (!E.perfil) return;
  calcular();
  const vistas = { inicio: () => vistaInicio(E, LOGO), jornada: () => vistaJornada(E), historial: () => vistaHistorial(E), perfil: () => vistaPerfil(E), avisos: () => vistaAvisos(E), recibos: () => vistaRecibos(E), solicitudes: () => vistaSolicitudes(E), gafete: () => vistaGafete(E, LOGO) };
  const scroll = window.scrollY;
  if (detenerReloj) { detenerReloj(); detenerReloj = null; }
  raiz.innerHTML = marco(E, vistas[E.vista]());
  window.scrollTo(0, scroll);
  if (E.vista === 'gafete') detenerReloj = relojGafete(raiz, E.tz);
}

function renderBanners() {
  const cont = raiz.querySelector('.avisos-fijos');
  if (!cont) return;
  const tmp = document.createElement('div');
  tmp.innerHTML = marco(E, '');
  cont.innerHTML = tmp.querySelector('.avisos-fijos').innerHTML;
}

function tic() {
  const ahora = Date.now();
  const h = partesHora(ahora, E.tz);
  const set = (sel, v) => { const el = raiz.querySelector(sel); if (el && el.textContent !== v) el.textContent = v; };
  set('[data-reloj="hm"]', h.hm);
  set('[data-reloj="periodo"]', h.periodo);
  set('[data-reloj="fecha"]', fmtDiaMes(ahora, E.tz));
}

/** Entrada suave de la pantalla (solo al cambiar de pantalla, no en cada repintado). */
function animarVista() {
  const v = document.getElementById('vista');
  if (!v) return;
  v.classList.remove('vista--entra');
  void v.offsetWidth; // reinicia la animación
  v.classList.add('vista--entra');
}

function ir(vista) {
  if (E.vista === vista) return;
  E.vista = vista;
  render();
  animarVista();
  window.scrollTo(0, 0);
  const v = document.getElementById('vista');
  if (v) v.focus({ preventScroll: true });
  if (vista === 'historial') asegurarHistorial();
  if (vista === 'perfil') prepararPerfil();
  if (vista === 'avisos') sincronizarAvisos().catch(() => {});
  if (vista === 'recibos') actualizarRecibos();
  if (vista === 'solicitudes') actualizarSolicitudes();
  if (vista === 'gafete') actualizarGafete();
}

// ------------------------------------------------------------------ gafete
async function actualizarGafete() {
  try {
    const { gafete } = await api('empleado/gafete.php');
    const cambio = JSON.stringify(gafete) !== JSON.stringify(E.gafete);
    E.gafete = gafete;
    await kvSet('gafete', gafete);
    if (cambio && E.vista === 'gafete' && !hayHoja()) render();
  } catch { /* sin red: se usa el guardado */ }
}

// ------------------------------------------------------------------ solicitudes y encuestas
/** Lo que necesitan los módulos de solicitudes y encuestas para repintar la app. */
const ctxModulos = {
  get E() { return E; },
  alCambiar: () => { if (!hayHoja()) render(); },
};

async function actualizarSolicitudes() {
  try {
    E.solicitudesDatos = await sincronizarSolicitudes();
    if (['solicitudes', 'perfil', 'inicio'].includes(E.vista) && !hayHoja()) render();
  } catch { /* sin red: se usa la copia del teléfono */ }
}

async function actualizarEncuestas() {
  try {
    E.encuestas = await sincronizarEncuestas();
    if (E.vista === 'inicio' && !hayHoja()) render();
  } catch { /* sin red */ }
}

// ------------------------------------------------------------------ recibos de nómina
async function actualizarRecibos() {
  try {
    E.recibos = (await sincronizarRecibos()).lista;
    if ((E.vista === 'recibos' || E.vista === 'perfil') && !hayHoja()) render();
  } catch { /* sin red: se usa la copia del teléfono */ }
}

function mostrarRecibo(id) {
  const r = E.recibos.find((x) => x.id === id);
  if (!r) return;
  const h = abrirHoja(hojaRecibo(r, { enLinea: E.enLinea }), { etiqueta: 'Recibo de nómina' });
  const preparar = async (tipo) => {
    const a = h.el.querySelector(`[data-archivo="${tipo}"]`);
    if (!a) return;
    try { a.href = await enlace(id, tipo); a.removeAttribute('aria-disabled'); } catch { a.setAttribute('aria-disabled', 'true'); }
  };
  h.el.querySelectorAll('[data-archivo]').forEach((a) => {
    a.setAttribute('aria-disabled', 'true');
    a.addEventListener('click', async (e) => {
      // El enlace se firma al abrir el recibo y vence en 15 min: si ya no sirve, se pide otro
      if (!enlaceVigente(id, a.dataset.archivo)) {
        e.preventDefault();
        if (!navigator.onLine) return aviso('Conéctate a internet para abrir el archivo.', 'error');
        await preparar(a.dataset.archivo);
        aviso('Listo, tócalo de nuevo para abrirlo.', 'info');
      }
    });
  });
  if (E.enLinea) {
    preparar('pdf');
    preparar('xml');
    if (!r.visto_ms) marcarVisto(id).then((b) => { E.recibos = b.lista; }).catch(() => {});
  }
  const acuse = h.el.querySelector('[data-acuse]');
  if (acuse) acuse.addEventListener('click', async () => {
    acuse.disabled = true;
    try {
      E.recibos = (await confirmarRecibido(id)).lista;
      cerrarHoja();
      aviso('Gracias. RH verá que recibiste tu recibo.', 'ok');
    } catch (ex) {
      acuse.disabled = false;
      aviso(ex.message || 'No se pudo confirmar. Intenta con internet.', 'error');
    }
  });
}

async function asegurarHistorial() {
  const [desde, hasta] = rangoPeriodo(E.periodo, E.tz);
  const hoy = fechaLocal(Date.now(), E.tz);
  if (desde < sumarDias(hoy, -35)) await cargarHistorial(0, desde, hasta);
}

async function prepararPerfil() {
  E.push = await push.estado();
  E.bioDisponible = await bio.disponible();
  if (!E.biometria && E.bioDisponible && E.enLinea && !esNativo) {
    try { E.opcionesBio = await bio.prepararRegistro(); } catch { E.opcionesBio = null; }
  }
  if (E.vista === 'perfil' && !hayHoja()) render();
}

// ------------------------------------------------------------------ acciones
function alClic(e) {
  // Gafete: el QR se abre en grande; el resto de la tarjeta la voltea
  if (E.vista === 'gafete' && E.gafete) {
    if (e.target.closest('[data-qr-grande]')) return mostrarQrGrande(E.gafete, E.tz);
    if (e.target.closest('[data-voltear-gafete], [data-voltear]')) {
      raiz.querySelector('[data-gafete]').classList.toggle('gafete--volteado');
      return;
    }
  }
  const b = e.target.closest('button, [data-ir]');
  if (!b) return;
  if (b.dataset.ir) return ir(b.dataset.ir);
  if (b.dataset.checar) return iniciarChecada(b.dataset.checar);
  if (b.dataset.periodo) { E.periodo = b.dataset.periodo; render(); asegurarHistorial(); return; }
  if (b.dataset.detalle) return mostrarDetalle(b.dataset.detalle);
  if (b.dataset.aviso) return mostrarAviso(Number(b.dataset.aviso));
  if (b.dataset.recibo) return mostrarRecibo(Number(b.dataset.recibo));
  if (b.dataset.solicitud) return mostrarSolicitud(Number(b.dataset.solicitud), ctxModulos);
  if ('nuevaSolicitud' in b.dataset) return nuevaSolicitud(ctxModulos);
  if (b.dataset.encuesta) return abrirEncuesta(Number(b.dataset.encuesta), ctxModulos);
  switch (b.dataset.accion) {
    case 'sincronizar': return sincronizarManual();
    case 'renovar-sesion': return renovarSesion();
    case 'biometria': return alternarBiometria();
    case 'push': return alternarPush();
    case 'cerrar-sesion': return cerrarSesion();
    default:
  }
}

function iniciarChecada(tipo) {
  if (estaOcupado()) return;
  // Evitar dobles registros por toques repetidos
  const ultima = [...E.eventos].reverse().find((ev) => ev.tipo === tipo);
  if (ultima && Date.now() - ultima.ms < 3 * 60000) {
    const h = abrirHoja(`
      <div class="resultado resultado--pend">
        <div class="resultado__icono">${icono('alerta', { tam: 32 })}</div>
        <h2>Ya registraste ${esc(TIPOS[tipo].etiqueta.toLowerCase())}</h2>
        <p>Fue a las ${esc(fmtHora(ultima.ms, E.tz).replace(/\.$/, ''))}. ¿Seguro que quieres registrarla otra vez?</p>
        <div class="botones botones--columna">
          <button type="button" class="btn btn--terciario" data-accion="cerrar-hoja" autofocus>No, cancelar</button>
          <button type="button" class="btn btn--secundario" data-confirmar="1">Sí, registrar de nuevo</button>
        </div>
      </div>`, { etiqueta: 'Confirmar registro' });
    h.el.querySelector('[data-confirmar]').addEventListener('click', () => { cerrarHoja(); ejecutarChecada(tipo); });
    return;
  }
  ejecutarChecada(tipo);
}

function ejecutarChecada(tipo) {
  E.checando = true;
  checar(tipo, {
    perfil: E.perfil,
    biometria: E.biometria,
    tz: E.tz,
    alTerminar: async () => {
      E.checando = false;
      await refrescar();
      cargarHistorial(2);
    },
  });
}

async function sincronizarManual() {
  if (E.sesionVencida) return renovarSesion();
  const r = await sincronizarAhora('manual');
  if (r.error === 'sin_red') aviso('Sin conexión. Se enviará cuando tengas señal.', 'pend');
  else if (r.error === 'servidor') aviso(r.mensaje || 'El servidor no respondió.', 'error');
  else if (!r.error && r.enviadas === 0) aviso('Todo está al día.', 'ok');
}

function mostrarDetalle(uuid) {
  const ev = E.eventosHistorial.find((x) => x.uuid === uuid);
  if (!ev) return;
  const s = ev.servidor;
  const l = ev.local;
  const st = estadoRegistro(ev);
  const explica = {
    'Pendiente de envío': 'Está guardada en tu teléfono. Se enviará sola cuando tengas internet.',
    'Confirmada': 'El servidor recibió y guardó este registro.',
    'En revisión': 'Se recibió, pero Recursos Humanos la revisará (por ejemplo, por la hora del teléfono).',
    'Fuera de radio': 'Se recibió, pero la ubicación quedó fuera de tu zona de trabajo.',
    'Fuera de corte': 'Llegó después del corte de nómina. Conserva su fecha y hora original.',
    'Corregida': 'Recursos Humanos ajustó este registro. El original se conserva.',
    'Anulada': 'Recursos Humanos dejó este registro sin efecto. El original se conserva.',
    'Agregada por RH': 'Recursos Humanos agregó este registro.',
    'No se pudo registrar': (l && l.error) || 'El servidor no aceptó este registro.',
  }[st.texto] || '';
  const ver = { biometria_web: 'Face ID / huella', biometria_nativa: 'Huella o rostro', pin: 'PIN', ninguna: 'Sesión' };
  abrirHoja(`
    <div class="detalle">
      <h2>${esc(TIPOS[ev.tipo].etiqueta)}</h2>
      <p class="detalle__hora num">${esc(fmtHora(ev.ms, E.tz))}</p>
      <p>${esc(capitalizar(fmtFechaLarga(ev.ms, E.tz)))}</p>
      <span class="badge badge--${st.clase}">${icono(st.icono)}${esc(st.texto)}</span>
      <p class="texto">${esc(explica)}</p>
      <dl class="datos">
        ${s && s.ocurrida_original_ms !== s.ocurrida_ms ? `<div><dt>Hora original</dt><dd class="num">${esc(fmtHora(s.ocurrida_original_ms, E.tz))}</dd></div>` : ''}
        ${s && s.correccion ? `<div><dt>Motivo del ajuste</dt><dd>${esc(s.correccion.motivo)}</dd></div>` : ''}
        ${l && l.precision != null ? `<div><dt>Precisión GPS</dt><dd class="num">±${Math.round(l.precision)} m</dd></div>` : ''}
        ${l && l.distancia_m != null ? `<div><dt>Distancia a la sede</dt><dd class="num">${l.distancia_m} m</dd></div>` : ''}
        ${l ? `<div><dt>Verificación</dt><dd>${esc(ver[l.verificacion] || '—')}</dd></div>` : ''}
      </dl>
      <p class="ayuda">¿Algo no está bien? Pide una corrección a tu administrador.</p>
      <button type="button" class="btn btn--primario btn--ancho" data-accion="cerrar-hoja">Cerrar</button>
    </div>`, { etiqueta: 'Detalle del registro' });
}

// ------------------------------------------------------------------ avisos
async function abrirAvisoPorId(id) {
  if (!E.avisos.some((a) => a.id === id)) {
    try { E.avisos = (await sincronizarAvisos()).lista; } catch { /* sin red: se usa la copia local */ }
  }
  if (E.avisos.some((a) => a.id === id)) mostrarAviso(id);
}

function mostrarAviso(id) {
  const a = E.avisos.find((x) => x.id === id);
  if (!a) return;
  const pideEnterado = a.requiere_confirmacion && !a.confirmado_ms;
  const h = abrirHoja(`
    <article class="detalle aviso-hoja">
      ${a.animacion ? animacionHtml(a.animacion) : `<span class="aviso-hoja__ico aviso-item__ico--${a.categoria === 'correccion' ? 'corr' : a.importancia}">${icono({ correccion: 'pencil', nomina: 'receipt', solicitud: 'tree-palm', encuesta: 'clipboard-list' }[a.categoria] || 'megaphone', { tam: 26 })}</span>`}
      <h2>${esc(a.titulo)}</h2>
      <p class="aviso-hoja__meta">${esc(a.autor)} · ${esc(capitalizar(fmtFechaLarga(a.creado_ms, E.tz)))}, ${esc(fmtHora(a.creado_ms, E.tz))}</p>
      ${a.importancia === 'importante' ? `<span class="badge badge--err">${icono('triangulo')}Importante</span>` : ''}
      <p class="aviso-hoja__msg">${esc(a.mensaje)}</p>
      ${a.imagenes && a.imagenes.length ? `<div class="aviso-hoja__imgs">${a.imagenes.map((i, n) => `
        <a href="${esc(i.url)}" target="_blank" rel="noopener" aria-label="Ver imagen ${n + 1} en grande">
          <img src="${esc(i.url)}" alt="Imagen ${n + 1} del aviso" ${i.ancho ? `width="${i.ancho}" height="${i.alto}"` : ''} loading="lazy"></a>`).join('')}</div>` : ''}
      ${a.categoria === 'nomina' ? `<button type="button" class="btn btn--primario" data-ver-recibos>${icono('receipt', { tam: 20 })}<span>Ver mis recibos</span></button>` : ''}
      ${a.categoria === 'solicitud' ? `<button type="button" class="btn btn--primario" data-ver-solicitudes>${icono('tree-palm', { tam: 20 })}<span>Ver mis solicitudes</span></button>` : ''}
      ${a.categoria === 'encuesta' ? `<button type="button" class="btn btn--primario" data-contestar>${icono('clipboard-list', { tam: 20 })}<span>Contestar</span></button>` : ''}
      ${a.confirmado_ms ? `<p class="nota nota--suave">${icono('check-check', { tam: 18 })}<span>Confirmaste que lo leíste el ${esc(fmtFechaLarga(a.confirmado_ms, E.tz))}.</span></p>` : ''}
      <div class="botones botones--columna">
        ${pideEnterado ? `<button type="button" class="btn btn--primario" data-enterado autofocus>${icono('check-check', { tam: 20 })}<span>Enterado</span></button>` : ''}
        <button type="button" class="btn ${pideEnterado ? 'btn--terciario' : 'btn--primario'}" data-accion="cerrar-hoja">${pideEnterado ? 'Leer después' : 'Cerrar'}</button>
      </div>
    </article>`, { etiqueta: a.titulo });
  marcar(id).catch(() => {});
  const vr = h.el.querySelector('[data-ver-recibos]');
  if (vr) vr.addEventListener('click', () => { cerrarHoja(); ir('recibos'); });
  const vs = h.el.querySelector('[data-ver-solicitudes]');
  if (vs) vs.addEventListener('click', () => { cerrarHoja(); ir('solicitudes'); });
  const ct = h.el.querySelector('[data-contestar]');
  if (ct) ct.addEventListener('click', async () => {
    let enc = E.encuestas && [...E.encuestas.pendientes, ...E.encuestas.respondidas].find((x) => x.aviso_id === a.id);
    if (!enc) { await actualizarEncuestas(); enc = E.encuestas && [...E.encuestas.pendientes, ...E.encuestas.respondidas].find((x) => x.aviso_id === a.id); }
    cerrarHoja();
    if (enc) setTimeout(() => abrirEncuesta(enc.id, ctxModulos), 280);
    else aviso(E.enLinea ? 'Esta encuesta ya cerró.' : 'Necesitas internet para abrir la encuesta.', 'info');
  });
  const b = h.el.querySelector('[data-enterado]');
  if (b) b.addEventListener('click', async () => {
    await marcar(id, { confirmar: true });
    cerrarHoja();
    aviso(E.enLinea ? 'Gracias. RH verá que estás enterado.' : 'Listo. Se registrará cuando tengas señal.', 'ok');
  });
}

async function alternarBiometria() {
  try {
    if (E.biometria) {
      await bio.desactivar();
      E.biometria = null;
      aviso('Face ID / huella desactivado.', 'info');
    } else {
      if (!esNativo && !E.opcionesBio) {
        aviso(E.enLinea ? 'Preparando… toca de nuevo en un momento.' : 'Necesitas internet para activar la biometría.', 'pend');
        prepararPerfil();
        return;
      }
      await bio.registrar(E.perfil.empleado.id, E.opcionesBio);
      E.opcionesBio = null;
      E.biometria = await kvGet('biometria');
      aviso('Listo: confirmarás tu identidad con tu rostro o huella al checar.', 'ok');
    }
  } catch (e) {
    E.opcionesBio = null;
    if (e.name !== 'NotAllowedError') aviso(e.message || 'No se pudo activar la biometría.', 'error', 6000);
    prepararPerfil();
  }
  render();
}

async function alternarPush() {
  try {
    if (E.push === 'activo') {
      await push.desactivar();
      aviso('Recordatorios desactivados.', 'info');
    } else {
      await push.activar(E.perfil.push.vapid_publica);
      aviso('Te avisaremos el día del corte si tienes checadas sin enviar.', 'ok');
    }
  } catch (e) {
    aviso(e.message || 'No se pudieron activar las notificaciones.', 'error', 6000);
  }
  E.push = await push.estado();
  render();
}

function renovarSesion() {
  const h = abrirHoja(`
    <form class="detalle" data-form="renovar" novalidate>
      <h2>Ingresa tu PIN</h2>
      <p class="texto">Tu sesión venció. Con tu PIN se renueva y se envían tus checadas guardadas.</p>
      <label class="campo">
        <span class="campo__etiqueta">PIN</span>
        <input class="campo__input campo__input--pin" name="pin" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="current-password" required autofocus>
      </label>
      <p class="campo__error" role="alert"></p>
      <button type="submit" class="btn btn--primario btn--ancho">Continuar</button>
    </form>`, { etiqueta: 'Renovar sesión' });
  h.el.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const pin = e.target.pin.value;
    const err = e.target.querySelector('.campo__error');
    try {
      const r = await api('empleado/login.php', {
        metodo: 'POST', token: null,
        cuerpo: { empresa: await kvGet('empresa'), numero: await kvGet('numero'), pin },
      });
      if (r.perfil.empleado.id !== E.perfil.empleado.id) throw new Error('Ese PIN pertenece a otra cuenta.');
      await guardarSesion(r, pin);
      cerrarHoja();
      aviso('Sesión renovada. Enviando tus checadas…', 'ok');
      sincronizarAhora('renovada');
    } catch (ex) {
      err.textContent = ex.message;
    }
  });
}

async function guardarSesion(r, pin) {
  E.sesion = { token: r.token, expira_ms: r.expira_ms, empleado_id: r.perfil.empleado.id };
  E.perfil = r.perfil;
  E.tz = r.perfil.zona_horaria;
  E.sesionVencida = false;
  usarToken(r.token);
  await kvSet('sesion', E.sesion);
  await kvSet('perfil', r.perfil);
  await recordarEmpresa(r.perfil);
  await bio.guardarPinLocal(pin);
}

/** Si RH cambió el código de empresa, el teléfono guarda el nuevo para renovar la sesión. */
async function recordarEmpresa(perfil) {
  const codigo = perfil && perfil.organizacion && perfil.organizacion.codigo;
  if (codigo) await kvSet('empresa', codigo);
}

async function cerrarSesion() {
  if (E.pendientes > 0) {
    abrirHoja(`
      <div class="resultado resultado--error">
        <div class="resultado__icono">${icono('cloud-upload', { tam: 32 })}</div>
        <h2>Aún tienes checadas sin enviar</h2>
        <p>Conéctate a internet y espera a que se envíen antes de cerrar sesión, o se perderían.</p>
        <button type="button" class="btn btn--primario btn--ancho" data-accion="cerrar-hoja">Entendido</button>
      </div>`, { etiqueta: 'No se puede cerrar sesión' });
    return;
  }
  const h = abrirHoja(`
    <div class="detalle">
      <h2>¿Cerrar sesión?</h2>
      <p class="texto">Para volver a entrar necesitarás internet, tu número de empleado y tu PIN.</p>
      <div class="botones botones--columna">
        <button type="button" class="btn btn--peligro" data-confirmar="1">Cerrar sesión</button>
        <button type="button" class="btn btn--terciario" data-accion="cerrar-hoja" autofocus>Cancelar</button>
      </div>
    </div>`, { etiqueta: 'Cerrar sesión' });
  h.el.querySelector('[data-confirmar]').addEventListener('click', async () => {
    try { await api('empleado/perfil.php', { metodo: 'POST', cuerpo: { accion: 'cerrar_sesion' }, timeout: 5000 }); } catch { /* sin red */ }
    try { await push.desactivar(); } catch { /* */ }
    await borrarSesionLocal();
    await vaciarChecadas();
    location.replace(location.pathname);
  });
}

// ------------------------------------------------------------------ login
async function mostrarLogin(datos = {}) {
  const empresa = datos.empresa ?? ((await kvGet('empresa')) || self.CELIOH.EMPRESA || '');
  const numero = datos.numero ?? ((await kvGet('numero')) || '');
  raiz.innerHTML = vistaLogin({ empresa, numero, error: datos.error, cargando: datos.cargando, enLinea: navigator.onLine }, LOGO);
  const form = raiz.querySelector('form');
  const vacio = [...form.querySelectorAll('input')].find((i) => !i.value);
  if (vacio && !datos.cargando) vacio.focus();
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(form);
    const d = { empresa: String(f.get('empresa')).trim().toLowerCase(), numero: String(f.get('numero')).trim(), pin: String(f.get('pin')) };
    if (!d.empresa || !d.numero || !/^\d{4,6}$/.test(d.pin)) {
      return mostrarLogin({ ...d, error: 'Escribe el código de empresa, tu número y un PIN de 4 a 6 dígitos.' });
    }
    mostrarLogin({ ...d, cargando: true });
    try {
      const r = await api('empleado/login.php', { metodo: 'POST', token: null, cuerpo: d });
      await kvSet('empresa', d.empresa);
      await kvSet('numero', d.numero);
      await guardarSesion(r, d.pin);
      await persistir();
      await entrar();
    } catch (ex) {
      mostrarLogin({ ...d, error: ex.sinRed ? 'Sin conexión. Necesitas internet para iniciar sesión la primera vez.' : ex.message });
    }
  }, { once: true });
  self.addEventListener('online', () => { if (!E.perfil) mostrarLogin(); }, { once: true });
}

function alEnviar() { /* los formularios manejan su propio submit */ }

iniciar().then(despuesDeArrancar, (e) => {
  console.error(e);
  raiz.innerHTML = `<main class="instalar"><h1>No se pudo iniciar Celioh.</h1><p>${esc(e.message)}</p></main>`;
}).finally(terminarArranque);
