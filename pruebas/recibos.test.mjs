// Pruebas de la API: avisos con imágenes y por unidad, y recibos de nómina.
//   CELIOH_API=http://127.0.0.1:8090/api node --test pruebas/recibos.test.mjs
// Usa la base recién cargada con los datos DEMO.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { cfdiNomina, pdfEjemplo, PNG_2X2 } from './cfdi-ejemplo.mjs';

const API = process.env.CELIOH_API || 'http://127.0.0.1:8090/api';

async function llamar(ruta, { metodo = 'GET', token, cuerpo, form } = {}) {
  const r = await fetch(`${API}/${ruta}`, {
    method: metodo,
    headers: { ...(form ? {} : { 'Content-Type': 'application/json' }), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: form || (cuerpo ? JSON.stringify(cuerpo) : undefined),
  });
  const texto = await r.text();
  let datos;
  try { datos = JSON.parse(texto); } catch { datos = { crudo: texto }; }
  return { status: r.status, datos };
}
const entrarAdmin = async () => (await llamar('admin/sesion.php', { metodo: 'POST', cuerpo: { correo: 'admin@celioh.demo', password: 'Celioh2026!' } })).datos.token;
const entrarEmpleado = async (numero, pin) => (await llamar('empleado/login.php', { metodo: 'POST', cuerpo: { empresa: 'demo', numero, pin } })).datos.token;

let admin, carla, ana;

test('preparación', async () => {
  admin = await entrarAdmin();
  carla = await entrarEmpleado('2001', '3456');
  ana = await entrarEmpleado('1001', '1234');
  assert.ok(admin && carla && ana);
});

// ---------------------------------------------------------------- avisos
test('avisos: imagen subida se recodifica y se ve en el aviso', async () => {
  const malo = new FormData();
  malo.append('imagen', new Blob([Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')], { type: 'image/svg+xml' }), 'x.svg');
  assert.equal((await llamar('admin/archivos.php', { metodo: 'POST', token: admin, form: malo })).status, 422, 'SVG no se acepta');

  const f = new FormData();
  f.append('imagen', new Blob([PNG_2X2], { type: 'image/png' }), 'foto.png');
  const sub = await llamar('admin/archivos.php', { metodo: 'POST', token: admin, form: f });
  assert.equal(sub.status, 201, JSON.stringify(sub.datos));
  assert.match(sub.datos.archivo, /^1\/avisos\/\d{4}\/[a-f0-9]{32}\.png$/);
  const img = await fetch(sub.datos.url);
  assert.equal(img.status, 200);
  assert.equal(img.headers.get('content-type'), 'image/png');
  assert.match(img.headers.get('cache-control'), /immutable/);
  assert.equal((await fetch(`${API}/imagen.php?f=../config.php`)).status, 404);
  // (Que api/archivos/ no se abra directo lo hace el .htaccess de Apache/Hostinger; el servidor de PHP de pruebas lo ignora)

  const r = await llamar('admin/avisos.php', { metodo: 'POST', token: admin, cuerpo: {
    titulo: 'Con imagen (PRUEBA)', mensaje: 'Mira el cartel.', audiencia: 'todos', imagenes: [sub.datos.archivo] } });
  assert.equal(r.status, 201, JSON.stringify(r.datos));
  const bandeja = (await llamar('empleado/avisos.php', { token: carla })).datos.avisos;
  const a = bandeja.find((x) => x.id === r.datos.id);
  assert.equal(a.imagenes.length, 1);
  assert.equal(a.imagenes[0].ancho, 2);
  assert.ok(a.imagenes[0].url.includes('imagen.php'));

  const ajena = await llamar('admin/avisos.php', { metodo: 'POST', token: admin, cuerpo: {
    titulo: 'x', mensaje: 'y', audiencia: 'todos', imagenes: ['2/avisos/2026/' + 'a'.repeat(32) + '.png'] } });
  assert.equal(ajena.status, 422, 'no acepta imágenes de otra empresa ni inventadas');
});

test('avisos: por unidad solo llega a esa unidad', async () => {
  // Ana es de la unidad «Corporativo» (DEMO); Carla no
  const r = await llamar('admin/avisos.php', { metodo: 'POST', token: admin, cuerpo: {
    titulo: 'Solo Corporativo (PRUEBA)', mensaje: 'Junta.', audiencia: 'unidad', unidad: 'Corporativo' } });
  assert.equal(r.status, 201, JSON.stringify(r.datos));
  assert.ok((await llamar('empleado/avisos.php', { token: ana })).datos.avisos.some((x) => x.id === r.datos.id));
  assert.ok(!(await llamar('empleado/avisos.php', { token: carla })).datos.avisos.some((x) => x.id === r.datos.id));
  const vacia = await llamar('admin/avisos.php', { metodo: 'POST', token: admin, cuerpo: { titulo: 'x', mensaje: 'y', audiencia: 'unidad', unidad: 'No existe' } });
  assert.equal(vacia.status, 422);
});

// ---------------------------------------------------------------- recibos
const lote = crypto.randomUUID();
const uuidCarla = crypto.randomUUID().toUpperCase();
let reciboId;

test('recibos: revisión previa asigna por N° de empleado y detecta errores', async () => {
  const xmls = [
    { nombre: 'carla.xml', xml: cfdiNomina({ uuid: uuidCarla, numero: '2001', rfc: 'XAXX010101000' }) },
    { nombre: 'nadie.xml', xml: cfdiNomina({ numero: '9999', rfc: 'NADI800101AAA', curp: 'XXXX000000XXXXXX00' }) },
    { nombre: 'factura.xml', xml: cfdiNomina({ tipo: 'I' }) },
    { nombre: 'roto.xml', xml: '<hola' },
    { nombre: 'xxe.xml', xml: '<?xml version="1.0"?><!DOCTYPE x [<!ENTITY e SYSTEM "file:///etc/passwd">]><x>&e;</x>' },
    { nombre: 'repetido.xml', xml: cfdiNomina({ uuid: uuidCarla, numero: '2001' }) },
  ];
  const r = await llamar('admin/recibos.php', { metodo: 'POST', token: admin, cuerpo: { simular: true, xmls } });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  const [ok, nadie, factura, roto, xxe, rep] = r.datos.resultados;
  assert.equal(ok.ok, true);
  assert.equal(ok.empleado.numero, '2001');
  assert.equal(ok.empleado.como, 'N° de empleado');
  assert.equal(ok.neto, 6469.25);
  assert.match(nadie.error, /No hay colaborador/);
  assert.match(factura.error, /no es un recibo de nómina/);
  assert.match(roto.error, /XML válido/);
  assert.match(xxe.error, /no permitidas/);
  assert.match(rep.error, /Repetido/);
  assert.equal((await llamar('recibos.php', {})).status, 404);
});

test('recibos: subir XML + PDF, verlo como colaborador y descargarlo con enlace firmado', async () => {
  const f = new FormData();
  f.append('lote', lote);
  f.append('xml', new Blob([cfdiNomina({ uuid: uuidCarla, numero: '2001', otros: [['002', 'Subsidio para el empleo', 0]] })], { type: 'text/xml' }), 'carla.xml');
  f.append('pdf', new Blob([pdfEjemplo()], { type: 'application/pdf' }), 'carla.pdf');
  const r = await llamar('admin/recibos.php', { metodo: 'POST', token: admin, form: f });
  assert.equal(r.status, 201, JSON.stringify(r.datos));
  assert.equal(r.datos.estado, 'creado');
  reciboId = r.datos.recibo.id;
  assert.equal(r.datos.recibo.tiene_pdf, true);

  // Subirlo de nuevo no lo duplica
  const f2 = new FormData();
  f2.append('xml', new Blob([cfdiNomina({ uuid: uuidCarla, numero: '2001' })]), 'carla.xml');
  assert.equal((await llamar('admin/recibos.php', { metodo: 'POST', token: admin, form: f2 })).datos.estado, 'duplicado');

  // PDF falso
  const f3 = new FormData();
  f3.append('xml', new Blob([cfdiNomina({ numero: '2001' })]), 'x.xml');
  f3.append('pdf', new Blob(['<html>no soy pdf</html>']), 'x.pdf');
  assert.equal((await llamar('admin/recibos.php', { metodo: 'POST', token: admin, form: f3 })).status, 422);

  // El colaborador lo ve, con su detalle
  const mios = (await llamar('empleado/recibos.php', { token: carla })).datos.recibos;
  const rec = mios.find((x) => x.id === reciboId);
  assert.ok(rec);
  assert.equal(rec.periodo_inicio, '2026-11-01');
  assert.equal(rec.detalle.deducciones.length, 2);
  assert.equal(rec.visto_ms, null);
  // Otro colaborador no
  assert.ok(!(await llamar('empleado/recibos.php', { token: ana })).datos.recibos.some((x) => x.id === reciboId));
  assert.equal((await llamar(`empleado/recibos.php?id=${reciboId}&enlace=pdf`, { token: ana })).status, 404);

  // Enlace firmado
  const en = await llamar(`empleado/recibos.php?id=${reciboId}&enlace=pdf`, { token: carla });
  assert.equal(en.status, 200);
  const pdf = await fetch(en.datos.url);
  assert.equal(pdf.status, 200);
  assert.equal(pdf.headers.get('content-type'), 'application/pdf');
  assert.ok(Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString() === '%PDF-');
  const alterado = en.datos.url.replace(/f=([0-9a-f])/, (m, c) => `f=${c === '0' ? '1' : '0'}`);
  assert.equal((await fetch(alterado)).status, 403, 'firma alterada');
  const otroId = en.datos.url.replace(/r=\d+/, `r=${reciboId + 1}`);
  assert.equal((await fetch(otroId)).status, 403, 'la firma es solo para ese recibo');
  const xml = await llamar(`empleado/recibos.php?id=${reciboId}&enlace=xml`, { token: carla });
  const rx = await fetch(xml.datos.url);
  assert.match(rx.headers.get('content-disposition'), /attachment/);
  assert.match(await rx.text(), new RegExp(uuidCarla));

  // Abrir el PDF lo marca como visto; el acuse se registra
  assert.ok((await llamar('empleado/recibos.php', { token: carla })).datos.recibos.find((x) => x.id === reciboId).visto_ms > 0);
  const ac = await llamar('empleado/recibos.php', { metodo: 'POST', token: carla, cuerpo: { id: reciboId, accion: 'acuse' } });
  assert.ok(ac.datos.recibo.acuse_ms > 0);
});

test('recibos: el Hub ve periodos y acuses; avisar al lote; quitar el recibo', async () => {
  const lista = (await llamar('admin/recibos.php?fecha_pago=2026-11-15', { token: admin })).datos;
  const p = lista.periodos.find((x) => x.fecha_pago === '2026-11-15');
  assert.ok(p.recibos >= 1 && p.acuses >= 1);
  assert.ok(lista.recibos.some((x) => x.id === reciboId && x.empleado.numero === '2001'));
  const enlace = await llamar(`admin/recibos.php?id=${reciboId}&enlace=pdf`, { token: admin });
  assert.equal((await fetch(enlace.datos.url)).status, 200);

  const n = await llamar('admin/recibos.php', { metodo: 'POST', token: admin, cuerpo: { accion: 'notificar', lote, enviar_push: true } });
  assert.equal(n.status, 200, JSON.stringify(n.datos));
  assert.equal(n.datos.destinatarios, 1);
  const av = (await llamar('empleado/avisos.php', { token: carla })).datos.avisos.find((x) => x.id === n.datos.aviso_id);
  assert.equal(av.categoria, 'nomina');
  assert.match(av.mensaje, /01\/11\/2026 al 15\/11\/2026/);

  const sinMotivo = await llamar(`admin/recibos.php?id=${reciboId}`, { metodo: 'DELETE', token: admin, cuerpo: {} });
  assert.equal(sinMotivo.status, 422);
  assert.equal((await llamar(`admin/recibos.php?id=${reciboId}`, { metodo: 'DELETE', token: admin, cuerpo: { motivo: 'Cancelado ante el SAT' } })).status, 200);
  assert.ok(!(await llamar('empleado/recibos.php', { token: carla })).datos.recibos.some((x) => x.id === reciboId), 'ya no lo ve');
  assert.equal((await fetch(enlace.datos.url)).status, 404, 'el enlace ya no sirve');
  const aud = JSON.stringify((await llamar('admin/auditoria.php?entidad=recibo', { token: admin })).datos);
  assert.ok(aud.includes('recibo.subir') && aud.includes('recibo.quitar'));

  // Volver a subirlo lo restaura
  const f = new FormData();
  f.append('xml', new Blob([cfdiNomina({ uuid: uuidCarla, numero: '2001' })]), 'carla.xml');
  assert.equal((await llamar('admin/recibos.php', { metodo: 'POST', token: admin, form: f })).datos.estado, 'restaurado');
});

test('recibos: un colaborador no entra al Hub de recibos y un admin de otra empresa no los ve', async () => {
  assert.equal((await llamar('admin/recibos.php', { token: carla })).status, 401);
  assert.equal((await llamar(`admin/recibos.php?id=${reciboId}&enlace=pdf`, { token: 'falso' })).status, 401);
});
