// Pruebas de la API: solicitudes (vacaciones, permisos, incapacidades, justificantes,
// checadas olvidadas) y saldo de vacaciones (LFT 2023).
//   CELIOH_API=http://127.0.0.1:8090/api node --test pruebas/solicitudes.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

const API = process.env.CELIOH_API || 'http://127.0.0.1:8090/api';
const sufijo = crypto.randomBytes(3).toString('hex');

async function llamar(ruta, { metodo = 'GET', token, cuerpo, form } = {}) {
  const r = await fetch(`${API}/${ruta}`, {
    method: metodo,
    headers: { ...(form ? {} : { 'Content-Type': 'application/json' }), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: form || (cuerpo ? JSON.stringify(cuerpo) : undefined),
  });
  return { status: r.status, datos: await r.json() };
}
const ymd = (d) => d.toISOString().slice(0, 10);
const hoyLocal = (dias = 0) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Monterrey' }).format(new Date(Date.now() + dias * 86400000));
/** Lunes de dentro de ≥ 3 semanas (sin festivos cerca, salvo mala suerte que la prueba revisa). */
function lunesFuturo(semanas = 3) {
  const d = new Date(`${hoyLocal(semanas * 7)}T12:00:00Z`);
  while (d.getUTCDay() !== 1) d.setUTCDate(d.getUTCDate() + 1);
  return d;
}
const sumar = (d, n) => { const x = new Date(d); x.setUTCDate(x.getUTCDate() + n); return x; };
// PNG 1×1 válido (para la foto de la incapacidad)
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC', 'base64');

let admin; let emp; let empId;
const pin = '7531';
const numero = `V${sufijo}`;

test('preparación: colaborador con 2 años de antigüedad', async () => {
  admin = (await llamar('admin/sesion.php', { metodo: 'POST', cuerpo: { correo: 'admin@celioh.demo', password: 'Celioh2026!' } })).datos.token;
  const ingreso = ymd(sumar(new Date(`${hoyLocal()}T12:00:00Z`), -(2 * 365 + 40)));
  const r = await llamar('admin/empleados.php', { metodo: 'POST', token: admin, cuerpo: {
    numero, nombre: `Valeria Prueba ${sufijo} (PRUEBA)`, modalidad: 'home_office', pin, fecha_ingreso: ingreso, horario_id: 1 } });
  assert.equal(r.status, 201, JSON.stringify(r.datos));
  empId = r.datos.empleado.id;
  emp = (await llamar('empleado/login.php', { metodo: 'POST', cuerpo: { empresa: 'demo', numero, pin } })).datos.token;
  assert.ok(emp);
});

test('saldo: empieza en 0 (los aniversarios anteriores a Celioh los captura RH) y RH lo fija', async () => {
  const r = await llamar('empleado/solicitudes.php', { token: emp });
  assert.equal(r.status, 200);
  assert.equal(r.datos.vacaciones.saldo, 0);
  assert.equal(r.datos.vacaciones.antiguedad_anios, 2);
  assert.equal(r.datos.vacaciones.proximo_aniversario.dias, 16, 'el 3er año da 16 días');
  assert.ok(r.datos.festivos.length > 0);
  // Simular y luego fijar el saldo con la carga masiva
  const sim = await llamar('admin/vacaciones.php', { metodo: 'POST', token: admin, cuerpo: { accion: 'fijar', simular: true, filas: [{ numero, saldo: '10' }, { numero: 'NOEXISTE', saldo: 3 }] } });
  assert.equal(sim.datos.errores, 1);
  assert.equal(sim.datos.filas[0].cambio, 10);
  await llamar('admin/vacaciones.php', { metodo: 'POST', token: admin, cuerpo: { accion: 'fijar', filas: [{ numero, saldo: '10' }] } });
  const s = await llamar(`admin/vacaciones.php?empleado_id=${empId}`, { token: admin });
  assert.equal(s.datos.saldo.saldo, 10);
});

let vacId;
test('vacaciones: cuenta días laborables, revisa saldo y no se enciman', async () => {
  const lunes = lunesFuturo();
  const viernes = sumar(lunes, 4);
  const calc = await llamar(`empleado/solicitudes.php?calcular=1&fecha_inicio=${ymd(lunes)}&fecha_fin=${ymd(sumar(lunes, 6))}`, { token: emp });
  assert.equal(calc.datos.naturales, 7);
  assert.equal(calc.datos.dias, 5 - calc.datos.festivos.length, 'lunes a domingo = 5 laborables (sin fin de semana ni festivos)');

  const demasiado = await llamar('empleado/solicitudes.php', { metodo: 'POST', token: emp, cuerpo: { tipo: 'vacaciones', fecha_inicio: ymd(lunes), fecha_fin: ymd(sumar(lunes, 18)) } });
  assert.equal(demasiado.status, 422);
  assert.match(demasiado.datos.error, /Solo tienes 10 días/);

  const ok = await llamar('empleado/solicitudes.php', { metodo: 'POST', token: emp, cuerpo: { tipo: 'vacaciones', fecha_inicio: ymd(lunes), fecha_fin: ymd(viernes), motivo: 'Viaje (PRUEBA)' } });
  assert.equal(ok.status, 201, JSON.stringify(ok.datos));
  vacId = ok.datos.solicitud.id;
  assert.equal(ok.datos.solicitud.estado, 'pendiente');

  const encima = await llamar('empleado/solicitudes.php', { metodo: 'POST', token: emp, cuerpo: { tipo: 'permiso', fecha_inicio: ymd(viernes), fecha_fin: ymd(viernes), motivo: 'Trámite' } });
  assert.equal(encima.status, 409);

  const r = await llamar('empleado/solicitudes.php', { token: emp });
  assert.equal(r.datos.vacaciones.en_revision, ok.datos.solicitud.dias);
  assert.equal(r.datos.vacaciones.disponible, 10 - ok.datos.solicitud.dias);
});

test('RH aprueba: baja el saldo y al colaborador le llega el aviso', async () => {
  const pend = await llamar('admin/solicitudes.php?estado=pendiente', { token: admin });
  assert.ok(pend.datos.solicitudes.some((s) => s.id === vacId));
  assert.ok(pend.datos.conteos.pendiente >= 1);
  const r = await llamar('admin/solicitudes.php', { metodo: 'POST', token: admin, cuerpo: { accion: 'resolver', id: vacId, estado: 'aprobada' } });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  assert.equal(r.datos.solicitud.estado, 'aprobada');
  const otra = await llamar('admin/solicitudes.php', { metodo: 'POST', token: admin, cuerpo: { accion: 'resolver', id: vacId, estado: 'rechazada', respuesta: 'x' } });
  assert.equal(otra.status, 409, 'no se resuelve dos veces');
  const s = await llamar('empleado/solicitudes.php', { token: emp });
  assert.equal(s.datos.vacaciones.saldo, 10 - r.datos.solicitud.dias);
  const avisos = (await llamar('empleado/avisos.php', { token: emp })).datos.avisos;
  const a = avisos.find((x) => x.categoria === 'solicitud');
  assert.ok(a, 'llegó el aviso de la respuesta');
  assert.match(a.titulo, /Aprobada: Vacaciones/);
});

test('rechazo pide motivo; el permiso se marca con o sin goce', async () => {
  const d = ymd(sumar(lunesFuturo(6), 2));
  const p = await llamar('empleado/solicitudes.php', { metodo: 'POST', token: emp, cuerpo: { tipo: 'permiso', fecha_inicio: d, motivo: 'Cita médica (PRUEBA)' } });
  assert.equal(p.status, 201);
  const sinMotivo = await llamar('admin/solicitudes.php', { metodo: 'POST', token: admin, cuerpo: { accion: 'resolver', id: p.datos.solicitud.id, estado: 'rechazada' } });
  assert.equal(sinMotivo.datos.campo, 'respuesta');
  const ok = await llamar('admin/solicitudes.php', { metodo: 'POST', token: admin, cuerpo: { accion: 'resolver', id: p.datos.solicitud.id, estado: 'aprobada', con_goce: true } });
  assert.equal(ok.datos.solicitud.con_goce, true);
});

test('checada olvidada: al aprobarla se agrega al historial', async () => {
  const ayer = hoyLocal(-1);
  const sinMotivo = await llamar('empleado/solicitudes.php', { metodo: 'POST', token: emp, cuerpo: { tipo: 'checada', fecha_inicio: ayer, subtipo: 'entrada', hora: '09:05' } });
  assert.equal(sinMotivo.datos.campo, 'motivo');
  const s = await llamar('empleado/solicitudes.php', { metodo: 'POST', token: emp, cuerpo: { tipo: 'checada', fecha_inicio: ayer, subtipo: 'entrada', hora: '09:05', motivo: 'Se me acabó la pila (PRUEBA)' } });
  assert.equal(s.status, 201, JSON.stringify(s.datos));
  const r = await llamar('admin/solicitudes.php', { metodo: 'POST', token: admin, cuerpo: { accion: 'resolver', id: s.datos.solicitud.id, estado: 'aprobada' } });
  assert.ok(r.datos.solicitud.checada_id);
  const h = await llamar(`admin/checadas.php?id=${r.datos.solicitud.checada_id}`, { token: admin });
  assert.equal(h.datos.checada.tipo, 'entrada');
  assert.equal(h.datos.checada.banderas.agregada, true);
  assert.equal(h.datos.checada.fecha_local, ayer);
});

test('incapacidad: pide foto; el documento solo lo abren la persona y RH', async () => {
  const d = hoyLocal(-2);
  const sinFoto = await llamar('empleado/solicitudes.php', { metodo: 'POST', token: emp, cuerpo: { tipo: 'incapacidad', fecha_inicio: d, fecha_fin: hoyLocal(1) } });
  assert.equal(sinFoto.datos.campo, 'archivo');
  const f = new FormData();
  f.set('tipo', 'incapacidad'); f.set('fecha_inicio', d); f.set('fecha_fin', hoyLocal(1)); f.set('motivo', 'Gripa (PRUEBA)');
  f.set('archivo', new Blob([PNG], { type: 'image/png' }), 'incapacidad.png');
  const r = await llamar('empleado/solicitudes.php', { metodo: 'POST', token: emp, form: f });
  assert.equal(r.status, 201, JSON.stringify(r.datos));
  assert.equal(r.datos.solicitud.dias, 4, 'la incapacidad cuenta días naturales');
  assert.equal(r.datos.solicitud.tiene_archivo, true);
  const enlace = await llamar(`admin/solicitudes.php?id=${r.datos.solicitud.id}&archivo=1`, { token: admin });
  const img = await fetch(enlace.datos.url);
  assert.equal(img.status, 200);
  assert.equal(img.headers.get('content-type'), 'image/png');
  const malo = await fetch(enlace.datos.url.replace(/f=[0-9a-f]+/, 'f=00'));
  assert.equal(malo.status, 403);
  // Otro colaborador no la ve
  const ana = (await llamar('empleado/login.php', { metodo: 'POST', cuerpo: { empresa: 'demo', numero: '1001', pin: '1234' } })).datos.token;
  const ajena = await llamar(`empleado/solicitudes.php?id=${r.datos.solicitud.id}&archivo=1`, { token: ana });
  assert.equal(ajena.status, 404);
});

test('justificante, cancelar y registro directo de RH', async () => {
  const j = await llamar('empleado/solicitudes.php', { metodo: 'POST', token: emp, cuerpo: { tipo: 'justificante', fecha_inicio: hoyLocal(-3), subtipo: 'retardo', motivo: 'Tráfico por accidente (PRUEBA)' } });
  assert.equal(j.status, 201);
  const futuro = await llamar('empleado/solicitudes.php', { metodo: 'POST', token: emp, cuerpo: { tipo: 'justificante', fecha_inicio: hoyLocal(3), subtipo: 'falta', motivo: 'xxxx' } });
  assert.equal(futuro.status, 422);
  const c = await llamar('empleado/solicitudes.php', { metodo: 'POST', token: emp, cuerpo: { accion: 'cancelar', id: j.datos.solicitud.id } });
  assert.equal(c.datos.solicitud.estado, 'cancelada');
  // RH registra vacaciones pasadas sin revisar saldo ni anticipación
  const lunes = lunesFuturo(-8);
  const rh = await llamar('admin/solicitudes.php', { metodo: 'POST', token: admin, cuerpo: { accion: 'registrar', empleado_id: empId, tipo: 'vacaciones', fecha_inicio: ymd(lunes), fecha_fin: ymd(sumar(lunes, 1)) } });
  assert.equal(rh.status, 201, JSON.stringify(rh.datos));
  assert.equal(rh.datos.solicitud.estado, 'aprobada');
});

test('ajuste manual y fecha de inicio de vacaciones', async () => {
  const antes = (await llamar(`admin/vacaciones.php?empleado_id=${empId}`, { token: admin })).datos.saldo.saldo;
  const r = await llamar('admin/vacaciones.php', { metodo: 'POST', token: admin, cuerpo: { accion: 'ajustar', empleado_id: empId, dias: 1.5, motivo: 'Día por cumpleaños (PRUEBA)' } });
  assert.equal(r.datos.saldo.saldo, antes + 1.5);
  const lista = await llamar('admin/vacaciones.php', { token: admin });
  assert.ok(lista.datos.saldos.find((s) => s.empleado.id === empId));
  const futuro = await llamar('admin/vacaciones.php', { metodo: 'POST', token: admin, cuerpo: { accion: 'desde', fecha: hoyLocal(5) } });
  assert.equal(futuro.status, 422);
});
