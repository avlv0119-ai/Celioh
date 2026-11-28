// Pruebas de la API: salud del sistema y respaldos.
//   CELIOH_API=http://127.0.0.1:8090/api CELIOH_CONFIG=… node --test pruebas/sistema.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import zlib from 'node:zlib';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const API = process.env.CELIOH_API || 'http://127.0.0.1:8090/api';
const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
async function llamar(ruta, { metodo = 'GET', token, cuerpo } = {}) {
  const r = await fetch(`${API}/${ruta}`, { method: metodo, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
  return { status: r.status, datos: await r.json() };
}
let admin;
test('salud: avisa de la cuenta demo, colaboradores DEMO y cron', async () => {
  admin = (await llamar('admin/sesion.php', { metodo: 'POST', cuerpo: { correo: 'admin@celioh.demo', password: 'Celioh2026!' } })).datos.token;
  const r = await llamar('admin/sistema.php', { token: admin });
  assert.equal(r.status, 200);
  const por = Object.fromEntries(r.datos.revisiones.map((x) => [x.clave, x]));
  assert.equal(por.admin_demo.estado, 'error');
  assert.equal(por.colaboradores_demo.estado, 'aviso');
  assert.ok(['error', 'aviso', 'ok'].includes(por.cron.estado));
});

test('el cron deja su latido y un respaldo; RH lo descarga', async () => {
  execFileSync('php', [path.join(RAIZ, 'api/cron/respaldo.php'), '--ahora'], { env: process.env });
  const r = await llamar('admin/sistema.php', { token: admin });
  const por = Object.fromEntries(r.datos.revisiones.map((x) => [x.clave, x]));
  assert.equal(por.cron.estado, 'ok');
  assert.equal(por.respaldo.estado, 'ok');
  assert.ok(r.datos.respaldos.length >= 1);
  const otra = await llamar('admin/sistema.php', { metodo: 'POST', token: admin, cuerpo: { accion: 'respaldar' } });
  assert.equal(otra.status, 429, 'no se respalda dos veces seguidas');
  const nombre = r.datos.respaldos[0].nombre;
  const f = await fetch(`${API}/admin/sistema.php?descargar=${encodeURIComponent(nombre)}`, { headers: { Authorization: `Bearer ${admin}` } });
  if (!r.datos.puede_descargar) {
    // Con varias empresas en el servidor el respaldo (que trae toda la base) no se entrega a un admin de empresa
    assert.equal(f.status, 403);
    return;
  }
  assert.equal(f.status, 200);
  const sql = zlib.gunzipSync(Buffer.from(await f.arrayBuffer())).toString();
  assert.match(sql, /CREATE TABLE `empleados`/);
  assert.match(sql, /INSERT INTO `organizaciones`/);
  assert.doesNotMatch(sql, /INSERT INTO `sesiones`/, 'los tokens no se respaldan');
  const malo = await fetch(`${API}/admin/sistema.php?descargar=..%2Fconfig.php`, { headers: { Authorization: `Bearer ${admin}` } });
  assert.equal(malo.status, 404);
  const sinSesion = await fetch(`${API}/admin/sistema.php?descargar=${encodeURIComponent(nombre)}`);
  assert.equal(sinSesion.status, 401);
});

test('el respaldo se puede restaurar en una base vacía', () => {
  const dir = path.join(RAIZ, 'api/archivos/respaldos');
  const archivos = execFileSync('ls', ['-1t', dir]).toString().trim().split('\n');
  const sql = zlib.gunzipSync(fs.readFileSync(path.join(dir, archivos[0]))).toString();
  execFileSync('mysql', ['-uroot', '-e', 'DROP DATABASE IF EXISTS celioh_restaurar; CREATE DATABASE celioh_restaurar CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;']);
  execFileSync('mysql', ['-uroot', 'celioh_restaurar'], { input: sql });
  const n = execFileSync('mysql', ['-uroot', '-N', 'celioh_restaurar', '-e', 'SELECT COUNT(*) FROM empleados']).toString().trim();
  execFileSync('mysql', ['-uroot', '-e', 'DROP DATABASE celioh_restaurar']);
  assert.ok(Number(n) >= 4);
});
