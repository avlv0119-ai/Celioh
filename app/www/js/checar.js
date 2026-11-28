// Flujo de checada (un toque):
//   1. Identidad: Face ID / huella si está activa (o PIN como respaldo)
//   2. Ubicación: GPS; si la precisión es peor que 100 m avisa y reintenta
//   3. Geocerca: empleados de sitio solo dentro del radio (Haversine)
//   4. Selfie si la sede la pide; en Android se revisa si la ubicación es falsa
//   5. Se guarda PRIMERO en IndexedDB como "pendiente"
//   5. Se intenta enviar; solo se dice "Confirmada" si el servidor la confirmó

import { icono } from './iconos.js';
import { esc, abrirHoja, cerrarHoja, fmtHora, fmtFechaLarga } from './ui.js';
import { TIPOS } from './jornada.js';
import { datosHora } from './reloj.js';
import { ubicacionPrecisa, haversine } from './geo.js';
import { verificarChecada, verificarPinLocal } from './biometria.js';
import { guardarChecada, obtenerChecada, kvSet } from './db.js';
import { sincronizar, pedirSyncFondo } from './sync.js';
import { espejoColaNativa } from './nativo.js';
import { origenChecada, esNativo, plugin } from './plataforma.js';
import { tomarSelfie } from './selfie.js';

let ocupado = false;

export function estaOcupado() { return ocupado; }

const uuidV4 = () => (crypto.randomUUID ? crypto.randomUUID()
  : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) => (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16)));

/**
 * ctx: { perfil, biometria (registro precargado o null), tz, alTerminar() }
 * Debe llamarse directamente desde el manejador del toque.
 */
export async function checar(tipo, ctx) {
  if (ocupado) return;
  ocupado = true;
  const { perfil } = ctx;
  const uuid = uuidV4();
  const hora = datosHora();
  const info = TIPOS[tipo];

  // 1) Identidad — la llamada biométrica va primero, sin esperas previas (Safari)
  let verif = { verificacion: 'ninguna' };
  const promesaBio = ctx.biometria ? verificarChecada(ctx.biometria, { uuid, tipo, ts_ms: hora.ts_ms }) : null;
  const conFoto = !!(perfil.politicas && perfil.politicas.pedir_foto);
  const hoja = abrirHoja(plantillaProgreso(info, conFoto), { etiqueta: info.accion, bloqueada: true });
  const paso = (id, estado, texto) => actualizarPaso(hoja.el, id, estado, texto);

  try {
    if (promesaBio) {
      paso('identidad', 'activo', 'Confirma con tu rostro o huella…');
      try {
        verif = await promesaBio;
      } catch {
        paso('identidad', 'activo', 'Usa tu PIN para continuar');
        const ok = await pedirPin(hoja.el);
        if (!ok) return cancelar();
        verif = { verificacion: 'pin' };
      }
    } else if (perfil.politicas.biometria === 'requerida') {
      paso('identidad', 'activo', 'Tu empresa pide confirmar tu identidad');
      const ok = await pedirPin(hoja.el);
      if (!ok) return cancelar();
      verif = { verificacion: 'pin' };
    }
    paso('identidad', 'hecho', verif.verificacion === 'ninguna' ? 'Sesión verificada' : 'Identidad confirmada');

    // 2) Ubicación
    const precisionMax = perfil.politicas.precision_max_m || 100;
    let pos = null;
    while (!pos) {
      paso('ubicacion', 'activo', 'Buscando tu ubicación…');
      try {
        const p = await ubicacionPrecisa({
          precisionMax,
          onProgreso: ({ precision }) => {
            if (precision > precisionMax) paso('ubicacion', 'aviso', `Señal débil (±${Math.round(precision)} m). Intentando de nuevo…`);
          },
        });
        if (!p.precisa) {
          const decision = await preguntarPrecision(hoja.el, p.precision, precisionMax);
          if (decision === 'cancelar') return cancelar();
          if (decision === 'reintentar') continue;
        }
        pos = p;
      } catch (e) {
        return mostrarError(hoja, e.codigo === 'permiso' ? errorPermiso() : {
          titulo: 'No pudimos ubicarte',
          texto: e.message,
          reintentar: true,
        }, () => checarDeNuevo(tipo, ctx));
      }
    }
    paso('ubicacion', 'hecho', `Ubicación lista (±${Math.round(pos.precision)} m)`);

    // 3) Geocerca
    let dentro = null;
    let distancia = null;
    if (perfil.sede) {
      distancia = haversine(pos.lat, pos.lng, perfil.sede.latitud, perfil.sede.longitud);
      dentro = distancia <= perfil.sede.radio_metros;
    }
    if (perfil.empleado.modalidad === 'sitio') {
      if (!perfil.sede) {
        return mostrarError(hoja, { titulo: 'No tienes sede asignada', texto: 'Pide a tu administrador que te asigne una sede para poder checar.' });
      }
      if (!dentro) {
        return mostrarError(hoja, {
          titulo: 'Estás fuera de tu zona de trabajo',
          texto: `Estás a ${formatoDistancia(distancia)} de ${perfil.sede.nombre}. Para checar debes estar a menos de ${perfil.sede.radio_metros} m.`,
          detalle: `Precisión del GPS: ±${Math.round(pos.precision)} m`,
          reintentar: true,
          icono: 'map-pin',
        }, () => checarDeNuevo(tipo, ctx));
      }
    }

    // Ubicación falsa (solo Android puede saberlo)
    let simulada = null;
    if (esNativo) {
      try {
        const N = plugin('CeliohNativo');
        if (N) simulada = (await N.ubicacionSimulada()).simulada;
      } catch { /* APK anterior sin el plugin */ }
    }

    // Selfie (si la sede o la empresa la pide)
    let foto = null;
    if (conFoto) {
      paso('foto', 'activo', 'Toma una foto de tu rostro');
      const r = await tomarSelfie(hoja.el.querySelector('.flujo__extra'));
      if (!r) return cancelar();
      foto = r.foto;
      paso('foto', foto ? 'hecho' : 'aviso', foto ? 'Foto lista' : 'Sin foto: RH revisará tu checada');
    }

    // 4) Guardar primero en el teléfono
    const payload = {
      uuid, tipo,
      ts_ms: hora.ts_ms,
      perf_ms: hora.perf_ms,
      ancla: hora.ancla,
      max_visto_ms: hora.max_visto_ms,
      lat: round(pos.lat, 7),
      lng: round(pos.lng, 7),
      precision: pos.precision,
      dentro_radio: dentro,
      verificacion: verif.verificacion,
      webauthn: verif.webauthn || null,
      origen: origenChecada,
      ...(simulada !== null ? { ubicacion_simulada: simulada } : {}),
      ...(foto ? { foto } : {}),
    };
    const registro = {
      uuid, tipo,
      ts_ms: hora.ts_ms,
      empleado_id: perfil.empleado.id,
      zona_horaria: ctx.tz,
      lat: payload.lat, lng: payload.lng, precision: pos.precision,
      distancia_m: distancia === null ? null : Math.round(distancia),
      dentro_radio: dentro,
      verificacion: verif.verificacion,
      estado: 'pendiente',
      banderas: null,
      creada_ms: Date.now(),
      payload,
    };
    await guardarChecada(registro);
    await kvSet('ultima_ubicacion', { lat: pos.lat, lng: pos.lng, ms: Date.now() });
    paso('guardado', 'hecho', 'Guardada en tu teléfono');
    espejoColaNativa().catch(() => {});

    // 5) Enviar
    paso('envio', 'activo', 'Enviando al servidor…');
    const res = await Promise.race([
      sincronizar('checada'),
      new Promise((r) => setTimeout(() => r(null), 12000)),
    ]);
    const final = await obtenerChecada(uuid);
    const confirmada = final && final.estado === 'enviada';
    if (!confirmada) pedirSyncFondo();
    mostrarResultado(hoja, { info, registro: final || registro, confirmada, tz: ctx.tz, sinRed: res && res.error === 'sin_red' });
  } catch (e) {
    console.error(e);
    mostrarError(hoja, { titulo: 'Algo salió mal', texto: e.message || 'Intenta de nuevo.' });
  } finally {
    ocupado = false;
    ctx.alTerminar && ctx.alTerminar();
  }

  function cancelar() {
    cerrarHoja();
  }
}

function checarDeNuevo(tipo, ctx) {
  cerrarHoja();
  setTimeout(() => checar(tipo, ctx), 50);
}

const round = (v, d) => Math.round(v * 10 ** d) / 10 ** d;
const formatoDistancia = (m) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`);

// ------------------------------------------------------------------ plantillas
function plantillaProgreso(info, conFoto) {
  const pasos = [
    ['identidad', 'scan-face', 'Identidad'],
    ['ubicacion', 'locate', 'Ubicación'],
    ...(conFoto ? [['foto', 'camera', 'Foto']] : []),
    ['guardado', 'smartphone', 'Guardar en el teléfono'],
    ['envio', 'cloud-upload', 'Enviar'],
  ];
  return `
    <div class="flujo">
      <div class="flujo__icono">${icono(info.icono, { tam: 28 })}</div>
      <h2 class="flujo__titulo">${esc(info.accion)}</h2>
      <ol class="pasos" aria-live="polite">
        ${pasos.map(([id, ico, txt]) => `
          <li class="paso" data-paso="${id}" data-estado="espera">
            <span class="paso__ico">${icono(ico, { tam: 20 })}</span>
            <span class="paso__txt"><strong>${txt}</strong><span class="paso__det">En espera</span></span>
            <span class="paso__marca" aria-hidden="true"></span>
          </li>`).join('')}
      </ol>
      <div class="flujo__extra"></div>
    </div>`;
}

function actualizarPaso(raiz, id, estado, texto) {
  const li = raiz.querySelector(`[data-paso="${id}"]`);
  if (!li) return;
  li.dataset.estado = estado;
  li.querySelector('.paso__det').textContent = texto;
  const marca = li.querySelector('.paso__marca');
  marca.innerHTML = estado === 'hecho' ? icono('check', { tam: 18, trazo: 2.25 })
    : estado === 'activo' ? icono('loader', { tam: 18, clase: 'spin' })
    : estado === 'aviso' ? icono('triangulo', { tam: 18 }) : '';
}

function pedirPin(raiz) {
  return new Promise((resolve) => {
    const extra = raiz.querySelector('.flujo__extra');
    extra.innerHTML = `
      <form class="pin-form" novalidate>
        <label class="campo">
          <span class="campo__etiqueta">PIN</span>
          <input class="campo__input campo__input--pin" type="password" inputmode="numeric" pattern="[0-9]*"
                 maxlength="6" autocomplete="current-password" required aria-describedby="pin-error">
        </label>
        <p class="campo__error" id="pin-error" role="alert"></p>
        <div class="botones">
          <button type="button" class="btn btn--terciario" data-pin="cancelar">Cancelar</button>
          <button type="submit" class="btn btn--primario">Confirmar</button>
        </div>
      </form>`;
    const form = extra.querySelector('form');
    const input = form.querySelector('input');
    const error = form.querySelector('.campo__error');
    input.focus();
    let intentos = 0;
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (await verificarPinLocal(input.value)) {
        extra.innerHTML = '';
        resolve(true);
      } else {
        intentos++;
        input.value = '';
        error.textContent = intentos >= 5 ? 'Demasiados intentos.' : 'PIN incorrecto.';
        if (intentos >= 5) { extra.innerHTML = ''; resolve(false); }
      }
    });
    form.querySelector('[data-pin="cancelar"]').addEventListener('click', () => { extra.innerHTML = ''; resolve(false); });
  });
}

function preguntarPrecision(raiz, precision, max) {
  return new Promise((resolve) => {
    const extra = raiz.querySelector('.flujo__extra');
    extra.innerHTML = `
      <div class="nota nota--late" role="alert">
        ${icono('triangulo', { tam: 20 })}
        <p>La señal del GPS sigue débil (±${Math.round(precision)} m; lo ideal es menos de ${max} m).
        Acércate a una ventana o sal a un lugar abierto.</p>
      </div>
      <div class="botones botones--columna">
        <button type="button" class="btn btn--primario" data-d="reintentar">${icono('refresh-cw', { tam: 20 })} Intentar de nuevo</button>
        <button type="button" class="btn btn--secundario" data-d="continuar">Registrar con esta precisión</button>
        <button type="button" class="btn btn--terciario" data-d="cancelar">Cancelar</button>
      </div>`;
    extra.querySelectorAll('[data-d]').forEach((b) => b.addEventListener('click', () => {
      extra.innerHTML = '';
      resolve(b.dataset.d);
    }));
    extra.querySelector('[data-d="reintentar"]').focus();
  });
}

function errorPermiso() {
  return {
    titulo: 'Activa tu ubicación',
    texto: 'Celioh. necesita tu ubicación solo en el momento de checar (no hay rastreo continuo).',
    pasos: /iPhone|iPad/.test(navigator.userAgent)
      ? ['Abre Configuración › Privacidad › Localización.', 'Busca Celioh. (o Safari) y elige «Mientras se usa».', 'Vuelve aquí e intenta de nuevo.']
      : ['Abre Ajustes › Ubicación › Permisos de apps.', 'Elige Celioh. y permite «Solo mientras se usa la app».', 'Vuelve aquí e intenta de nuevo.'],
    reintentar: true,
    icono: 'map-pin',
  };
}

function mostrarError(hoja, { titulo, texto, detalle, pasos, reintentar, icono: ico = 'alerta' }, alReintentar) {
  hoja.el.querySelector('.hoja__contenido').innerHTML = `
    <div class="resultado resultado--error">
      <div class="resultado__icono">${icono(ico, { tam: 32 })}</div>
      <h2>${esc(titulo)}</h2>
      <p>${esc(texto)}</p>
      ${detalle ? `<p class="resultado__detalle">${esc(detalle)}</p>` : ''}
      ${pasos ? `<ol class="lista-pasos">${pasos.map((p) => `<li>${esc(p)}</li>`).join('')}</ol>` : ''}
      <p class="resultado__nota">No se guardó ninguna checada.</p>
      <div class="botones botones--columna">
        ${reintentar && alReintentar ? `<button type="button" class="btn btn--primario" data-r="reintentar">${icono('refresh-cw', { tam: 20 })} Intentar de nuevo</button>` : ''}
        <button type="button" class="btn btn--terciario" data-accion="cerrar-hoja">Cerrar</button>
      </div>
    </div>`;
  const b = hoja.el.querySelector('[data-r="reintentar"]');
  if (b) b.addEventListener('click', alReintentar);
  (b || hoja.el.querySelector('[data-accion="cerrar-hoja"]')).focus();
}

function mostrarResultado(hoja, { info, registro, confirmada, tz, sinRed }) {
  const b = registro.banderas || {};
  let estadoHtml;
  if (confirmada && b.fuera_radio) estadoHtml = `<span class="badge badge--late">${icono('map-pin')}Confirmada · fuera de radio</span>`;
  else if (confirmada && b.sospechosa) estadoHtml = `<span class="badge badge--err">${icono('alerta')}Confirmada · en revisión</span>`;
  else if (confirmada) estadoHtml = `<span class="badge badge--ok">${icono('circle-check')}Confirmada por el servidor</span>`;
  else estadoHtml = `<span class="badge badge--pend">${icono('cloud-upload')}Guardada en el teléfono · pendiente de envío</span>`;

  hoja.el.querySelector('.hoja__contenido').innerHTML = `
    <div class="resultado ${confirmada ? 'resultado--ok' : 'resultado--pend'}">
      <div class="resultado__icono">${icono(confirmada ? 'circle-check' : 'cloud-upload', { tam: 32 })}</div>
      <h2>${esc(info.etiqueta)} ${confirmada ? 'registrada' : 'guardada'}</h2>
      <p class="resultado__hora num">${esc(fmtHora(registro.ts_ms, tz))}</p>
      <p class="resultado__fecha">${esc(fmtFechaLarga(registro.ts_ms, tz))}</p>
      ${estadoHtml}
      ${confirmada ? '' : `<p class="resultado__nota">${sinRed
        ? 'No hay internet en este momento. Se enviará sola en cuanto tengas señal; no la vuelvas a registrar.'
        : 'Aún no recibimos confirmación del servidor. Se reintentará automáticamente; no la vuelvas a registrar.'}</p>`}
      <div class="botones botones--columna">
        <button type="button" class="btn btn--primario" data-accion="cerrar-hoja" autofocus>Listo</button>
      </div>
    </div>`;
  hoja.el.querySelector('[data-accion="cerrar-hoja"]').focus();
  if (navigator.vibrate) navigator.vibrate(confirmada ? 30 : [20, 60, 20]);
}
