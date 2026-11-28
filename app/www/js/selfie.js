// Selfie al checar (solo si la sede o la empresa la pide).
// Abre la cámara frontal dentro de la hoja de la checada, toma una foto chica
// (480 px, JPEG ~40 KB) y la devuelve en base64. La foto viaja con la checada
// y solo la ve Recursos Humanos. Si no hay cámara o no se da permiso, se puede
// seguir sin foto: la checada se guarda, pero RH la ve marcada para revisión.

import { icono } from './iconos.js';

const LADO = 480;

/** Resultado: { foto: 'data:image/jpeg;base64,…' } | { foto: null, motivo } | null (canceló) */
export function tomarSelfie(contenedor) {
  return new Promise((resolve) => {
    let stream = null;
    const terminar = (r) => {
      if (stream) stream.getTracks().forEach((t) => t.stop());
      contenedor.innerHTML = '';
      resolve(r);
    };
    contenedor.innerHTML = `
      <div class="selfie">
        <p class="selfie__txt">Tu empresa pide una foto al checar. Solo la ve Recursos Humanos.</p>
        <div class="selfie__marco"><video class="selfie__video" playsinline muted autoplay></video>
          <span class="selfie__guia" aria-hidden="true"></span></div>
        <p class="campo__error" role="alert"></p>
        <div class="botones">
          <button type="button" class="btn btn--terciario" data-s="cancelar">Cancelar</button>
          <button type="button" class="btn btn--primario" data-s="foto" disabled>${icono('camera', { tam: 20 })} Tomar foto</button>
        </div>
      </div>`;
    const video = contenedor.querySelector('video');
    const error = contenedor.querySelector('.campo__error');
    const botonFoto = contenedor.querySelector('[data-s="foto"]');

    const sinCamara = (txt) => {
      error.textContent = txt;
      botonFoto.outerHTML = `<button type="button" class="btn btn--primario" data-s="sin">Continuar sin foto</button>`;
      contenedor.querySelector('[data-s="sin"]').addEventListener('click', () => terminar({ foto: null, motivo: txt }));
    };

    contenedor.querySelector('[data-s="cancelar"]').addEventListener('click', () => terminar(null));
    botonFoto.addEventListener('click', () => {
      const w = video.videoWidth;
      const h = video.videoHeight;
      if (!w || !h) return;
      const escala = Math.min(1, LADO / Math.max(w, h));
      const c = document.createElement('canvas');
      c.width = Math.round(w * escala);
      c.height = Math.round(h * escala);
      const g = c.getContext('2d');
      g.translate(c.width, 0); // como espejo, igual que se ve en pantalla
      g.scale(-1, 1);
      g.drawImage(video, 0, 0, c.width, c.height);
      terminar({ foto: c.toDataURL('image/jpeg', 0.7) });
    });

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      sinCamara('Este teléfono no permite usar la cámara desde la app. Tu checada quedará marcada para que RH la revise.');
      return;
    }
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 640 } }, audio: false })
      .then((s) => {
        stream = s;
        video.srcObject = s;
        video.addEventListener('loadedmetadata', () => { botonFoto.disabled = false; }, { once: true });
      })
      .catch((e) => sinCamara(e && e.name === 'NotAllowedError'
        ? 'No diste permiso para la cámara. Actívalo en los ajustes del teléfono, o continúa sin foto (RH revisará tu checada).'
        : 'No se pudo abrir la cámara. Puedes continuar sin foto (RH revisará tu checada).'));
  });
}
