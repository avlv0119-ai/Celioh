// Pruebas de la API: roles (Administrador / RH), dueño y varias empresas.
//   CELIOH_API=http://127.0.0.1:8090/api node --test pruebas/roles.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

const API = process.env.CELIOH_API || 'http://127.0.0.1:8090/api';
const sufijo = crypto.randomBytes(3).toString('hex');
async function llamar(ruta, { metodo = 'GET', token, cuerpo } = {}) {
  const r = await fetch(`${API}/${ruta}`, { method: metodo, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
  return { status: r.status, datos: await r.json() };
}
const entrar = async (correo, password) => (await llamar('admin/sesion.php', { metodo: 'POST', cuerpo: { correo, password } })).datos;

let dueno; let rh;
test('el dueño y RH entran con su rol', async () => {
  const d = await entrar('admin@celioh.demo', 'Celioh2026!');
  dueno = d.token;
  assert.equal(d.admin.rol, 'admin');
  assert.equal(d.admin.superadmin, true);
  const r = await entrar('rh@celioh.demo', 'Celioh2026!');
  rh = r.token;
  assert.equal(r.admin.rol, 'rh');
  assert.equal(r.admin.rol_txt, 'Recursos Humanos');
  assert.equal(r.admin.superadmin, false);
  assert.equal(r.admin.empresas.length, 1);
});

test('RH hace el día a día pero no configura la empresa', async () => {
  for (const ruta of ['admin/checadas.php', 'admin/solicitudes.php', 'admin/prenomina.php', 'admin/empleados.php', 'admin/sedes.php', 'admin/configuracion.php', 'admin/encuestas.php', 'admin/recibos.php']) {
    assert.equal((await llamar(ruta, { token: rh })).status, 200, ruta);
  }
  const prohibidos = [
    ['admin/configuracion.php', 'PUT', { corte_dia: 3 }],
    ['admin/sedes.php', 'POST', { nombre: 'x', latitud: 25, longitud: -100 }],
    ['admin/sistema.php', 'GET'],
    ['admin/auditoria.php', 'GET'],
    ['admin/administradores.php', 'GET'],
    ['admin/administradores.php', 'POST', { nombre: 'x', correo: `x${sufijo}@x.mx`, password: '12345678', rol: 'admin' }],
    ['admin/empresas.php', 'POST', { accion: 'crear', nombre: 'x', codigo: `x${sufijo}` }],
  ];
  for (const [ruta, metodo, cuerpo] of prohibidos) {
    const r = await llamar(ruta, { token: rh, metodo, cuerpo });
    assert.equal(r.status, 403, `${metodo} ${ruta}`);
  }
  // «Mi cuenta» sí
  const yo = (await llamar('admin/sesion.php', { token: rh })).datos.admin;
  const r = await llamar(`admin/administradores.php?id=${yo.id}`, { token: rh, metodo: 'PUT', cuerpo: { nombre: 'Recursos Humanos (DEMO)' } });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  // Ni puede subirse a administrador
  const sube = await llamar(`admin/administradores.php?id=${yo.id}`, { token: rh, metodo: 'PUT', cuerpo: { rol: 'admin' } });
  assert.equal(sube.status, 422);
});

test('el administrador da de alta con rol, cambia roles y siempre queda un administrador', async () => {
  const n = await llamar('admin/administradores.php', { token: dueno, metodo: 'POST', cuerpo: { nombre: 'Rocío RH', correo: `rocio${sufijo}@demo.mx`, password: 'Segura12345', rol: 'rh' } });
  assert.equal(n.status, 201, JSON.stringify(n.datos));
  assert.equal(n.datos.administrador.rol, 'rh');
  const sube = await llamar(`admin/administradores.php?id=${n.datos.administrador.id}`, { token: dueno, metodo: 'PUT', cuerpo: { rol: 'admin' } });
  assert.equal(sube.datos.administrador.rol, 'admin');
  const lista = (await llamar('admin/administradores.php', { token: dueno })).datos.administradores;
  assert.ok(lista.find((x) => x.correo === 'rh@celioh.demo').rol === 'rh');
  const yo = lista.find((x) => x.yo);
  const meBajo = await llamar(`admin/administradores.php?id=${yo.id}`, { token: dueno, metodo: 'PUT', cuerpo: { rol: 'rh' } });
  assert.equal(meBajo.status, 422, 'nadie cambia su propio rol');
  // Bajar a RH al otro admin: queda el dueño, sí se puede
  const baja = await llamar(`admin/administradores.php?id=${n.datos.administrador.id}`, { token: dueno, metodo: 'PUT', cuerpo: { rol: 'rh' } });
  assert.equal(baja.status, 200);
});

let norte; let adminNorte;
test('el dueño crea otra empresa con su administrador', async () => {
  const r = await llamar('admin/empresas.php', { token: dueno, metodo: 'POST', cuerpo: { accion: 'crear', nombre: `Norte ${sufijo} (PRUEBA)`, codigo: `norte-${sufijo}`, zona_horaria: 'America/Monterrey', admin_nombre: 'Admin Norte', admin_correo: `norte${sufijo}@demo.mx` } });
  assert.equal(r.status, 201, JSON.stringify(r.datos));
  norte = r.datos.empresa.id;
  assert.ok(r.datos.administrador.password.length >= 12);
  const repetido = await llamar('admin/empresas.php', { token: dueno, metodo: 'POST', cuerpo: { accion: 'crear', nombre: 'x', codigo: `norte-${sufijo}` } });
  assert.equal(repetido.status, 409);
  const a = await entrar(`norte${sufijo}@demo.mx`, r.datos.administrador.password);
  adminNorte = a.token;
  assert.equal(a.admin.organizacion.id, norte);
  assert.deepEqual(a.admin.empresas.map((e) => e.id), [norte], 'solo ve su empresa');
  // No puede entrar a la demo
  const ajena = await llamar('admin/empresas.php', { token: adminNorte, metodo: 'POST', cuerpo: { accion: 'entrar', organizacion_id: 1 } });
  assert.equal(ajena.status, 403);
});

test('el dueño ve el panorama y las checadas de todas, y entra a cualquiera', async () => {
  const p = await llamar('admin/empresas.php', { token: dueno });
  assert.equal(p.status, 200);
  const ids = p.datos.empresas.map((e) => e.id);
  assert.ok(ids.includes(1) && ids.includes(norte));
  const demo = p.datos.empresas.find((e) => e.id === 1);
  assert.ok(demo.colaboradores >= 4);
  assert.equal(demo.actual, true);
  // Una checada en Norte para verla en la lista conjunta
  await llamar('admin/empleados.php', { token: adminNorte, metodo: 'POST', cuerpo: { numero: 'N1', nombre: `Nora Norte ${sufijo} (PRUEBA)`, modalidad: 'home_office', pin: '1111' } });
  const emp = (await llamar('admin/empleados.php', { token: adminNorte })).datos.empleados[0];
  const hoy = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Monterrey' }).format(new Date());
  await llamar('admin/correcciones.php', { token: adminNorte, metodo: 'POST', cuerpo: { accion: 'agregar', empleado_id: emp.id, tipo: 'entrada', fecha_hora: `${hoy}T00:01`, motivo: 'Prueba multiempresa' } });
  const c = await llamar(`admin/empresas.php?checadas=1&desde=${hoy}&hasta=${hoy}`, { token: dueno });
  assert.ok(c.datos.checadas.some((x) => x.empresa.id === norte && x.empleado.nombre.includes('Nora')));
  const solo = await llamar(`admin/empresas.php?checadas=1&desde=${hoy}&hasta=${hoy}&empresa_id=${norte}`, { token: dueno });
  assert.ok(solo.datos.checadas.every((x) => x.empresa.id === norte));
  // Entrar a Norte: todo el Hub trabaja con Norte
  const e = await llamar('admin/empresas.php', { token: dueno, metodo: 'POST', cuerpo: { accion: 'entrar', organizacion_id: norte } });
  assert.equal(e.datos.admin.organizacion.id, norte);
  const emps = (await llamar('admin/empleados.php', { token: dueno })).datos.empleados;
  assert.deepEqual(emps.map((x) => x.numero_empleado), ['N1']);
  await llamar('admin/empresas.php', { token: dueno, metodo: 'POST', cuerpo: { accion: 'entrar', organizacion_id: 1 } });
  assert.ok((await llamar('admin/empleados.php', { token: dueno })).datos.empleados.length >= 4);
});

test('una cuenta puede tener acceso a varias empresas con un rol en cada una', async () => {
  // Norte invita a la RH de la demo (ya tiene cuenta): no se crea otra
  const r = await llamar('admin/administradores.php', { token: adminNorte, metodo: 'POST', cuerpo: { correo: 'rh@celioh.demo', rol: 'admin' } });
  assert.equal(r.status, 201, JSON.stringify(r.datos));
  assert.equal(r.datos.ya_tenia_cuenta, true);
  assert.equal(r.datos.administrador.invitado, true);
  const s = await entrar('rh@celioh.demo', 'Celioh2026!');
  assert.equal(s.admin.empresas.length, 2);
  assert.equal(s.admin.empresas.find((x) => x.id === norte).rol, 'admin');
  const e = await llamar('admin/empresas.php', { token: s.token, metodo: 'POST', cuerpo: { accion: 'entrar', organizacion_id: norte } });
  assert.equal(e.datos.admin.rol, 'admin', 'en Norte es administradora');
  assert.equal((await llamar('admin/sistema.php', { token: s.token })).status, 200);
  await llamar('admin/empresas.php', { token: s.token, metodo: 'POST', cuerpo: { accion: 'entrar', organizacion_id: 1 } });
  assert.equal((await llamar('admin/sistema.php', { token: s.token })).status, 403, 'en la demo sigue siendo RH');
  // Desde Norte solo se cambia su rol o se le quita el acceso
  const edita = await llamar(`admin/administradores.php?id=${r.datos.administrador.id}`, { token: adminNorte, metodo: 'PUT', cuerpo: { nombre: 'Otro' } });
  assert.equal(edita.status, 422);
  const quita = await llamar(`admin/administradores.php?id=${r.datos.administrador.id}`, { token: adminNorte, metodo: 'DELETE' });
  assert.equal(quita.status, 200);
  const otra = await llamar('admin/empresas.php', { token: s.token, metodo: 'POST', cuerpo: { accion: 'entrar', organizacion_id: norte } });
  assert.equal(otra.status, 403);
});
