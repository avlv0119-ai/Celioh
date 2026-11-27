// Cálculo de jornada (misma lógica que api/lib/jornada.php).
// Una jornada empieza con "entrada" y termina con "salida"; se atribuye al día
// de la entrada (los turnos nocturnos cuentan completos el día que empezaron).

import { fechaLocal, minutosLocal, diaSemana, sumarDias, msDeFechaHora } from './ui.js';

export const TIPOS = {
  entrada: { etiqueta: 'Entrada', accion: 'Registrar entrada', icono: 'log-in' },
  salida_comer: { etiqueta: 'Salida a comer', accion: 'Salir a comer', icono: 'utensils' },
  regreso_comer: { etiqueta: 'Regreso de comer', accion: 'Regresar de comer', icono: 'undo' },
  salida: { etiqueta: 'Salida', accion: 'Registrar salida', icono: 'log-out' },
};

const ABIERTA_MAX_MS = 20 * 3600 * 1000;

/** eventos: [{ tipo, ms }] ordenados y sin anuladas. */
export function calcularJornadas(eventos, ahoraMs, tz) {
  const jornadas = [];
  let cur = null;
  const nueva = (ev) => ({
    fecha: fechaLocal(ev.ms, tz), inicio_ms: ev.ms, fin_ms: null, ultimo_ms: ev.ms, estado: 'trabajando',
    trabajado_ms: 0, comida_ms: 0, comio: false, abierta: false, incompleta: false, eventos: [],
  });
  const cerrar = (incompleta) => {
    if (cur) { cur.incompleta = cur.incompleta || incompleta; jornadas.push(cur); cur = null; }
  };
  for (const ev of eventos) {
    switch (ev.tipo) {
      case 'entrada':
        if (cur) cerrar(true);
        cur = nueva(ev);
        break;
      case 'salida_comer':
        if (!cur) { cur = nueva(ev); cur.incompleta = true; cur.estado = 'comida'; cur.comio = true; break; }
        if (cur.estado === 'trabajando') cur.trabajado_ms += ev.ms - cur.ultimo_ms;
        cur.estado = 'comida';
        cur.comio = true;
        break;
      case 'regreso_comer':
        if (!cur) { cur = nueva(ev); cur.incompleta = true; cur.comio = true; break; }
        if (cur.estado === 'comida') cur.comida_ms += ev.ms - cur.ultimo_ms;
        cur.estado = 'trabajando';
        break;
      case 'salida': {
        if (!cur) { cur = nueva(ev); cur.incompleta = true; cur.estado = 'terminada'; }
        else {
          if (cur.estado === 'trabajando') cur.trabajado_ms += ev.ms - cur.ultimo_ms;
          if (cur.estado === 'comida') cur.comida_ms += ev.ms - cur.ultimo_ms;
          cur.estado = 'terminada';
        }
        cur.fin_ms = ev.ms;
        cur.ultimo_ms = ev.ms;
        cur.eventos.push(ev);
        cerrar(false);
        continue;
      }
      default:
        continue;
    }
    cur.ultimo_ms = ev.ms;
    cur.eventos.push(ev);
  }
  if (cur) {
    if (ahoraMs - cur.ultimo_ms < ABIERTA_MAX_MS) {
      cur.abierta = true;
      if (cur.estado === 'trabajando') cur.trabajado_ms += Math.max(0, ahoraMs - cur.ultimo_ms);
      jornadas.push(cur);
    } else {
      cerrar(true);
    }
  }
  return jornadas;
}

function minutos(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

const DIA_ABR = ['', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

/** Turno de un día (1 = lunes … 7 = domingo): { entrada, salida, comida_min, cruza_medianoche } o null. */
export function turnoDelDia(h, dow) {
  if (!h) return null;
  if (h.semana && Object.keys(h.semana).length) return h.semana[dow] || h.semana[String(dow)] || null;
  // Perfil guardado antes de los horarios por día
  return h.dias && h.dias.includes(dow)
    ? { entrada: h.hora_entrada, salida: h.hora_salida, comida_min: h.comida_min, cruza_medianoche: h.cruza_medianoche }
    : null;
}

/** Duración programada en ms (sin la comida) del turno de una fecha, o del primer día laboral. */
export function duracionProgramada(h, fecha) {
  if (!h) return null;
  const t = fecha ? turnoDelDia(h, diaSemana(fecha)) : turnoDelDia(h, (h.dias || [])[0]);
  if (!t) return null;
  return Math.max(0, ((minutos(t.salida) - minutos(t.entrada) + 1440) % 1440) - t.comida_min) * 60000;
}

/** Horas programadas en la semana (ms). */
export function horasSemana(h) {
  let total = 0;
  for (let d = 1; d <= 7; d++) {
    const t = turnoDelDia(h, d);
    if (t) total += Math.max(0, ((minutos(t.salida) - minutos(t.entrada) + 1440) % 1440) - t.comida_min) * 60000;
  }
  return total;
}

/** Agrupa días consecutivos con el mismo turno: [{ dias: [1..5], entrada, salida, comida_min }]. */
export function agruparSemana(h) {
  const grupos = [];
  for (let d = 1; d <= 7; d++) {
    const t = turnoDelDia(h, d);
    if (!t) continue;
    const ult = grupos[grupos.length - 1];
    if (ult && ult.dias[ult.dias.length - 1] === d - 1 && ult.entrada === t.entrada && ult.salida === t.salida && ult.comida_min === t.comida_min) {
      ult.dias.push(d);
    } else {
      grupos.push({ dias: [d], ...t });
    }
  }
  return grupos;
}

/** "Lun–Vie", "Sáb", "Sáb y Dom". */
export function etiquetaDias(dias) {
  if (dias.length === 1) return DIA_ABR[dias[0]];
  if (dias.length === 2) return `${DIA_ABR[dias[0]]} y ${DIA_ABR[dias[1]]}`;
  return `${DIA_ABR[dias[0]]}–${DIA_ABR[dias[dias.length - 1]]}`;
}

/**
 * Puntualidad de una entrada frente al turno del día que le corresponde
 * (busca ayer, hoy y mañana por los turnos que cruzan medianoche).
 * Devuelve { fecha, diffMin, aTiempo, programado, turno }.
 */
export function evaluarEntrada(ms, tz, h) {
  const hoy = fechaLocal(ms, tz);
  if (!h) return { fecha: hoy, diffMin: null, aTiempo: null, programado: false, turno: null };
  const min = minutosLocal(ms, tz);
  let mejor = null;
  for (const off of [0, -1, 1]) {
    const f = sumarDias(hoy, off);
    const t = turnoDelDia(h, diaSemana(f));
    if (!t) continue;
    const diff = min - minutos(t.entrada) - off * 1440;
    if (Math.abs(diff) <= 720 && (!mejor || Math.abs(diff) < Math.abs(mejor.diffMin))) {
      mejor = { fecha: f, diffMin: diff, aTiempo: diff <= h.tolerancia_min, programado: true, turno: t };
    }
  }
  return mejor || { fecha: hoy, diffMin: null, aTiempo: null, programado: false, turno: null };
}

/**
 * Estado actual y acciones válidas.
 * Devuelve { estado: sin_iniciar|trabajando|comida|terminada, jornada, acciones[], principal }
 */
export function estadoActual(eventos, ahoraMs, tz, horario) {
  const jornadas = calcularJornadas(eventos, ahoraMs, tz);
  const abierta = jornadas.find((j) => j.abierta && j.estado !== 'terminada');
  const hoy = fechaLocal(ahoraMs, tz);
  const ultimaHoy = [...jornadas].reverse().find((j) => j.fecha === hoy);

  if (!abierta) {
    return {
      estado: ultimaHoy && ultimaHoy.estado === 'terminada' ? 'terminada' : 'sin_iniciar',
      jornada: ultimaHoy || null,
      jornadas,
      acciones: ['entrada'],
      principal: 'entrada',
    };
  }
  if (abierta.estado === 'comida') {
    return { estado: 'comida', jornada: abierta, jornadas, acciones: ['regreso_comer', 'salida'], principal: 'regreso_comer' };
  }
  const acciones = abierta.comio ? ['salida'] : ['salida_comer', 'salida'];
  let principal = 'salida';
  if (!abierta.comio) {
    const ev = horario ? evaluarEntrada(abierta.inicio_ms, tz, horario) : null;
    if (ev && ev.turno) {
      const t = ev.turno;
      const finProg = msDeFechaHora(t.salida <= t.entrada ? sumarDias(ev.fecha, 1) : ev.fecha, t.salida, tz);
      principal = t.comida_min > 0 && ahoraMs < finProg - 60 * 60000 ? 'salida_comer' : 'salida';
    } else {
      principal = abierta.trabajado_ms < 6 * 3600000 ? 'salida_comer' : 'salida';
    }
  }
  return { estado: 'trabajando', jornada: abierta, jornadas, acciones, principal };
}

/** Une checadas locales y del servidor (el servidor manda: trae correcciones). */
export function unirEventos(locales, servidor) {
  const mapa = new Map();
  for (const c of locales) {
    mapa.set(c.uuid, { uuid: c.uuid, tipo: c.tipo, ms: c.ts_ms, local: c, anulada: false });
  }
  for (const s of servidor) {
    const previo = mapa.get(s.uuid);
    mapa.set(s.uuid, { uuid: s.uuid, tipo: s.tipo, ms: s.ocurrida_ms, servidor: s, local: previo && previo.local, anulada: s.banderas.anulada });
  }
  return [...mapa.values()].sort((a, b) => a.ms - b.ms);
}
