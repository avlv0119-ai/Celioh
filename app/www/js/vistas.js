// Plantillas de las pantallas. Funciones puras: reciben el estado y devuelven HTML.
// Todo texto que venga del servidor pasa por esc().

import { icono } from './iconos.js';
import {
  esc, fmtHora, fmtDiaMes, fmtFechaLarga, fmtFechaCorta, fmtDuracion, fmtDuracionLarga, fmtRelativo,
  fechaLocal, partesHora, minutosLocal, hora12, NOMBRE_DIA, sumarDias, diaSemana,
} from './ui.js';
import { TIPOS, evaluarEntrada, duracionProgramada, calcularJornadas, turnoDelDia, agruparSemana, etiquetaDias } from './jornada.js';
import { momentoDelDia } from './clima.js';
import { encuestaDestacada } from './encuestas.js';
import { tarjetaGafete } from './gafete.js';

export const iniciales = (nombre) => nombre.replace(/\(.*?\)/g, '').trim().split(/\s+/).slice(0, 2).map((p) => p[0]).join('').toUpperCase();
const primerNombre = (nombre) => nombre.replace(/\(.*?\)/g, '').trim().split(/\s+/)[0];

// ------------------------------------------------------------------ estado de un registro
export function estadoRegistro(ev) {
  const s = ev.servidor;
  const l = ev.local;
  if (s && s.banderas.anulada) return { clase: 'off', icono: 'ban', texto: 'Anulada' };
  if (l && l.estado === 'pendiente' && !s) return { clase: 'pend', icono: 'cloud-upload', texto: 'Pendiente de envío' };
  if (l && l.estado === 'rechazada' && !s) return { clase: 'err', icono: 'alerta', texto: 'No se pudo registrar' };
  const b = (s && s.banderas) || (l && l.banderas) || {};
  if (b.sospechosa) return { clase: 'err', icono: 'alerta', texto: 'En revisión' };
  if (b.fuera_radio) return { clase: 'late', icono: 'map-pin', texto: 'Fuera de radio' };
  if (b.fuera_de_corte) return { clase: 'pend', icono: 'calendar-clock', texto: 'Fuera de corte' };
  if (s && s.banderas.corregida) return { clase: 'neutral', icono: 'pencil', texto: 'Corregida' };
  if (s && s.banderas.agregada) return { clase: 'neutral', icono: 'pencil', texto: 'Agregada por RH' };
  return { clase: 'ok', icono: 'circle-check', texto: 'Confirmada' };
}

const badge = (e) => `<span class="badge badge--${e.clase}">${icono(e.icono)}${esc(e.texto)}</span>`;

export function itemRegistro(ev, tz) {
  const t = TIPOS[ev.tipo];
  const e = estadoRegistro(ev);
  return `
    <li>
      <button type="button" class="registro" data-detalle="${esc(ev.uuid)}">
        <span class="registro__ico registro__ico--${ev.tipo}">${icono(t.icono, { tam: 20 })}</span>
        <span class="registro__txt">
          <strong>${esc(t.etiqueta)}</strong>
          <span class="num">${esc(fmtHora(ev.ms, tz))}</span>
        </span>
        ${badge(e)}
      </button>
    </li>`;
}

// ------------------------------------------------------------------ marco general
export function marco(E, contenido) {
  const nav = [
    ['inicio', 'house', 'Inicio'],
    ['jornada', 'clock', 'Mi jornada'],
    ['historial', 'calendar', 'Historial'],
    ['perfil', 'user', 'Perfil'],
  ];
  return `
    <div class="app">
      <div class="avisos-fijos">${banners(E)}</div>
      <main id="vista" class="vista vista--${E.vista}" tabindex="-1">${contenido}</main>
      <nav class="nav" aria-label="Principal">
        ${nav.map(([id, ico, txt]) => `
          <button type="button" class="nav__item" data-ir="${id}" ${E.vista === id ? 'aria-current="page"' : ''}>
            ${icono(ico, { tam: 24 })}<span>${txt}</span>
          </button>`).join('')}
      </nav>
    </div>`;
}

function banners(E) {
  let html = '';
  if (E.pendientes > 0) {
    const n = E.pendientes;
    html += `
      <div class="banner banner--rojo" role="status">
        ${icono('cloud-upload', { tam: 22 })}
        <p>Tienes <strong>${n} ${n === 1 ? 'checada' : 'checadas'} sin enviar</strong>. Conéctate a internet.</p>
        ${E.enLinea && !E.sesionVencida ? `<button type="button" class="banner__btn" data-accion="sincronizar" ${E.sincronizando ? 'disabled' : ''}>
          ${E.sincronizando ? icono('loader', { tam: 18, clase: 'spin' }) : icono('refresh-cw', { tam: 18 })}<span>Enviar</span></button>` : ''}
      </div>`;
  }
  if (E.sesionVencida) {
    html += `
      <div class="banner banner--lavanda" role="status">
        ${icono('key-round', { tam: 22 })}
        <p>Tu sesión venció. Ingresa tu PIN para enviar tus checadas.</p>
        <button type="button" class="banner__btn" data-accion="renovar-sesion"><span>Ingresar PIN</span></button>
      </div>`;
  }
  if (E.perfil && E.perfil.empleado && E.perfil.empleado.modalidad === 'sitio' && !E.perfil.sede) {
    html += `
      <div class="banner banner--sol" role="status">
        ${icono('map-pin', { tam: 22 })}
        <p>Aún no tienes sede asignada. Pide a RH que te la asigne para poder checar.</p>
      </div>`;
  }
  if (Math.abs(E.desfaseReloj) > 5 * 60000) {
    html += `
      <div class="banner banner--sol" role="status">
        ${icono('clock', { tam: 22 })}
        <p>La hora de tu teléfono está desfasada ${Math.round(Math.abs(E.desfaseReloj) / 60000)} min. Activa «Fecha y hora automáticas».</p>
      </div>`;
  }
  return html;
}

export function conexion(E) {
  return E.enLinea
    ? `<span class="conexion conexion--si">${icono('wifi', { tam: 16 })}<span>En línea</span></span>`
    : `<span class="conexion conexion--no">${icono('wifi-off', { tam: 16 })}<span>Sin conexión</span></span>`;
}

// ------------------------------------------------------------------ Inicio
export function vistaInicio(E, logo) {
  const { perfil, tz } = E;
  const ahora = Date.now();
  const st = E.jornada;
  const nombre = primerNombre(perfil.empleado.nombre);
  const subtitulo = {
    sin_iniciar: 'Qué bueno verte de nuevo.',
    trabajando: 'Tu jornada va en marcha.',
    comida: 'Buen provecho. Aquí te esperamos.',
    terminada: 'Jornada terminada. ¡Buen descanso!',
  }[st.estado];
  const hoy = fechaLocal(ahora, tz);
  const registrosHoy = registrosDeHoy(E, hoy);
  const horasHoy = sumaHorasHoy(E, hoy);
  const punt = puntualidad(E, hoy);

  return `
    <header class="encabezado">
      <span class="logo" role="img" aria-label="Celioh.">${logo}</span>
      <div class="encabezado__der">
        ${botonCampana(E)}
        <button type="button" class="avatar" data-ir="perfil" aria-label="Perfil de ${esc(perfil.empleado.nombre)}">${esc(iniciales(perfil.empleado.nombre))}</button>
      </div>
    </header>

    <p class="estado-red">${conexion(E)}<span>Sincronizado ${esc(fmtRelativo(E.ultimaSync).toLowerCase())}</span></p>

    <section class="saludo">
      <div class="saludo__fila">
        <h1>Hola, ${esc(nombre)}</h1>
        <button type="button" class="saludo__gafete" data-ir="gafete" aria-label="Ver mi gafete">${icono('user-check', { tam: 20 })}<span>Gafete</span></button>
      </div>
      <p>${subtitulo}</p>
    </section>

    ${avisoDestacado(E)}
    ${encuestaDestacada(E)}

    ${tarjetaCielo(E, ahora)}

    <section class="acciones" aria-label="Registrar asistencia">
      ${botonesAccion(E)}
    </section>

    <section class="tarjeta" aria-labelledby="t-jornada">
      <div class="tarjeta__cab">
        <h2 id="t-jornada">Mi jornada</h2>
        ${estadoJornadaBadge(st.estado)}
      </div>
      <div class="mosaico">
        <div class="tile tile--lavanda">
          <span class="tile__ico">${icono('clock', { tam: 22 })}</span>
          <span class="tile__txt"><span>Horas hoy</span><strong class="num" data-vivo="horas-hoy">${fmtDuracion(horasHoy)}</strong></span>
        </div>
        <div class="tile tile--sol">
          <span class="tile__ico">${icono(punt.icono, { tam: 22 })}</span>
          <span class="tile__txt"><span>${esc(punt.etiqueta)}</span><strong>${esc(punt.valor)}</strong></span>
        </div>
      </div>
      <h3 class="subtitulo">Registros de hoy</h3>
      ${registrosHoy.length
        ? `<ul class="registros">${registrosHoy.map((ev) => itemRegistro(ev, tz)).join('')}</ul>`
        : `<p class="vacio">${icono('calendar-check', { tam: 20 })} Aún no tienes registros hoy.</p>`}
      <button type="button" class="fila-enlace" data-ir="historial">
        <span class="fila-enlace__ico">${icono('calendar', { tam: 20 })}</span>
        <span>Historial</span>
        ${icono('chevron-right', { tam: 20 })}
      </button>
      <button type="button" class="fila-enlace" data-ir="solicitudes">
        <span class="fila-enlace__ico">${icono('tree-palm', { tam: 20 })}</span>
        <span>Vacaciones y permisos${saldoTxt(E)}</span>
        ${icono('chevron-right', { tam: 20 })}
      </button>
    </section>`;
}

/** « · 12 días» con el saldo de vacaciones guardado, si lo hay. */
function saldoTxt(E) {
  const v = E.solicitudesDatos && E.solicitudesDatos.vacaciones;
  if (!v || v.sin_fecha_ingreso) return '';
  const n = String(v.disponible).replace(/\.0$/, '');
  return ` <span class="fila-enlace__extra">${n} ${v.disponible === 1 ? 'día' : 'días'}</span>`;
}

function tarjetaCielo(E, ahora) {
  const { tz, perfil, clima } = E;
  const momento = momentoDelDia(minutosLocal(ahora, tz));
  const h = partesHora(ahora, tz);
  const lugar = perfil.sede ? (perfil.sede.ciudad || perfil.sede.nombre)
    : perfil.empleado && perfil.empleado.modalidad === 'sitio' ? 'Sin sede asignada' : 'Home office';
  return `
    <section class="cielo cielo--${momento}" aria-label="Hora y clima">
      <div class="cielo__info">
        <p class="cielo__fecha" data-reloj="fecha">${esc(fmtDiaMes(ahora, tz))}</p>
        <p class="cielo__hora"><span class="num" data-reloj="hm">${esc(h.hm)}</span><span class="cielo__periodo" data-reloj="periodo">${esc(h.periodo)}</span></p>
        <p class="cielo__lugar">${icono('map-pin', { tam: 18 })}<span>${esc(lugar)}</span></p>
      </div>
      <div class="cielo__clima">
        ${clima
          ? `${icono(clima.icono, { tam: 40, trazo: 1.5 })}<span>${esc(clima.etiqueta)} ${clima.temperatura}°</span>`
          : `${icono(momento === 'noche' ? 'moon' : 'cloud-sun', { tam: 40, trazo: 1.5 })}<span>Clima no disponible</span>`}
      </div>
      <svg class="cielo__olas" viewBox="0 0 400 120" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id="ola1" x1="0" x2="1"><stop offset="0" stop-color="#C9C6EE" stop-opacity=".55"/><stop offset="1" stop-color="#B7B4E8" stop-opacity=".35"/></linearGradient>
          <linearGradient id="ola2" x1="0" x2="1"><stop offset="0" stop-color="#FFFFFF" stop-opacity=".10"/><stop offset=".6" stop-color="#ECE7B3" stop-opacity=".45"/><stop offset="1" stop-color="#FFFFFF" stop-opacity=".2"/></linearGradient>
        </defs>
        <path d="M0 70 C 80 40, 150 95, 240 70 S 360 35, 400 55 L400 120 L0 120 Z" fill="url(#ola1)"/>
        <path d="M0 96 C 90 76, 170 118, 260 96 S 360 78, 400 88 L400 120 L0 120 Z" fill="url(#ola2)"/>
      </svg>
    </section>`;
}

export function botonesAccion(E) {
  const st = E.jornada;
  const ocupado = E.checando;
  const secundarias = st.acciones.filter((a) => a !== st.principal);
  const p = TIPOS[st.principal];
  return `
    <button type="button" class="cta" data-checar="${st.principal}" ${ocupado ? 'disabled aria-busy="true"' : ''}>
      ${icono(st.principal === 'entrada' ? 'clock' : p.icono, { tam: 28 })}
      <span>${esc(p.accion)}</span>
      ${icono('arrow-right', { tam: 26 })}
    </button>
    ${secundarias.map((a) => `
      <button type="button" class="btn btn--secundario btn--ancho" data-checar="${a}" ${ocupado ? 'disabled' : ''}>
        ${icono(TIPOS[a].icono, { tam: 22 })}<span>${esc(TIPOS[a].accion)}</span>
      </button>`).join('')}
    ${st.estado === 'terminada' ? '<p class="ayuda">¿Vas a trabajar otro turno hoy? Puedes registrar una nueva entrada.</p>' : ''}`;
}

function estadoJornadaBadge(estado) {
  const m = {
    sin_iniciar: ['neutral', 'circle-dot', 'Sin iniciar'],
    trabajando: ['ok', 'timer', 'En jornada'],
    comida: ['pend', 'utensils', 'En comida'],
    terminada: ['neutral', 'circle-check', 'Terminada'],
  }[estado];
  return `<span class="badge badge--${m[0]}">${icono(m[1])}${m[2]}</span>`;
}

/** Registros de hoy + los de una jornada abierta que empezó ayer (turno nocturno). */
function registrosDeHoy(E, hoy) {
  const abierta = E.jornada.estado !== 'sin_iniciar' && E.jornada.estado !== 'terminada' ? E.jornada.jornada : null;
  const desde = abierta ? Math.min(abierta.inicio_ms, Date.now()) : Infinity;
  return E.eventos.filter((ev) => fechaLocal(ev.ms, E.tz) === hoy || ev.ms >= desde);
}

function sumaHorasHoy(E, hoy) {
  return E.jornada.jornadas.filter((j) => j.fecha === hoy || j.abierta).reduce((s, j) => s + j.trabajado_ms, 0);
}

function puntualidad(E, hoy) {
  const h = E.perfil.horario;
  if (!h) return { etiqueta: 'Horario', valor: 'Sin asignar', icono: 'calendar' };
  const j = E.jornada.jornadas.find((x) => evaluarEntrada(x.inicio_ms, E.tz, h).fecha === hoy) || (E.jornada.jornada && E.jornada.jornada.abierta ? E.jornada.jornada : null);
  if (!j) return { etiqueta: 'Llegada a tiempo', valor: '—', icono: 'circle-check' };
  const ev = evaluarEntrada(j.inicio_ms, E.tz, h);
  if (ev.aTiempo) return { etiqueta: 'Llegada a tiempo', valor: 'Sí', icono: 'circle-check' };
  return { etiqueta: 'Retardo', valor: `${ev.diffMin} min`, icono: 'clock' };
}

// ------------------------------------------------------------------ Avisos
export function botonCampana(E) {
  const n = E.avisos.filter((a) => !a.leido_ms).length;
  return `<button type="button" class="campana" data-ir="avisos" aria-label="Avisos${n ? `, ${n} sin leer` : ''}">
    ${icono(n ? 'bell-ring' : 'bell', { tam: 22 })}${n ? `<span class="campana__num">${n > 9 ? '9+' : n}</span>` : ''}</button>`;
}

function avisoDestacado(E) {
  const a = E.avisos.find((x) => (x.requiere_confirmacion && !x.confirmado_ms) || (x.importancia === 'importante' && !x.leido_ms));
  if (!a) return '';
  return `
    <button type="button" class="aviso-destacado" data-aviso="${a.id}">
      <span class="aviso-destacado__ico">${icono('megaphone', { tam: 22 })}</span>
      <span class="aviso-destacado__txt">
        <span class="aviso-destacado__etiqueta">${a.requiere_confirmacion && !a.confirmado_ms ? 'Aviso · confirma que lo leíste' : 'Aviso importante'}</span>
        <strong>${esc(a.titulo)}</strong>
      </span>
      ${icono('chevron-right', { tam: 22 })}
    </button>`;
}

// ------------------------------------------------------------------ recibos de nómina
export const dinero = (n) => new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(n || 0);
export const fechaYmd = (ymd, opc = { day: 'numeric', month: 'short', year: 'numeric' }) => new Intl.DateTimeFormat('es-MX', { ...opc, timeZone: 'UTC' })
  .format(new Date(`${ymd}T12:00:00Z`)).replace(/\./g, '');
export const periodoRecibo = (r) => `${fechaYmd(r.periodo_inicio, { day: 'numeric', month: 'short' })} – ${fechaYmd(r.periodo_fin)}`;

export function vistaRecibos(E) {
  const lista = E.recibos || [];
  const nuevos = lista.filter((r) => !r.visto_ms).length;
  return `
    <header class="cabecera cabecera--volver">
      <button type="button" class="volver" data-ir="perfil" aria-label="Volver a Perfil">${icono('arrow-left', { tam: 22 })}</button>
      <div><h1>Recibos de nómina</h1><p>${nuevos ? `${nuevos} ${nuevos === 1 ? 'recibo nuevo' : 'recibos nuevos'}` : 'Tus recibos timbrados'}</p></div>
    </header>
    ${!E.enLinea ? `<p class="nota nota--suave">${icono('wifi-off', { tam: 18 })}<span>Sin conexión: ves tus recibos guardados. Para abrir el PDF o el XML necesitas internet.</span></p>` : ''}
    ${lista.length ? `<ul class="recibos">${lista.map((r) => `
      <li>
        <button type="button" class="recibo-item ${r.visto_ms ? '' : 'recibo-item--nuevo'}" data-recibo="${r.id}">
          <span class="recibo-item__ico">${icono('receipt', { tam: 22 })}</span>
          <span class="recibo-item__txt">
            <strong>${esc(periodoRecibo(r))}</strong>
            <span>Pagado el ${esc(fechaYmd(r.fecha_pago, { day: 'numeric', month: 'long' }))}${r.tipo_nomina === 'E' ? ' · Extraordinaria' : ''}</span>
            <span class="recibo-item__meta">${!r.visto_ms ? `<span class="badge badge--pend">${icono('mail')}Nuevo</span>`
              : r.acuse_ms ? `<span class="badge badge--ok">${icono('check-check')}Recibido</span>` : ''}</span>
          </span>
          <span class="recibo-item__neto num">${esc(dinero(r.neto))}</span>
        </button>
      </li>`).join('')}</ul>`
    : `<p class="vacio">${icono('receipt', { tam: 22 })} Aún no tienes recibos. Aquí aparecerán cuando RH los suba.</p>`}`;
}

/** Contenido de la hoja de un recibo (detalle con percepciones y deducciones). */
export function hojaRecibo(r, { enLinea }) {
  const d = r.detalle || {};
  const lista = (titulo, items, total, signo = '') => items && items.length ? `
    <section class="recibo-hoja__seccion">
      <h3>${titulo}</h3>
      <dl class="datos">${items.map((x) => `<div><dt>${esc(x.concepto || x.clave)}</dt><dd class="num">${signo}${esc(dinero(x.importe))}</dd></div>`).join('')}
        <div class="datos__total"><dt>Total</dt><dd class="num">${signo}${esc(dinero(total))}</dd></div></dl>
    </section>` : '';
  return `
    <article class="detalle recibo-hoja">
      <span class="aviso-hoja__ico">${icono('receipt', { tam: 26 })}</span>
      <h2>Recibo de nómina</h2>
      <p class="aviso-hoja__meta">${esc(periodoRecibo(r))} · pagado el ${esc(fechaYmd(r.fecha_pago, { day: 'numeric', month: 'long', year: 'numeric' }))}</p>
      <div class="recibo-hoja__neto"><span>Neto pagado</span><strong class="num">${esc(dinero(r.neto))}</strong>
        ${r.dias_pagados ? `<small>${esc(String(+r.dias_pagados))} días pagados</small>` : ''}</div>
      ${lista('Percepciones', d.percepciones, r.percepciones)}
      ${lista('Otros pagos', (d.otros_pagos || []).filter((x) => x.importe > 0), r.otros_pagos)}
      ${lista('Deducciones', d.deducciones, r.deducciones, '−')}
      <dl class="datos recibo-hoja__fiscal">
        <div><dt>Empresa</dt><dd>${esc(r.emisor.nombre || r.emisor.rfc)}</dd></div>
        <div><dt>Folio fiscal</dt><dd class="mono">${esc(r.uuid)}</dd></div>
      </dl>
      <div class="botones botones--columna">
        ${r.tiene_pdf ? `<a class="btn btn--primario" data-archivo="pdf" href="#" target="_blank" rel="noopener">${icono('file-text', { tam: 20 })}<span>Ver PDF</span></a>` : ''}
        <a class="btn btn--terciario" data-archivo="xml" href="#" target="_blank" rel="noopener">${icono('file-code', { tam: 20 })}<span>Descargar XML</span></a>
        ${r.acuse_ms
          ? `<p class="nota nota--suave">${icono('check-check', { tam: 18 })}<span>Confirmaste que lo recibiste el ${esc(new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'long' }).format(r.acuse_ms))}.</span></p>`
          : `<button type="button" class="btn btn--secundario" data-acuse ${enLinea ? '' : 'disabled'}>${icono('check-check', { tam: 20 })}<span>Confirmo que recibí mi recibo</span></button>`}
        ${enLinea ? '' : `<p class="ayuda">Sin conexión: conéctate para abrir el PDF, el XML o confirmar.</p>`}
        <button type="button" class="btn btn--terciario" data-accion="cerrar-hoja">Cerrar</button>
      </div>
    </article>`;
}

export function vistaAvisos(E) {
  const lista = E.avisos;
  const sinLeer = lista.filter((a) => !a.leido_ms).length;
  return `
    <header class="cabecera cabecera--volver">
      <button type="button" class="volver" data-ir="inicio" aria-label="Volver a Inicio">${icono('arrow-left', { tam: 22 })}</button>
      <div><h1>Avisos</h1><p>${sinLeer ? `${sinLeer} sin leer` : 'Estás al día'}</p></div>
    </header>
    ${!E.enLinea ? `<p class="nota nota--suave">${icono('wifi-off', { tam: 18 })}<span>Sin conexión: ves los avisos guardados en tu teléfono. Lo que leas se registrará al volver la señal.</span></p>` : ''}
    ${lista.length ? `<ul class="avisos">${lista.map((a) => `
      <li>
        <button type="button" class="aviso-item ${a.leido_ms ? '' : 'aviso-item--nuevo'}" data-aviso="${a.id}">
          <span class="aviso-item__ico aviso-item__ico--${a.categoria === 'correccion' ? 'corr' : a.importancia}">${icono(a.categoria === 'correccion' ? 'pencil' : a.categoria === 'nomina' ? 'receipt' : 'megaphone', { tam: 20 })}</span>
          <span class="aviso-item__txt">
            <span class="aviso-item__cab"><strong>${esc(a.titulo)}</strong>${a.leido_ms ? '' : '<span class="punto-nuevo" aria-label="Sin leer"></span>'}</span>
            <span class="aviso-item__msg">${esc(a.mensaje)}</span>
            ${a.imagenes && a.imagenes.length ? `<span class="aviso-item__imgs">${a.imagenes.slice(0, 3).map((i) => `<img src="${esc(i.url)}" alt="" loading="lazy">`).join('')}${a.imagenes.length > 3 ? `<span class="aviso-item__mas">+${a.imagenes.length - 3}</span>` : ''}</span>` : ''}
            <span class="aviso-item__meta">${esc(fmtRelativo(a.creado_ms))}${a.importancia === 'importante' ? ` · <span class="badge badge--err">${icono('triangulo')}Importante</span>` : ''}${a.requiere_confirmacion ? (a.confirmado_ms ? ` · <span class="badge badge--ok">${icono('check-check')}Enterado</span>` : ` · <span class="badge badge--pend">${icono('check-check')}Confirma que lo leíste</span>`) : ''}</span>
          </span>
        </button>
      </li>`).join('')}</ul>` : `<p class="vacio">${icono('inbox', { tam: 22 })} No tienes avisos.</p>`}`;
}

// ------------------------------------------------------------------ Mi jornada
export function vistaJornada(E) {
  const { perfil, tz } = E;
  const st = E.jornada;
  const j = st.jornada;
  const h = perfil.horario;
  const tiempos = {};
  if (j) for (const ev of j.eventos) if (!tiempos[ev.tipo]) tiempos[ev.tipo] = ev.ms;
  const pasos = ['entrada', 'salida_comer', 'regreso_comer', 'salida'];
  const salioSinComer = j && tiempos.salida && !tiempos.salida_comer;
  const programado = duracionProgramada(h, j && h ? evaluarEntrada(j.inicio_ms, tz, h).fecha : fechaLocal(Date.now(), tz));
  const trabajado = j ? j.trabajado_ms : 0;
  const restante = programado != null ? programado - trabajado : null;
  const ent = j && h ? evaluarEntrada(j.inicio_ms, tz, h) : null;

  return `
    <header class="cabecera">
      <h1>Mi jornada</h1>
      <p>${esc(capitalizar(fmtFechaLarga(Date.now(), tz)))}</p>
    </header>

    <section class="tarjeta">
      <div class="tarjeta__cab"><h2>Estado</h2>${estadoJornadaBadge(st.estado)}</div>
      <ol class="linea">
        ${pasos.map((t) => {
          const ms = tiempos[t];
          const omitido = !ms && (t === 'salida_comer' || t === 'regreso_comer') && salioSinComer;
          const actual = !ms && !omitido && st.acciones.includes(t) && st.principal === t;
          return `
            <li class="linea__paso ${ms ? 'linea__paso--hecho' : ''} ${actual ? 'linea__paso--actual' : ''}">
              <span class="linea__punto">${icono(ms ? 'check' : TIPOS[t].icono, { tam: 18, trazo: ms ? 2.25 : 1.75 })}</span>
              <span class="linea__txt"><strong>${TIPOS[t].etiqueta}</strong>
                <span class="num">${ms ? esc(fmtHora(ms, tz)) : omitido ? 'Sin comida registrada' : actual ? 'Siguiente' : '—'}</span></span>
            </li>`;
        }).join('')}
      </ol>
    </section>

    <section class="mosaico mosaico--4" aria-label="Resumen">
      <div class="dato"><span>Horas trabajadas</span><strong class="num" data-vivo="trabajado">${fmtDuracion(trabajado)}</strong></div>
      <div class="dato"><span>Tiempo restante</span><strong class="num">${restante == null ? '—' : restante <= 0 ? 'Completa' : fmtDuracion(restante)}</strong></div>
      <div class="dato"><span>Comida</span><strong class="num">${j && j.comida_ms ? fmtDuracionLarga(j.comida_ms) : '—'}</strong></div>
      <div class="dato"><span>Puntualidad</span><strong>${!ent ? '—' : ent.aTiempo ? 'A tiempo' : `Retardo ${ent.diffMin} min`}</strong></div>
    </section>

    <section class="acciones">${botonesAccion(E)}</section>

    <section class="tarjeta">
      <div class="tarjeta__cab"><h2>Mi horario</h2>${icono('calendar-clock', { tam: 22 })}</div>
      ${h ? `
        <dl class="datos">
          <div><dt>Turno</dt><dd>${esc(h.nombre)}</dd></div>
          ${agruparSemana(h).map((g) => `<div><dt>${etiquetaDias(g.dias)}</dt><dd>${esc(hora12(g.entrada))} – ${esc(hora12(g.salida))}${g.salida <= g.entrada ? ' (día siguiente)' : ''}<span class="datos__sub">${g.comida_min ? `Comida ${g.comida_min} min` : 'Sin comida'}</span></dd></div>`).join('')}
          <div><dt>Tolerancia</dt><dd>${h.tolerancia_min} min</dd></div>
        </dl>
        ${proximoTurno(h, tz)}`
        : '<p class="vacio">No tienes un horario asignado. Puedes checar igual; tu administrador lo asignará.</p>'}
    </section>`;
}

function proximoTurno(h, tz) {
  const hoy = fechaLocal(Date.now(), tz);
  for (let i = 0; i < 8; i++) {
    const f = sumarDias(hoy, i);
    const t = turnoDelDia(h, diaSemana(f));
    if (t) {
      const etiqueta = i === 0 ? 'Hoy' : i === 1 ? 'Mañana' : NOMBRE_DIA[diaSemana(f)];
      return `<p class="nota nota--suave">${icono('calendar', { tam: 18 })}<span>Próximo turno: <strong>${etiqueta}</strong>, ${esc(hora12(t.entrada))} a ${esc(hora12(t.salida))}</span></p>`;
    }
  }
  return '';
}

// ------------------------------------------------------------------ Historial
export const PERIODOS = {
  semana: 'Esta semana',
  semana_pasada: 'Semana pasada',
  mes: 'Este mes',
  mes_pasado: 'Mes pasado',
};

export function rangoPeriodo(periodo, tz) {
  const hoy = fechaLocal(Date.now(), tz);
  const lunes = sumarDias(hoy, 1 - diaSemana(hoy));
  if (periodo === 'semana') return [lunes, hoy];
  if (periodo === 'semana_pasada') return [sumarDias(lunes, -7), sumarDias(lunes, -1)];
  const [y, m] = hoy.split('-').map(Number);
  if (periodo === 'mes') return [`${y}-${String(m).padStart(2, '0')}-01`, hoy];
  const ym = m === 1 ? [y - 1, 12] : [y, m - 1];
  const ini = `${ym[0]}-${String(ym[1]).padStart(2, '0')}-01`;
  return [ini, sumarDias(`${y}-${String(m).padStart(2, '0')}-01`, -1)];
}

export function vistaHistorial(E) {
  const { tz, perfil } = E;
  const [desde, hasta] = rangoPeriodo(E.periodo, tz);
  const eventos = E.eventosHistorial.filter((ev) => {
    const f = fechaLocal(ev.ms, tz);
    return f >= desde && f <= hasta;
  });
  const validos = eventos.filter((e) => !e.anulada);
  const jornadas = calcularJornadas(validos, Date.now(), tz);
  const porDia = new Map();
  for (const ev of eventos) {
    const f = fechaLocal(ev.ms, tz);
    if (!porDia.has(f)) porDia.set(f, []);
    porDia.get(f).push(ev);
  }
  const dias = [...porDia.keys()].sort().reverse();
  const total = jornadas.reduce((s, j) => s + j.trabajado_ms, 0);
  const h = perfil.horario;
  let retardos = 0;
  if (h) for (const j of jornadas) { const r = evaluarEntrada(j.inicio_ms, tz, h); if (r.programado && !r.aTiempo) retardos++; }

  return `
    <header class="cabecera">
      <h1>Historial</h1>
      <p>Tus registros y horas trabajadas.</p>
    </header>
    <div class="chips" role="group" aria-label="Periodo">
      ${Object.entries(PERIODOS).map(([k, v]) => `
        <button type="button" class="chip" data-periodo="${k}" aria-pressed="${E.periodo === k}">${v}</button>`).join('')}
    </div>
    <section class="mosaico mosaico--3" aria-label="Resumen del periodo">
      <div class="dato"><span>Horas</span><strong class="num">${fmtDuracion(total)}</strong></div>
      <div class="dato"><span>Días con registro</span><strong class="num">${new Set(jornadas.map((j) => j.fecha)).size}</strong></div>
      <div class="dato"><span>Retardos</span><strong class="num">${h ? retardos : '—'}</strong></div>
    </section>
    ${E.cargandoHistorial ? `<p class="vacio">${icono('loader', { tam: 20, clase: 'spin' })} Cargando…</p>` : ''}
    ${!E.enLinea && !E.historialCubre ? `<p class="nota nota--suave">${icono('wifi-off', { tam: 18 })}<span>Sin conexión: se muestra lo guardado en tu teléfono.</span></p>` : ''}
    ${dias.length ? dias.map((f) => {
      const evs = porDia.get(f);
      const jd = jornadas.filter((j) => j.fecha === f);
      const horas = jd.reduce((s, j) => s + j.trabajado_ms, 0);
      let p = '';
      if (h && jd[0]) {
        const r = evaluarEntrada(jd[0].inicio_ms, tz, h);
        p = r.aTiempo ? `<span class="badge badge--ok">${icono('circle-check')}A tiempo</span>` : `<span class="badge badge--late">${icono('clock')}Retardo ${r.diffMin} min</span>`;
      }
      const incompleta = jd.some((j) => j.incompleta);
      return `
        <article class="dia tarjeta">
          <header class="dia__cab">
            <h2>${esc(capitalizar(fmtFechaCorta(evs[0].ms, tz)))}</h2>
            <span class="num dia__horas">${fmtDuracion(horas)}</span>
          </header>
          <div class="dia__badges">${p}${incompleta ? `<span class="badge badge--pend">${icono('alerta')}Registro incompleto</span>` : ''}</div>
          <ul class="registros">${evs.map((ev) => itemRegistro(ev, tz)).join('')}</ul>
        </article>`;
    }).join('') : `<p class="vacio">${icono('calendar', { tam: 20 })} No hay registros en este periodo.</p>`}
    <p class="nota nota--suave">${icono('info', { tam: 18 })}<span>Si algo no es correcto, pide a tu administrador una corrección. Tu registro original siempre se conserva.</span></p>`;
}

// ------------------------------------------------------------------ Perfil
export function vistaPerfil(E) {
  const { perfil } = E;
  const emp = perfil.empleado;
  const h = perfil.horario;
  return `
    <header class="perfil-cab">
      <span class="avatar avatar--grande" aria-hidden="true">${esc(iniciales(emp.nombre))}</span>
      <h1>${esc(emp.nombre)}</h1>
      <p>No. de empleado <strong class="num">${esc(emp.numero)}</strong></p>
    </header>

    <button type="button" class="fila-enlace fila-enlace--tarjeta fila-enlace--gafete" data-ir="gafete">
      <span class="fila-enlace__ico">${icono('user-check', { tam: 20 })}</span>
      <span>Mi gafete<span class="fila-enlace__sub">Muéstralo en la entrada; funciona sin internet</span></span>
      ${icono('chevron-right', { tam: 20 })}
    </button>

    <section class="tarjeta">
      <h2>Mis datos</h2>
      <dl class="datos">
        <div><dt>Empresa</dt><dd>${esc(perfil.organizacion.nombre)}</dd></div>
        ${emp.puesto ? `<div><dt>Puesto</dt><dd>${esc(emp.puesto)}</dd></div>` : ''}
        ${emp.unidad ? `<div><dt>Unidad</dt><dd>${esc(emp.unidad)}</dd></div>` : ''}
        ${emp.departamento ? `<div><dt>Departamento</dt><dd>${esc(emp.departamento)}</dd></div>` : ''}
        ${emp.fecha_ingreso ? `<div><dt>Fecha de ingreso</dt><dd>${esc(new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${emp.fecha_ingreso}T12:00:00Z`)))}</dd></div>` : ''}
        <div><dt>Modalidad</dt><dd>${emp.modalidad === 'sitio' ? 'En sitio' : 'Home office'}</dd></div>
        <div><dt>Sede</dt><dd>${perfil.sede ? esc(perfil.sede.nombre) : 'Sin sede'}</dd></div>
        ${emp.modalidad === 'sitio' && perfil.sede ? `<div><dt>Zona para checar</dt><dd>${perfil.sede.radio_metros} m alrededor de la sede</dd></div>` : ''}
        <div><dt>Horario</dt><dd>${h ? agruparSemana(h).map((g) => `${etiquetaDias(g.dias)} ${esc(hora12(g.entrada))}–${esc(hora12(g.salida))}`).join('<br>') : 'Sin horario'}</dd></div>
      </dl>
    </section>

    <button type="button" class="fila-enlace fila-enlace--tarjeta" data-ir="solicitudes">
      <span class="fila-enlace__ico">${icono('tree-palm', { tam: 20 })}</span>
      <span>Vacaciones y permisos${saldoTxt(E)}${(E.solicitudesDatos ? E.solicitudesDatos.solicitudes.filter((x) => x.estado === 'pendiente').length : 0) ? ' <span class="badge badge--pend">En revisión</span>' : ''}</span>
      ${icono('chevron-right', { tam: 20 })}
    </button>

    <button type="button" class="fila-enlace fila-enlace--tarjeta" data-ir="recibos">
      <span class="fila-enlace__ico">${icono('receipt', { tam: 20 })}</span>
      <span>Recibos de nómina${(E.recibos || []).filter((r) => !r.visto_ms).length ? ` <span class="badge badge--err">${(E.recibos || []).filter((r) => !r.visto_ms).length} nuevo${(E.recibos || []).filter((r) => !r.visto_ms).length === 1 ? '' : 's'}</span>` : ''}</span>
      ${icono('chevron-right', { tam: 20 })}
    </button>

    <button type="button" class="fila-enlace fila-enlace--tarjeta" data-ir="avisos">
      <span class="fila-enlace__ico">${icono('megaphone', { tam: 20 })}</span>
      <span>Avisos${E.avisos.filter((a) => !a.leido_ms).length ? ` <span class="badge badge--err">${E.avisos.filter((a) => !a.leido_ms).length} sin leer</span>` : ''}</span>
      ${icono('chevron-right', { tam: 20 })}
    </button>

    <section class="tarjeta">
      <h2>Seguridad</h2>
      ${E.bioDisponible ? `
        <div class="ajuste">
          <span class="ajuste__ico">${icono('scan-face', { tam: 22 })}</span>
          <span class="ajuste__txt"><strong>Face ID o huella para checar</strong>
            <span>${E.biometria ? 'Activo en este teléfono.' : perfil.politicas.biometria === 'requerida' ? 'Tu empresa lo pide para checar.' : 'Confirma que eres tú en cada checada.'}</span></span>
          <button type="button" class="interruptor" role="switch" aria-checked="${!!E.biometria}" data-accion="biometria" aria-label="Face ID o huella">
            <span class="interruptor__bola"></span>
          </button>
        </div>
        <p class="ayuda">Usamos la biometría de tu propio teléfono. Celioh. nunca recibe ni guarda tu rostro ni tu huella.</p>`
        : `<p class="vacio">${icono('lock', { tam: 20 })} Este teléfono no tiene Face ID o huella disponibles. Se usará tu PIN.</p>`}
    </section>

    ${E.pushSoportado ? `
    <section class="tarjeta">
      <h2>Notificaciones</h2>
      <div class="ajuste">
        <span class="ajuste__ico">${icono('bell', { tam: 22 })}</span>
        <span class="ajuste__txt"><strong>Recordatorios</strong>
          <span>${E.push === 'bloqueado' ? 'Bloqueadas en los ajustes del teléfono.' : 'Te avisamos el día del corte si tienes checadas sin enviar.'}</span></span>
        <button type="button" class="interruptor" role="switch" aria-checked="${E.push === 'activo'}" data-accion="push" aria-label="Recordatorios" ${E.push === 'bloqueado' ? 'disabled' : ''}>
          <span class="interruptor__bola"></span>
        </button>
      </div>
    </section>` : ''}

    <section class="tarjeta">
      <h2>Sincronización</h2>
      <dl class="datos">
        <div><dt>Conexión</dt><dd>${conexion(E)}</dd></div>
        <div><dt>Última sincronización</dt><dd>${esc(fmtRelativo(E.ultimaSync))}</dd></div>
        <div><dt>Pendientes de envío</dt><dd class="num">${E.pendientes}</dd></div>
        <div><dt>Próximo corte</dt><dd>${esc(capitalizar(fmtFechaLarga(perfil.corte.siguiente_ms, perfil.corte.zona_horaria)))}, ${esc(fmtHora(perfil.corte.siguiente_ms, perfil.corte.zona_horaria))}</dd></div>
      </dl>
      <button type="button" class="btn btn--secundario btn--ancho" data-accion="sincronizar" ${E.sincronizando ? 'disabled' : ''}>
        ${E.sincronizando ? icono('loader', { tam: 20, clase: 'spin' }) : icono('refresh-cw', { tam: 20 })}<span>Sincronizar ahora</span>
      </button>
    </section>

    <section class="tarjeta">
      <h2>Privacidad</h2>
      <p class="texto">Tu ubicación se toma <strong>solo en el momento de checar</strong>; no hay rastreo continuo. Se usa para validar tu zona de trabajo y la ve únicamente el área de Recursos Humanos de tu empresa.</p>
    </section>

    <button type="button" class="btn btn--peligro btn--ancho" data-accion="cerrar-sesion">${icono('log-out', { tam: 20 })}<span>Cerrar sesión</span></button>
    <p class="version">Celioh. ${esc(self.CELIOH.VERSION)} · Tu tiempo, en armonía.</p>`;
}

// ------------------------------------------------------------------ Login
export function vistaLogin({ empresa = '', numero = '', error = '', cargando = false, enLinea = true }, logo) {
  return `
    <main class="login" id="vista" tabindex="-1">
      <div class="login__cielo" aria-hidden="true"></div>
      <div class="login__marca">
        <span class="logo logo--grande" role="img" aria-label="Celioh.">${logo}</span>
        <p>Tu tiempo, en armonía.</p>
      </div>
      <form class="login__form tarjeta" novalidate>
        <h1>Inicia sesión</h1>
        <label class="campo">
          <span class="campo__etiqueta">Código de empresa</span>
          <input class="campo__input" name="empresa" autocomplete="organization" autocapitalize="none" spellcheck="false" required value="${esc(empresa)}">
        </label>
        <label class="campo">
          <span class="campo__etiqueta">Número de empleado</span>
          <input class="campo__input" name="numero" inputmode="numeric" autocomplete="username" required value="${esc(numero)}">
        </label>
        <label class="campo">
          <span class="campo__etiqueta">PIN</span>
          <input class="campo__input campo__input--pin" name="pin" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="current-password" required>
        </label>
        <p class="campo__error" role="alert">${esc(error)}</p>
        ${enLinea ? '' : `<p class="nota nota--late">${icono('wifi-off', { tam: 18 })}<span>Necesitas internet solo para este primer inicio de sesión. Después Celioh. funciona sin señal.</span></p>`}
        <button type="submit" class="cta cta--compacto" ${cargando ? 'disabled aria-busy="true"' : ''}>
          ${cargando ? icono('loader', { tam: 24, clase: 'spin' }) : icono('log-in', { tam: 24 })}<span>Entrar</span>
        </button>
      </form>
    </main>`;
}

// ------------------------------------------------------------------ Instalar en iPhone
export function vistaInstalar(logo) {
  return `
    <main class="instalar" id="vista" tabindex="-1">
      <span class="logo" role="img" aria-label="Celioh.">${logo}</span>
      <h1>Instala Celioh. en tu iPhone</h1>
      <p class="instalar__intro">Para checar aunque no tengas señal y recibir recordatorios, Celioh. debe estar en tu pantalla de inicio. Solo toma dos pasos.</p>
      <ol class="instalar__pasos">
        <li class="paso-inst">
          <span class="paso-inst__num">1</span>
          <div class="paso-inst__ilustra" aria-hidden="true">
            <div class="safari-barra">
              <span class="safari-barra__btn">${icono('chevron-left', { tam: 20 })}</span>
              <span class="safari-barra__btn">${icono('chevron-right', { tam: 20 })}</span>
              <span class="safari-barra__btn safari-barra__btn--activo">${icono('share', { tam: 22 })}<span class="flecha flecha--abajo">${icono('arrow-up', { tam: 22, trazo: 2.5 })}</span></span>
              <span class="safari-barra__btn">${icono('list', { tam: 20 })}</span>
              <span class="safari-barra__btn">${icono('ellipsis', { tam: 20 })}</span>
            </div>
          </div>
          <h2>Toca <strong>Compartir</strong></h2>
          <p>Es el cuadro con una flecha hacia arriba, en la barra de Safari. Si no lo ves, toca primero <strong>•••</strong>.</p>
        </li>
        <li class="paso-inst">
          <span class="paso-inst__num">2</span>
          <div class="paso-inst__ilustra" aria-hidden="true">
            <div class="hoja-ios">
              <div class="hoja-ios__fila">${icono('download', { tam: 20 })}<span>Guardar en Archivos</span></div>
              <div class="hoja-ios__fila hoja-ios__fila--activa">${icono('square-plus', { tam: 20 })}<span>Agregar a pantalla de inicio</span><span class="flecha flecha--izq">${icono('arrow-right', { tam: 22, trazo: 2.5 })}</span></div>
              <div class="hoja-ios__fila">${icono('list', { tam: 20 })}<span>Agregar a lista de lectura</span></div>
            </div>
          </div>
          <h2>Elige <strong>Agregar a pantalla de inicio</strong></h2>
          <p>Desliza hacia abajo en el menú si no aparece. Luego toca <strong>Agregar</strong> y abre Celioh. desde el ícono nuevo.</p>
        </li>
      </ol>
      <p class="nota nota--suave">${icono('lock', { tam: 18 })}<span>Mientras Celioh. no esté instalada no se puede checar desde Safari: así protegemos tus registros guardados sin internet.</span></p>
      <div class="instalar__guia" aria-hidden="true">
        <span>Compartir está aquí abajo</span>
        <span class="flecha flecha--rebote">${icono('arrow-up', { tam: 28, trazo: 2.5 })}</span>
      </div>
    </main>`;
}

export function capitalizar(s) {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

// ------------------------------------------------------------------ gafete virtual
export function vistaGafete(E, logo) {
  const g = E.gafete;
  return `
    <header class="cabecera cabecera--volver">
      <button type="button" class="volver" data-ir="perfil" aria-label="Volver a Perfil">${icono('arrow-left', { tam: 22 })}</button>
      <div><h1>Mi gafete</h1><p>Toca el QR para escanearlo en grande</p></div>
    </header>
    ${g ? `
      <div class="gafete-boton" data-voltear-gafete>${tarjetaGafete(g, { vivo: true, logo })}</div>
      <div class="botones gafete-acciones">
        <button type="button" class="btn btn--primario" data-qr-grande>${icono('scan-face', { tam: 20 })}<span>Mostrar QR</span></button>
        <button type="button" class="btn btn--terciario" data-voltear>${icono('refresh-cw', { tam: 20 })}<span>Voltear</span></button>
      </div>
      <p class="ayuda">${icono('sun', { tam: 16 })} Para que lo escaneen, toca <strong>Mostrar QR</strong> y sube el brillo. El reloj y el brillo en movimiento demuestran que no es una foto.</p>
      ${!E.enLinea ? `<p class="nota nota--suave">${icono('wifi-off', { tam: 18 })}<span>Sin conexión: es tu gafete guardado. Quien lo escanee necesita internet para verificarlo.</span></p>` : ''}`
    : `<p class="vacio">${icono(E.enLinea ? 'loader' : 'wifi-off', { tam: 22, clase: E.enLinea ? 'spin' : '' })} ${E.enLinea ? 'Cargando tu gafete…' : 'Conéctate a internet una vez para guardar tu gafete en el teléfono.'}</p>`}`;
}
