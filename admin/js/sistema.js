// Hub › Salud del sistema y respaldos: lo que hay que arreglar para usar Celioh en
// serio (cron, cuenta demo, colaboradores de ejemplo, llaves) y los respaldos diarios.

import { api, esc, icono, fmtFechaHora, fmtRelativo, aviso, cargando, errorEstado, sesion } from './comun.js';

const ICONO = { ok: 'circle-check', aviso: 'triangulo', error: 'alerta' };
const CLASE = { ok: 'ok', aviso: 'late', error: 'err' };
const kb = (b) => (b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

/** Tarjeta completa (Configuración). */
export async function montarSistema(caja) {
  caja.innerHTML = cargando();
  const pintar = async () => {
    const r = await api('admin/sistema.php');
    caja.innerHTML = `
      <div class="tarjeta__cab"><div><h2>${icono('heart-pulse', { tam: 22 })} Salud del sistema y respaldos</h2>
        <p class="texto-sec">Lo que conviene revisar para usar Celioh en serio.</p></div>
        <button type="button" class="btn btn--secundario" data-respaldar>${icono('database', { tam: 18 })}Respaldar ahora</button></div>
      <ul class="salud">${r.revisiones.map((x) => `
        <li class="salud__item salud__item--${x.estado}"><span class="badge badge--${CLASE[x.estado]}">${icono(ICONO[x.estado])}</span>
          <span><strong>${esc(x.titulo)}</strong><span class="texto-sec">${esc(x.detalle)}</span></span></li>`).join('')}</ul>
      <h3 class="subtitulo">Respaldos de la base de datos</h3>
      ${r.respaldos.length ? `<table class="tabla tabla--compacta"><thead><tr><th>Fecha</th><th class="num">Tamaño</th><th><span class="sr-only">Descargar</span></th></tr></thead><tbody>
        ${r.respaldos.map((x) => `<tr><td>${esc(fmtFechaHora(x.creado_ms))} <span class="sub">${esc(fmtRelativo(x.creado_ms))}</span></td><td class="num">${kb(x.bytes)}</td>
          <td class="acciones-fila">${r.puede_descargar ? `<button type="button" class="btn btn--chico btn--terciario" data-bajar="${esc(x.nombre)}">${icono('download', { tam: 16 })}Descargar</button>` : ''}</td></tr>`).join('')}
      </tbody></table>
      <p class="texto-sec">Se guardan los últimos 14. Para restaurar uno: phpMyAdmin → tu base → Importar → el archivo. Las fotos, PDF y XML viven en <span class="mono">api/archivos</span>: inclúyela en tus respaldos de Hostinger.</p>`
      : '<p class="texto-sec">Aún no hay respaldos. El cron hace uno al día; también puedes hacerlo ahora.</p>'}`;
  };
  caja.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    try {
      if ('respaldar' in b.dataset) {
        b.disabled = true;
        b.innerHTML = `${icono('loader', { tam: 18, clase: 'spin' })}Respaldando…`;
        const r = await api('admin/sistema.php', { metodo: 'POST', cuerpo: { accion: 'respaldar' }, timeout: 120000 });
        aviso(`Respaldo listo (${kb(r.respaldo.bytes)}).`);
        await pintar();
      }
      if (b.dataset.bajar) {
        const res = await fetch(`${self.CELIOH.API_URL}/admin/sistema.php?descargar=${encodeURIComponent(b.dataset.bajar)}`, { headers: { Authorization: `Bearer ${sesion().token}` } });
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'No se pudo descargar.');
        const a = document.createElement('a');
        a.href = URL.createObjectURL(await res.blob());
        a.download = b.dataset.bajar;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      }
    } catch (ex) { aviso(ex.message, 'error', 6000); await pintar().catch(() => {}); }
  });
  try { await pintar(); } catch (e) { caja.innerHTML = errorEstado(e.message); }
}

/** Aviso compacto en Inicio: solo si hay algo que arreglar. */
export async function avisoSalud(caja) {
  try {
    const r = await api('admin/sistema.php');
    const malos = r.revisiones.filter((x) => x.estado !== 'ok');
    if (!malos.length) { caja.innerHTML = ''; return; }
    const err = malos.some((x) => x.estado === 'error');
    caja.innerHTML = `<div class="nota ${err ? 'nota--err' : 'nota--info'} nota--accion salud-inicio">${icono(err ? 'alerta' : 'triangulo', { tam: 20 })}
      <div><strong>${malos.length === 1 ? 'Hay algo que conviene arreglar' : `Hay ${malos.length} cosas que conviene arreglar`}</strong>
        <ul>${malos.map((x) => `<li>${esc(x.titulo)}</li>`).join('')}</ul></div>
      <a class="btn btn--secundario btn--chico" href="#/configuracion?ver=sistema">Revisar</a></div>`;
  } catch { caja.innerHTML = ''; }
}
