// Hub › Configuración: corte de nómina, políticas, horarios y notificaciones.

import { api, esc, icono, dialogo, confirmar, aviso, mostrarErrorForm, cargando, errorEstado, fmtFechaLarga, fmtHora, DIAS, DIAS_CORTOS } from './comun.js';
import { catalogos, recargarCatalogos, actualizarCorte } from './hub.js';

export async function montar(cont) {
  cont.innerHTML = `
    <div class="pagina-cab"><div><h1>Configuración</h1><p>Reglas de tu empresa. Los teléfonos reciben los cambios al sincronizar.</p></div></div>
    <div data-cuerpo>${cargando()}</div>`;
  const cuerpo = cont.querySelector('[data-cuerpo]');

  async function cargar() {
    try {
      const c = await api('admin/configuracion.php');
      pintar(c);
    } catch (e) { cuerpo.innerHTML = errorEstado(e.message); }
  }

  function pintar(c) {
    const k = c.configuracion;
    cuerpo.innerHTML = `
      <div class="rejilla-config">
        <form class="tarjeta form" data-form="corte" novalidate>
          <div class="tarjeta__cab"><h2>${icono('calendar-clock', { tam: 22 })} Corte de nómina</h2></div>
          <div class="form__fila">
            <label class="campo"><span class="campo__etiqueta">Día del corte</span>
              <select class="campo__input" name="corte_dia">${DIAS.slice(1).map((d, i) => `<option value="${i + 1}" ${k.corte_dia === i + 1 ? 'selected' : ''}>${d}</option>`).join('')}</select></label>
            <label class="campo"><span class="campo__etiqueta">Hora del corte</span>
              <input class="campo__input" type="time" name="corte_hora" value="${esc(k.corte_hora)}" required></label>
          </div>
          <label class="campo"><span class="campo__etiqueta">Recordatorio push el día del corte</span>
            <input class="campo__input" type="time" name="recordatorio_hora" value="${esc(k.recordatorio_hora)}" required></label>
          <p class="nota nota--info">${icono('info', { tam: 18 })}<span>Próximo corte: <strong>${esc(fmtFechaLarga(c.corte.siguiente_ms, c.corte.zona_horaria))}, ${esc(fmtHora(c.corte.siguiente_ms, c.corte.zona_horaria))}</strong> (${esc(c.corte.zona_horaria)}). Las checadas que lleguen después del corte conservan su fecha y hora, pero se marcan «fuera de corte».</span></p>
          <p class="form__error" role="alert"></p>
          <div class="form__acciones"><button type="submit" class="btn btn--primario">Guardar corte</button></div>
        </form>

        <form class="tarjeta form" data-form="politicas" novalidate>
          <div class="tarjeta__cab"><h2>${icono('shield-check', { tam: 22 })} Políticas al checar</h2></div>
          <fieldset class="campo"><legend class="campo__etiqueta">Face ID / huella</legend>
            <div class="opciones">
              <label class="opcion"><input type="radio" name="biometria" value="opcional" ${k.biometria === 'opcional' ? 'checked' : ''}><span><strong>Opcional</strong><small>Cada quien decide activarla en su perfil.</small></span></label>
              <label class="opcion"><input type="radio" name="biometria" value="requerida" ${k.biometria === 'requerida' ? 'checked' : ''}><span><strong>Requerida</strong><small>Sin biometría se pide el PIN y la checada queda marcada para revisión.</small></span></label>
            </div></fieldset>
          <div class="form__fila">
            <label class="campo"><span class="campo__etiqueta">Precisión GPS máxima (m)</span>
              <input class="campo__input" type="number" name="precision_max_m" min="10" max="1000" value="${k.precision_max_m}"></label>
            <label class="campo"><span class="campo__etiqueta">Tolerancia del reloj (min)</span>
              <input class="campo__input" type="number" name="tolerancia_reloj_min" min="1" max="120" value="${k.tolerancia_reloj_min}"></label>
          </div>
          <p class="texto-sec">Si la hora del teléfono se desvía más que la tolerancia, la checada se guarda pero se marca como sospechosa.</p>
          <p class="form__error" role="alert"></p>
          <div class="form__acciones"><button type="submit" class="btn btn--primario">Guardar políticas</button></div>
        </form>

        <form class="tarjeta form" data-form="empresa" novalidate>
          <div class="tarjeta__cab"><h2>${icono('edificio', { tam: 22 })} Empresa</h2></div>
          <label class="campo"><span class="campo__etiqueta">Nombre</span><input class="campo__input" name="nombre" value="${esc(c.organizacion.nombre)}" required maxlength="150"></label>
          <label class="campo"><span class="campo__etiqueta">Código para iniciar sesión</span><input class="campo__input" value="${esc(c.organizacion.codigo)}" disabled></label>
          <label class="campo"><span class="campo__etiqueta">Zona horaria del corte</span>
            <select class="campo__input" name="zona_horaria">${['America/Monterrey', 'America/Mexico_City', 'America/Merida', 'America/Cancun', 'America/Chihuahua', 'America/Mazatlan', 'America/Hermosillo', 'America/Tijuana'].map((z) => `<option ${c.organizacion.zona_horaria === z ? 'selected' : ''}>${z}</option>`).join('')}</select></label>
          <p class="form__error" role="alert"></p>
          <div class="form__acciones"><button type="submit" class="btn btn--primario">Guardar empresa</button></div>
        </form>

        <section class="tarjeta">
          <div class="tarjeta__cab"><h2>${icono('bell', { tam: 22 })} Notificaciones y servidor</h2></div>
          <dl class="datos">
            <div><dt>Web Push (iPhone)</dt><dd>${c.servidor.push ? '<span class="badge badge--ok">' + icono('circle-check') + 'Configurado</span>' : '<span class="badge badge--err">' + icono('alerta') + 'Faltan llaves VAPID</span>'}</dd></div>
            <div><dt>Dominio de Face ID / huella</dt><dd>${c.servidor.webauthn_rp_id ? esc(c.servidor.webauthn_rp_id) : '<span class="badge badge--err">' + icono('alerta') + 'Sin configurar</span>'}</dd></div>
            <div><dt>Último recordatorio enviado</dt><dd>${esc(k.ultimo_recordatorio || 'Nunca')}</dd></div>
          </dl>
          <form class="form form--linea" data-form="prueba" novalidate>
            <label class="campo"><span class="campo__etiqueta">Enviar notificación de prueba a</span>
              <select class="campo__input" name="empleado_id">${catalogos.empleados.filter((e) => e.activo && e.notificaciones).map((e) => `<option value="${e.id}">${esc(e.nombre)}</option>`).join('') || '<option value="">Nadie ha activado los avisos</option>'}</select></label>
            <button type="submit" class="btn btn--secundario" ${c.servidor.push ? '' : 'disabled'}>${icono('send', { tam: 18 })}Enviar</button>
          </form>
        </section>

        <section class="tarjeta tarjeta--ancha">
          <div class="tarjeta__cab"><h2>${icono('clock', { tam: 22 })} Horarios</h2>
            <button type="button" class="btn btn--secundario" data-horario-nuevo>${icono('circle-plus', { tam: 18 })}Nuevo horario</button></div>
          ${catalogos.horarios.length ? `<div class="tabla-scroll"><table class="tabla">
            <thead><tr><th scope="col">Nombre</th><th scope="col">Horario</th><th scope="col">Días</th><th scope="col" class="num">Tolerancia</th><th scope="col" class="num">Comida</th><th scope="col" class="num">Colaboradores</th><th scope="col"><span class="sr-only">Acciones</span></th></tr></thead>
            <tbody>${catalogos.horarios.map((h) => `<tr>
              <td><strong>${esc(h.nombre)}</strong></td>
              <td class="num">${h.hora_entrada}–${h.hora_salida}${h.cruza_medianoche ? ' <span class="badge badge--pend">' + icono('moon') + 'Nocturno</span>' : ''}</td>
              <td>${h.dias.map((d) => DIAS_CORTOS[d]).join(' ')}</td>
              <td class="num">${h.tolerancia_min} min</td><td class="num">${h.comida_min} min</td><td class="num">${h.colaboradores}</td>
              <td class="acciones-fila"><button type="button" class="btn-icono" data-horario="${h.id}" aria-label="Editar ${esc(h.nombre)}">${icono('pencil', { tam: 18 })}</button>
                <button type="button" class="btn-icono" data-horario-quitar="${h.id}" aria-label="Quitar ${esc(h.nombre)}">${icono('trash', { tam: 18 })}</button></td>
            </tr>`).join('')}</tbody></table></div>` : '<p class="texto-sec">Sin horarios. Crea uno para medir puntualidad y horas esperadas.</p>'}
        </section>
      </div>`;
  }

  async function guardar(form, datos) {
    try {
      const c = await api('admin/configuracion.php', { metodo: 'PUT', cuerpo: datos });
      actualizarCorte(c.corte);
      aviso('Configuración guardada.');
      pintar(c);
    } catch (e) { mostrarErrorForm(form, e); }
  }

  function formHorario(h) {
    const { el, cerrar } = dialogo(`
      <form class="form" novalidate>
        <label class="campo"><span class="campo__etiqueta">Nombre</span><input class="campo__input" name="nombre" required maxlength="120" value="${esc(h ? h.nombre : '')}" placeholder="Jornada estándar"></label>
        <div class="form__fila">
          <label class="campo"><span class="campo__etiqueta">Entrada</span><input class="campo__input" type="time" name="hora_entrada" required value="${h ? h.hora_entrada : '09:00'}"></label>
          <label class="campo"><span class="campo__etiqueta">Salida</span><input class="campo__input" type="time" name="hora_salida" required value="${h ? h.hora_salida : '18:00'}"></label>
        </div>
        <p class="texto-sec">Si la salida es antes que la entrada, es un turno nocturno que termina al día siguiente.</p>
        <fieldset class="campo"><legend class="campo__etiqueta">Días laborales</legend>
          <div class="dias">${DIAS.slice(1).map((d, i) => `<label class="dia-check"><input type="checkbox" name="dias" value="${i + 1}" ${(h ? h.dias : [1, 2, 3, 4, 5]).includes(i + 1) ? 'checked' : ''}><span title="${d}">${DIAS_CORTOS[i + 1]}</span></label>`).join('')}</div></fieldset>
        <div class="form__fila">
          <label class="campo"><span class="campo__etiqueta">Tolerancia de entrada (min)</span><input class="campo__input" type="number" name="tolerancia_min" min="0" max="120" value="${h ? h.tolerancia_min : 10}"></label>
          <label class="campo"><span class="campo__etiqueta">Comida (min)</span><input class="campo__input" type="number" name="comida_min" min="0" max="240" value="${h ? h.comida_min : 60}"></label>
        </div>
        <p class="form__error" role="alert"></p>
        <div class="form__acciones"><button type="button" class="btn btn--terciario" data-cerrar>Cancelar</button><button type="submit" class="btn btn--primario">Guardar horario</button></div>
      </form>`, { titulo: h ? `Editar ${h.nombre}` : 'Nuevo horario', ancho: 'md' });
    const form = el.querySelector('form');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const datos = {
        nombre: form.nombre.value.trim(), hora_entrada: form.hora_entrada.value, hora_salida: form.hora_salida.value,
        dias: [...form.querySelectorAll('[name=dias]:checked')].map((x) => Number(x.value)),
        tolerancia_min: Number(form.tolerancia_min.value), comida_min: Number(form.comida_min.value),
      };
      try {
        await api(h ? `admin/horarios.php?id=${h.id}` : 'admin/horarios.php', { metodo: h ? 'PUT' : 'POST', cuerpo: datos });
        aviso('Horario guardado.');
        cerrar();
        await recargarCatalogos();
        cargar();
      } catch (ex) { mostrarErrorForm(form, ex); }
    });
  }

  cuerpo.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target;
    const t = form.dataset.form;
    if (t === 'corte') guardar(form, { corte_dia: Number(form.corte_dia.value), corte_hora: form.corte_hora.value, recordatorio_hora: form.recordatorio_hora.value });
    if (t === 'politicas') guardar(form, { biometria: form.biometria.value, precision_max_m: Number(form.precision_max_m.value), tolerancia_reloj_min: Number(form.tolerancia_reloj_min.value) });
    if (t === 'empresa') guardar(form, { nombre: form.nombre.value.trim(), zona_horaria: form.zona_horaria.value });
    if (t === 'prueba') {
      if (!form.empleado_id.value) return;
      try {
        const r = await api('admin/push_prueba.php', { metodo: 'POST', cuerpo: { empleado_id: Number(form.empleado_id.value) } });
        aviso(`Enviada a ${r.entregadas} de ${r.enviadas} dispositivo(s).`, r.entregadas ? 'ok' : 'error');
      } catch (ex) { aviso(ex.message, 'error', 6000); }
    }
  });
  cuerpo.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if ('horarioNuevo' in b.dataset) formHorario(null);
    if (b.dataset.horario) formHorario(catalogos.horarios.find((h) => h.id === Number(b.dataset.horario)));
    if (b.dataset.horarioQuitar) {
      const h = catalogos.horarios.find((x) => x.id === Number(b.dataset.horarioQuitar));
      const r = await confirmar({ titulo: `Quitar ${h.nombre}`, texto: `${h.colaboradores} colaborador(es) quedarán sin horario.`, boton: 'Quitar', peligro: true });
      if (!r.ok) return;
      try { await api(`admin/horarios.php?id=${h.id}`, { metodo: 'DELETE' }); await recargarCatalogos(); cargar(); } catch (ex) { aviso(ex.message, 'error'); }
    }
    if ('reintentar' in b.dataset) cargar();
  });

  if (!catalogos.cargado) await recargarCatalogos();
  await cargar();
  return null;
}
