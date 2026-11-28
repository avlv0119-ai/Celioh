// Prueba de punta a punta de la 1.5: solicitudes (app → Hub → app), encuestas,
// selfie al checar, prenómina con Excel y salud del sistema.
// node pruebas/v15.e2e.cjs ./capturas   (con scripts/servir-local.sh corriendo y la base recién cargada)
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const OUT = process.argv[2] || '.';
fs.mkdirSync(OUT, { recursive: true });
const BASE = process.env.CELIOH_APP || 'http://localhost:8080';
const API = process.env.CELIOH_API || 'http://127.0.0.1:8090/api';
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log('•', ...a);
let ultima = null;
const OFICINA = { latitude: 25.6694, longitude: -100.3097, accuracy: 15 };

async function llamar(ruta, token, metodo = 'GET', cuerpo) {
  const r = await fetch(`${API}/${ruta}`, { method: metodo, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
  return r.json();
}
const ymd = (d) => d.toISOString().slice(0, 10);

(async () => {
  const b = await chromium.launch({ args: [...JSON.parse(process.env.CELIOH_CHROME_ARGS || '[]'), '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const errores = [];
  const admin = (await llamar('admin/sesion.php', null, 'POST', { correo: 'admin@celioh.demo', password: 'Celioh2026!' })).token;
  // Saldo inicial de Ana: 10 días
  await llamar('admin/vacaciones.php', admin, 'POST', { accion: 'fijar', filas: [{ numero: '1001', saldo: 10 }] });

  // ------------------------------------------------------------ 1) App: Ana pide vacaciones
  const ctxA = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'es-MX', timezoneId: 'America/Monterrey', geolocation: OFICINA, permissions: ['geolocation'] });
  const m = await ctxA.newPage();
  ultima = m;
  m.on('pageerror', (e) => errores.push('app: ' + e.message));
  await m.goto(`${BASE}/?empresa=demo`);
  await m.waitForSelector('.login__form');
  await m.fill('input[name=numero]', '1001');
  await m.fill('input[name=pin]', '1234');
  await m.click('.login__form .cta');
  await m.waitForSelector('.cta[data-checar]');
  await esperar(1500);
  log('Inicio: fila de vacaciones:', (await m.textContent('.fila-enlace[data-ir=solicitudes]')).replace(/\s+/g, ' ').trim());
  await m.click('.fila-enlace[data-ir=solicitudes]');
  await m.waitForSelector('.saldo-vac');
  log('saldo:', (await m.textContent('.saldo-vac__num')).replace(/\s+/g, ' ').trim());
  await m.click('[data-nueva-solicitud]');
  await m.waitForSelector('[data-tipo-sol]');
  await esperar(400);
  await m.screenshot({ path: path.join(OUT, 'v1-app-que-necesitas.png') });
  await m.click('[data-tipo-sol=vacaciones]');
  await m.waitForSelector('.form-sol [name=fecha_inicio]');
  let lunes = new Date(Date.now() + 21 * 86400000);
  while (lunes.getUTCDay() !== 1) lunes = new Date(lunes.getTime() + 86400000);
  await m.fill('.form-sol [name=fecha_inicio]', ymd(lunes));
  await m.fill('.form-sol [name=fecha_fin]', ymd(new Date(lunes.getTime() + 4 * 86400000)));
  await m.dispatchEvent('.form-sol [name=fecha_fin]', 'change');
  await m.waitForFunction(() => document.querySelector('[data-calculo]').textContent.length > 0);
  log('cálculo:', await m.textContent('[data-calculo]'));
  await m.fill('.form-sol [name=motivo]', 'Viaje familiar (PRUEBA)');
  await m.screenshot({ path: path.join(OUT, 'v2-app-vacaciones.png') });
  await m.click('.form-sol [type=submit]');
  await m.waitForSelector('.solicitud-item');
  await esperar(500);
  log('mis solicitudes:', await m.$$eval('.solicitud-item', (x) => x.map((i) => i.textContent.replace(/\s+/g, ' ').trim())));
  await m.screenshot({ path: path.join(OUT, 'v3-app-solicitudes.png') });

  // Checada olvidada
  await m.click('[data-nueva-solicitud]');
  await m.waitForSelector('[data-tipo-sol=checada]');
  await esperar(300);
  await m.click('[data-tipo-sol=checada]');
  await m.waitForSelector('.form-sol [name=hora]');
  await m.fill('.form-sol [name=fecha_inicio]', ymd(new Date(Date.now() - 86400000)));
  await m.selectOption('.form-sol [name=subtipo]', 'salida');
  await m.fill('.form-sol [name=hora]', '18:05');
  await m.fill('.form-sol [name=motivo]', 'Se me olvidó al salir (PRUEBA)');
  await m.click('.form-sol [type=submit]');
  await m.waitForFunction(() => document.querySelectorAll('.solicitud-item').length === 2);

  // ------------------------------------------------------------ 2) Hub: RH aprueba
  const p = await (await b.newContext({ viewport: { width: 1440, height: 960 }, locale: 'es-MX', timezoneId: 'America/Monterrey', acceptDownloads: true })).newPage();
  ultima = p;
  p.on('pageerror', (e) => errores.push('hub: ' + e.message));
  await p.goto(`${BASE}/admin/`);
  await p.fill('input[name=correo]', 'admin@celioh.demo');
  await p.fill('input[name=password]', 'Celioh2026!');
  await p.click('button[type=submit]');
  await p.waitForSelector('.kpi');
  await p.waitForSelector('[data-pendientes-sol] .nota', { timeout: 10000 });
  log('Inicio del Hub:', (await p.textContent('[data-pendientes-sol] strong')).trim(), '| salud:', (await p.textContent('[data-salud]')).replace(/\s+/g, ' ').trim().slice(0, 80));
  log('insignia del menú:', await p.textContent('[data-insignia=solicitudes]'));
  await p.screenshot({ path: path.join(OUT, 'v4-hub-inicio.png') });
  await p.click('.lateral__item[data-ruta=solicitudes]');
  await p.waitForSelector('.sol-card');
  await p.screenshot({ path: path.join(OUT, 'v5-hub-solicitudes.png') });
  log('por revisar:', await p.$$eval('.sol-card h2', (x) => x.map((h) => h.textContent)));
  await p.click('.sol-card:has-text("Vacaciones") [data-aprobar]');
  await p.waitForSelector('dialog [name=respuesta]');
  await p.fill('dialog [name=respuesta]', '¡Que te vaya bien!');
  await p.click('dialog [type=submit]');
  await p.waitForFunction(() => document.querySelectorAll('.sol-card').length === 1);
  await p.click('.sol-card [data-aprobar]');
  await p.waitForSelector('dialog .nota');
  log('aprobar checada:', (await p.textContent('dialog .nota')).replace(/\s+/g, ' ').trim().slice(0, 90));
  await p.click('dialog [type=submit]');
  await p.waitForSelector('.estado-vacio');
  await p.click('[data-vista=vacaciones]');
  await p.waitForSelector('[data-saldo]');
  await p.screenshot({ path: path.join(OUT, 'v6-hub-saldos.png') });
  log('saldo de Ana en el Hub:', await p.$eval('tr:has-text("Ana") td.num strong', (x) => x.textContent));

  // ------------------------------------------------------------ 3) Encuesta de clima
  await p.click('.lateral__item[data-ruta=encuestas]');
  await p.waitForSelector('[data-nueva]');
  await p.click('.pagina-cab [data-nueva]');
  await p.waitForSelector('.plantilla[data-plantilla=clima]');
  await p.screenshot({ path: path.join(OUT, 'v7-hub-plantillas.png') });
  await p.click('.plantilla[data-plantilla=clima]');
  await p.waitForSelector('dialog [data-p]');
  await p.click('dialog [type=submit]');
  await p.waitForSelector('.aviso-card');
  log('encuesta:', (await p.textContent('.aviso-card .lectura')).replace(/\s+/g, ' ').trim());

  // ------------------------------------------------------------ 4) App: aviso aprobado + contestar encuesta
  ultima = m;
  await m.click('.nav__item[data-ir=inicio]');
  await m.reload();
  await m.waitForSelector('.cta[data-checar]');
  await m.waitForSelector('.aviso-destacado--encuesta', { timeout: 15000 });
  await m.screenshot({ path: path.join(OUT, 'v8-app-inicio-encuesta.png') });
  await m.click('.aviso-destacado--encuesta');
  await m.waitForSelector('.encuesta-hoja .escala-app');
  for (const id of ['c1', 'c2', 'c3', 'c4', 'c5', 'c6']) await m.click(`[data-pregunta=${id}] .escala-app label:nth-child(${id === 'c5' ? 3 : 5})`);
  await m.fill('[name=p_c7]', 'Más capacitación (PRUEBA)');
  await m.screenshot({ path: path.join(OUT, 'v9-app-encuesta.png') });
  await m.click('.encuesta-hoja [type=submit]');
  await m.waitForSelector('.aviso:has-text("Gracias")');
  log('encuesta contestada; tarjeta en Inicio:', await m.$('.aviso-destacado--encuesta') === null ? 'ya no aparece' : 'sigue');
  await m.click('.campana');
  await m.waitForSelector('.aviso-item');
  log('avisos de Ana:', (await m.$$eval('.aviso-item strong', (x) => x.map((s) => s.textContent))).slice(0, 4));
  await m.click('.aviso-item:has-text("Aprobada: Vacaciones")');
  await m.waitForSelector('[data-ver-solicitudes]');
  await m.screenshot({ path: path.join(OUT, 'v10-app-aviso-aprobada.png') });
  await m.click('[data-ver-solicitudes]');
  await m.waitForSelector('.saldo-vac');
  await esperar(800);
  log('saldo después:', (await m.textContent('.saldo-vac__num')).replace(/\s+/g, ' ').trim(), '|', await m.$$eval('.solicitud-item .badge', (x) => x.map((i) => i.textContent.trim())));

  // ------------------------------------------------------------ 5) Selfie al checar (Carla, sede con selfie)
  const sede = (await llamar('admin/sedes.php', admin)).sedes.find((s) => s.id === 1);
  await llamar('admin/sedes.php?id=1', admin, 'PUT', { ...sede, pedir_foto: true });
  const ctxC = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'es-MX', timezoneId: 'America/Monterrey', geolocation: OFICINA, permissions: ['geolocation', 'camera'] });
  const c = await ctxC.newPage();
  ultima = c;
  c.on('pageerror', (e) => errores.push('carla: ' + e.message));
  await c.goto(`${BASE}/?empresa=demo`);
  await c.waitForSelector('.login__form');
  await c.fill('input[name=numero]', '2001');
  await c.fill('input[name=pin]', '3456');
  await c.click('.login__form .cta');
  await c.waitForSelector('.cta[data-checar]');
  await esperar(1200);
  await c.click('.cta[data-checar]');
  const confirma = await c.waitForSelector('[data-confirmar], .selfie', { timeout: 30000 });
  if (await confirma.getAttribute('data-confirmar')) await c.click('[data-confirmar]');
  await c.waitForSelector('.selfie [data-s=foto]:not([disabled])', { timeout: 30000 });
  await esperar(600);
  await c.screenshot({ path: path.join(OUT, 'v11-app-selfie.png') });
  await c.click('.selfie [data-s=foto]');
  await c.waitForSelector('.resultado', { timeout: 30000 });
  await esperar(500);
  log('checada con selfie:', (await c.textContent('.resultado h2')).trim());
  await c.screenshot({ path: path.join(OUT, 'v12-app-checada.png') });

  ultima = p;
  await p.click('.lateral__item[data-ruta=asistencia]');
  await p.waitForSelector('[data-tabla] tbody tr');
  await p.click('[data-tabla] tbody tr:has-text("Carla") button, [data-tabla] tbody tr:has-text("Carla")');
  await p.waitForSelector('dialog [data-selfie] img', { timeout: 15000 });
  await p.waitForFunction(() => { const i = document.querySelector('dialog [data-selfie] img'); return i && i.complete && i.naturalWidth > 0; });
  log('Hub ve la selfie:', await p.$eval('dialog [data-selfie] img', (i) => `${i.naturalWidth}×${i.naturalHeight}`));
  await p.screenshot({ path: path.join(OUT, 'v13-hub-selfie.png') });
  await p.keyboard.press('Escape');

  // ------------------------------------------------------------ 6) Prenómina + Excel
  await p.click('.lateral__item[data-ruta=prenomina]');
  await p.waitForSelector('.tabla--prenomina tbody tr');
  log('prenómina:', (await p.textContent('.prenomina-periodo')).replace(/\s+/g, ' ').trim().slice(0, 80), '|', await p.$$eval('.tabla--prenomina tbody tr', (x) => x.length), 'personas');
  await p.screenshot({ path: path.join(OUT, 'v14-hub-prenomina.png') });
  const [descarga] = await Promise.all([p.waitForEvent('download'), p.click('[data-exportar]')]);
  const archivo = path.join(OUT, descarga.suggestedFilename());
  await descarga.saveAs(archivo);
  log('Excel:', descarga.suggestedFilename(), fs.statSync(archivo).size, 'bytes');
  await p.click('.tabla--prenomina tbody tr:has-text("Ana")');
  await p.waitForSelector('dialog .badge');
  await p.screenshot({ path: path.join(OUT, 'v15-hub-prenomina-dia.png') });
  await p.keyboard.press('Escape');

  // ------------------------------------------------------------ 7) Resultados de la encuesta y salud
  await p.click('.lateral__item[data-ruta=encuestas]');
  await p.waitForSelector('[data-resultados]');
  await p.click('[data-resultados]');
  await p.waitForSelector('dialog .nota, dialog .resultado');
  log('resultados:', (await p.textContent('dialog .mosaico-mini')).replace(/\s+/g, ' ').trim(), '| anonimato:', !!(await p.$('dialog .nota')));
  await p.keyboard.press('Escape');
  await p.goto(`${BASE}/admin/#/configuracion?ver=sistema`);
  await p.waitForSelector('.salud__item');
  log('salud:', await p.$$eval('.salud__item strong', (x) => x.map((s) => s.textContent)));
  await p.screenshot({ path: path.join(OUT, 'v16-hub-salud.png'), fullPage: false });

  // Deja la sede como estaba
  await llamar('admin/sedes.php?id=1', admin, 'PUT', { ...sede, pedir_foto: false });
  console.log('\nErrores en página:', errores.length ? errores : 'ninguno');
  await b.close();
})().catch(async (e) => {
  console.error(e);
  if (ultima) await ultima.screenshot({ path: `${OUT}/falla.png`, fullPage: true }).catch(() => {});
  process.exit(1);
});
