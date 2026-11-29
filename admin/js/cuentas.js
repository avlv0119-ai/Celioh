// Hub › Cuentas de administrador: «Mi cuenta» (menú de usuario) y la lista de
// administradores de la empresa (Configuración). Todos tienen acceso completo.

import { api, esc, icono, iniciales, aviso, dialogo, confirmar, mostrarErrorForm, fmtRelativo, sesion, guardarSesion, cargando, errorEstado } from './comun.js';

const MINIMO = 8;

/** Contraseña aleatoria legible (sin 0/O ni 1/l/I). */
export function generarPassword(largo = 12) {
  const letras = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ';
  const numeros = '23456789';
  const todos = letras + numeros;
  const r = crypto.getRandomValues(new Uint32Array(largo));
  let p = Array.from(r, (n) => todos[n % todos.length]).join('');
  // Al menos un número y una letra
  return numeros[r[0] % numeros.length] + p.slice(1, -1) + letras[r[1] % letras.length];
}

/** Refresca nombre, correo e iniciales en el encabezado y en la sesión guardada. */
function actualizarEncabezado(a) {
  const s = sesion();
  if (!s) return;
  guardarSesion({ ...s, admin: { ...s.admin, nombre: a.nombre, correo: a.correo } });
  const quien = document.querySelector('.perfil-menu__quien');
  if (quien) quien.innerHTML = `<strong>${esc(a.nombre)}</strong><span>${esc(a.correo)}</span>`;
  const av = document.querySelector('.perfil-menu__btn .avatar');
  if (av) av.textContent = iniciales(a.nombre);
}

const campoPassword = (nombre, etiqueta, { requerido = false, autocompletar = 'new-password', generar = false } = {}) => `
  <label class="campo"><span class="campo__etiqueta">${etiqueta}</span>
    <span class="campo__con-boton">
      <input class="campo__input" type="password" name="${nombre}" minlength="${MINIMO}" maxlength="200" autocomplete="${autocompletar}" ${requerido ? 'required' : ''}>
      <button type="button" class="btn-icono" data-ver="${nombre}" aria-label="Mostrar contraseña">${icono('eye', { tam: 18 })}</button>
      ${generar ? `<button type="button" class="btn btn--terciario btn--chico" data-generar="${nombre}">${icono('refresh-cw', { tam: 16 })}Generar</button>` : ''}
    </span></label>`;

function activarCamposPassword(el) {
  el.addEventListener('click', (e) => {
    const ver = e.target.closest('[data-ver]');
    if (ver) {
      const input = el.querySelector(`[name=${ver.dataset.ver}]`);
      const mostrar = input.type === 'password';
      input.type = mostrar ? 'text' : 'password';
      ver.setAttribute('aria-label', mostrar ? 'Ocultar contraseña' : 'Mostrar contraseña');
      ver.innerHTML = icono(mostrar ? 'eye-off' : 'eye', { tam: 18 });
    }
    const gen = e.target.closest('[data-generar]');
    if (gen) {
      const input = el.querySelector(`[name=${gen.dataset.generar}]`);
      input.value = generarPassword();
      input.type = 'text';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
  });
}

/** Muestra los datos de acceso para compartirlos (solo esta vez). */
export function mostrarAcceso({ titulo, nombre, correo, password }) {
  const url = new URL('./', location.href).href;
  const texto = `Acceso al Hub de Celioh.\n${url}\nCorreo: ${correo}\nContraseña: ${password}\n(Cámbiala en «Mi cuenta» al entrar.)`;
  const { el } = dialogo(`
    <p class="texto">Compártele estos datos a <strong>${esc(nombre)}</strong>. Por seguridad, la contraseña no se vuelve a mostrar.</p>
    <dl class="datos acceso">
      <div><dt>Dirección</dt><dd>${esc(url)}</dd></div>
      <div><dt>Correo</dt><dd>${esc(correo)}</dd></div>
      <div><dt>Contraseña</dt><dd class="num">${esc(password)}</dd></div>
    </dl>
    <div class="form__acciones">
      <button type="button" class="btn btn--terciario" data-copiar>${icono('copy', { tam: 18 })}Copiar</button>
      <button type="button" class="btn btn--primario" data-cerrar>Listo</button>
    </div>`, { titulo });
  const copiar = el.querySelector('[data-copiar]');
  copiar.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(texto);
      copiar.innerHTML = `${icono('check', { tam: 18 })}Copiado`;
    } catch { aviso('No se pudo copiar. Selecciona el texto y cópialo a mano.', 'error'); }
  });
}

// ------------------------------------------------------------------ Mi cuenta
export function abrirMiCuenta(alGuardar) {
  const yo = sesion().admin;
  const { el, cerrar } = dialogo(`
    <form class="form" novalidate>
      <label class="campo"><span class="campo__etiqueta">Nombre</span>
        <input class="campo__input" name="nombre" value="${esc(yo.nombre)}" required maxlength="120" autocomplete="name"></label>
      <label class="campo"><span class="campo__etiqueta">Correo para entrar al Hub</span>
        <input class="campo__input" type="email" name="correo" value="${esc(yo.correo)}" required maxlength="190" autocomplete="username"></label>
      <fieldset class="ficha__seccion">
        <legend>${icono('key-round', { tam: 18 })} Cambiar contraseña <span class="opcional">· opcional</span></legend>
        ${campoPassword('password', `Nueva contraseña (mínimo ${MINIMO})`)}
        ${campoPassword('confirmar', 'Repite la nueva contraseña')}
      </fieldset>
      <div data-actual hidden>
        ${campoPassword('password_actual', 'Tu contraseña actual', { autocompletar: 'current-password' })}
        <p class="texto-sec">Para cambiar tu correo o tu contraseña confirma la actual. Tus otras sesiones abiertas se cerrarán.</p>
      </div>
      <p class="form__error" role="alert"></p>
      <div class="form__acciones">
        <button type="button" class="btn btn--terciario" data-cerrar>Cancelar</button>
        <button type="submit" class="btn btn--primario">Guardar</button>
      </div>
    </form>`, { titulo: 'Mi cuenta' });
  const form = el.querySelector('form');
  activarCamposPassword(el);
  const pideActual = () => form.correo.value.trim().toLowerCase() !== yo.correo || form.password.value !== '';
  const revisar = () => { el.querySelector('[data-actual]').hidden = !pideActual(); };
  form.addEventListener('input', revisar);
  form.nombre.focus();
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = form.querySelector('.form__error');
    err.textContent = '';
    if (form.password.value && form.password.value !== form.confirmar.value) {
      err.textContent = 'Las contraseñas nuevas no coinciden.';
      form.confirmar.focus();
      return;
    }
    if (pideActual() && !form.password_actual.value) {
      err.textContent = 'Escribe tu contraseña actual para confirmar el cambio.';
      form.password_actual.focus();
      return;
    }
    const cuerpo = { nombre: form.nombre.value.trim(), correo: form.correo.value.trim() };
    if (form.password.value) cuerpo.password = form.password.value;
    if (pideActual()) cuerpo.password_actual = form.password_actual.value;
    try {
      const r = await api(`admin/administradores.php?id=${yo.id}`, { metodo: 'PUT', cuerpo });
      actualizarEncabezado(r.administrador);
      aviso(cuerpo.password ? 'Contraseña cambiada. Las demás sesiones se cerraron.' : 'Tus datos se guardaron.');
      cerrar();
      if (alGuardar) alGuardar();
    } catch (ex) { mostrarErrorForm(form, ex); }
  });
}

// ------------------------------------------------------------------ Administradores (Configuración)
const ROLES = { admin: 'Administrador', rh: 'Recursos Humanos' };

export function montarAdministradores(seccion) {
  let lista = [];

  async function cargar() {
    seccion.querySelector('[data-lista]').innerHTML = cargando();
    try {
      lista = (await api('admin/administradores.php')).administradores;
      pintar();
    } catch (e) { seccion.querySelector('[data-lista]').innerHTML = errorEstado(e.message); }
  }

  function pintar() {
    seccion.querySelector('[data-lista]').innerHTML = `
      <div class="tabla-scroll"><table class="tabla">
        <caption class="sr-only">Administradores del Hub</caption>
        <thead><tr><th scope="col">Cuenta</th><th scope="col">Rol</th><th scope="col">Último acceso</th><th scope="col">Estado</th><th scope="col"><span class="sr-only">Acciones</span></th></tr></thead>
        <tbody>${lista.map((a) => `
          <tr class="${a.activo ? '' : 'fila--anulada'}">
            <td><div class="persona"><span class="avatar avatar--chico">${esc(iniciales(a.nombre))}</span>
              <span><strong>${esc(a.nombre)}</strong><span class="sub">${esc(a.correo)}${a.invitado ? ` · cuenta de ${esc(a.empresa_propia)}` : ''}</span></span></div></td>
            <td>${a.yo ? `<span class="badge badge--${a.rol === 'admin' ? 'cel' : 'lav'}">${esc(a.rol_txt)}</span>`
              : `<label class="sr-only" for="rol-${a.id}">Rol de ${esc(a.nombre)}</label><select class="campo__input campo__input--chico" id="rol-${a.id}" data-rol="${a.id}">
                  ${Object.entries(ROLES).map(([k, t]) => `<option value="${k}" ${a.rol === k ? 'selected' : ''}>${t}</option>`).join('')}</select>`}
              ${a.dueno ? `<span class="sub">${icono('shield-check', { tam: 14 })} Dueño de la plataforma</span>` : ''}</td>
            <td>${a.ultimo_acceso_ms ? esc(fmtRelativo(a.ultimo_acceso_ms)) : '<span class="sub">Nunca</span>'}</td>
            <td><div class="badges">
              ${a.yo ? `<span class="badge badge--neutral">${icono('user')}Tú</span>` : ''}
              ${a.activo ? `<span class="badge badge--ok">${icono('circle-check')}Activo</span>` : `<span class="badge badge--off">${icono('ban')}Desactivado</span>`}
              ${a.bloqueado ? `<span class="badge badge--err">${icono('lock')}Bloqueado</span>` : ''}
            </div></td>
            <td class="acciones-fila">
              ${a.bloqueado ? `<button type="button" class="btn-icono" data-desbloquear="${a.id}" aria-label="Desbloquear a ${esc(a.nombre)}" title="Desbloquear">${icono('lock-open', { tam: 18 })}</button>` : ''}
              ${a.yo
                ? `<button type="button" class="btn btn--terciario btn--chico" data-mi-cuenta>${icono('pencil', { tam: 16 })}Mi cuenta</button>`
                : a.invitado ? `<button type="button" class="btn btn--terciario btn--chico" data-quitar-acceso="${a.id}">${icono('x', { tam: 16 })}Quitar acceso</button>`
                : `<button type="button" class="btn-icono" data-editar-admin="${a.id}" aria-label="Editar a ${esc(a.nombre)}" title="Editar">${icono('pencil', { tam: 18 })}</button>
                   <button type="button" class="btn-icono" data-activo="${a.id}" aria-label="${a.activo ? 'Desactivar' : 'Reactivar'} a ${esc(a.nombre)}" title="${a.activo ? 'Desactivar' : 'Reactivar'}">${icono(a.activo ? 'ban' : 'undo', { tam: 18 })}</button>`}
            </td>
          </tr>`).join('')}</tbody></table></div>`;
  }

  function formulario(adm) {
    const nuevo = !adm;
    const { el, cerrar } = dialogo(`
      <form class="form" novalidate>
        <label class="campo"><span class="campo__etiqueta">Nombre</span>
          <input class="campo__input" name="nombre" value="${esc(adm ? adm.nombre : '')}" required maxlength="120" autocomplete="off"></label>
        <label class="campo"><span class="campo__etiqueta">Correo (con él entra al Hub)</span>
          <input class="campo__input" type="email" name="correo" value="${esc(adm ? adm.correo : '')}" required maxlength="190" autocomplete="off"></label>
        ${nuevo ? `<fieldset class="opciones"><legend class="campo__etiqueta">Rol</legend>
          <label class="opcion"><input type="radio" name="rol" value="rh" checked><span><strong>Recursos Humanos</strong><small>El día a día: asistencia y correcciones, solicitudes, prenómina, colaboradores, horarios, avisos, encuestas y recibos.</small></span></label>
          <label class="opcion"><input type="radio" name="rol" value="admin"><span><strong>Administrador</strong><small>Todo lo de RH, más configuración de la empresa, sedes, cuentas del Hub, respaldos y auditoría.</small></span></label>
        </fieldset>` : ''}
        ${campoPassword('password', nuevo ? `Contraseña inicial (mínimo ${MINIMO})` : 'Nueva contraseña <span class="opcional">(vacío = conservar)</span>', { requerido: nuevo, generar: true })}
        <p class="texto-sec">${nuevo
          ? 'Al guardar verás sus datos de acceso para compartírselos. Si su correo ya tiene cuenta en otra de tus empresas, no se crea otra: se le da acceso a esta y entra con su misma contraseña.'
          : 'Si le pones una contraseña nueva, se cerrarán sus sesiones abiertas.'}</p>
        <p class="form__error" role="alert"></p>
        <div class="form__acciones">
          <button type="button" class="btn btn--terciario" data-cerrar>Cancelar</button>
          <button type="submit" class="btn btn--primario">${nuevo ? 'Crear administrador' : 'Guardar'}</button>
        </div>
      </form>`, { titulo: nuevo ? 'Nuevo administrador' : `Editar a ${adm.nombre}` });
    const form = el.querySelector('form');
    activarCamposPassword(el);
    form.nombre.focus();
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const cuerpo = { nombre: form.nombre.value.trim(), correo: form.correo.value.trim(), ...(nuevo ? { rol: form.rol.value } : {}) };
      if (form.password.value) cuerpo.password = form.password.value;
      try {
        const r = nuevo
          ? await api('admin/administradores.php', { metodo: 'POST', cuerpo })
          : await api(`admin/administradores.php?id=${adm.id}`, { metodo: 'PUT', cuerpo });
        cerrar();
        await cargar();
        if (r.ya_tenia_cuenta) {
          aviso(`${r.administrador.nombre} ya tenía cuenta: ahora también entra a esta empresa (como ${r.administrador.rol_txt}) con su misma contraseña.`, 'ok', 7000);
        } else if (cuerpo.password) {
          mostrarAcceso({ titulo: nuevo ? 'Administrador creado' : 'Contraseña restablecida', nombre: r.administrador.nombre, correo: r.administrador.correo, password: cuerpo.password });
        } else aviso('Administrador guardado.');
      } catch (ex) { mostrarErrorForm(form, ex); }
    });
  }

  seccion.addEventListener('change', async (e) => {
    const sel = e.target.closest('[data-rol]');
    if (!sel) return;
    const a = lista.find((x) => x.id === Number(sel.dataset.rol));
    try {
      await api(`admin/administradores.php?id=${a.id}`, { metodo: 'PUT', cuerpo: { rol: sel.value } });
      aviso(`${a.nombre} ahora es ${ROLES[sel.value]}.`);
      cargar();
    } catch (ex) { aviso(ex.message, 'error', 6000); sel.value = a.rol; }
  });
  seccion.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if ('nuevoAdmin' in b.dataset) formulario(null);
    if ('miCuenta' in b.dataset) abrirMiCuenta(cargar);
    if ('reintentar' in b.dataset) cargar();
    if (b.dataset.editarAdmin) formulario(lista.find((a) => a.id === Number(b.dataset.editarAdmin)));
    if (b.dataset.quitarAcceso) {
      const a = lista.find((x) => x.id === Number(b.dataset.quitarAcceso));
      const c = await confirmar({ titulo: 'Quitar acceso', texto: `${esc(a.nombre)} ya no podrá entrar a esta empresa. Su cuenta en ${esc(a.empresa_propia)} sigue igual.`, boton: 'Quitar acceso', peligro: true });
      if (!c.ok) return;
      try { await api(`admin/administradores.php?id=${a.id}`, { metodo: 'DELETE' }); aviso('Acceso quitado.'); cargar(); } catch (ex) { aviso(ex.message, 'error'); }
    }
    if (b.dataset.desbloquear) {
      try {
        await api(`admin/administradores.php?id=${b.dataset.desbloquear}`, { metodo: 'PUT', cuerpo: { desbloquear: true } });
        aviso('Cuenta desbloqueada.');
        cargar();
      } catch (ex) { aviso(ex.message, 'error'); }
    }
    if (b.dataset.activo) {
      const a = lista.find((x) => x.id === Number(b.dataset.activo));
      const c = await confirmar(a.activo
        ? { titulo: `Desactivar a ${a.nombre}`, texto: 'Ya no podrá entrar al Hub y se cerrarán sus sesiones. Lo que hizo se conserva en Auditoría. Puedes reactivarlo después.', boton: 'Desactivar', peligro: true }
        : { titulo: `Reactivar a ${a.nombre}`, texto: 'Podrá volver a entrar al Hub con su correo y contraseña.', boton: 'Reactivar' });
      if (!c.ok) return;
      try {
        await api(`admin/administradores.php?id=${a.id}`, { metodo: 'PUT', cuerpo: { activo: !a.activo } });
        aviso(a.activo ? `${a.nombre} ya no puede entrar al Hub.` : `${a.nombre} puede volver a entrar.`);
        cargar();
      } catch (ex) { aviso(ex.message, 'error'); }
    }
  });

  cargar();
}
