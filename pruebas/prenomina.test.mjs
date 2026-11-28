// Pruebas de la API: prenómina (faltas, retardos, horas extra dobles/triples, descansos,
// domingos, vacaciones) sobre una semana armada a propósito.
//   CELIOH_API=http://127.0.0.1:8090/api node --test pruebas/prenomina.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

const API = process.env.CELIOH_API || 'http://127.0.0.1:8090/api';
const sufijo = crypto.randomBytes(3).toString('hex');
async function llamar(ruta, { metodo = 'GET', token, cuerpo } = {}) {
  const r = await fetch(`${API}/${ruta}`, { method: metodo, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
  return { status: r.status, datos: await r.json() };
}
const ymd = (d) => d.toISOString().slice(0, 10);
const sumar = (d, n) => { const x = new Date(d); x.setUTCDate(x.getUTCDate() + n); return x; };
const hoy = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Monterrey' }).format(new Date());

let admin; let empId; let lunes;
test('preparación: semana pasada sin festivos y colaborador L–V 9 a 6', async () => {
  admin = (await llamar('admin/sesion.php', { metodo: 'POST', cuerpo: { correo: 'admin@celioh.demo', password: 'Celioh2026!' } })).datos.token;
  lunes = sumar(new Date(`${hoy}T12:00:00Z`), -21);
  while (lunes.getUTCDay() !== 1) lunes = sumar(lunes, -1);
  for (let i = 0; i < 10; i++) { // una semana sin festivos
    const p = await llamar(`admin/prenomina.php?desde=${ymd(lunes)}&hasta=${ymd(sumar(lunes, 6))}&empleado_id=-1`, { token: admin });
    if (!p.datos.festivos.length) break;
    lunes = sumar(lunes, -7);
  }
  const r = await llamar('admin/empleados.php', { metodo: 'POST', token: admin, cuerpo: {
    numero: `P${sufijo}`, nombre: `Pedro Prenómina ${sufijo} (PRUEBA)`, modalidad: 'home_office', pin: '2580', horario_id: 1, fecha_ingreso: '2020-01-06' } });
  assert.equal(r.status, 201, JSON.stringify(r.datos));
  empId = r.datos.empleado.id;
  const checar = async (dia, tipo, hora) => {
    const x = await llamar('admin/correcciones.php', { metodo: 'POST', token: admin, cuerpo: { accion: 'agregar', empleado_id: empId, tipo, fecha_hora: `${ymd(sumar(lunes, dia))}T${hora}`, motivo: 'Semana de prueba' } });
    assert.ok(x.status < 300, JSON.stringify(x.datos));
  };
  const jornada = async (dia, entrada, salida, comida = true) => {
    await checar(dia, 'entrada', entrada);
    if (comida) { await checar(dia, 'salida_comer', '13:00'); await checar(dia, 'regreso_comer', '14:00'); }
    await checar(dia, 'salida', salida);
  };
  await jornada(0, '09:00', '22:00');          // lunes: 12 h → 4 h extra
  await jornada(1, '09:25', '18:00');          // martes: retardo de 25 min
  await jornada(2, '09:00', '23:30');          // miércoles: 13.5 h → 5.5 h extra (la semana suma 9.5)
  // jueves: falta
  const v = await llamar('admin/solicitudes.php', { metodo: 'POST', token: admin, cuerpo: { accion: 'registrar', empleado_id: empId, tipo: 'vacaciones', fecha_inicio: ymd(sumar(lunes, 4)), fecha_fin: ymd(sumar(lunes, 4)) } });
  assert.equal(v.status, 201, JSON.stringify(v.datos));   // viernes: vacaciones
  await jornada(5, '10:00', '14:00', false);  // sábado: descanso trabajado
  await jornada(6, '10:00', '12:00', false);  // domingo: descanso trabajado + prima dominical
});

test('prenómina de la semana', async () => {
  const r = await llamar(`admin/prenomina.php?desde=${ymd(lunes)}&hasta=${ymd(sumar(lunes, 6))}&empleado_id=${empId}&detalle=1`, { token: admin });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  const e = r.datos.empleados[0];
  const s = e.resumen;
  assert.equal(s.dias_programados, 5);
  assert.equal(s.dias_trabajados, 5);
  assert.equal(s.faltas, 1);
  assert.equal(s.retardos, 1);
  assert.equal(s.minutos_retardo, 25);
  assert.equal(s.horas_extra_dobles, 9, 'las primeras 9 h extra de la semana son dobles');
  assert.equal(s.horas_extra_triples, 0.5, 'lo que pasa de 9 h es triple');
  assert.equal(s.descansos_trabajados, 2);
  assert.equal(s.domingos_trabajados, 1);
  assert.equal(s.vacaciones, 1);
  assert.equal(s.horas_trabajadas, 39.08);
  assert.deepEqual(e.dias.map((d) => d.estado), ['Asistencia', 'Asistencia', 'Asistencia', 'Falta', 'Vacaciones', 'Descanso trabajado', 'Descanso trabajado']);
  assert.equal(e.empleado.numero, `P${sufijo}`);
});

test('justificante aprobado convierte la falta en falta justificada', async () => {
  const j = await llamar('admin/solicitudes.php', { metodo: 'POST', token: admin, cuerpo: { accion: 'registrar', empleado_id: empId, tipo: 'justificante', subtipo: 'falta', fecha_inicio: ymd(sumar(lunes, 3)), motivo: 'Cita en el IMSS' } });
  assert.equal(j.status, 201, JSON.stringify(j.datos));
  const r = await llamar(`admin/prenomina.php?desde=${ymd(lunes)}&hasta=${ymd(sumar(lunes, 6))}&empleado_id=${empId}`, { token: admin });
  assert.equal(r.datos.empleados[0].resumen.faltas, 0);
  assert.equal(r.datos.empleados[0].resumen.faltas_justificadas, 1);
  assert.equal(r.datos.empleados[0].dias, undefined, 'sin detalle no manda los días');
});

test('periodo por defecto y límite de 2 meses', async () => {
  const r = await llamar('admin/prenomina.php', { token: admin });
  assert.ok(r.datos.periodos.cerrado.desde < r.datos.periodos.cerrado.hasta);
  assert.equal(r.datos.desde, r.datos.periodos.cerrado.desde);
  const largo = await llamar('admin/prenomina.php?desde=2026-01-01&hasta=2026-06-01', { token: admin });
  assert.equal(largo.status, 422);
});
