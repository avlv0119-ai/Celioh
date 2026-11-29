// Hub › Inicio: indicadores reales de la semana y foto del día.

import { api, esc, icono, sesion, fmtHoraSeg, fmtFechaLarga, fmtHora, fmtHoras, fmtNum, fmtRelativo, fmtDiaCorto, fmtDiaMes, fechaLocal, sumarDias, iniciales, estadosChecada, badge, TIPOS, cargando, errorEstado, ZONA } from './comun.js';
import { catalogos, ir, actualizarInsignia, actualizarCorte, esAdmin } from './hub.js';
import { graficaColumnas, barraSegmentada, tablaDatos } from './graficas.js';
import { avisoSalud } from './sistema.js';

const ESTADOS_HOY = [
  { id: 'en_jornada', etiqueta: 'En jornada', clase: 'viz-1', icono: 'timer' },
  { id: 'en_comida', etiqueta: 'En comida', clase: 'viz-2', icono: 'utensils' },
  { id: 'termino', etiqueta: 'Terminó su jornada', clase: 'viz-3', icono: 'circle-check' },
  { id: 'por_llegar', etiqueta: 'Por llegar', clase: 'viz-neutro', icono: 'hourglass' },
  { id: 'ausente', etiqueta: 'Ausente', clase: 'viz-critico', icono: 'alerta' },
];

export async function montar(cont, params) {
  const estado = { sede: params.sede || '', semana: params.semana || '', vista: 'grafica', datos: null };
  const a = sesion().admin;
  const hora = Number(new Intl.DateTimeFormat('es-MX', { hour: 'numeric', hourCycle: 'h23', timeZone: ZONA() }).format(Date.now()));
  const saludo = hora < 12 ? 'Buenos días' : hora < 19 ? 'Buenas tardes' : 'Buenas noches';

  cont.innerHTML = `
    <div class="pagina-cab">
      <div>
        <h1>${saludo}, ${esc(a.nombre.split(' ')[0])}</h1>
        <p>Así va la asistencia de tu equipo con datos reales.</p>
      </div>
      <div class="filtros-linea">
        <label class="campo campo--linea"><span class="sr-only">Sede</span>
          <select class="campo__input" data-filtro="sede">
            <option value="">Todas las sedes</option>
            ${catalogos.sedes.map((s) => `<option value="${s.id}" ${String(s.id) === estado.sede ? 'selected' : ''}>${esc(s.nombre)}</option>`).join('')}
          </select>
        </label>
        <div class="semana-nav" role="group" aria-label="Semana">
          <button type="button" class="btn-icono" data-semana="-7" aria-label="Semana anterior">${icono('chevron-left', { tam: 20 })}</button>
          <span data-etiqueta-semana>Esta semana</span>
          <button type="button" class="btn-icono" data-semana="7" aria-label="Semana siguiente">${icono('chevron-right', { tam: 20 })}</button>
        </div>
      </div>
    </div>
    <div data-salud></div>
    <div data-pendientes-sol></div>
    <div class="bento" data-bento>${cargando('Calculando indicadores…')}</div>`;

  const bento = cont.querySelector('[data-bento]');
  if (esAdmin()) avisoSalud(cont.querySelector('[data-salud]'));
  api('admin/solicitudes.php?estado=pendiente').then((r) => {
    const n = r.conteos.pendiente;
    if (!n) return;
    const ls = r.solicitudes.slice(0, 3);
    cont.querySelector('[data-pendientes-sol]').innerHTML = `<div class="nota nota--info nota--accion">${icono('inbox', { tam: 20 })}
      <div><strong>${n === 1 ? 'Tienes 1 solicitud por revisar' : `Tienes ${fmtNum(n)} solicitudes por revisar`}</strong>
        <ul>${ls.map((x) => `<li>${esc(x.empleado.nombre)}: ${esc(x.tipo_txt.toLowerCase())}</li>`).join('')}${n > 3 ? `<li>y ${fmtNum(n - 3)} más</li>` : ''}</ul></div>
      <a class="btn btn--primario btn--chico" href="#/solicitudes">Revisar</a></div>`;
  }).catch(() => {});
  let reloj = null;

  async function cargar() {
    bento.setAttribute('aria-busy', 'true');
    try {
      const q = new URLSearchParams({ ...(estado.sede ? { sede_id: estado.sede } : {}), ...(estado.semana ? { semana: estado.semana } : {}) });
      estado.datos = await api(`admin/resumen.php?${q}`);
      pintar();
      actualizarInsignia(estado.datos.por_revisar.total || 0);
      actualizarCorte(estado.datos.corte);
    } catch (e) {
      bento.innerHTML = errorEstado(e.message);
    }
    bento.removeAttribute('aria-busy');
  }

  function pintar() {
    const d = estado.datos;
    const tz = ZONA();
    const hoy = fechaLocal(Date.now(), tz);
    const esActual = d.semana.dias.includes(hoy);
    cont.querySelector('[data-etiqueta-semana]').textContent = esActual ? 'Esta semana' : `Semana del ${fmtDiaMes(d.semana.inicio)}`;
    cont.querySelector('[data-semana="7"]').disabled = esActual;

    const h = d.horas;
    const delta = h.total_ms - h.anterior_ms;
    const pr = d.por_revisar;
    const presentes = d.hoy.estados.en_jornada + d.hoy.estados.en_comida;
    const programadosHoy = d.hoy.colaboradores - d.hoy.estados.descanso;

    bento.innerHTML = `
      ${d.sin_sede ? `<p class="nota nota--err nota--accion" role="status">${icono('triangulo', { tam: 18 })}
        <span><strong>${d.sin_sede} ${d.sin_sede === 1 ? 'colaborador de sitio no tiene' : 'colaboradores de sitio no tienen'} sede</strong>
          y no ${d.sin_sede === 1 ? 'puede' : 'pueden'} checar hasta que se la asignes.</span>
        <button type="button" class="btn-chip" data-ir-sin-sede>Asignar sede ${icono('arrow-right', { tam: 16 })}</button></p>` : ''}
      <section class="hero-reloj" aria-label="Hora actual">
        <p class="hero-reloj__hora" data-reloj>${esc(fmtHoraSeg(Date.now(), tz))}</p>
        <p class="hero-reloj__fecha">${esc(capital(fmtFechaLarga(Date.now(), tz)))}</p>
        <svg class="hero-reloj__olas" viewBox="0 0 600 120" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 74 C 120 40, 230 104, 360 74 S 540 36, 600 58 L600 120 L0 120 Z" fill="rgba(201,198,238,.5)"/>
          <path d="M0 98 C 140 78, 260 120, 400 98 S 560 80, 600 90 L600 120 L0 120 Z" fill="rgba(236,231,179,.38)"/>
        </svg>
      </section>

      <section class="tarjeta tarjeta--sol corte-card" aria-labelledby="t-corte">
        <div class="kpi__ico kpi__ico--sol">${icono('calendar-clock', { tam: 24 })}</div>
        <div>
          <h2 id="t-corte">Próximo corte</h2>
          <p class="corte-card__fecha">${esc(capital(fmtFechaLarga(d.corte.siguiente_ms, d.corte.zona_horaria).split(',').slice(0, 2).join(',')))}, ${esc(fmtHora(d.corte.siguiente_ms, d.corte.zona_horaria))}</p>
          <p class="texto-sec">${d.sincronizacion.sin_sincronizar_hoy
            ? `${d.sincronizacion.sin_sincronizar_hoy} ${d.sincronizacion.sin_sincronizar_hoy === 1 ? 'colaborador no ha' : 'colaboradores no han'} sincronizado hoy.`
            : 'Todos sincronizaron hoy.'} Recordatorio automático a las ${esc(d.corte.recordatorio_hora)}.</p>
        </div>
      </section>

      ${kpi({ ico: 'timer', tono: 'cel', titulo: 'Horas trabajadas', valor: fmtHoras(h.total_ms),
        pie: h.anterior_ms || h.total_ms ? `${icono(delta >= 0 ? 'trending-up' : 'trending-down', { tam: 18, clase: delta >= 0 ? 'sube' : 'baja' })}<span>${delta >= 0 ? '+' : '−'}${fmtHoras(Math.abs(delta))} vs. la semana anterior (mismos días)</span>` : '<span>Sin registros todavía</span>' })}
      ${kpi({ ico: 'calendar-check', tono: 'sol', titulo: 'Asistencia', valor: d.asistencia.pct == null ? '—' : `${fmtNum(d.asistencia.pct, 0)}%`,
        pie: `<span>${d.asistencia.asistidos} de ${d.asistencia.programados} días programados con entrada</span>` })}
      ${kpi({ ico: 'users', tono: 'lav', titulo: 'Presentes ahora', valor: `${presentes} <small>de ${programadosHoy}</small>`,
        pie: `<span class="medidor" role="meter" aria-valuemin="0" aria-valuemax="${programadosHoy}" aria-valuenow="${presentes}" aria-label="Presentes ahora"><span style="width:${programadosHoy ? (presentes / programadosHoy) * 100 : 0}%"></span></span><span>${d.hoy.estados.en_comida} en comida</span>` })}
      ${kpi({ ico: 'triangulo', tono: 'err', titulo: 'Por revisar', valor: String(pr.total || 0),
        pie: `<span>${pr.sospechosa || 0} sospechosas · ${pr.fuera_radio || 0} fuera de radio · ${pr.fuera_de_corte || 0} fuera de corte</span>`,
        accion: '<button type="button" class="btn-chip" data-ir-revisar>Ver detalles ' + icono('arrow-right', { tam: 16 }) + '</button>' })}

      <section class="tarjeta semanal" aria-labelledby="t-semanal">
        <div class="tarjeta__cab">
          <div><h2 id="t-semanal">Resumen semanal</h2><p class="texto-sec">Horas trabajadas por día (todo el equipo)</p></div>
          <div class="segmento" role="group" aria-label="Vista">
            <button type="button" data-vista="grafica" aria-pressed="${estado.vista === 'grafica'}">Gráfica</button>
            <button type="button" data-vista="tabla" aria-pressed="${estado.vista === 'tabla'}">Tabla</button>
          </div>
        </div>
        <div data-grafica></div>
        <div class="semanal__pie">
          <div><span class="kpi__ico kpi__ico--cel">${icono('calendar', { tam: 20 })}</span><span><strong>${fmtHoras(h.total_ms)}</strong><small>Total de la semana</small></span></div>
          <div><span class="kpi__ico kpi__ico--lav">${icono('target', { tam: 20 })}</span><span><strong>${fmtHoras(h.meta_a_la_fecha_ms)}</strong><small>Meta a la fecha (horarios)</small></span></div>
          <div><span class="kpi__ico kpi__ico--sol">${icono('trending-up', { tam: 20 })}</span><span><strong>${h.cumplimiento_pct == null ? '—' : `${fmtNum(h.cumplimiento_pct, 0)}%`}</strong><small>Cumplimiento</small></span></div>
        </div>
      </section>

      <section class="tarjeta equipo-hoy" aria-labelledby="t-equipo">
        <div class="tarjeta__cab"><div><h2 id="t-equipo">Equipo hoy</h2><p class="texto-sec">Foto del momento · ${presentes} de ${programadosHoy} programados presentes</p></div></div>
        <div data-segmentada></div>
        <ul class="leyenda">
          ${ESTADOS_HOY.map((e) => `
            <li><span class="leyenda__muestra ${e.clase}"></span>${icono(e.icono, { tam: 18 })}<span class="leyenda__txt">${e.etiqueta}</span>
            <strong class="num">${d.hoy.estados[e.id]}</strong></li>`).join('')}
        </ul>
        ${d.hoy.estados.descanso ? `<p class="texto-sec">${d.hoy.estados.descanso} sin turno hoy (no cuentan).</p>` : ''}
      </section>

      <section class="tarjeta actividad" aria-labelledby="t-actividad">
        <div class="tarjeta__cab"><h2 id="t-actividad">Actividad reciente</h2>
          <button type="button" class="btn-chip" data-ir-asistencia>Ver asistencia ${icono('arrow-right', { tam: 16 })}</button></div>
        ${d.recientes.length ? `<ul class="lista-actividad">${d.recientes.map((c) => `
          <li>
            <span class="avatar avatar--chico">${esc(iniciales(c.empleado.nombre))}</span>
            <span class="lista-actividad__txt"><strong>${esc(c.empleado.nombre)}</strong>
              <span>${icono(TIPOS[c.tipo].icono, { tam: 16 })} ${esc(TIPOS[c.tipo].etiqueta)} · ${esc(fmtHora(c.ocurrida_ms, c.zona_horaria))} · ${esc(fmtRelativo(c.recibida_ms).toLowerCase())}</span></span>
            <span class="lista-actividad__badges">${estadosChecada(c).slice(0, 2).map(badge).join('')}</span>
          </li>`).join('')}</ul>` : '<p class="texto-sec">Aún no hay checadas.</p>'}
      </section>

      <section class="tarjeta puntualidad" aria-labelledby="t-punt">
        <div class="tarjeta__cab"><h2 id="t-punt">Puntualidad</h2>${icono('clock', { tam: 22 })}</div>
        <p class="cifra">${d.puntualidad.pct == null ? '—' : `${fmtNum(d.puntualidad.pct, 0)}%`}</p>
        <p class="texto-sec">${d.puntualidad.a_tiempo} a tiempo · ${d.puntualidad.retardos} con retardo</p>
        <p class="nota nota--info">${icono('info', { tam: 18 })}<span>Entradas dentro de la tolerancia del horario, solo en días programados.</span></p>
      </section>`;

    pintarGrafica();
    barraSegmentada(bento.querySelector('[data-segmentada]'), ESTADOS_HOY.map((e) => ({ ...e, valor: d.hoy.estados[e.id] })), { titulo: 'Equipo hoy' });
    clearInterval(reloj);
    reloj = setInterval(() => {
      const el = bento.querySelector('[data-reloj]');
      if (el) el.textContent = fmtHoraSeg(Date.now(), tz);
    }, 1000);
  }

  function pintarGrafica() {
    const d = estado.datos;
    const hoy = fechaLocal(Date.now(), ZONA());
    const filas = d.semana.dias.map((f, i) => ({
      etiqueta: capital(fmtDiaCorto(f)), sub: fmtDiaMes(f), valor: d.horas.por_dia_ms[i] / 3600000,
      destacado: f === hoy, futuro: f > hoy,
    }));
    const el = bento.querySelector('[data-grafica]');
    if (estado.vista === 'tabla') {
      el.innerHTML = tablaDatos(filas, [
        { titulo: 'Día', valor: (f) => `${f.etiqueta} ${f.sub}` },
        { titulo: 'Horas trabajadas', valor: (f) => (f.futuro ? '—' : fmtNum(f.valor, 1)), num: true },
      ]);
    } else {
      graficaColumnas(el, filas, { titulo: 'Horas trabajadas por día' });
    }
  }

  cont.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.vista) {
      estado.vista = b.dataset.vista;
      cont.querySelectorAll('[data-vista]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      pintarGrafica();
    }
    if (b.dataset.semana) {
      const base = estado.datos ? estado.datos.semana.inicio : fechaLocal(Date.now(), ZONA());
      estado.semana = sumarDias(base, Number(b.dataset.semana));
      cargar();
    }
    if ('irSinSede' in b.dataset) ir('colaboradores', { sede: 'sin' });
    if ('irRevisar' in b.dataset) ir('asistencia', { estado: 'sospechosa', desde: sumarDias(fechaLocal(Date.now(), ZONA()), -30) });
    if ('irAsistencia' in b.dataset) ir('asistencia');
    if ('reintentar' in b.dataset) cargar();
  });
  cont.querySelector('[data-filtro="sede"]').addEventListener('change', (e) => { estado.sede = e.target.value; cargar(); });

  let ancho = cont.clientWidth;
  const redimensionar = () => { if (estado.datos && estado.vista === 'grafica' && Math.abs(cont.clientWidth - ancho) > 40) { ancho = cont.clientWidth; pintarGrafica(); } };
  self.addEventListener('resize', redimensionar);

  await cargar();
  return () => { clearInterval(reloj); self.removeEventListener('resize', redimensionar); };
}

function kpi({ ico, tono, titulo, valor, pie, accion = '' }) {
  return `
    <section class="tarjeta kpi">
      <div class="kpi__cab"><span class="kpi__ico kpi__ico--${tono}">${icono(ico, { tam: 24 })}</span>
        <h2>${esc(titulo)}</h2></div>
      <p class="kpi__valor">${valor}</p>
      <p class="kpi__pie">${pie}</p>${accion ? `<div class="kpi__accion">${accion}</div>` : ''}
    </section>`;
}

const capital = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
