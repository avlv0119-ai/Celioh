// Pruebas de la API: gafete virtual (foto, QR firmado, verificación, reponer, baja).
//   CELIOH_API=http://127.0.0.1:8090/api node --test pruebas/gafete.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

const API = process.env.CELIOH_API || 'http://127.0.0.1:8090/api';
const sufijo = crypto.randomBytes(3).toString('hex');
async function llamar(ruta, { metodo = 'GET', token, cuerpo, form } = {}) {
  const r = await fetch(`${API}/${ruta}`, { method: metodo, headers: { ...(form ? {} : { 'Content-Type': 'application/json' }), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: form || (cuerpo ? JSON.stringify(cuerpo) : undefined) });
  return { status: r.status, datos: await r.json() };
}
// JPEG 2×1 (para revisar que se recorta cuadrada)
const JPEG = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAP/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAAAP/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AKAAH//Z', 'base64');

let admin; let emp; let id; let g;
test('preparación: ficha con tipo de sangre y contacto de emergencia', async () => {
  admin = (await llamar('admin/sesion.php', { metodo: 'POST', cuerpo: { correo: 'admin@celioh.demo', password: 'Celioh2026!' } })).datos.token;
  const malo = await llamar('admin/empleados.php', { metodo: 'POST', token: admin, cuerpo: { numero: `G${sufijo}`, nombre: 'x', modalidad: 'home_office', pin: '1590', tipo_sangre: 'Z+' } });
  assert.equal(malo.datos.campo, 'tipo_sangre');
  const r = await llamar('admin/empleados.php', { metodo: 'POST', token: admin, cuerpo: { numero: `G${sufijo}`, nombre: `Gabriela Gafete ${sufijo} (PRUEBA)`, modalidad: 'home_office', pin: '1590',
    puesto: 'Supervisora', fecha_ingreso: '2021-03-01', tipo_sangre: '0 positivo', emergencia_nombre: 'Rosa (mamá)', emergencia_telefono: '+52 81 1111 2222' } });
  assert.equal(r.status, 201, JSON.stringify(r.datos));
  id = r.datos.empleado.id;
  assert.equal(r.datos.empleado.tipo_sangre, 'O+');
  assert.equal(r.datos.empleado.emergencia_telefono, '8111112222');
  emp = (await llamar('empleado/login.php', { metodo: 'POST', cuerpo: { empresa: 'demo', numero: `G${sufijo}`, pin: '1590' } })).datos.token;
});

test('la app recibe su gafete; RH sube la foto', async () => {
  let r = await llamar('empleado/gafete.php', { token: emp });
  assert.equal(r.datos.gafete.puesto, 'Supervisora');
  assert.equal(r.datos.gafete.tipo_sangre, 'O+');
  assert.equal(r.datos.gafete.foto, null);
  g = r.datos.gafete.verificar_url;
  assert.match(g, /gafete\.php\?g=\d+-1-[A-Za-z0-9_-]{22}$/);
  const f = new FormData();
  f.set('empleado_id', String(id));
  f.set('foto', new Blob([JPEG], { type: 'image/jpeg' }), 'foto.jpg');
  const s = await llamar('admin/gafete.php', { metodo: 'POST', token: admin, form: f });
  assert.equal(s.status, 200, JSON.stringify(s.datos));
  r = await llamar('empleado/gafete.php', { token: emp });
  assert.match(r.datos.gafete.foto, /^data:image\/jpeg;base64,/);
});

test('el QR verifica: activo, alterado, reemplazado y baja', async () => {
  let h = await (await fetch(g)).text();
  assert.match(h, /Colaborador activo/);
  assert.match(h, /Gabriela Gafete/);
  assert.match(h, /data:image\/jpeg/);
  assert.doesNotMatch(h, /8111112222|Rosa/, 'no muestra el contacto de emergencia');
  const alterado = g.replace(/-1-/, '-2-');
  assert.match(await (await fetch(alterado)).text(), /Código no válido/);
  assert.match(await (await fetch(g.replace(/g=\d+/, 'g=1'))).text(), /Código no válido/, 'no sirve para otra persona');
  // Reponer: el QR anterior deja de valer y el nuevo sí
  await llamar('admin/gafete.php', { metodo: 'POST', token: admin, cuerpo: { accion: 'reponer', empleado_id: id } });
  assert.match(await (await fetch(g)).text(), /fue reemplazado/);
  const nuevo = (await llamar('empleado/gafete.php', { token: emp })).datos.gafete.verificar_url;
  assert.match(nuevo, /-2-/);
  assert.match(await (await fetch(nuevo)).text(), /Colaborador activo/);
  // Baja
  await llamar(`admin/empleados.php?id=${id}`, { metodo: 'DELETE', token: admin, cuerpo: { motivo: 'Prueba de gafete' } });
  h = await (await fetch(nuevo)).text();
  assert.match(h, /ya no está vigente/);
  assert.doesNotMatch(h, /data:image/, 'sin foto cuando ya no es colaborador');
  const otro = await llamar('admin/gafete.php?empleado_id=999999', { token: admin });
  assert.equal(otro.status, 404);
});
