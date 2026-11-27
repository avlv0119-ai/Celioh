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

/** Duración programada en ms (sin la comida). */
export function duracionProgramada(h) {
  if (!h) return null;
  return (((minutos(h.hora_salida) - minutos(h.hora_entrada) + 1440) % 1440) - h.comida_min) * 60000;
}

/** Puntualidad de una entrada: { fecha, diffMin, aTiempo, programado }. */
export function evaluarEntrada(ms, tz, h) {
  let fecha = fechaLocal(ms, tz);
  if (!h) return { fecha, diffMin: null, aTiempo: null, programado: false };
  let diff = minutosLocal(ms, tz) - minutos(h.hora_entrada);
  if (diff > 720) { diff -= 1440; fecha = sumarDias(fecha, 1); }
  if (diff <= -720) { diff += 1440; fecha = sumarDias(fecha, -1); }
  return { fecha, diffMin: diff, aTiempo: diff <= h.tolerancia_min, programado: h.dias.includes(diaSemana(fecha)) };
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
    if (horario) {
      const { fecha } = evaluarEntrada(abierta.inicio_ms, tz, horario);
      const finProg = msDeFechaHora(horario.cruza_medianoche ? sumarDias(fecha, 1) : fecha, horario.hora_salida, tz);
      principal = ahoraMs < finProg - 60 * 60000 ? 'salida_comer' : 'salida';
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
