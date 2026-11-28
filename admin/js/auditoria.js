// Hub › Auditoría: quién, qué, cuándo, motivo y valores antes/después (solo lectura).

import { api, esc, icono, fmtFechaHora, fechaLocal, sumarDias, cargando, vacio, errorEstado, paginacion, ZONA } from './comun.js';

const ACCIONES = {
  'admin.iniciar_sesion': 'Inició sesión en el Hub',
  'administrador.crear': 'Alta de administrador', 'administrador.editar': 'Edición de administrador',
  'administrador.desactivar': 'Administrador desactivado', 'administrador.reactivar': 'Administrador reactivado',
  'administrador.desbloquear': 'Administrador desbloqueado',
  'empleado.crear': 'Alta de colaborador',
  'empleado.editar': 'Edición de colaborador',
  'empleado.baja': 'Baja de colaborador',
  'empleado.desbloquear': 'Desbloqueo de colaborador',
  'empleado.restablecer_biometria': 'Restablecimiento de biometría',
  'empleado.cerrar_sesiones': 'Cierre de sesiones de colaborador',
  'empleado.asignar_sede': 'Sede asignada a varios colaboradores',
  'empleado.importar': 'Importación de colaboradores (Excel)',
  'checada.ajustar': 'Ajuste de checada',
  'checada.anular': 'Anulación de checada',
  'checada.agregar': 'Checada agregada manualmente',
  'sede.crear': 'Alta de sede', 'sede.editar': 'Edición de sede', 'sede.quitar': 'Sede quitada',
  'horario.crear': 'Alta de horario', 'horario.editar': 'Edición de horario', 'horario.quitar': 'Horario quitado',
  'configuracion.editar': 'Cambio de configuración',
  'biometria.registrar': 'Activó Face ID / huella', 'biometria.quitar': 'Desactivó Face ID / huella',
  'organizacion.crear': 'Empresa creada',
  'flujo.crear': 'Flujo creado', 'flujo.editar': 'Flujo editado', 'flujo.pausar': 'Flujo en pausa', 'flujo.reanudar': 'Flujo reanudado', 'flujo.borrar': 'Flujo borrado',
  'recibo.subir': 'Recibos de nómina subidos', 'recibo.quitar': 'Recibo de nómina quitado',
  'aviso.enviar': 'Aviso enviado', 'aviso.recordar': 'Recordatorio de aviso', 'aviso.retirar': 'Aviso retirado',
};
const ENTIDADES = [['', 'Todo'], ['checada', 'Checadas'], ['empleado', 'Colaboradores'], ['sede', 'Sedes'], ['horario', 'Horarios'], ['configuracion', 'Configuración'], ['aviso', 'Avisos'], ['recibo', 'Recibos de nómina'], ['flujo', 'Flujos'], ['administrador', 'Accesos']];

function cambios(antes, despues) {
  if (!antes && !despues) return '';
  const claves = [...new Set([...Object.keys(antes || {}), ...Object.keys(despues || {})])]
    .filter((k) => !['creado_en', 'actualizado_en', 'id', 'organizacion_id', 'intentos_fallidos', 'bloqueado_hasta', 'ultima_sincronizacion', 'pendientes_reportadas'].includes(k))
    .filter((k) => JSON.stringify((antes || {})[k]) !== JSON.stringify((despues || {})[k]));
  if (!claves.length) return '';
  const v = (x) => (x === null || x === undefined ? '—' : typeof x === 'object' ? JSON.stringify(x) : String(x));
  return `<details class="cambios"><summary>${claves.length} cambio(s)</summary><table class="tabla tabla--compacta">
    <thead><tr><th scope="col">Campo</th><th scope="col">Antes</th><th scope="col">Después</th></tr></thead>
    <tbody>${claves.map((k) => `<tr><td>${esc(k)}</td><td>${esc(v((antes || {})[k]))}</td><td>${esc(v((despues || {})[k]))}</td></tr>`).join('')}</tbody></table></details>`;
}

export async function montar(cont) {
  const hoy = fechaLocal(Date.now(), ZONA());
  const f = { desde: sumarDias(hoy, -30), hasta: hoy, entidad: '', pagina: 1 };
  cont.innerHTML = `
    <div class="pagina-cab"><div><h1>Auditoría</h1><p>Registro permanente de cambios. Nadie puede editarlo desde el Hub.</p></div></div>
    <form class="filtros tarjeta" data-filtros>
      <label class="campo"><span class="campo__etiqueta">Desde</span><input class="campo__input" type="date" name="desde" value="${f.desde}"></label>
      <label class="campo"><span class="campo__etiqueta">Hasta</span><input class="campo__input" type="date" name="hasta" value="${f.hasta}"></label>
      <label class="campo"><span class="campo__etiqueta">Tipo</span><select class="campo__input" name="entidad">${ENTIDADES.map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select></label>
    </form>
    <section class="tarjeta tarjeta--tabla" data-tabla>${cargando()}</section>`;
  const tabla = cont.querySelector('[data-tabla]');

  async function cargar() {
    try {
      const q = new URLSearchParams(Object.fromEntries(Object.entries({ ...f, por_pagina: 50 }).filter(([, x]) => x !== '')));
      const r = await api(`admin/auditoria.php?${q}`);
      tabla.innerHTML = r.eventos.length ? `
        <div class="tabla-scroll"><table class="tabla">
          <thead><tr><th scope="col">Cuándo</th><th scope="col">Quién</th><th scope="col">Qué</th><th scope="col">Motivo</th><th scope="col">Detalle</th></tr></thead>
          <tbody>${r.eventos.map((e) => `<tr>
            <td class="num">${esc(fmtFechaHora(e.en_ms))}</td>
            <td><strong>${esc(e.actor.nombre || e.actor.tipo)}</strong><span class="sub">${esc({ admin: 'Administrador', empleado: 'Colaborador', sistema: 'Sistema' }[e.actor.tipo])}${e.ip ? ` · ${esc(e.ip)}` : ''}</span></td>
            <td>${esc(ACCIONES[e.accion] || e.accion)}${e.entidad_id ? `<span class="sub">${esc(e.entidad)} #${e.entidad_id}</span>` : ''}</td>
            <td>${e.motivo ? esc(e.motivo) : '<span class="sub">—</span>'}</td>
            <td>${cambios(e.antes, e.despues)}</td>
          </tr>`).join('')}</tbody></table></div>
        ${paginacion(r.total, r.pagina, r.por_pagina)}` : vacio('Sin eventos en este periodo.', 'scroll-text');
    } catch (e) { tabla.innerHTML = errorEstado(e.message); }
  }

  cont.querySelector('[data-filtros]').addEventListener('change', (e) => {
    const form = e.currentTarget;
    Object.assign(f, { desde: form.desde.value, hasta: form.hasta.value, entidad: form.entidad.value, pagina: 1 });
    cargar();
  });
  cont.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b && b.dataset.pagina) { f.pagina = Number(b.dataset.pagina); cargar(); }
    if (b && 'reintentar' in b.dataset) cargar();
  });
  await cargar();
  return null;
}

export { icono };
