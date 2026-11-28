// Hub › Configuración: corte de nómina, políticas, empresa y notificaciones.

import { api, esc, icono, aviso, confirmar, mostrarErrorForm, cargando, errorEstado, fmtFechaLarga, fmtHora, DIAS, sesion, guardarSesion } from './comun.js';
import { catalogos, recargarCatalogos, actualizarCorte } from './hub.js';
import { montarAdministradores } from './cuentas.js';
import { montarSistema } from './sistema.js';

export async function montar(cont, params = {}) {
  cont.innerHTML = `
    <div class="pagina-cab"><div><h1>Configuración</h1><p>Reglas de tu empresa. Los teléfonos reciben los cambios al sincronizar.</p></div></div>
    <div data-cuerpo>${cargando()}</div>`;
  const cuerpo = cont.querySelector('[data-cuerpo]');
  let codigoActual = '';
  // Link de la app con el código ya puesto (la app vive una carpeta arriba del Hub)
  const linkApp = (codigo) => `${new URL('../', location.href).href}?empresa=${encodeURIComponent(codigo)}`;

  async function cargar() {
    try {
      const c = await api('admin/configuracion.php');
      pintar(c);
    } catch (e) { cuerpo.innerHTML = errorEstado(e.message); }
  }

  function pintar(c) {
    const k = c.configuracion;
    codigoActual = c.organizacion.codigo;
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
          <label class="check"><input type="checkbox" name="foto_home_office" ${k.foto_home_office ? 'checked' : ''}><span><strong>Pedir selfie al checar en home office</strong><br>
            <small class="texto-sec">Para quienes trabajan en sitio se activa en cada sede. La foto solo la ve RH; avisa a tu equipo antes (aviso de privacidad).</small></span></label>
          <p class="form__error" role="alert"></p>
          <div class="form__acciones"><button type="submit" class="btn btn--primario">Guardar políticas</button></div>
        </form>

        <form class="tarjeta form" data-form="nomina" novalidate>
          <div class="tarjeta__cab"><h2>${icono('calculator', { tam: 22 })} Prenómina y días de descanso</h2></div>
          <label class="campo"><span class="campo__etiqueta">Horas extra: contar desde (minutos de más en el día)</span>
            <input class="campo__input" type="number" name="extra_minimo_min" min="0" max="120" step="5" value="${k.extra_minimo_min}"></label>
          <p class="texto-sec">Si alguien se queda 10 minutos de más no cuenta como extra; desde este mínimo sí. Las primeras 9 h de la semana van dobles y el resto triples (LFT).</p>
          <label class="campo"><span class="campo__etiqueta">Días de descanso propios de la empresa <span class="opcional">(además de los de ley)</span></span>
            <textarea class="campo__input" name="festivos_extra" rows="2" placeholder="2026-12-24, 2026-12-31">${esc(k.festivos_extra.join(', '))}</textarea></label>
          <p class="texto-sec">Fechas separadas por coma (año-mes-día). Los de ley (1 ene, 1er lunes de feb, 3er lunes de mar, 1 may, 16 sep, 3er lunes de nov, 25 dic y el cambio de Presidente) ya se toman en cuenta.</p>
          <p class="form__error" role="alert"></p>
          <div class="form__acciones"><button type="submit" class="btn btn--primario">Guardar</button></div>
        </form>

        <form class="tarjeta form" data-form="empresa" novalidate>
          <div class="tarjeta__cab"><h2>${icono('edificio', { tam: 22 })} Empresa</h2></div>
          <label class="campo"><span class="campo__etiqueta">Nombre</span><input class="campo__input" name="nombre" value="${esc(c.organizacion.nombre)}" required maxlength="150"></label>
          <label class="campo"><span class="campo__etiqueta">Código para iniciar sesión</span>
            <input class="campo__input" name="codigo" value="${esc(c.organizacion.codigo)}" required minlength="2" maxlength="30" pattern="[a-z0-9\-]{2,30}"
              autocapitalize="none" autocomplete="off" spellcheck="false" aria-describedby="ayuda-codigo">
            <span class="texto-sec" id="ayuda-codigo">Lo escriben tus colaboradores en la app: minúsculas, números o guion. Si lo cambias, el anterior sigue funcionando.</span></label>
          <p class="link-app">${icono('share', { tam: 16 })}<span>Link para tus colaboradores (ya trae el código):
            <a href="${esc(linkApp(c.organizacion.codigo))}" target="_blank" rel="noopener">${esc(linkApp(c.organizacion.codigo))}</a></span></p>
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

        <section class="tarjeta tarjeta--ancha" data-sistema id="sistema"></section>

        <section class="tarjeta tarjeta--ancha" data-admins>
          <div class="tarjeta__cab">
            <div><h2>${icono('users', { tam: 22 })} Administradores del Hub</h2>
              <p class="texto-sec">Todos tienen acceso completo a esta empresa. Cada uno entra con su correo y contraseña, y lo que hace queda en Auditoría.</p></div>
            <button type="button" class="btn btn--secundario" data-nuevo-admin>${icono('user-plus', { tam: 18 })}Nuevo administrador</button>
          </div>
          <div data-lista></div>
        </section>

        <section class="tarjeta">
          <div class="tarjeta__cab"><h2>${icono('calendar-clock', { tam: 22 })} Horarios</h2></div>
          <p class="texto">Los horarios ahora tienen su propia sección, con horas distintas por día (por ejemplo, sábado medio día).</p>
          <div class="form__acciones"><a class="btn btn--secundario" href="#/horarios">${icono('arrow-right', { tam: 18 })}Ir a Horarios</a></div>
        </section>
      </div>`;
    montarAdministradores(cuerpo.querySelector('[data-admins]'));
    montarSistema(cuerpo.querySelector('[data-sistema]')).then(() => {
      if (params.ver === 'sistema') cuerpo.querySelector('[data-sistema]').scrollIntoView({ block: 'start' });
    });
  }

  async function guardar(form, datos, mensaje = 'Configuración guardada.') {
    try {
      const c = await api('admin/configuracion.php', { metodo: 'PUT', cuerpo: datos });
      actualizarCorte(c.corte);
      // Nombre, código y zona también viven en la sesión del Hub y en el encabezado
      const s = sesion();
      if (s) guardarSesion({ ...s, admin: { ...s.admin, organizacion: { ...s.admin.organizacion, ...c.organizacion } } });
      const empresa = document.querySelector('.barra__empresa span');
      if (empresa) empresa.textContent = c.organizacion.nombre;
      aviso(mensaje);
      pintar(c);
    } catch (e) { mostrarErrorForm(form, e); }
  }

  cuerpo.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target;
    const t = form.dataset.form;
    if (t === 'corte') guardar(form, { corte_dia: Number(form.corte_dia.value), corte_hora: form.corte_hora.value, recordatorio_hora: form.recordatorio_hora.value });
    if (t === 'politicas') guardar(form, { biometria: form.biometria.value, precision_max_m: Number(form.precision_max_m.value), tolerancia_reloj_min: Number(form.tolerancia_reloj_min.value), foto_home_office: form.foto_home_office.checked });
    if (t === 'nomina') {
      const fechas = form.festivos_extra.value.split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);
      const malas = fechas.filter((x) => !/^\d{4}-\d{2}-\d{2}$/.test(x));
      if (malas.length) { form.querySelector('.form__error').textContent = `Revisa estas fechas (año-mes-día): ${malas.join(', ')}`; return; }
      guardar(form, { extra_minimo_min: Number(form.extra_minimo_min.value), festivos_extra: fechas });
    }
    if (t === 'empresa') {
      const codigo = form.codigo.value.trim().toLowerCase();
      let mensaje;
      if (codigo !== codigoActual) {
        const c = await confirmar({
          titulo: 'Cambiar el código de empresa',
          texto: `Tus colaboradores escribirán «<strong>${esc(codigo)}</strong>» al iniciar sesión. Quienes ya tienen sesión abierta siguen igual, y «${esc(codigoActual)}» seguirá funcionando para no dejar fuera a nadie.`,
          boton: 'Cambiar código',
        });
        if (!c.ok) return;
        mensaje = `Listo: el código ahora es «${codigo}».`;
      }
      guardar(form, { nombre: form.nombre.value.trim(), codigo, zona_horaria: form.zona_horaria.value }, mensaje);
    }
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
    if (!b || b.closest('[data-admins]') || b.closest('[data-sistema]')) return;
    if ('reintentar' in b.dataset) cargar();
  });
  cuerpo.addEventListener('input', (e) => {
    if (e.target.name === 'codigo') e.target.value = e.target.value.toLowerCase().replace(/\s+/g, '-');
  });

  if (!catalogos.cargado) await recargarCatalogos();
  await cargar();
  return null;
}
