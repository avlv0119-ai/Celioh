// Pruebas de la API: flujos automáticos de avisos y animaciones.
//   CELIOH_API=http://127.0.0.1:8090/api CELIOH_CONFIG=… node --test pruebas/flujos.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const API = process.env.CELIOH_API || 'http://127.0.0.1:8090/api';
const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sufijo = crypto.randomBytes(3).toString('hex');

async function llamar(ruta, { metodo = 'GET', token, cuerpo } = {}) {
  const r = await fetch(`${API}/${ruta}`, {
    method: metodo,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });
  return { status: r.status, datos: await r.json() };
}
const hoyLocal = (desfaseDias = 0) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Monterrey' }).format(new Date(Date.now() + desfaseDias * 86400000));
const horaLocal = () => new Intl.DateTimeFormat('es-MX', { timeZone: 'America/Monterrey', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());
const cron = (ahora) => execFileSync('php', [path.join(RAIZ, 'api/cron/flujos.php'), '--empresa=demo', ...(ahora ? [`--ahora=${ahora}`] : [])], { env: process.env }).toString();

let admin;
const pin = '8642';
const alta = async (numero, fecha) => (await llamar('admin/empleados.php', { metodo: 'POST', token: admin, cuerpo: {
  numero, nombre: `Nuevo ${numero} (PRUEBA)`, modalidad: 'home_office', pin, fecha_ingreso: fecha, unidad: 'Corporativo' } }));
const entrar = async (numero) => (await llamar('empleado/login.php', { metodo: 'POST', cuerpo: { empresa: 'demo', numero, pin } })).datos.token;

test('preparación', async () => {
  admin = (await llamar('admin/sesion.php', { metodo: 'POST', cuerpo: { correo: 'admin@celioh.demo', password: 'Celioh2026!' } })).datos.token;
  assert.ok(admin);
});

test('aviso con animación (y una animación inventada se ignora)', async () => {
  const r = await llamar('admin/avisos.php', { metodo: 'POST', token: admin, cuerpo: { titulo: '¡Ganamos! (PRUEBA)', mensaje: 'Gracias equipo.', audiencia: 'todos', animacion: 'celebracion' } });
  const x = await llamar('admin/avisos.php', { metodo: 'POST', token: admin, cuerpo: { titulo: 'x (PRUEBA)', mensaje: 'y', audiencia: 'todos', animacion: '<script>' } });
  const ana = (await llamar('empleado/login.php', { metodo: 'POST', cuerpo: { empresa: 'demo', numero: '1001', pin: '1234' } })).datos.token;
  const lista = (await llamar('empleado/avisos.php', { token: ana })).datos.avisos;
  assert.equal(lista.find((a) => a.id === r.datos.id).animacion, 'celebracion');
  assert.equal(lista.find((a) => a.id === x.datos.id).animacion, null);
});

test('flujos: validaciones', async () => {
  const sinTipo = await llamar('admin/flujos.php', { metodo: 'POST', token: admin, cuerpo: { nombre: 'x', pasos: [{ titulo: 'a', mensaje: 'b' }] } });
  assert.equal(sinTipo.datos.campo, 'tipo');
  const dia31 = await llamar('admin/flujos.php', { metodo: 'POST', token: admin, cuerpo: { nombre: 'x', tipo: 'recurrente', frecuencia: 'mensual', dia: 31, pasos: [{ titulo: 'a', mensaje: 'b' }] } });
  assert.equal(dia31.datos.campo, 'dia');
  const sinPasos = await llamar('admin/flujos.php', { metodo: 'POST', token: admin, cuerpo: { nombre: 'x', tipo: 'ingreso', pasos: [] } });
  assert.equal(sinPasos.datos.campo, 'pasos');
});

let flujoIngreso;
test('bienvenida: le llega al nuevo ingreso según sus días, personalizada, una sola vez', async () => {
  assert.equal((await alta(`H1${sufijo}`, hoyLocal())).status, 201);
  const r = await llamar('admin/flujos.php', { metodo: 'POST', token: admin, cuerpo: {
    nombre: `Bienvenida ${sufijo} (PRUEBA)`, tipo: 'ingreso', audiencia: 'unidad', unidad: 'Corporativo', hora: '00:00', enviar_push: true, incluir_recientes: true,
    pasos: [
      { dias_despues: 7, titulo: '¿Cómo va tu semana, {nombre}?', mensaje: 'Cuéntanos.' },
      { dias_despues: 0, titulo: '¡Bienvenido a {empresa}, {nombre}!', mensaje: 'Hola {nombre}, nos da gusto.', animacion: 'saludo', requiere_confirmacion: true },
      { dias_despues: 1, titulo: 'Cómo checar', mensaje: 'Toca Registrar entrada.' },
    ] } });
  assert.equal(r.status, 201, JSON.stringify(r.datos));
  flujoIngreso = r.datos.flujo.id;
  assert.deepEqual(r.datos.flujo.pasos.map((p) => p.dias_despues), [0, 1, 7], 'los avisos se ordenan por día');
  const tk = await entrar(`H1${sufijo}`);
  const mios = (await llamar('empleado/avisos.php', { token: tk })).datos.avisos.filter((a) => a.categoria === 'flujo');
  assert.equal(mios.length, 1, 'solo el del día 0');
  assert.equal(mios[0].titulo, `¡Bienvenido a Celioh Demo S.A. de C.V., Nuevo!`);
  assert.equal(mios[0].mensaje, 'Hola Nuevo, nos da gusto.');
  assert.equal(mios[0].animacion, 'saludo');
  assert.equal(mios[0].requiere_confirmacion, true);
  // Ana ingresó hace años: no le llega
  const ana = (await llamar('empleado/login.php', { metodo: 'POST', cuerpo: { empresa: 'demo', numero: '1001', pin: '1234' } })).datos.token;
  assert.ok(!(await llamar('empleado/avisos.php', { token: ana })).datos.avisos.some((a) => a.categoria === 'flujo'));
  // Repetir no duplica
  cron();
  await llamar(`admin/flujos.php?id=${flujoIngreso}`, { metodo: 'POST', token: admin, cuerpo: { accion: 'ejecutar' } });
  assert.equal((await llamar('empleado/avisos.php', { token: tk })).datos.avisos.filter((a) => a.categoria === 'flujo').length, 1);
  // Mañana le toca el del día 1 (el cron con otra fecha)
  cron(new Date(Date.now() + 86400000).toISOString());
  const dia1 = (await llamar('empleado/avisos.php', { token: tk })).datos.avisos.filter((a) => a.categoria === 'flujo').map((a) => a.titulo);
  assert.deepEqual(dia1.sort(), ['Cómo checar', '¡Bienvenido a Celioh Demo S.A. de C.V., Nuevo!'].sort());
});

test('bienvenida: alguien que se da de alta después recibe sus avisos al abrir la app (sin cron)', async () => {
  await alta(`H2${sufijo}`, hoyLocal(-1));
  const tk = await entrar(`H2${sufijo}`);
  const titulos = (await llamar('empleado/avisos.php', { token: tk })).datos.avisos.filter((a) => a.categoria === 'flujo').map((a) => a.titulo);
  assert.equal(titulos.length, 2, 'día 0 (ayer) y día 1 (hoy)');
  const f = (await llamar('admin/flujos.php', { token: admin })).datos.flujos.find((x) => x.id === flujoIngreso);
  assert.ok(f.personas >= 2);
});

test('recurrente: se manda en su día y hora, una vez por fecha; en pausa no se manda', async () => {
  const r = await llamar('admin/flujos.php', { metodo: 'POST', token: admin, cuerpo: {
    nombre: `Recordatorio diario ${sufijo} (PRUEBA)`, tipo: 'recurrente', frecuencia: 'diaria', hora: horaLocal(), audiencia: 'unidad', unidad: 'Corporativo',
    pasos: [{ titulo: 'Recuerda checar tu salida, {nombre}', mensaje: 'Antes de irte.', animacion: 'destellos' }] } });
  assert.equal(r.status, 201, JSON.stringify(r.datos));
  assert.equal(r.datos.enviados, 0, 'lo de hoy ya pasó cuando se creó: no se manda');
  assert.ok(r.datos.flujo.proximo_ms > Date.now());
  const manana = new Date(Date.now() + 86400000 + 60000).toISOString();
  assert.match(cron(manana), /[1-9]\d* aviso/);
  assert.match(cron(manana), /Flujos: 0 aviso/, 'no se repite');
  const ana = (await llamar('empleado/login.php', { metodo: 'POST', cuerpo: { empresa: 'demo', numero: '1001', pin: '1234' } })).datos.token;
  const a = (await llamar('empleado/avisos.php', { token: ana })).datos.avisos.find((x) => x.titulo === 'Recuerda checar tu salida, equipo');
  assert.ok(a, 'a Ana (Corporativo) le llegó');
  assert.equal(a.animacion, 'destellos');
  const carla = (await llamar('empleado/login.php', { metodo: 'POST', cuerpo: { empresa: 'demo', numero: '2001', pin: '3456' } })).datos.token;
  assert.ok(!(await llamar('empleado/avisos.php', { token: carla })).datos.avisos.some((x) => x.titulo.startsWith('Recuerda checar')));

  assert.equal((await llamar(`admin/flujos.php?id=${r.datos.flujo.id}`, { metodo: 'PUT', token: admin, cuerpo: { activo: false } })).datos.flujo.activo, false);
  assert.match(cron(new Date(Date.now() + 2 * 86400000 + 60000).toISOString()), /Flujos: 0 aviso/);
  const aud = JSON.stringify((await llamar('admin/auditoria.php?entidad=flujo', { token: admin })).datos);
  assert.ok(aud.includes('flujo.crear') && aud.includes('flujo.pausar'));
  assert.equal((await llamar(`admin/flujos.php?id=${r.datos.flujo.id}`, { metodo: 'DELETE', token: admin })).status, 200);
});
