// Hub › Sedes: ubicación y geocerca elegidas tocando el mapa.

import { api, esc, icono, dialogo, confirmar, aviso, mostrarErrorForm, cargando, vacio, errorEstado, fmtNum } from './comun.js';
import { recargarCatalogos, esAdmin } from './hub.js';
import { selectorUbicacion } from './mapa.js';

const ZONAS = ['America/Monterrey', 'America/Mexico_City', 'America/Merida', 'America/Cancun', 'America/Chihuahua', 'America/Ciudad_Juarez', 'America/Mazatlan', 'America/Hermosillo', 'America/Tijuana', 'America/Matamoros', 'America/Ojinaga', 'America/Bahia_Banderas'];

export async function montar(cont, params) {
  cont.innerHTML = `
    <div class="pagina-cab">
      <div><h1>Sedes</h1><p>Cada sede define dónde pueden checar los colaboradores de sitio, su zona horaria y el clima de la app.</p></div>
      ${esAdmin() ? `<div class="filtros-linea"><button type="button" class="btn btn--primario" data-nueva>${icono('circle-plus', { tam: 20 })}<span>Nueva sede</span></button></div>`
        : '<p class="texto-sec">Solo un administrador puede crear o cambiar sedes.</p>'}
    </div>
    <section data-lista>${cargando()}</section>`;
  const listaEl = cont.querySelector('[data-lista]');
  let sedes = [];

  async function cargar() {
    try {
      sedes = (await api('admin/sedes.php')).sedes;
      listaEl.innerHTML = sedes.length ? `<div class="rejilla-sedes">${sedes.map((s) => `
        <article class="tarjeta sede">
          <div class="sede__cab"><span class="kpi__ico kpi__ico--cel">${icono('map-pin', { tam: 22 })}</span>
            <div><h2>${esc(s.nombre)}</h2><p class="texto-sec">${esc(s.ciudad || 'Sin ciudad')}</p></div></div>
          <dl class="datos">
            <div><dt>Radio para checar</dt><dd class="num">${fmtNum(s.radio_metros)} m</dd></div>
            <div><dt>Coordenadas</dt><dd class="num">${s.latitud.toFixed(5)}, ${s.longitud.toFixed(5)}</dd></div>
            <div><dt>Zona horaria</dt><dd>${esc(s.zona_horaria)}</dd></div>
            <div><dt>Selfie al checar</dt><dd>${s.pedir_foto ? 'Sí, se pide' : 'No'}</dd></div>
            <div><dt>Colaboradores</dt><dd class="num">${s.colaboradores}</dd></div>
          </dl>
          <div class="form__acciones">
            ${esAdmin() ? `<button type="button" class="btn btn--terciario" data-quitar="${s.id}">${icono('trash', { tam: 18 })}Quitar</button>` : ''}
            ${esAdmin() ? `<button type="button" class="btn btn--secundario" data-editar="${s.id}">${icono('pencil', { tam: 18 })}Editar</button>` : ''}
          </div>
        </article>`).join('')}</div>` : vacio('Aún no hay sedes. Crea la primera tocando el mapa.', 'map');
    } catch (e) { listaEl.innerHTML = errorEstado(e.message); }
  }

  function formulario(sede) {
    const esNueva = !sede;
    let pos = sede ? { lat: sede.latitud, lng: sede.longitud } : { lat: null, lng: null };
    let mapa = null;
    const { el, cerrar } = dialogo(`
      <form class="form form--mapa" novalidate>
        <div class="form__mapa">
          <div class="mapa" data-mapa role="application" aria-label="Mapa: toca para elegir la ubicación de la sede"></div>
          <div class="mapa__buscar">
            <input class="campo__input" type="search" name="buscar" placeholder="Buscar dirección (OpenStreetMap)" aria-label="Buscar dirección">
            <button type="button" class="btn btn--terciario" data-buscar>${icono('search', { tam: 18 })}<span class="sr-only">Buscar</span></button>
            <button type="button" class="btn btn--terciario" data-aqui title="Usar mi ubicación">${icono('locate', { tam: 18 })}<span class="sr-only">Usar mi ubicación</span></button>
          </div>
          <p class="texto-sec" data-coords>${pos.lat == null ? 'Toca el mapa para colocar la sede.' : `${pos.lat.toFixed(6)}, ${pos.lng.toFixed(6)}`}</p>
        </div>
        <div class="form__campos">
          <label class="campo"><span class="campo__etiqueta">Nombre</span>
            <input class="campo__input" name="nombre" required maxlength="120" value="${esc(sede ? sede.nombre : '')}"></label>
          <label class="campo"><span class="campo__etiqueta">Ciudad <span class="opcional">(se muestra en la app)</span></span>
            <input class="campo__input" name="ciudad" maxlength="120" value="${esc(sede ? sede.ciudad || '' : '')}" placeholder="Monterrey, NL"></label>
          <label class="campo"><span class="campo__etiqueta">Radio para checar: <strong data-radio-txt>${sede ? sede.radio_metros : 150} m</strong></span>
            <input type="range" name="radio_metros" min="20" max="1000" step="10" value="${sede ? sede.radio_metros : 150}"></label>
          <p class="texto-sec">El GPS de un teléfono suele tener ±10 a 50 m de error. Para oficinas, 100–200 m funciona bien.</p>
          <label class="campo"><span class="campo__etiqueta">Zona horaria</span>
            <select class="campo__input" name="zona_horaria">${ZONAS.map((z) => `<option ${sede && sede.zona_horaria === z ? 'selected' : ''}>${z}</option>`).join('')}</select></label>
          <label class="check"><input type="checkbox" name="pedir_foto" ${sede && sede.pedir_foto ? 'checked' : ''}><span><strong>Pedir selfie al checar</strong><br>
            <small class="texto-sec">Para que nadie cheque por otro. La foto solo la ve RH en el detalle de la checada. Avisa a tu equipo (aviso de privacidad) antes de activarlo.</small></span></label>
          ${esNueva ? '' : `<label class="campo"><span class="campo__etiqueta">Motivo del cambio <span class="opcional">(auditoría)</span></span><input class="campo__input" name="motivo" maxlength="500"></label>`}
          <p class="form__error" role="alert"></p>
          <div class="form__acciones">
            <button type="button" class="btn btn--terciario" data-cerrar>Cancelar</button>
            <button type="submit" class="btn btn--primario">${esNueva ? 'Crear sede' : 'Guardar cambios'}</button>
          </div>
        </div>
      </form>`, { titulo: esNueva ? 'Nueva sede' : `Editar ${sede.nombre}`, ancho: 'xl', alCerrar: () => mapa && mapa.destruir() });
    const form = el.querySelector('form');
    const coords = el.querySelector('[data-coords]');
    mapa = selectorUbicacion(el.querySelector('[data-mapa]'), { lat: pos.lat, lng: pos.lng, radio: sede ? sede.radio_metros : 150 }, (p) => {
      pos = p;
      coords.textContent = `${p.lat.toFixed(6)}, ${p.lng.toFixed(6)}`;
    });
    form.radio_metros.addEventListener('input', () => {
      el.querySelector('[data-radio-txt]').textContent = `${form.radio_metros.value} m`;
      mapa.fijarRadio(Number(form.radio_metros.value));
    });
    const buscar = async () => {
      const q = form.buscar.value.trim();
      if (!q) return;
      try {
        const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=mx&q=${encodeURIComponent(q)}`, { headers: { 'Accept-Language': 'es' } });
        const d = await r.json();
        if (!d.length) return aviso('No encontramos esa dirección. Toca el mapa directamente.', 'info');
        mapa.mover(Number(d[0].lat), Number(d[0].lon));
      } catch { aviso('La búsqueda no está disponible. Toca el mapa directamente.', 'info'); }
    };
    el.querySelector('[data-buscar]').addEventListener('click', buscar);
    form.buscar.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); buscar(); } });
    el.querySelector('[data-aqui]').addEventListener('click', () => {
      navigator.geolocation.getCurrentPosition((p) => mapa.mover(p.coords.latitude, p.coords.longitude),
        () => aviso('No se pudo obtener tu ubicación.', 'error'), { enableHighAccuracy: true, timeout: 10000 });
    });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (pos.lat == null) { form.querySelector('.form__error').textContent = 'Toca el mapa para elegir la ubicación de la sede.'; return; }
      const cuerpo = {
        nombre: form.nombre.value.trim(), ciudad: form.ciudad.value.trim(),
        latitud: pos.lat, longitud: pos.lng, radio_metros: Number(form.radio_metros.value), zona_horaria: form.zona_horaria.value,
        pedir_foto: form.pedir_foto.checked,
        ...(form.motivo && form.motivo.value.trim() ? { motivo: form.motivo.value.trim() } : {}),
      };
      try {
        await api(esNueva ? 'admin/sedes.php' : `admin/sedes.php?id=${sede.id}`, { metodo: esNueva ? 'POST' : 'PUT', cuerpo });
        aviso(esNueva ? 'Sede creada.' : 'Sede actualizada. Los teléfonos la reciben al sincronizar.');
        cerrar();
        await recargarCatalogos();
        cargar();
      } catch (ex) { mostrarErrorForm(form, ex); }
    });
  }

  cont.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if ('nueva' in b.dataset) formulario(null);
    if (b.dataset.editar) formulario(sedes.find((s) => s.id === Number(b.dataset.editar)));
    if (b.dataset.quitar) {
      const s = sedes.find((x) => x.id === Number(b.dataset.quitar));
      const r = await confirmar({ titulo: `Quitar ${s.nombre}`, texto: 'Los colaboradores de home office que la tengan asignada quedarán sin sede. Si hay colaboradores de sitio, primero reasígnalos.', boton: 'Quitar sede', peligro: true });
      if (!r.ok) return;
      try { await api(`admin/sedes.php?id=${s.id}`, { metodo: 'DELETE' }); aviso('Sede quitada.'); await recargarCatalogos(); cargar(); } catch (ex) { aviso(ex.message, 'error', 6000); }
    }
    if ('reintentar' in b.dataset) cargar();
  });

  await cargar();
  if (params.nueva) formulario(null);
  return null;
}
