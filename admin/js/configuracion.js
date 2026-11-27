// Hub › Configuración: corte de nómina, políticas, empresa y notificaciones.

import { api, esc, icono, aviso, mostrarErrorForm, cargando, errorEstado, fmtFechaLarga, fmtHora, DIAS } from './comun.js';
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

        <section class="tarjeta">
          <div class="tarjeta__cab"><h2>${icono('calendar-clock', { tam: 22 })} Horarios</h2></div>
          <p class="texto">Los horarios ahora tienen su propia sección, con horas distintas por día (por ejemplo, sábado medio día).</p>
          <div class="form__acciones"><a class="btn btn--secundario" href="#/horarios">${icono('arrow-right', { tam: 18 })}Ir a Horarios</a></div>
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
    if ('reintentar' in b.dataset) cargar();
  });

  if (!catalogos.cargado) await recargarCatalogos();
  await cargar();
  return null;
}
