// Cámara dentro de la app: selfie al checar (frontal) y foto de documentos como la
// incapacidad del IMSS (trasera). No depende de la cámara del sistema, que en
// algunos Android no abre desde la app. La foto se devuelve en base64 (JPEG).

import { icono } from './iconos.js';

/**
 * Abre la cámara en `contenedor` y espera la foto.
 * opciones: { frontal, lado (px del lado mayor), calidad, texto, permitirSinFoto, textoSinCamara }
 * Resultado: { foto: 'data:image/jpeg;base64,…' } | { foto: null, motivo } | null (canceló)
 */
export function tomarFoto(contenedor, {
  frontal = true, lado = 480, calidad = 0.7, texto = '', permitirSinFoto = true, textoSinCamara = '',
} = {}) {
  return new Promise((resolve) => {
    let stream = null;
    const terminar = (r) => {
      if (stream) stream.getTracks().forEach((t) => t.stop());
      contenedor.innerHTML = '';
      resolve(r);
    };
    contenedor.innerHTML = `
      <div class="selfie ${frontal ? '' : 'selfie--doc'}">
        ${texto ? `<p class="selfie__txt">${texto}</p>` : ''}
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
      if (permitirSinFoto) {
        botonFoto.outerHTML = '<button type="button" class="btn btn--primario" data-s="sin">Continuar sin foto</button>';
        contenedor.querySelector('[data-s="sin"]').addEventListener('click', () => terminar({ foto: null, motivo: txt }));
      } else {
        botonFoto.remove();
      }
    };

    contenedor.querySelector('[data-s="cancelar"]').addEventListener('click', () => terminar(null));
    botonFoto.addEventListener('click', () => {
      const w = video.videoWidth;
      const h = video.videoHeight;
      if (!w || !h) return;
      const escala = Math.min(1, lado / Math.max(w, h));
      const c = document.createElement('canvas');
      c.width = Math.round(w * escala);
      c.height = Math.round(h * escala);
      const g = c.getContext('2d');
      if (frontal) { g.translate(c.width, 0); g.scale(-1, 1); } // la selfie como espejo, igual que se ve
      g.drawImage(video, 0, 0, c.width, c.height);
      terminar({ foto: c.toDataURL('image/jpeg', calidad) });
    });

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      sinCamara(textoSinCamara || 'Este teléfono no permite usar la cámara desde la app.');
      return;
    }
    const pedir = frontal
      ? { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 640 } }
      : { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 } };
    navigator.mediaDevices.getUserMedia({ video: pedir, audio: false })
      .then((s) => {
        stream = s;
        video.srcObject = s;
        video.addEventListener('loadedmetadata', () => { botonFoto.disabled = false; }, { once: true });
      })
      .catch((e) => sinCamara(e && e.name === 'NotAllowedError'
        ? `No diste permiso para la cámara. Actívalo en los ajustes del teléfono. ${textoSinCamara}`
        : `No se pudo abrir la cámara. ${textoSinCamara}`));
  });
}

/** Selfie al checar: si no hay cámara, se puede seguir sin foto (RH revisa la checada). */
export function tomarSelfie(contenedor) {
  return tomarFoto(contenedor, {
    frontal: true, lado: 480, calidad: 0.7,
    texto: 'Tu empresa pide una foto al checar. Solo la ve Recursos Humanos.',
    textoSinCamara: 'Puedes continuar sin foto; tu checada quedará marcada para que RH la revise.',
  });
}

/** Foto de un documento (incapacidad, receta…) con la cámara trasera. */
export function tomarFotoDocumento(contenedor) {
  return tomarFoto(contenedor, {
    frontal: false, lado: 1600, calidad: 0.85, permitirSinFoto: false,
    texto: 'Acomoda el documento completo dentro del recuadro, con buena luz.',
    textoSinCamara: 'Usa «Elegir archivo» para subir una foto de tu galería o un PDF.',
  });
}

/** data URL → Blob (para mandarlo como archivo). */
export function blobDeDataUrl(url) {
  const [cab, datos] = url.split(',');
  const tipo = (cab.match(/data:([^;]+)/) || [])[1] || 'image/jpeg';
  const bin = atob(datos);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: tipo });
}
