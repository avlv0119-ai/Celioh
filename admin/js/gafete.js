// Hub › Gafete virtual de un colaborador: foto, vista previa, impresión y reponer.
// El dibujo del gafete es el mismo de la app (../../js/gafete.js).

import { api, esc, icono, dialogo, confirmar, aviso, cargando, errorEstado, prepararImagen } from './comun.js';
import { tarjetaGafete } from '../../js/gafete.js';

const TIPOS_SANGRE = ['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'];
let LOGO = '';
async function logo() {
  if (!LOGO) {
    try { LOGO = (await (await fetch('../img/logo.svg')).text()).replace('<svg ', '<svg aria-hidden="true" focusable="false" '); } catch { LOGO = 'Celioh.'; }
  }
  return LOGO;
}

/** Sección «Gafete» dentro de la ficha del colaborador. */
export function seccionGafete(emp) {
  const v = (k) => esc(emp && emp[k] != null ? emp[k] : '');
  return `
    <fieldset class="ficha__seccion">
      <legend>${icono('user-check', { tam: 18 })} Gafete y emergencias</legend>
      <div class="gafete-ficha">
        <div class="gafete-ficha__foto" data-gafete-foto>
          ${emp ? `<span class="gafete-ficha__img">${icono('user', { tam: 36 })}</span>
            <label class="btn btn--chico btn--terciario">${icono('camera', { tam: 16 })}<span>Subir foto</span><input type="file" accept="image/*" data-subir-foto hidden></label>`
            : `<p class="texto-sec">Podrás subir su foto después de darlo de alta.</p>`}
        </div>
        <div class="ficha__rejilla">
          <label class="campo"><span class="campo__etiqueta">Tipo de sangre</span>
            <select class="campo__input" name="tipo_sangre"><option value="">—</option>${TIPOS_SANGRE.map((t) => `<option ${emp && emp.tipo_sangre === t ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
          <label class="campo ficha__doble"><span class="campo__etiqueta">Contacto de emergencia</span>
            <input class="campo__input" name="emergencia_nombre" maxlength="120" value="${v('emergencia_nombre')}" placeholder="Nombre y parentesco"></label>
          <label class="campo"><span class="campo__etiqueta">Teléfono de emergencia</span>
            <input class="campo__input" name="emergencia_telefono" type="tel" inputmode="tel" maxlength="16" value="${v('emergencia_telefono')}"></label>
        </div>
      </div>
      ${emp ? `<button type="button" class="btn btn--secundario btn--chico" data-ver-gafete>${icono('eye', { tam: 16 })}Ver e imprimir gafete</button>` : ''}
    </fieldset>`;
}

/** Conecta la sección (subir la foto y ver el gafete) dentro de la ficha abierta. */
export function montarSeccionGafete(el, emp) {
  if (!emp) return;
  const caja = el.querySelector('[data-gafete-foto]');
  const pintarFoto = (src) => {
    caja.querySelector('.gafete-ficha__img').outerHTML = src
      ? `<img class="gafete-ficha__img" src="${esc(src)}" alt="Foto del gafete de ${esc(emp.nombre)}">`
      : `<span class="gafete-ficha__img">${icono('user', { tam: 36 })}</span>`;
  };
  if (emp.foto) api(`admin/gafete.php?empleado_id=${emp.id}`).then((r) => pintarFoto(r.gafete.foto)).catch(() => {});
  caja.querySelector('[data-subir-foto]').addEventListener('change', async (e) => {
    const archivo = e.target.files[0];
    e.target.value = '';
    if (!archivo) return;
    const btn = caja.querySelector('label.btn span');
    btn.textContent = 'Subiendo…';
    try {
      const fd = new FormData();
      fd.append('empleado_id', String(emp.id));
      fd.append('foto', await prepararImagen(archivo, 1200));
      const r = await api('admin/gafete.php', { metodo: 'POST', cuerpo: fd, timeout: 120000 });
      pintarFoto(r.gafete.foto);
      emp.foto = true;
      aviso('Foto guardada. Le aparece en su gafete al abrir la app.');
    } catch (ex) { aviso(ex.message, 'error'); }
    btn.textContent = 'Cambiar foto';
  });
  el.querySelector('[data-ver-gafete]').addEventListener('click', () => verGafete(emp));
}

/** Vista previa del gafete con imprimir y reponer. */
export async function verGafete(emp) {
  const { el, cerrar } = dialogo(cargando(), { titulo: `Gafete de ${emp.nombre}`, ancho: 'lg' });
  const cuerpo = el.querySelector('.dialogo__cuerpo');
  const pintar = async (g) => {
    const lg = await logo();
    cuerpo.innerHTML = `
      <div class="gafete-vista">
        <div class="gafete-vista__cartas">${tarjetaGafete(g, { logo: lg }).replace('class="gafete ', 'class="gafete gafete--impresion ')}</div>
        <div class="gafete-vista__info">
          ${g.tiene_foto ? '' : `<p class="nota nota--info">${icono('camera', { tam: 18 })}<span>Sin foto: súbela en su ficha (Editar → Gafete) para que aparezca.</span></p>`}
          <p class="texto-sec">En la app, el gafete tiene reloj en vivo y un brillo que se mueve, para que no sirva una captura de pantalla. El QR abre una página de verificación que confirma si sigue activo.</p>
          <p class="texto-sec">Versión del gafete: <strong>${g.version}</strong>. Si perdió su teléfono o su gafete impreso, <strong>repónlo</strong>: el QR anterior deja de valer.</p>
          <div class="form__acciones form__acciones--izq">
            <button type="button" class="btn btn--primario" data-imprimir>${icono('download', { tam: 18 })}Imprimir</button>
            <a class="btn btn--terciario" href="${esc(g.verificar_url)}" target="_blank" rel="noopener">${icono('scan-face', { tam: 18 })}Probar el QR</a>
            <button type="button" class="btn btn--terciario" data-reponer>${icono('refresh-cw', { tam: 18 })}Reponer gafete</button>
          </div>
        </div>
      </div>`;
    cuerpo.querySelector('[data-imprimir]').addEventListener('click', () => imprimir(g, lg));
    cuerpo.querySelector('[data-reponer]').addEventListener('click', async () => {
      const c = await confirmar({ titulo: 'Reponer gafete', texto: `El QR actual de <strong>${esc(emp.nombre)}</strong> dejará de valer (también el impreso). Su app mostrará el nuevo la próxima vez que se conecte.`, boton: 'Reponer', pedirMotivo: true });
      if (!c.ok) return;
      try {
        const r = await api('admin/gafete.php', { metodo: 'POST', cuerpo: { accion: 'reponer', empleado_id: emp.id, motivo: c.motivo } });
        aviso('Gafete repuesto. El QR anterior ya no vale.');
        pintar(r.gafete);
      } catch (ex) { aviso(ex.message, 'error'); }
    });
  };
  try { await pintar((await api(`admin/gafete.php?empleado_id=${emp.id}`)).gafete); } catch (e) { cuerpo.innerHTML = errorEstado(e.message); }
  return cerrar;
}

/** Abre una ventana solo con el gafete (frente y reverso) a tamaño credencial y la imprime. */
function imprimir(g, lg) {
  const w = window.open('', '_blank');
  if (!w) { aviso('Permite las ventanas emergentes para imprimir.', 'error'); return; }
  const base = new URL('../', location.href).href;
  w.document.write(`<!doctype html><html lang="es-MX"><head><meta charset="utf-8"><title>Gafete · ${esc(g.nombre)}</title>
    <link rel="stylesheet" href="${base}css/tokens.css"><link rel="stylesheet" href="${base}css/gafete.css">
    <style>@page { size: letter; margin: 15mm; } body { margin: 0; padding: 10mm; background: #fff; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      p { font: 500 10pt/1.4 system-ui, sans-serif; color: #555; } @media print { p { display: none; } }</style></head>
    <body><p>Imprime a tamaño real (100 %), recorta por la línea y enmica. Frente a la izquierda, reverso a la derecha.</p>
    ${tarjetaGafete(g, { logo: lg }).replace('class="gafete ', 'class="gafete gafete--impresion ')}</body></html>`);
  w.document.close();
  w.addEventListener('load', () => setTimeout(() => w.print(), 300));
}
