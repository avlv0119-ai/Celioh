// Hub › Prenómina: los conceptos del periodo que el contador necesita para la nómina
// (faltas, retardos, horas extra dobles y triples, descansos y festivos trabajados,
// domingos, vacaciones, permisos e incapacidades) y su Excel. Celioh no calcula dinero.

import { api, esc, icono, iniciales, fmtNum, fmtHora, dialogo, aviso, cargando, vacio, errorEstado, cargarScript, ZONA } from './comun.js';
import { catalogos } from './hub.js';

const fechaCorta = (ymd) => new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${ymd}T12:00:00Z`)).replace('.', '');
const fechaLarga = (ymd) => new Intl.DateTimeFormat('es-MX', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${ymd}T12:00:00Z`)).replace(/\./g, '');
const diaSemana = (ymd) => new Intl.DateTimeFormat('es-MX', { weekday: 'long', timeZone: 'UTC' }).format(new Date(`${ymd}T12:00:00Z`));
const h = (n) => fmtNum(n, n % 1 ? 2 : 0);
const cero = (n, txt = (x) => fmtNum(x)) => (n ? txt(n) : '<span class="texto-sec">—</span>');
const ESTADO_CLASE = {
  Asistencia: 'ok', Falta: 'err', 'Falta justificada': 'lav', Vacaciones: 'sol', Incapacidad: 'lav', 'Permiso con goce': 'cel', 'Permiso sin goce': 'late',
  'Descanso trabajado': 'pend', 'Festivo trabajado': 'pend', Descanso: 'off', Festivo: 'off', 'Por venir': 'off', Hoy: 'neutral', 'Antes de su ingreso': 'off',
};

export async function montar(cont, params) {
  const f = { periodo: params.periodo || 'cerrado', desde: params.desde || '', hasta: params.hasta || '', sede_id: params.sede_id || '' };
  let datos = null;
  cont.innerHTML = `
    <div class="pagina-cab">
      <div><h1>Prenómina</h1><p>Lo que tu contador necesita para calcular la nómina del periodo, ya contado por persona. Celioh no calcula montos: entrega los conceptos de ley.</p></div>
      <div class="filtros-linea">
        <button type="button" class="btn btn--primario" data-exportar>${icono('file-spreadsheet', { tam: 20 })}<span>Exportar a Excel</span></button>
      </div>
    </div>
    <div class="filtros filtros--prenomina tarjeta">
      <div class="campo"><span class="campo__etiqueta">Periodo</span>
        <div class="segmento" role="group" aria-label="Periodo">
          <button type="button" data-periodo="cerrado">Último corte</button>
          <button type="button" data-periodo="actual">Periodo actual</button>
          <button type="button" data-periodo="fechas">Elegir fechas</button>
        </div></div>
      <label class="campo" data-fechas><span class="campo__etiqueta">Desde</span><input class="campo__input" type="date" name="desde"></label>
      <label class="campo" data-fechas><span class="campo__etiqueta">Hasta</span><input class="campo__input" type="date" name="hasta"></label>
      <label class="campo"><span class="campo__etiqueta">Sede</span><select class="campo__input" name="sede_id"><option value="">Todas</option>
        ${catalogos.sedes.map((s) => `<option value="${s.id}" ${String(s.id) === f.sede_id ? 'selected' : ''}>${esc(s.nombre)}</option>`).join('')}</select></label>
    </div>
    <div data-resumen></div>
    <section class="tarjeta tarjeta--tabla" data-tabla>${cargando('Calculando…')}</section>
    <p class="texto-sec prenomina-nota">${icono('info', { tam: 16 })} Horas extra (LFT arts. 66–68): lo trabajado de más en un día programado, desde
      <span data-extra-min>30</span> min; las primeras 9 h de cada semana van <strong>dobles</strong> y el resto <strong>triples</strong>.
      Descanso o festivo trabajado (arts. 73 y 75) y domingos trabajados para la prima dominical (art. 71) se cuentan aparte.
      Ajusta el mínimo y los días de descanso propios en <a class="enlace" href="#/configuracion">Configuración</a>.</p>`;
  const tabla = cont.querySelector('[data-tabla]');

  async function cargar() {
    cont.querySelectorAll('[data-periodo]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.periodo === f.periodo)));
    cont.querySelectorAll('[data-fechas]').forEach((x) => { x.hidden = f.periodo !== 'fechas'; });
    tabla.innerHTML = cargando('Calculando…');
    const q = new URLSearchParams(f.sede_id ? { sede_id: f.sede_id } : {});
    if (f.periodo === 'fechas' && f.desde && f.hasta) { q.set('desde', f.desde); q.set('hasta', f.hasta); }
    if (f.periodo === 'actual' && datos) { q.set('desde', datos.periodos.actual.desde); q.set('hasta', datos.periodos.actual.hasta); }
    history.replaceState(null, '', `#/prenomina?${new URLSearchParams(Object.entries(f).filter(([, v]) => v))}`);
    try {
      datos = await api(`admin/prenomina.php?${q}`);
      if (f.periodo === 'actual' && datos.desde !== datos.periodos.actual.desde) return cargar(); // primera vez: ya conocemos las fechas
      if (f.periodo !== 'fechas') { f.desde = datos.desde; f.hasta = datos.hasta; }
      cont.querySelector('[name=desde]').value = datos.desde;
      cont.querySelector('[name=hasta]').value = datos.hasta;
      cont.querySelector('[data-extra-min]').textContent = datos.extra_minimo_min;
      pintar();
    } catch (e) { tabla.innerHTML = errorEstado(e.message); }
  }

  function totales() {
    const t = {};
    for (const e of datos.empleados) for (const [k, v] of Object.entries(e.resumen)) t[k] = (t[k] || 0) + v;
    return t;
  }

  function pintar() {
    const t = totales();
    const ls = datos.empleados;
    cont.querySelector('[data-resumen]').innerHTML = `
      <p class="prenomina-periodo">${icono('calendar-range', { tam: 20 })}<strong>${esc(fechaLarga(datos.desde))}</strong> al <strong>${esc(fechaLarga(datos.hasta))}</strong>
        ${datos.festivos.length ? `<span class="badge badge--neutral">${icono('calendar')}${datos.festivos.length === 1 ? 'Incluye el festivo' : 'Incluye festivos'}: ${datos.festivos.map((x) => `${esc(fechaCorta(x.fecha))} (${esc(x.nombre)})`).join(', ')}</span>` : ''}</p>
      <div class="mosaico-mini mosaico-mini--kpi">
        <div><strong>${fmtNum(ls.length)}</strong><span>Colaboradores</span></div>
        <div><strong>${fmtNum(t.faltas || 0)}</strong><span>Faltas${t.faltas_justificadas ? ` · ${fmtNum(t.faltas_justificadas)} justificadas` : ''}</span></div>
        <div><strong>${fmtNum(t.retardos || 0)}</strong><span>Retardos</span></div>
        <div><strong>${h((t.horas_extra_dobles || 0) + (t.horas_extra_triples || 0))} h</strong><span>Horas extra (${h(t.horas_extra_dobles || 0)} dobles · ${h(t.horas_extra_triples || 0)} triples)</span></div>
        <div><strong>${fmtNum((t.vacaciones || 0) + (t.incapacidad || 0) + (t.permisos_con_goce || 0) + (t.permisos_sin_goce || 0))}</strong><span>Días de ausencia aprobada</span></div>
      </div>`;
    if (!ls.length) { tabla.innerHTML = vacio('No hay colaboradores en este periodo.', 'users'); return; }
    tabla.innerHTML = `<div class="tabla-scroll"><table class="tabla tabla--prenomina">
      <caption class="sr-only">Prenómina del periodo</caption>
      <thead><tr><th scope="col">Colaborador</th><th scope="col" class="num">Días<br>trabajados</th><th scope="col" class="num">Faltas</th><th scope="col" class="num">Retardos</th>
        <th scope="col" class="num">Horas</th><th scope="col" class="num">Extra<br>dobles</th><th scope="col" class="num">Extra<br>triples</th>
        <th scope="col" class="num">Descanso /<br>festivo trab.</th><th scope="col" class="num">Domingos</th><th scope="col" class="num">Vacaciones</th>
        <th scope="col" class="num">Permisos</th><th scope="col" class="num">Incapacidad</th></tr></thead>
      <tbody>${ls.map((e, i) => {
        const r = e.resumen;
        return `<tr class="fila-enlace" data-fila="${i}" tabindex="0">
          <td><div class="persona"><span class="avatar avatar--chico">${esc(iniciales(e.empleado.nombre))}</span>
            <span><strong>${esc(e.empleado.nombre)}</strong><span class="sub">No. ${esc(e.empleado.numero)}${e.empleado.horario ? '' : ' · <span class="texto-err">Sin horario</span>'}${r.jornadas_incompletas ? ` · ${r.jornadas_incompletas} sin salida` : ''}</span></span></div></td>
          <td class="num"><strong>${fmtNum(r.dias_trabajados)}</strong><span class="sub">de ${fmtNum(r.dias_programados)}</span></td>
          <td class="num ${r.faltas ? 'texto-err' : ''}">${cero(r.faltas)}${r.faltas_justificadas ? `<span class="sub">+${r.faltas_justificadas} just.</span>` : ''}</td>
          <td class="num">${cero(r.retardos)}${r.minutos_retardo ? `<span class="sub">${fmtNum(r.minutos_retardo)} min</span>` : ''}</td>
          <td class="num">${h(r.horas_trabajadas)}</td>
          <td class="num">${cero(r.horas_extra_dobles, h)}</td>
          <td class="num">${cero(r.horas_extra_triples, h)}</td>
          <td class="num">${cero(r.descansos_trabajados + r.festivos_trabajados)}</td>
          <td class="num">${cero(r.domingos_trabajados)}</td>
          <td class="num">${cero(r.vacaciones)}</td>
          <td class="num">${cero(r.permisos_con_goce + r.permisos_sin_goce)}${r.permisos_sin_goce ? `<span class="sub">${r.permisos_sin_goce} sin goce</span>` : ''}</td>
          <td class="num">${cero(r.incapacidad)}</td>
        </tr>`;
      }).join('')}</tbody></table></div>
      <p class="tabla-pie">Toca a una persona para ver su detalle por día.</p>`;
  }

  async function detalle(i) {
    const e = datos.empleados[i];
    const { el } = dialogo(cargando(), { titulo: `${e.empleado.nombre} · por día`, ancho: 'lg' });
    try {
      const r = await api(`admin/prenomina.php?desde=${datos.desde}&hasta=${datos.hasta}&empleado_id=${e.empleado.id}&detalle=1`);
      const d = r.empleados[0];
      const tz = ZONA();
      el.querySelector('.dialogo__cuerpo').innerHTML = `
        <div class="tabla-scroll"><table class="tabla tabla--compacta">
          <thead><tr><th>Día</th><th>Estado</th><th class="num">Entrada</th><th class="num">Salida</th><th class="num">Horas</th><th class="num">Retardo</th><th class="num">Extra</th></tr></thead>
          <tbody>${d.dias.map((x) => `<tr>
            <td>${esc(fechaLarga(x.fecha))}${x.festivo ? `<span class="sub">${esc(x.festivo)}</span>` : ''}</td>
            <td><span class="badge badge--${ESTADO_CLASE[x.estado] || 'neutral'}">${esc(x.estado)}</span>${x.nota ? `<span class="sub">${esc(x.nota)}</span>` : ''}</td>
            <td class="num">${x.entrada ? esc(fmtHora(x.entrada, tz)) : '—'}</td>
            <td class="num">${x.salida ? esc(fmtHora(x.salida, tz)) : '—'}</td>
            <td class="num">${x.minutos_trabajados ? h(x.minutos_trabajados / 60) : '—'}</td>
            <td class="num">${x.retardo_min ? `${x.retardo_min} min` : '—'}</td>
            <td class="num">${x.extra_min ? `${h(x.extra_min / 60)} h` : '—'}</td></tr>`).join('')}</tbody></table></div>`;
    } catch (ex) { el.querySelector('.dialogo__cuerpo').innerHTML = errorEstado(ex.message); }
  }

  async function exportar(boton) {
    boton.disabled = true;
    const txt = boton.innerHTML;
    boton.innerHTML = `${icono('loader', { tam: 20, clase: 'spin' })}<span>Preparando…</span>`;
    try {
      const [r] = await Promise.all([
        api(`admin/prenomina.php?${new URLSearchParams({ desde: datos.desde, hasta: datos.hasta, detalle: 1, ...(f.sede_id ? { sede_id: f.sede_id } : {}) })}`),
        cargarScript('vendor/xlsx.full.min.js'),
      ]);
      const XLSX = self.XLSX;
      const tz = ZONA();
      const hora = (ms) => (ms ? new Intl.DateTimeFormat('es-MX', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: tz }).format(ms) : '');
      const filas = r.empleados.map(({ empleado: e, resumen: s }) => ({
        'Número': e.numero, Nombre: e.nombre, RFC: e.rfc || '', CURP: e.curp || '', NSS: e.nss || '', Puesto: e.puesto || '', Departamento: e.departamento || '',
        Unidad: e.unidad || '', Sede: e.sede || '', Horario: e.horario || 'Sin horario', Salario: e.salario ?? '', 'Salario por': e.salario_periodo || '',
        'Días programados': s.dias_programados, 'Días trabajados': s.dias_trabajados, Faltas: s.faltas, 'Faltas justificadas': s.faltas_justificadas,
        Retardos: s.retardos, 'Minutos de retardo': s.minutos_retardo, 'Retardos justificados': s.retardos_justificados,
        'Horas trabajadas': s.horas_trabajadas, 'Horas extra dobles': s.horas_extra_dobles, 'Horas extra triples': s.horas_extra_triples,
        'Descansos trabajados': s.descansos_trabajados, 'Festivos trabajados': s.festivos_trabajados, 'Domingos trabajados (prima dominical)': s.domingos_trabajados,
        'Vacaciones (días)': s.vacaciones, 'Permisos con goce (días)': s.permisos_con_goce, 'Permisos sin goce (días)': s.permisos_sin_goce,
        'Incapacidad (días)': s.incapacidad, 'Jornadas sin salida': s.jornadas_incompletas,
      }));
      const dias = r.empleados.flatMap(({ empleado: e, dias: ds }) => ds.map((x) => ({
        'Número': e.numero, Nombre: e.nombre, Fecha: x.fecha, 'Día': diaSemana(x.fecha), Estado: x.estado, Entrada: hora(x.entrada), Salida: hora(x.salida),
        Horas: Math.round((x.minutos_trabajados / 60) * 100) / 100, 'Retardo (min)': x.retardo_min || '', 'Extra (min)': x.extra_min || '',
        Festivo: x.festivo || '', Nota: x.nota || '',
      })));
      const notas = [
        ['Prenómina Celioh.', ''], ['Periodo', `${r.desde} al ${r.hasta}`], ['Generada', new Date().toLocaleString('es-MX')],
        ['Festivos del periodo', r.festivos.map((x) => `${x.fecha} ${x.nombre}`).join('; ') || 'Ninguno'],
        ['Horas extra', `Tiempo trabajado de más en un día programado (desde ${r.extra_minimo_min} min). Por semana: las primeras 9 h dobles, el resto triples (LFT 66–68).`],
        ['Descanso trabajado', 'Día sin turno en su horario en el que checó (LFT 73).'], ['Festivo trabajado', 'Día de descanso obligatorio en el que checó (LFT 75).'],
        ['Domingos trabajados', 'Para la prima dominical (LFT 71).'], ['Faltas', 'Día programado sin checadas ni ausencia aprobada.'],
        ['Ausencias', 'Solo cuentan las solicitudes aprobadas en Celioh (vacaciones, permisos, incapacidades, justificantes).'],
      ];
      const libro = XLSX.utils.book_new();
      const h1 = XLSX.utils.json_to_sheet(filas);
      h1['!cols'] = Object.keys(filas[0] || { a: 1 }).map((k) => ({ wch: Math.max(10, Math.min(30, k.length + 2)) }));
      XLSX.utils.book_append_sheet(libro, h1, 'Prenómina');
      XLSX.utils.book_append_sheet(libro, XLSX.utils.json_to_sheet(dias), 'Por día');
      const h3 = XLSX.utils.aoa_to_sheet(notas);
      h3['!cols'] = [{ wch: 22 }, { wch: 100 }];
      XLSX.utils.book_append_sheet(libro, h3, 'Notas');
      XLSX.writeFile(libro, `celioh-prenomina-${r.desde}-a-${r.hasta}.xlsx`);
      aviso(`Excel listo: ${fmtNum(filas.length)} colaboradores.`);
    } catch (e) {
      aviso(e.message, 'error');
    } finally {
      boton.disabled = false;
      boton.innerHTML = txt;
    }
  }

  cont.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    const fila = e.target.closest('[data-fila]');
    if (b && b.dataset.periodo) { f.periodo = b.dataset.periodo; if (f.periodo !== 'fechas') { f.desde = ''; f.hasta = ''; } cargar(); return; }
    if (b && 'exportar' in b.dataset) { if (datos) exportar(b); return; }
    if (b && 'reintentar' in b.dataset) { cargar(); return; }
    if (fila) detalle(Number(fila.dataset.fila));
  });
  cont.addEventListener('keydown', (e) => {
    const fila = e.target.closest('[data-fila]');
    if (fila && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); detalle(Number(fila.dataset.fila)); }
  });
  cont.addEventListener('change', (e) => {
    if (e.target.name === 'sede_id') { f.sede_id = e.target.value; cargar(); }
    if (e.target.name === 'desde' || e.target.name === 'hasta') {
      f[e.target.name] = e.target.value;
      if (f.desde && f.hasta) cargar();
    }
  });
  cargar();
}
