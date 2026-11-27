// Pruebas del Hub (API de administración), incluido el aislamiento entre empresas.
//
//   CELIOH_API=http://127.0.0.1:8090/api CELIOH_CONFIG=/ruta/a/config.php node --test --test-concurrency=1 pruebas/
//
// CELIOH_CONFIG es opcional: si está, se crea una segunda empresa con tools/crear_empresa.php
// para comprobar que un admin no puede ver ni tocar datos de otra empresa.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const API = process.env.CELIOH_API || 'http://127.0.0.1:8090/api';
const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function llamar(ruta, { metodo = 'GET', token, cuerpo } = {}) {
  const r = await fetch(`${API}/${ruta}`, {
    method: metodo,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });
  return { status: r.status, datos: await r.json() };
}

const sufijo = crypto.randomBytes(3).toString('hex');
let admin, empleadoId, sedeId, horarioId, checadaId;

test('admin: login incorrecto y correcto', async () => {
  const malo = await llamar('admin/sesion.php', { metodo: 'POST', cuerpo: { correo: 'admin@celioh.demo', password: 'nop' } });
  assert.equal(malo.status, 401);
  const r = await llamar('admin/sesion.php', { metodo: 'POST', cuerpo: { correo: 'admin@celioh.demo', password: 'Celioh2026!' } });
  assert.equal(r.status, 200);
  admin = r.datos.token;
  assert.equal(r.datos.admin.organizacion.codigo, 'demo');
});

test('un token de empleado no sirve en el Hub', async () => {
  const e = await llamar('empleado/login.php', { metodo: 'POST', cuerpo: { empresa: 'demo', numero: '2002', pin: '4567' } });
  const r = await llamar('admin/empleados.php', { token: e.datos.token });
  assert.equal(r.status, 401);
});

test('sedes: alta con geocerca y validación', async () => {
  const malo = await llamar('admin/sedes.php', { metodo: 'POST', token: admin, cuerpo: { nombre: 'Sin mapa' } });
  assert.equal(malo.status, 422);
  const r = await llamar('admin/sedes.php', {
    metodo: 'POST', token: admin,
    cuerpo: { nombre: `Sucursal ${sufijo}`, ciudad: 'San Pedro, NL', latitud: 25.6573, longitud: -100.4026, radio_metros: 200, zona_horaria: 'America/Monterrey' },
  });
  assert.equal(r.status, 201);
  sedeId = r.datos.sede.id;
});

test('horarios: turno nocturno que cruza medianoche', async () => {
  const r = await llamar('admin/horarios.php', {
    metodo: 'POST', token: admin,
    cuerpo: { nombre: `Nocturno ${sufijo}`, hora_entrada: '23:00', hora_salida: '07:00', dias: [1, 2, 3, 4, 5], tolerancia_min: 5, comida_min: 30 },
  });
  assert.equal(r.status, 201);
  assert.equal(r.datos.horario.cruza_medianoche, true);
  horarioId = r.datos.horario.id;
});

test('colaboradores: alta, validaciones y edición', async () => {
  const sinSede = await llamar('admin/empleados.php', {
    metodo: 'POST', token: admin, cuerpo: { numero: `T${sufijo}`, nombre: 'Prueba', modalidad: 'sitio', pin: '1111' },
  });
  assert.equal(sinSede.status, 422);
  const pinCorto = await llamar('admin/empleados.php', {
    metodo: 'POST', token: admin, cuerpo: { numero: `T${sufijo}`, nombre: 'Prueba', modalidad: 'home_office', pin: '12' },
  });
  assert.equal(pinCorto.status, 422);
  const r = await llamar('admin/empleados.php', {
    metodo: 'POST', token: admin,
    cuerpo: { numero: `T${sufijo}`, nombre: 'Prueba Automática', departamento: 'QA', modalidad: 'sitio', sede_id: sedeId, horario_id: horarioId, pin: '1111' },
  });
  assert.equal(r.status, 201);
  assert.equal(r.datos.empleado.pin_hash, undefined, 'nunca se expone el hash del PIN');
  empleadoId = r.datos.empleado.id;
  const dup = await llamar('admin/empleados.php', {
    metodo: 'POST', token: admin, cuerpo: { numero: `T${sufijo}`, nombre: 'Otro', modalidad: 'home_office', pin: '1111' },
  });
  assert.equal(dup.status, 409);
  const ed = await llamar(`admin/empleados.php?id=${empleadoId}`, {
    metodo: 'PUT', token: admin, cuerpo: { nombre: 'Prueba Editada', modalidad: 'home_office', sede_id: null, pin: '2222' },
  });
  assert.equal(ed.status, 200);
  assert.equal(ed.datos.empleado.nombre, 'Prueba Editada');
  const login = await llamar('empleado/login.php', { metodo: 'POST', cuerpo: { empresa: 'demo', numero: `T${sufijo}`, pin: '2222' } });
  assert.equal(login.status, 200, 'el PIN nuevo funciona');
});

test('correcciones: agregar y ajustar sin tocar el original', async () => {
  const ayer = new Date(Date.now() - 86400000);
  const f = (d) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Monterrey', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  const ag = await llamar('admin/correcciones.php', {
    metodo: 'POST', token: admin,
    cuerpo: { accion: 'agregar', empleado_id: empleadoId, tipo: 'entrada', fecha_hora: `${f(ayer)}T09:05`, motivo: 'Olvidó checar' },
  });
  assert.equal(ag.status, 201, JSON.stringify(ag.datos));
  checadaId = ag.datos.checada.id;
  assert.equal(ag.datos.checada.banderas.agregada, true);
  const sinMotivo = await llamar('admin/correcciones.php', { metodo: 'POST', token: admin, cuerpo: { accion: 'anular', checada_id: checadaId, motivo: '' } });
  assert.equal(sinMotivo.status, 422);
  const aj = await llamar('admin/correcciones.php', {
    metodo: 'POST', token: admin,
    cuerpo: { accion: 'ajustar', checada_id: checadaId, tipo: 'entrada', fecha_hora: `${f(ayer)}T08:58`, motivo: 'Hora confirmada con supervisor' },
  });
  assert.equal(aj.status, 201);
  assert.notEqual(aj.datos.checada.ocurrida_ms, aj.datos.checada.ocurrida_original_ms);
  assert.equal(aj.datos.checada.banderas.corregida, true);
  const det = await llamar(`admin/checadas.php?id=${checadaId}`, { token: admin });
  assert.equal(det.datos.correcciones.length, 2, 'historial versionado');
});

test('checadas: filtros por estado y conteos', async () => {
  const r = await llamar('admin/checadas.php?desde=2020-01-01&estado=sospechosa', { token: admin });
  assert.equal(r.status, 200);
  assert.ok(r.datos.checadas.every((c) => c.banderas.sospechosa));
  assert.equal(typeof r.datos.conteos.fuera_radio, 'number');
  const todo = await llamar('admin/checadas.php?desde=2020-01-01&todo=1', { token: admin });
  assert.equal(todo.datos.checadas.length, todo.datos.total);
});

test('resumen: indicadores con denominadores', async () => {
  const r = await llamar('admin/resumen.php', { token: admin });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  assert.equal(r.datos.horas.por_dia_ms.length, 7);
  assert.ok('programados' in r.datos.asistencia);
  assert.ok(r.datos.hoy.colaboradores >= 4);
});

test('configuración: valida y audita', async () => {
  const malo = await llamar('admin/configuracion.php', { metodo: 'PUT', token: admin, cuerpo: { recordatorio_hora: '21:00', corte_hora: '20:00' } });
  assert.equal(malo.status, 422);
  const r = await llamar('admin/configuracion.php', { metodo: 'PUT', token: admin, cuerpo: { corte_dia: 4, corte_hora: '20:00', recordatorio_hora: '16:00', biometria: 'opcional' } });
  assert.equal(r.status, 200);
  const aud = await llamar('admin/auditoria.php?entidad=configuracion', { token: admin });
  assert.ok(aud.datos.eventos.length >= 1);
});

test('baja: conserva historial y bloquea el acceso', async () => {
  const r = await llamar(`admin/empleados.php?id=${empleadoId}`, { metodo: 'DELETE', token: admin, cuerpo: { motivo: 'Fin de pruebas' } });
  assert.equal(r.status, 200);
  const login = await llamar('empleado/login.php', { metodo: 'POST', cuerpo: { empresa: 'demo', numero: `T${sufijo}`, pin: '2222' } });
  assert.equal(login.status, 403);
  const det = await llamar(`admin/checadas.php?id=${checadaId}`, { token: admin });
  assert.equal(det.status, 200, 'sus checadas siguen ahí');
});

let avisoId;

test('avisos: envío por sede, solo lo reciben los de esa sede', async () => {
  const r = await llamar('admin/avisos.php', {
    metodo: 'POST', token: admin,
    cuerpo: { titulo: `Simulacro ${sufijo}`, mensaje: 'Mañana a las 10:00 hay simulacro de evacuación.', importancia: 'importante',
      requiere_confirmacion: true, audiencia: 'sede', sede_id: 1, enviar_push: true, vigencia_dias: 7 },
  });
  assert.equal(r.status, 201, JSON.stringify(r.datos));
  avisoId = r.datos.id;
  assert.ok(r.datos.destinatarios >= 2);
  const carla = await llamar('empleado/login.php', { metodo: 'POST', cuerpo: { empresa: 'demo', numero: '2001', pin: '3456' } });
  const diego = await llamar('empleado/login.php', { metodo: 'POST', cuerpo: { empresa: 'demo', numero: '2002', pin: '4567' } });
  const vC = await llamar('empleado/avisos.php', { token: carla.datos.token });
  const vD = await llamar('empleado/avisos.php', { token: diego.datos.token });
  assert.ok(vC.datos.avisos.some((a) => a.id === avisoId), 'Carla (Oficina Centro) lo recibe');
  assert.ok(!vD.datos.avisos.some((a) => a.id === avisoId), 'Diego (Planta Apodaca) no lo recibe');
  assert.ok(vC.datos.sin_leer >= 1);

  // El runner de Android pide solo lo nuevo
  const nuevos = await llamar(`empleado/avisos.php?desde_id=${avisoId - 1}`, { token: carla.datos.token });
  assert.deepEqual(nuevos.datos.avisos.map((a) => a.id), [avisoId]);

  // Lee y confirma (idempotente)
  for (let i = 0; i < 2; i++) {
    const m = await llamar('empleado/avisos.php', { metodo: 'POST', token: carla.datos.token, cuerpo: { marcas: [{ id: avisoId, confirmar: true }] } });
    assert.equal(m.status, 200);
  }
  // Diego no puede marcar un aviso que no es suyo
  const ajeno = await llamar('empleado/avisos.php', { metodo: 'POST', token: diego.datos.token, cuerpo: { marcas: [{ id: avisoId, confirmar: true }] } });
  assert.equal(ajeno.datos.actualizadas, 0);

  const det = await llamar(`admin/avisos.php?id=${avisoId}`, { token: admin });
  assert.equal(det.datos.aviso.confirmados, 1);
  const filaCarla = det.datos.destinatarios.find((x) => x.numero === '2001');
  assert.ok(filaCarla.leido_ms && filaCarla.confirmado_ms);
  const despues = await llamar(`empleado/avisos.php?desde_id=${avisoId - 1}`, { token: carla.datos.token });
  assert.equal(despues.datos.avisos.length, 0, 'ya leído: el runner no lo vuelve a notificar');
});

test('avisos: validaciones y personas específicas solo de la empresa', async () => {
  const sinAud = await llamar('admin/avisos.php', { metodo: 'POST', token: admin, cuerpo: { titulo: 'x', mensaje: 'y' } });
  assert.equal(sinAud.status, 422);
  const vacio = await llamar('admin/avisos.php', { metodo: 'POST', token: admin, cuerpo: { titulo: 'x', mensaje: 'y', audiencia: 'personas', empleados: [999999] } });
  assert.equal(vacio.status, 422);
  const dep = await llamar('admin/avisos.php', { metodo: 'POST', token: admin, cuerpo: { titulo: 'Ventas', mensaje: 'Junta a las 9', audiencia: 'departamento', departamento: 'Ventas' } });
  assert.equal(dep.status, 201);
  assert.equal(dep.datos.destinatarios, 1);
});

test('avisos: retirar lo quita de los teléfonos y queda en auditoría', async () => {
  const r = await llamar(`admin/avisos.php?id=${avisoId}`, { metodo: 'DELETE', token: admin, cuerpo: { motivo: 'Se pospuso el simulacro' } });
  assert.equal(r.status, 200);
  const carla = await llamar('empleado/login.php', { metodo: 'POST', cuerpo: { empresa: 'demo', numero: '2001', pin: '3456' } });
  const v = await llamar('empleado/avisos.php', { token: carla.datos.token });
  assert.ok(!v.datos.avisos.some((a) => a.id === avisoId));
  const aud = await llamar('admin/auditoria.php?entidad=aviso', { token: admin });
  assert.ok(aud.datos.eventos.some((e) => e.accion === 'aviso.retirar'));
});

test('avisos: cada corrección avisa al colaborador', async () => {
  const r = await llamar('admin/avisos.php?categoria=correccion', { token: admin });
  assert.ok(r.datos.avisos.length >= 2, 'agregar + ajustar generaron avisos');
  assert.match(r.datos.avisos[0].mensaje, /Motivo:/);
});

test('aislamiento: un admin de otra empresa no ve ni toca datos ajenos', { skip: !process.env.CELIOH_CONFIG }, async () => {
  const correo = `rh-${sufijo}@otra.example`;
  execFileSync('php', [path.join(RAIZ, 'api/tools/crear_empresa.php'), `--codigo=otra-${sufijo}`, '--nombre=Otra Empresa (PRUEBA)',
    `--correo=${correo}`, '--admin=Admin Otra', '--clave=ClaveLarga-123'], { env: process.env });
  const r = await llamar('admin/sesion.php', { metodo: 'POST', cuerpo: { correo, password: 'ClaveLarga-123' } });
  const otro = r.datos.token;
  const lista = await llamar('admin/empleados.php', { token: otro });
  assert.equal(lista.datos.empleados.length, 0);
  assert.equal((await llamar('admin/checadas.php?id=1', { token: otro })).status, 404);
  assert.equal((await llamar('admin/empleados.php?id=1', { metodo: 'PUT', token: otro, cuerpo: { nombre: 'Hackeado' } })).status, 404);
  assert.equal((await llamar('admin/correcciones.php', { metodo: 'POST', token: otro, cuerpo: { accion: 'anular', checada_id: 1, motivo: 'intento cruzado' } })).status, 404);
  const ajenas = await llamar('admin/checadas.php?desde=2020-01-01&todo=1', { token: otro });
  assert.equal(ajenas.datos.total, 0);
  assert.equal((await llamar(`admin/avisos.php?id=${avisoId}`, { token: otro })).status, 404);
  assert.equal((await llamar('admin/avisos.php', { token: otro })).datos.avisos.length, 0);
  const cruzadoAviso = await llamar('admin/avisos.php', { metodo: 'POST', token: otro, cuerpo: { titulo: 'x', mensaje: 'y', audiencia: 'personas', empleados: [1, 2, 3] } });
  assert.equal(cruzadoAviso.status, 422, 'no puede mandar avisos a colaboradores de otra empresa');
  // Un empleado de "demo" no puede entrar con el código de la otra empresa
  const cruzado = await llamar('empleado/login.php', { metodo: 'POST', cuerpo: { empresa: `otra-${sufijo}`, numero: '1001', pin: '1234' } });
  assert.equal(cruzado.status, 401);
});

test('push: suscripción del empleado', async () => {
  const e = await llamar('empleado/login.php', { metodo: 'POST', cuerpo: { empresa: 'demo', numero: '2001', pin: '3456' } });
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  const r = await llamar('empleado/push.php', {
    metodo: 'POST', token: e.datos.token,
    cuerpo: { endpoint: `https://push.example/${sufijo}`, keys: { p256dh: ecdh.getPublicKey().toString('base64url'), auth: crypto.randomBytes(16).toString('base64url') } },
  });
  assert.equal(r.status, 200);
  const malo = await llamar('empleado/push.php', { metodo: 'POST', token: e.datos.token, cuerpo: { endpoint: 'http://inseguro', keys: {} } });
  assert.equal(malo.status, 422);
});

test('admin: cerrar sesión invalida el token', async () => {
  await llamar('admin/sesion.php', { metodo: 'DELETE', token: admin });
  assert.equal((await llamar('admin/sesion.php', { token: admin })).status, 401);
});
