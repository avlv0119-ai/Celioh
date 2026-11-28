// Hub › Recibos de nómina: subir los CFDI ya timbrados (XML + PDF) que entrega el
// sistema de nómina o el contador; cada colaborador los ve y descarga en su app.
// Celioh no timbra: lee el XML, lo asigna por RFC, CURP o N° de empleado y lo guarda.

import { api, esc, icono, iniciales, fmtNum, fmtFechaHora, dialogo, confirmar, aviso, cargando, vacio, errorEstado, abrirEnlace } from './comun.js';

const dinero = (n) => new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(n || 0);
const fecha = (ymd, opc = { day: 'numeric', month: 'short', year: 'numeric' }) => new Intl.DateTimeFormat('es-MX', { ...opc, timeZone: 'UTC' })
  .format(new Date(`${ymd}T12:00:00Z`)).replace(/\./g, '');
const periodoTxt = (ini, fin) => (ini && fin ? `${fecha(ini, { day: 'numeric', month: 'short' })} – ${fecha(fin)}` : '—');
const LOTE_REVISION = 100;
const SUBIDAS_A_LA_VEZ = 3;

export async function montar(cont, params) {
  const f = { fecha: params.fecha || '', q: params.q || '' };
  let datos = null;
  cont.innerHTML = `
    <div class="pagina-cab">
      <div><h1>Recibos de nómina</h1>
        <p>Sube los XML y PDF que ya timbró tu sistema de nómina o tu contador. Cada colaborador los ve y descarga en su app.</p></div>
      <div class="filtros-linea">
        <button type="button" class="btn btn--primario" data-subir>${icono('upload', { tam: 20 })}<span>Subir recibos</span></button>
      </div>
    </div>
    <div class="filtros tarjeta filtros--simple">
      <label class="campo"><span class="campo__etiqueta">Fecha de pago</span><select class="campo__input" name="fecha"></select></label>
      <label class="campo campo--buscar"><span class="campo__etiqueta">Buscar en todos los periodos</span>
        <span class="campo__con-ico">${icono('search', { tam: 18 })}<input class="campo__input" type="search" name="q" value="${esc(f.q)}" placeholder="Nombre, número, RFC o folio fiscal"></span></label>
    </div>
    <div data-resumen></div>
    <section class="tarjeta tarjeta--tabla" data-tabla>${cargando()}</section>`;
  const tabla = cont.querySelector('[data-tabla]');

  async function cargar() {
    const q = new URLSearchParams({ ...(f.q ? { q: f.q } : {}), ...(f.fecha ? { fecha_pago: f.fecha } : {}) });
    history.replaceState(null, '', `#/nomina?${new URLSearchParams({ ...(f.fecha ? { fecha: f.fecha } : {}), ...(f.q ? { q: f.q } : {}) })}`);
    try {
      datos = await api(`admin/recibos.php?${q}`);
      pintar();
    } catch (e) { tabla.innerHTML = errorEstado(e.message); }
  }

  function pintar() {
    const sel = cont.querySelector('[name=fecha]');
    sel.innerHTML = datos.periodos.length
      ? datos.periodos.map((p) => `<option value="${p.fecha_pago}" ${p.fecha_pago === datos.fecha_pago ? 'selected' : ''}>${esc(fecha(p.fecha_pago))} · ${p.recibos} ${p.recibos === 1 ? 'recibo' : 'recibos'}</option>`).join('')
      : '<option value="">Aún no hay recibos</option>';
    sel.disabled = !!f.q || !datos.periodos.length;
    const p = datos.periodos.find((x) => x.fecha_pago === datos.fecha_pago);
    cont.querySelector('[data-resumen]').innerHTML = p && !f.q ? `
      <div class="mosaico-mini mosaico-mini--kpi">
        <div><strong>${fmtNum(p.recibos)}</strong><span>Recibos · ${esc(periodoTxt(p.periodo_inicio, p.periodo_fin))}</span></div>
        <div><strong>${fmtNum(p.vistos)} <small>de ${fmtNum(p.recibos)}</small></strong><span>Lo abrieron en la app</span></div>
        <div><strong>${fmtNum(p.acuses)} <small>de ${fmtNum(p.recibos)}</small></strong><span>Confirmaron de recibido</span></div>
        <div><strong>${esc(dinero(p.neto))}</strong><span>Total neto del periodo</span></div>
      </div>` : '';

    const ls = datos.recibos;
    if (!ls.length) {
      tabla.innerHTML = f.q ? vacio('Ningún recibo coincide con la búsqueda.', 'receipt') : `
        <div class="estado-vacio">${icono('receipt', { tam: 32 })}
          <p><strong>Aún no hay recibos.</strong><br>Pide a tu contador los XML (y PDF) timbrados de la nómina y súbelos todos juntos.
            Celioh los asigna solos a cada colaborador por su RFC, CURP o N° de empleado.</p>
          <button type="button" class="btn btn--primario" data-subir>${icono('upload', { tam: 18 })}Subir recibos</button></div>`;
      return;
    }
    tabla.innerHTML = `
      <div class="tabla-scroll"><table class="tabla">
        <caption class="sr-only">Recibos de nómina</caption>
        <thead><tr><th scope="col">Colaborador</th><th scope="col">Periodo</th><th scope="col" class="num">Neto</th><th scope="col">En la app</th>
          <th scope="col">Folio fiscal</th><th scope="col"><span class="sr-only">Acciones</span></th></tr></thead>
        <tbody>${ls.map((r) => `
          <tr class="${r.retirado_ms ? 'fila--anulada' : ''}">
            <td><div class="persona"><span class="avatar avatar--chico">${esc(iniciales(r.empleado.nombre))}</span>
              <span><strong>${esc(r.empleado.nombre)}</strong><span class="sub">No. ${esc(r.empleado.numero)}${r.tipo_nomina === 'E' ? ' · Extraordinaria' : ''}</span></span></div></td>
            <td>${esc(periodoTxt(r.periodo_inicio, r.periodo_fin))}<span class="sub">Pago: ${esc(fecha(r.fecha_pago))}</span></td>
            <td class="num"><strong>${esc(dinero(r.neto))}</strong></td>
            <td>${r.retirado_ms ? `<span class="badge badge--off">${icono('ban')}Quitado</span><span class="sub">${esc(r.retirado_motivo || '')}</span>`
              : r.acuse_ms ? `<span class="badge badge--ok">${icono('check-check')}Recibido</span><span class="sub">${esc(fmtFechaHora(r.acuse_ms))}</span>`
              : r.visto_ms ? `<span class="badge badge--neutral">${icono('eye')}Visto</span><span class="sub">${esc(fmtFechaHora(r.visto_ms))}</span>`
              : `<span class="badge badge--pend">${icono('mail')}Sin abrir</span>`}</td>
            <td><span class="mono" title="${esc(r.uuid)}">${esc(r.uuid.slice(0, 8))}…</span></td>
            <td class="acciones-fila">
              ${r.tiene_pdf ? `<button type="button" class="btn-icono" data-pdf="${r.id}" aria-label="Ver PDF de ${esc(r.empleado.nombre)}" title="Ver PDF">${icono('file-text', { tam: 18 })}</button>` : ''}
              <button type="button" class="btn-icono" data-xml="${r.id}" aria-label="Descargar XML de ${esc(r.empleado.nombre)}" title="Descargar XML">${icono('file-code', { tam: 18 })}</button>
              ${r.retirado_ms ? '' : `<button type="button" class="btn-icono" data-quitar="${r.id}" aria-label="Quitar recibo de ${esc(r.empleado.nombre)}" title="Quitar">${icono('ban', { tam: 18 })}</button>`}
            </td>
          </tr>`).join('')}</tbody></table></div>
      <p class="tabla-pie">${fmtNum(ls.length)} ${ls.length === 1 ? 'recibo' : 'recibos'}</p>`;
  }

  // ---------------------------------------------------------------- subir
  function subir() {
    let revision = null; // [{ nombre, xml, pdf, res }]
    const { el, cerrar } = dialogo(`
      <div class="importar">
        <section data-p="1">
          <p class="texto">Elige <strong>todos los XML y PDF</strong> de la nómina a la vez (puedes seleccionar la carpeta completa).
            Cada PDF se une con su XML por el mismo nombre de archivo o por su folio fiscal.</p>
          <label class="soltar">
            <input type="file" name="archivos" accept=".xml,.pdf,application/xml,text/xml,application/pdf" multiple>
            ${icono('upload', { tam: 32 })}<strong>Elige los archivos</strong><span class="texto-sec" data-elegidos>o arrástralos aquí</span>
          </label>
          <label class="check"><input type="checkbox" name="avisar" checked><span><strong>Avisar a cada colaborador</strong><br>
            <small class="texto-sec">Le llega «Ya está tu recibo de nómina» a su bandeja y como notificación.</small></span></label>
          <p class="nota nota--info">${icono('info', { tam: 18 })}<span>Celioh no timbra: guarda los recibos que ya timbró tu sistema de nómina o tu contador.
            Si un recibo se cancela ante el SAT, quítalo aquí con <strong>Quitar</strong>.</span></p>
          <p class="form__error" role="alert"></p>
          <div class="form__acciones">
            <button type="button" class="btn btn--terciario" data-cerrar>Cancelar</button>
            <button type="button" class="btn btn--primario" data-revisar>${icono('eye', { tam: 18 })}Revisar archivos</button>
          </div>
        </section>
        <section data-p="2" hidden></section>
        <section data-p="3" hidden></section>
      </div>`, { titulo: 'Subir recibos de nómina', ancho: 'xl' });
    const mostrar = (n) => el.querySelectorAll('[data-p]').forEach((s) => { s.hidden = s.dataset.p !== String(n); });
    const input = el.querySelector('[name=archivos]');
    input.addEventListener('change', () => {
      const xs = [...input.files];
      el.querySelector('[data-elegidos]').textContent = xs.length
        ? `${xs.filter((x) => /\.xml$/i.test(x.name)).length} XML y ${xs.filter((x) => /\.pdf$/i.test(x.name)).length} PDF elegidos`
        : 'o arrástralos aquí';
    });

    el.querySelector('[data-revisar]').addEventListener('click', async () => {
      const boton = el.querySelector('[data-revisar]');
      const err = el.querySelector('[data-p="1"] .form__error');
      err.textContent = '';
      const todos = [...input.files];
      const xmls = todos.filter((x) => /\.xml$/i.test(x.name));
      const pdfs = todos.filter((x) => /\.pdf$/i.test(x.name));
      if (!xmls.length) { err.textContent = 'Elige al menos un archivo XML (el XML es el recibo oficial).'; return; }
      boton.disabled = true;
      boton.innerHTML = `${icono('loader', { tam: 18, clase: 'spin' })}Revisando…`;
      try {
        const base = (n) => n.replace(/\.(xml|pdf)$/i, '').toLowerCase();
        const usados = new Set();
        revision = await Promise.all(xmls.map(async (x) => {
          const xml = await x.text();
          const uuid = (xml.match(/UUID="([0-9A-Fa-f-]{36})"/) || [])[1] || '';
          const pdf = pdfs.find((p) => base(p.name) === base(x.name)) || (uuid && pdfs.find((p) => p.name.toUpperCase().includes(uuid.toUpperCase())));
          if (pdf) usados.add(pdf);
          return { nombre: x.name, xml, pdf: pdf || null };
        }));
        for (let i = 0; i < revision.length; i += LOTE_REVISION) {
          const parte = revision.slice(i, i + LOTE_REVISION);
          const r = await api('admin/recibos.php', { metodo: 'POST', cuerpo: { simular: true, xmls: parte.map((x) => ({ nombre: x.nombre, xml: x.xml })) }, timeout: 120000 });
          r.resultados.forEach((res, j) => { parte[j].res = res; });
        }
        vistaPrevia(pdfs.filter((p) => !usados.has(p)));
      } catch (ex) { err.textContent = ex.message; }
      boton.disabled = false;
      boton.innerHTML = `${icono('eye', { tam: 18 })}Revisar archivos`;
    });

    function vistaPrevia(pdfsSueltos) {
      const listos = revision.filter((x) => x.res.ok && !x.res.duplicado);
      const ya = revision.filter((x) => x.res.ok && x.res.duplicado);
      const malos = revision.filter((x) => !x.res.ok);
      const sinPdf = listos.filter((x) => !x.pdf);
      const emisores = [...new Set(listos.map((x) => x.res.emisor.rfc))];
      let ver = 'todos';
      const fila = (x) => `
        <tr class="${x.res.ok ? '' : 'fila--error'}">
          <td><span class="mono">${esc(x.nombre)}</span>${x.pdf ? `<span class="sub">${icono('file-text', { tam: 12 })} ${esc(x.pdf.name)}</span>` : '<span class="sub">Sin PDF</span>'}</td>
          <td>${x.res.empleado ? `<strong>${esc(x.res.empleado.nombre)}</strong><span class="sub">No. ${esc(x.res.empleado.numero)} · por ${esc(x.res.empleado.como)}${x.res.empleado.activo ? '' : ' · dado de baja'}</span>`
            : x.res.receptor ? `${esc(x.res.receptor.nombre || '')}<span class="sub">RFC ${esc(x.res.receptor.rfc)}</span>` : '—'}</td>
          <td>${x.res.fecha_pago ? `${esc(periodoTxt(x.res.periodo_inicio, x.res.periodo_fin))}<span class="sub">Pago: ${esc(fecha(x.res.fecha_pago))}</span>` : '—'}</td>
          <td class="num">${x.res.neto != null ? esc(dinero(x.res.neto)) : '—'}</td>
          <td>${!x.res.ok ? `<ul class="errores"><li>${esc(x.res.error)}</li></ul>`
            : x.res.duplicado ? `<span class="badge badge--neutral">${icono('check')}Ya estaba</span>`
            : `<span class="badge badge--ok">${icono('circle-plus')}${x.res.restaurar ? 'Se restaura' : 'Listo'}</span>`}</td>
        </tr>`;
      const filtrar = () => ({ todos: revision, malos, sinpdf: sinPdf }[ver]);
      const p2 = el.querySelector('[data-p="2"]');
      p2.innerHTML = `
        <div class="mosaico-mini">
          <div><strong>${fmtNum(listos.length)}</strong><span>Listos para subir</span></div>
          <div><strong>${fmtNum(ya.length)}</strong><span>Ya estaban (se omiten)</span></div>
          <div><strong>${fmtNum(malos.length)}</strong><span>Con errores (se omiten)</span></div>
          <div><strong>${fmtNum(sinPdf.length)}</strong><span>Sin PDF (se verá el resumen y el XML)</span></div>
        </div>
        ${emisores.length > 1 ? `<p class="nota nota--err">${icono('alerta', { tam: 18 })}<span>Los recibos vienen de ${emisores.length} empresas emisoras distintas (${emisores.map(esc).join(', ')}). Revisa que sean de tu empresa.</span></p>` : ''}
        ${pdfsSueltos.length ? `<p class="nota nota--info">${icono('info', { tam: 18 })}<span>${pdfsSueltos.length} PDF no tienen XML con el mismo nombre ni folio y no se subirán: ${pdfsSueltos.slice(0, 5).map((p) => esc(p.name)).join(', ')}${pdfsSueltos.length > 5 ? '…' : ''}</span></p>` : ''}
        ${malos.some((x) => /No hay colaborador/.test(x.res.error)) ? `<p class="nota nota--info">${icono('info', { tam: 18 })}<span>Para los que no se encontraron: escribe su <strong>RFC</strong> en su ficha (Colaboradores → Editar) y vuelve a subir estos archivos.</span></p>` : ''}
        <div class="chips" role="group" aria-label="Filtrar">
          <button type="button" class="chip" data-ver="todos" aria-pressed="true">Todos (${revision.length})</button>
          <button type="button" class="chip" data-ver="malos" aria-pressed="false">Con errores (${malos.length})</button>
          <button type="button" class="chip" data-ver="sinpdf" aria-pressed="false">Sin PDF (${sinPdf.length})</button>
        </div>
        <div class="tabla-scroll importar__tabla"><table class="tabla tabla--compacta">
          <thead><tr><th scope="col">Archivo</th><th scope="col">Colaborador</th><th scope="col">Periodo</th><th scope="col" class="num">Neto</th><th scope="col">Estado</th></tr></thead>
          <tbody data-filas>${revision.map(fila).join('')}</tbody></table></div>
        <p class="form__error" role="alert"></p>
        <div class="form__acciones">
          <button type="button" class="btn btn--terciario" data-volver>${icono('arrow-left', { tam: 18 })}Volver</button>
          <button type="button" class="btn btn--primario" data-confirmar ${listos.length ? '' : 'disabled'}>${icono('upload', { tam: 18 })}Subir ${fmtNum(listos.length)} ${listos.length === 1 ? 'recibo' : 'recibos'}</button>
        </div>`;
      mostrar(2);
      p2.querySelector('.chips').addEventListener('click', (e) => {
        const b = e.target.closest('[data-ver]');
        if (!b) return;
        ver = b.dataset.ver;
        p2.querySelectorAll('[data-ver]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        p2.querySelector('[data-filas]').innerHTML = filtrar().map(fila).join('');
      });
      p2.querySelector('[data-volver]').addEventListener('click', () => mostrar(1));
      p2.querySelector('[data-confirmar]').addEventListener('click', () => enviar(listos));
    }

    async function enviar(listos) {
      const avisar = el.querySelector('[name=avisar]').checked;
      const lote = crypto.randomUUID();
      const p3 = el.querySelector('[data-p="3"]');
      let hechos = 0;
      const fallas = [];
      const pintarProgreso = () => {
        p3.innerHTML = `
          <div class="resultado-import" aria-live="polite">
            <span class="kpi__ico kpi__ico--cel">${icono('loader', { tam: 28, clase: 'spin' })}</span>
            <h3>Subiendo recibos…</h3>
            <p>${fmtNum(hechos)} de ${fmtNum(listos.length)}</p>
            <span class="medidor" role="progressbar" aria-valuemin="0" aria-valuemax="${listos.length}" aria-valuenow="${hechos}"><span style="width:${(hechos / listos.length) * 100}%"></span></span>
          </div>`;
      };
      mostrar(3);
      pintarProgreso();
      const cola = [...listos];
      await Promise.all(Array.from({ length: SUBIDAS_A_LA_VEZ }, async () => {
        while (cola.length) {
          const x = cola.shift();
          const fd = new FormData();
          fd.append('lote', lote);
          fd.append('xml', new Blob([x.xml], { type: 'application/xml' }), x.nombre);
          if (x.pdf) fd.append('pdf', x.pdf, x.pdf.name);
          try { await api('admin/recibos.php', { metodo: 'POST', cuerpo: fd, timeout: 120000 }); } catch (ex) { fallas.push({ x, error: ex.message }); }
          hechos++;
          pintarProgreso();
        }
      }));
      let avisados = null;
      if (avisar && hechos > fallas.length) {
        try { avisados = await api('admin/recibos.php', { metodo: 'POST', cuerpo: { accion: 'notificar', lote, enviar_push: true }, timeout: 120000 }); } catch (ex) { fallas.push({ x: { nombre: 'Aviso a colaboradores' }, error: ex.message }); }
      }
      const ok = listos.length - fallas.filter((f2) => f2.x.xml).length;
      p3.innerHTML = `
        <div class="resultado-import">
          <span class="kpi__ico kpi__ico--cel">${icono('circle-check', { tam: 28 })}</span>
          <h3>${fmtNum(ok)} ${ok === 1 ? 'recibo subido' : 'recibos subidos'}</h3>
          <p>${avisados ? `Se avisó a ${fmtNum(avisados.destinatarios)} ${avisados.destinatarios === 1 ? 'colaborador' : 'colaboradores'}${avisados.push.enviados ? ` · notificación entregada en ${avisados.push.entregados} dispositivos` : ''}.` : 'Ya los pueden ver en su app, en Perfil → Recibos de nómina.'}</p>
        </div>
        ${fallas.length ? `<p class="nota nota--err">${icono('alerta', { tam: 18 })}<span>No se pudieron subir: ${fallas.map((x) => `${esc(x.x.nombre)} (${esc(x.error)})`).join('; ')}</span></p>` : ''}
        <div class="form__acciones"><button type="button" class="btn btn--primario" data-cerrar>Listo</button></div>`;
      f.q = '';
      f.fecha = '';
      cont.querySelector('[name=q]').value = '';
      cargar();
    }
    return cerrar;
  }

  // ---------------------------------------------------------------- eventos
  cont.querySelector('[name=fecha]').addEventListener('change', (e) => { f.fecha = e.target.value; tabla.innerHTML = cargando(); cargar(); });
  let espera = null;
  cont.querySelector('[name=q]').addEventListener('input', (e) => {
    clearTimeout(espera);
    espera = setTimeout(() => { f.q = e.target.value.trim(); cargar(); }, 300);
  });
  cont.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if ('subir' in b.dataset) subir();
    if ('reintentar' in b.dataset) cargar();
    try {
      if (b.dataset.pdf) await abrirEnlace(`admin/recibos.php?id=${b.dataset.pdf}&enlace=pdf`);
      if (b.dataset.xml) await abrirEnlace(`admin/recibos.php?id=${b.dataset.xml}&enlace=xml`);
    } catch (ex) { aviso(ex.message, 'error'); }
    if (b.dataset.quitar) {
      const r = datos.recibos.find((x) => x.id === Number(b.dataset.quitar));
      const c = await confirmar({
        titulo: `Quitar el recibo de ${r.empleado.nombre}`,
        texto: `El recibo del ${esc(periodoTxt(r.periodo_inicio, r.periodo_fin))} dejará de verse en su app. Úsalo si se canceló ante el SAT o se subió por error; si lo vuelves a subir, se restaura.`,
        boton: 'Quitar recibo', peligro: true, pedirMotivo: true, motivoObligatorio: true,
      });
      if (!c.ok) return;
      try {
        await api(`admin/recibos.php?id=${r.id}`, { metodo: 'DELETE', cuerpo: { motivo: c.motivo } });
        aviso('Recibo quitado.');
        cargar();
      } catch (ex) { aviso(ex.message, 'error'); }
    }
  });

  await cargar();
  return null;
}
