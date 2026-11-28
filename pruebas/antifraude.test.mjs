// Pruebas de la API: selfie al checar (por sede), ubicación falsa y viaje imposible.
//   CELIOH_API=http://127.0.0.1:8090/api node --test pruebas/antifraude.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

const API = process.env.CELIOH_API || 'http://127.0.0.1:8090/api';
const sufijo = crypto.randomBytes(3).toString('hex');
async function llamar(ruta, { metodo = 'GET', token, cuerpo } = {}) {
  const r = await fetch(`${API}/${ruta}`, { method: metodo, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
  return { status: r.status, datos: await r.json() };
}
const SEDE = { lat: 25.7200, lng: -100.2000 };
// JPEG 1×1 válido
const JPEG = '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAP/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAAAP/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AKAAH//Z';
function checada(extra = {}) {
  const ahora = Date.now();
  return { uuid: crypto.randomUUID(), tipo: 'entrada', ts_ms: ahora, perf_ms: 5000, lat: SEDE.lat, lng: SEDE.lng, precision: 12, dentro_radio: true,
    ancla: { servidor_ms: ahora - 1000, dispositivo_ms: ahora - 1000, perf_ms: 4000 }, max_visto_ms: ahora - 500, verificacion: 'pin', origen: 'pwa', ...extra };
}

let admin; let emp; let sedeId;
test('preparación: sede que pide selfie', async () => {
  admin = (await llamar('admin/sesion.php', { metodo: 'POST', cuerpo: { correo: 'admin@celioh.demo', password: 'Celioh2026!' } })).datos.token;
  const s = await llamar('admin/sedes.php', { metodo: 'POST', token: admin, cuerpo: { nombre: `Bodega ${sufijo} (PRUEBA)`, latitud: SEDE.lat, longitud: SEDE.lng, radio_metros: 200, zona_horaria: 'America/Monterrey', pedir_foto: true } });
  assert.equal(s.status, 201, JSON.stringify(s.datos));
  sedeId = s.datos.sede.id;
  assert.equal(s.datos.sede.pedir_foto, true);
  const e = await llamar('admin/empleados.php', { metodo: 'POST', token: admin, cuerpo: { numero: `F${sufijo}`, nombre: `Fer Foto ${sufijo} (PRUEBA)`, modalidad: 'sitio', sede_id: sedeId, pin: '1357' } });
  assert.equal(e.status, 201, JSON.stringify(e.datos));
  const l = await llamar('empleado/login.php', { metodo: 'POST', cuerpo: { empresa: 'demo', numero: `F${sufijo}`, pin: '1357' } });
  emp = l.datos.token;
  assert.equal(l.datos.perfil.politicas.pedir_foto, true, 'la app sabe que debe pedir selfie');
});

test('con selfie: se guarda y RH la ve con enlace firmado', async () => {
  const r = await llamar('empleado/sincronizar.php', { metodo: 'POST', token: emp, cuerpo: { dispositivo_ms: Date.now(), checadas: [checada({ foto: `data:image/jpeg;base64,${JPEG}` })] } });
  assert.equal(r.datos.resultados[0].banderas.sospechosa, false, JSON.stringify(r.datos));
  const id = r.datos.resultados[0].id;
  const det = await llamar(`admin/checadas.php?id=${id}`, { token: admin });
  assert.equal(det.datos.checada.tiene_foto, true);
  const enlace = await llamar(`admin/checadas.php?id=${id}&foto=1`, { token: admin });
  const img = await fetch(enlace.datos.url);
  assert.equal(img.status, 200);
  assert.equal(img.headers.get('content-type'), 'image/jpeg');
});

test('sin selfie en una sede que la pide: sospechosa', async () => {
  const r = await llamar('empleado/sincronizar.php', { metodo: 'POST', token: emp, cuerpo: { dispositivo_ms: Date.now(), checadas: [checada({ tipo: 'salida_comer', ts_ms: Date.now() + 1000 })] } });
  assert.equal(r.datos.resultados[0].banderas.sospechosa, true);
  const det = await llamar(`admin/checadas.php?id=${r.datos.resultados[0].id}`, { token: admin });
  assert.match(det.datos.checada.motivo_sospecha, /Sin selfie/);
});

test('selfie dañada: no se guarda y queda marcada', async () => {
  const r = await llamar('empleado/sincronizar.php', { metodo: 'POST', token: emp, cuerpo: { dispositivo_ms: Date.now(), checadas: [checada({ tipo: 'regreso_comer', ts_ms: Date.now() + 2000, foto: 'bm8gZXMgdW5hIGltYWdlbg==' })] } });
  const det = await llamar(`admin/checadas.php?id=${r.datos.resultados[0].id}`, { token: admin });
  assert.equal(det.datos.checada.tiene_foto, false);
  assert.match(det.datos.checada.motivo_sospecha, /dañada/);
});

test('ubicación falsa reportada por Android: sospechosa', async () => {
  const r = await llamar('empleado/sincronizar.php', { metodo: 'POST', token: emp, cuerpo: { dispositivo_ms: Date.now(), checadas: [checada({ tipo: 'salida', ts_ms: Date.now() + 3000, foto: JPEG, ubicacion_simulada: true, origen: 'android' })] } });
  const det = await llamar(`admin/checadas.php?id=${r.datos.resultados[0].id}`, { token: admin });
  assert.equal(det.datos.checada.ubicacion_simulada, true);
  assert.match(det.datos.checada.motivo_sospecha, /GPS simulado/);
});

test('viaje imposible: Monterrey → CDMX en 10 minutos', async () => {
  const r = await llamar('empleado/sincronizar.php', { metodo: 'POST', token: emp, cuerpo: { dispositivo_ms: Date.now(), checadas: [checada({ ts_ms: Date.now() + 10 * 60000, lat: 19.4326, lng: -99.1332, foto: JPEG })] } });
  const det = await llamar(`admin/checadas.php?id=${r.datos.resultados[0].id}`, { token: admin });
  assert.match(det.datos.checada.motivo_sospecha, /Ubicación imposible: \d+ km en 10 min/);
});

test('home office: la selfie se activa para toda la empresa en Configuración', async () => {
  const ana = async () => (await llamar('empleado/login.php', { metodo: 'POST', cuerpo: { empresa: 'demo', numero: '1001', pin: '1234' } })).datos.perfil.politicas.pedir_foto;
  assert.equal(await ana(), false);
  await llamar('admin/configuracion.php', { metodo: 'PUT', token: admin, cuerpo: { foto_home_office: true } });
  assert.equal(await ana(), true);
  await llamar('admin/configuracion.php', { metodo: 'PUT', token: admin, cuerpo: { foto_home_office: false } });
  assert.equal(await ana(), false);
});
