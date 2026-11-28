// Pruebas de la API: encuestas anónimas, confirmación de evento y NOM-035 Guía I.
//   CELIOH_API=http://127.0.0.1:8090/api node --test pruebas/encuestas.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

const API = process.env.CELIOH_API || 'http://127.0.0.1:8090/api';
const sufijo = crypto.randomBytes(3).toString('hex');
const UNIDAD = `Unidad ${sufijo} (PRUEBA)`;
const num = { ana: `A${sufijo}`, bruno: `B${sufijo}`, carla: `C${sufijo}`, diego: `D${sufijo}` };
async function llamar(ruta, { metodo = 'GET', token, cuerpo } = {}) {
  const r = await fetch(`${API}/${ruta}`, { method: metodo, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
  return { status: r.status, datos: await r.json() };
}
const entrar = async (numero) => (await llamar('empleado/login.php', { metodo: 'POST', cuerpo: { empresa: 'demo', numero, pin: '2468' } })).datos.token;

let admin; let plantillas; const emp = {};
test('preparación', async () => {
  admin = (await llamar('admin/sesion.php', { metodo: 'POST', cuerpo: { correo: 'admin@celioh.demo', password: 'Celioh2026!' } })).datos.token;
  plantillas = (await llamar('admin/encuestas.php?plantillas=1', { token: admin })).datos.plantillas;
  assert.equal(plantillas.nom035_guia1.preguntas.length, 20);
  // Colaboradores propios: Ana y Bruno en el departamento «Eventos», todos en la misma unidad
  for (const [k, n] of Object.entries(num)) {
    const r = await llamar('admin/empleados.php', { metodo: 'POST', token: admin, cuerpo: { numero: n, nombre: `${k} ${sufijo} (PRUEBA)`, modalidad: 'home_office', pin: '2468',
      unidad: UNIDAD, departamento: ['ana', 'bruno'].includes(k) ? `Eventos ${sufijo}` : `Otros ${sufijo}` } });
    assert.equal(r.status, 201, JSON.stringify(r.datos));
    emp[k] = await entrar(n);
  }
  assert.ok(emp.ana && emp.bruno && emp.carla && emp.diego);
});

let clima;
test('encuesta anónima de clima: sin nombres y resultados ocultos hasta 3 respuestas', async () => {
  const p = plantillas.clima;
  const r = await llamar('admin/encuestas.php', { metodo: 'POST', token: admin, cuerpo: { ...p, titulo: 'Clima (PRUEBA)', audiencia: 'unidad', unidad: UNIDAD, enviar_push: false } });
  assert.equal(r.status, 201, JSON.stringify(r.datos));
  clima = r.datos.encuesta.id;
  assert.equal(r.datos.encuesta.anonima, true);
  const lista = await llamar('empleado/encuestas.php', { token: emp.ana });
  const e = lista.datos.pendientes.find((x) => x.id === clima);
  assert.ok(e, 'Ana la tiene pendiente');
  const avisos = (await llamar('empleado/avisos.php', { token: emp.ana })).datos.avisos;
  assert.ok(avisos.some((a) => a.categoria === 'encuesta'), 'le llegó como aviso');

  const falta = await llamar('empleado/encuestas.php', { metodo: 'POST', token: emp.ana, cuerpo: { id: clima, respuestas: { c1: 5 } } });
  assert.equal(falta.status, 422);
  const fuera = await llamar('empleado/encuestas.php', { metodo: 'POST', token: emp.ana, cuerpo: { id: clima, respuestas: { c1: 9, c2: 4, c3: 4, c4: 4, c5: 4, c6: 4 } } });
  assert.equal(fuera.status, 422);
  const resp = { c1: 5, c2: 4, c3: 5, c4: 3, c5: 2, c6: 5, c7: 'Más capacitación' };
  assert.equal((await llamar('empleado/encuestas.php', { metodo: 'POST', token: emp.ana, cuerpo: { id: clima, respuestas: resp } })).status, 200);
  const dos = await llamar('empleado/encuestas.php', { metodo: 'POST', token: emp.ana, cuerpo: { id: clima, respuestas: resp } });
  assert.equal(dos.status, 409, 'no se contesta dos veces');

  let det = await llamar(`admin/encuestas.php?id=${clima}`, { token: admin });
  assert.equal(det.datos.oculto_por_anonimato, true);
  assert.equal(det.datos.pendientes, undefined, 'en las anónimas no se dice quién falta');
  await llamar('empleado/encuestas.php', { metodo: 'POST', token: emp.bruno, cuerpo: { id: clima, respuestas: { ...resp, c1: 3, c7: '' } } });
  await llamar('empleado/encuestas.php', { metodo: 'POST', token: emp.carla, cuerpo: { id: clima, respuestas: { ...resp, c1: 4 } } });
  det = await llamar(`admin/encuestas.php?id=${clima}`, { token: admin });
  assert.equal(det.datos.oculto_por_anonimato, false);
  const c1 = det.datos.resultados.find((x) => x.id === 'c1');
  assert.equal(c1.promedio, 4);
  assert.equal(det.datos.encuesta.respondidas, 3);
  assert.ok(det.datos.individuales.every((i) => !('nombre' in i)), 'sin nombres');
});

test('confirmación de evento: pregunta condicional', async () => {
  const p = plantillas.evento;
  const r = await llamar('admin/encuestas.php', { metodo: 'POST', token: admin, cuerpo: { ...p, titulo: 'Posada (PRUEBA)', audiencia: 'departamento', departamento: `Eventos ${sufijo}` } });
  assert.equal(r.status, 201, JSON.stringify(r.datos));
  const id = r.datos.encuesta.id;
  assert.equal(r.datos.encuesta.destinatarios, 2);
  // Si no va, no se le preguntan acompañantes
  assert.equal((await llamar('empleado/encuestas.php', { metodo: 'POST', token: emp.bruno, cuerpo: { id, respuestas: { e1: 'no', e2: 'cualquier cosa' } } })).status, 200);
  const sinAcomp = await llamar('empleado/encuestas.php', { metodo: 'POST', token: emp.ana, cuerpo: { id, respuestas: { e1: 'si' } } });
  assert.equal(sinAcomp.datos.campo, 'e2');
  assert.equal((await llamar('empleado/encuestas.php', { metodo: 'POST', token: emp.ana, cuerpo: { id, respuestas: { e1: 'si', e2: '2' } } })).status, 200);
  const det = await llamar(`admin/encuestas.php?id=${id}`, { token: admin });
  assert.deepEqual(det.datos.resultados.find((x) => x.id === 'e1').conteo, { si: 1, no: 1 });
  assert.equal(det.datos.individuales.length, 2);
  assert.equal(det.datos.pendientes.length, 0);
  const carla = await llamar('empleado/encuestas.php', { token: emp.carla });
  assert.ok(!carla.datos.pendientes.some((x) => x.id === id), 'Carla no es del departamento');
});

test('NOM-035 Guía I: identifica quién requiere valoración clínica', async () => {
  const p = plantillas.nom035_guia1;
  const r = await llamar('admin/encuestas.php', { metodo: 'POST', token: admin, cuerpo: { ...p, anonima: true, audiencia: 'unidad', unidad: UNIDAD } });
  assert.equal(r.status, 201);
  assert.equal(r.datos.encuesta.anonima, false, 'la Guía I nunca es anónima');
  const id = r.datos.encuesta.id;
  const no = Object.fromEntries(p.preguntas.slice(0, 6).map((q) => [q.id, 'no']));
  // Diego: sin acontecimientos → termina en la sección I
  assert.equal((await llamar('empleado/encuestas.php', { metodo: 'POST', token: emp.diego, cuerpo: { id, respuestas: no } })).status, 200);
  // Carla: asalto + 2 síntomas de afectación → requiere valoración
  const todas = Object.fromEntries(p.preguntas.map((q) => [q.id, 'no']));
  const carla = await llamar('empleado/encuestas.php', { metodo: 'POST', token: emp.carla, cuerpo: { id, respuestas: { ...todas, p2: 'si', p16: 'si', p19: 'si' } } });
  assert.equal(carla.status, 200, JSON.stringify(carla.datos));
  // Ana: amenazas + solo 1 síntoma → no requiere
  await llamar('empleado/encuestas.php', { metodo: 'POST', token: emp.ana, cuerpo: { id, respuestas: { ...todas, p5: 'si', p16: 'si' } } });
  // Bruno: sí en la I pero no contesta lo demás → error
  const bruno = await llamar('empleado/encuestas.php', { metodo: 'POST', token: emp.bruno, cuerpo: { id, respuestas: { ...no, p1: 'si' } } });
  assert.equal(bruno.datos.campo, 'p7');
  const det = await llamar(`admin/encuestas.php?id=${id}`, { token: admin });
  assert.deepEqual(det.datos.nom035.requieren_valoracion.map((x) => x.numero), [num.carla]);
  assert.deepEqual(det.datos.pendientes.map((x) => x.numero), [num.bruno]);
});

test('cerrar: ya no se puede contestar', async () => {
  await llamar('admin/encuestas.php', { metodo: 'POST', token: admin, cuerpo: { accion: 'cerrar', id: clima } });
  const r = await llamar('empleado/encuestas.php', { metodo: 'POST', token: emp.diego, cuerpo: { id: clima, respuestas: { c1: 1, c2: 1, c3: 1, c4: 1, c5: 1, c6: 1 } } });
  assert.equal(r.status, 409);
  const l = await llamar('empleado/encuestas.php', { token: emp.diego });
  assert.ok(!l.datos.pendientes.some((x) => x.id === clima));
});
