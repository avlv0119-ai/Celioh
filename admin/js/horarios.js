// Hub › Horarios: turnos con horas y comida distintas por día.

import { api, esc, icono, dialogo, confirmar, aviso, mostrarErrorForm, cargando, vacio, errorEstado, fmtHoras, DIAS } from './comun.js';
import { catalogos, recargarCatalogos, ir } from './hub.js';
import { agruparSemana, etiquetaDias, horasSemana, turnoDelDia } from '../../js/jornada.js';

const hora12 = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'a. m.' : 'p. m.'}`;
};

export function resumenHorario(h) {
  return agruparSemana(h).map((g) => `${etiquetaDias(g.dias)} ${hora12(g.entrada)}–${hora12(g.salida)}`).join(' · ');
}

export async function montar(cont, params) {
  cont.innerHTML = `
    <div class="pagina-cab">
      <div><h1>Horarios</h1><p>Turnos con horas distintas por día. Se usan para la puntualidad, las horas esperadas y el estado de hoy.</p></div>
      <div class="filtros-linea"><button type="button" class="btn btn--primario" data-nuevo>${icono('circle-plus', { tam: 20 })}<span>Nuevo horario</span></button></div>
    </div>
    <section data-lista>${cargando()}</section>`;
  const lista = cont.querySelector('[data-lista]');

  async function cargar() {
    try {
      await recargarCatalogos();
      const hs = catalogos.horarios;
      lista.innerHTML = hs.length ? `<div class="rejilla-horarios">${hs.map((h) => {
        const grupos = agruparSemana(h);
        const nocturno = grupos.some((g) => g.salida <= g.entrada);
        return `
          <article class="tarjeta horario">
            <div class="horario__cab">
              <span class="kpi__ico ${nocturno ? 'kpi__ico--lav' : 'kpi__ico--cel'}">${icono(nocturno ? 'moon' : 'clock', { tam: 22 })}</span>
              <div><h2>${esc(h.nombre)}</h2><p class="texto-sec">${fmtHoras(horasSemana(h))} a la semana · tolerancia ${h.tolerancia_min} min</p></div>
            </div>
            <ul class="horario__dias">
              ${grupos.map((g) => `<li><strong>${etiquetaDias(g.dias)}</strong><span class="num">${hora12(g.entrada)} – ${hora12(g.salida)}${g.salida <= g.entrada ? ' <small>(día siguiente)</small>' : ''}</span>
                <span class="texto-sec">${g.comida_min ? `comida ${g.comida_min} min` : 'sin comida'}</span></li>`).join('')}
            </ul>
            <div class="horario__pie">
              <button type="button" class="enlace" data-ver-colab="${h.id}">${icono('users', { tam: 16 })}${h.colaboradores} ${h.colaboradores === 1 ? 'colaborador' : 'colaboradores'}</button>
              <div class="form__acciones">
                <button type="button" class="btn btn--terciario" data-quitar="${h.id}">${icono('trash', { tam: 18 })}Quitar</button>
                <button type="button" class="btn btn--secundario" data-editar="${h.id}">${icono('pencil', { tam: 18 })}Editar</button>
              </div>
            </div>
          </article>`;
      }).join('')}</div>` : vacio('Aún no hay horarios. Crea el primero: por ejemplo, lunes a viernes de 9 a 18 y sábado de 9 a 14.', 'calendar-clock');
    } catch (e) { lista.innerHTML = errorEstado(e.message); }
  }

  function formulario(h) {
    const filas = DIAS.slice(1).map((nombre, i) => {
      const dow = i + 1;
      const t = h ? turnoDelDia(h, dow) : (dow <= 5 ? { entrada: '09:00', salida: '18:00', comida_min: 60 } : null);
      return `
        <tr data-dow="${dow}" class="${t ? '' : 'semana__fila--libre'}">
          <th scope="row"><label class="check"><input type="checkbox" name="lab-${dow}" ${t ? 'checked' : ''}><span>${nombre}</span></label></th>
          <td><input class="campo__input" type="time" name="ent-${dow}" value="${t ? t.entrada : '09:00'}" aria-label="Entrada ${nombre}" ${t ? '' : 'disabled'}></td>
          <td><input class="campo__input" type="time" name="sal-${dow}" value="${t ? t.salida : '18:00'}" aria-label="Salida ${nombre}" ${t ? '' : 'disabled'}></td>
          <td><input class="campo__input" type="number" name="com-${dow}" min="0" max="240" step="5" value="${t ? t.comida_min : 60}" aria-label="Comida en minutos ${nombre}" ${t ? '' : 'disabled'}></td>
        </tr>`;
    }).join('');
    const { el, cerrar } = dialogo(`
      <form class="form" novalidate>
        <div class="form__fila">
          <label class="campo"><span class="campo__etiqueta">Nombre</span>
            <input class="campo__input" name="nombre" required maxlength="120" value="${esc(h ? h.nombre : '')}" placeholder="Ej.: Oficina con sábado"></label>
          <label class="campo"><span class="campo__etiqueta">Tolerancia de entrada (min)</span>
            <input class="campo__input" type="number" name="tolerancia_min" min="0" max="120" value="${h ? h.tolerancia_min : 10}"></label>
        </div>
        <div class="tabla-scroll">
          <table class="tabla semana">
            <thead><tr><th scope="col">Día laboral</th><th scope="col">Entrada</th><th scope="col">Salida</th><th scope="col">Comida (min)</th></tr></thead>
            <tbody>${filas}</tbody>
          </table>
        </div>
        <div class="semana__ayuda">
          <button type="button" class="btn-chip" data-copiar>${icono('check-check', { tam: 16 })}Copiar el primer día a todos los días laborales</button>
          <p class="texto-sec">Si la salida es antes que la entrada, el turno termina al día siguiente (nocturno).</p>
        </div>
        <p class="nota nota--info" data-resumen>${icono('calendar-clock', { tam: 18 })}<span></span></p>
        <p class="form__error" role="alert"></p>
        <div class="form__acciones">
          <button type="button" class="btn btn--terciario" data-cerrar>Cancelar</button>
          <button type="submit" class="btn btn--primario">Guardar horario</button>
        </div>
      </form>`, { titulo: h ? `Editar ${h.nombre}` : 'Nuevo horario', ancho: 'lg' });
    const form = el.querySelector('form');

    const leer = () => {
      const semana = {};
      for (let d = 1; d <= 7; d++) {
        if (form[`lab-${d}`].checked) {
          semana[d] = { entrada: form[`ent-${d}`].value, salida: form[`sal-${d}`].value, comida_min: Number(form[`com-${d}`].value) || 0 };
        }
      }
      return semana;
    };
    const actualizar = () => {
      for (let d = 1; d <= 7; d++) {
        const on = form[`lab-${d}`].checked;
        ['ent', 'sal', 'com'].forEach((k) => { form[`${k}-${d}`].disabled = !on; });
        form.querySelector(`tr[data-dow="${d}"]`).classList.toggle('semana__fila--libre', !on);
      }
      const semana = leer();
      const hTmp = { semana, dias: Object.keys(semana).map(Number) };
      el.querySelector('[data-resumen] span').textContent = Object.keys(semana).length
        ? `${resumenHorario(hTmp)} · ${fmtHoras(horasSemana(hTmp))} a la semana`
        : 'Marca al menos un día laboral.';
    };
    form.addEventListener('input', actualizar);
    form.addEventListener('change', actualizar);
    el.querySelector('[data-copiar]').addEventListener('click', () => {
      const primero = [1, 2, 3, 4, 5, 6, 7].find((d) => form[`lab-${d}`].checked);
      if (!primero) return;
      for (let d = 1; d <= 7; d++) {
        if (d !== primero && form[`lab-${d}`].checked) {
          ['ent', 'sal', 'com'].forEach((k) => { form[`${k}-${d}`].value = form[`${k}-${primero}`].value; });
        }
      }
      actualizar();
    });
    actualizar();
    form.nombre.focus();

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const cuerpo = { nombre: form.nombre.value.trim(), tolerancia_min: Number(form.tolerancia_min.value), semana: leer() };
      try {
        await api(h ? `admin/horarios.php?id=${h.id}` : 'admin/horarios.php', { metodo: h ? 'PUT' : 'POST', cuerpo });
        aviso(h ? 'Horario actualizado. Los teléfonos lo reciben al sincronizar.' : 'Horario creado. Asígnalo en Colaboradores.');
        cerrar();
        cargar();
      } catch (ex) { mostrarErrorForm(form, ex); }
    });
  }

  cont.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if ('nuevo' in b.dataset) formulario(null);
    if (b.dataset.editar) formulario(catalogos.horarios.find((h) => h.id === Number(b.dataset.editar)));
    if (b.dataset.verColab) ir('colaboradores', { horario: b.dataset.verColab });
    if (b.dataset.quitar) {
      const h = catalogos.horarios.find((x) => x.id === Number(b.dataset.quitar));
      const r = await confirmar({ titulo: `Quitar ${esc(h.nombre)}`, texto: `${h.colaboradores} colaborador(es) quedarán sin horario.`, boton: 'Quitar', peligro: true });
      if (!r.ok) return;
      try { await api(`admin/horarios.php?id=${h.id}`, { metodo: 'DELETE' }); aviso('Horario quitado.'); cargar(); } catch (ex) { aviso(ex.message, 'error'); }
    }
    if ('reintentar' in b.dataset) cargar();
  });

  await cargar();
  if (params.nuevo) formulario(null);
  return null;
}
