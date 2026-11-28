// Prueba de punta a punta: gafete virtual (Hub: foto, tipo de sangre, emergencia, vista e impresión;
// app: gafete con reloj, reverso y sin internet; verificación del QR).
// node pruebas/gafete.e2e.cjs ./capturas foto.jpg   (con scripts/servir-local.sh corriendo y la base recién cargada)
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const OUT = process.argv[2] || '.';
const FOTO = process.argv[3];
fs.mkdirSync(OUT, { recursive: true });
const BASE = process.env.CELIOH_APP || 'http://localhost:8080';
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log('•', ...a);
let ultima = null;

(async () => {
  const b = await chromium.launch({ args: JSON.parse(process.env.CELIOH_CHROME_ARGS || '[]') });
  const errores = [];

  // ------------------------------------------------------------ Hub: ficha de Ana
  const ctxH = await b.newContext({ viewport: { width: 1440, height: 960 }, locale: 'es-MX', timezoneId: 'America/Monterrey' });
  const p = await ctxH.newPage();
  ultima = p;
  p.on('pageerror', (e) => errores.push('hub: ' + e.message));
  await p.goto(`${BASE}/admin/`);
  await p.fill('input[name=correo]', 'admin@celioh.demo');
  await p.fill('input[name=password]', 'Celioh2026!');
  await p.click('button[type=submit]');
  await p.waitForSelector('.kpi');
  await p.click('.lateral__item[data-ruta=colaboradores]');
  await p.waitForSelector('[data-editar]');
  await p.click('tr:has-text("Ana López") [data-editar]');
  await p.waitForSelector('dialog [data-subir-foto]', { state: 'attached' });
  await p.setInputFiles('dialog [data-subir-foto]', FOTO);
  await p.waitForSelector('dialog img.gafete-ficha__img', { timeout: 20000 });
  await p.selectOption('dialog [name=tipo_sangre]', 'O+');
  await p.fill('dialog [name=emergencia_nombre]', 'Rosa López (mamá)');
  await p.fill('dialog [name=emergencia_telefono]', '8112345678');
  await p.$eval('dialog .gafete-ficha', (x) => x.scrollIntoView());
  await esperar(300);
  await p.screenshot({ path: path.join(OUT, 'g1-hub-ficha.png') });
  await p.click('dialog button[type=submit]');
  await p.waitForSelector('dialog', { state: 'detached' });
  await p.click('tr:has-text("Ana López") [data-gafete]');
  await p.waitForSelector('dialog .gafete--impresion .gafete__foto');
  await esperar(600);
  await p.screenshot({ path: path.join(OUT, 'g2-hub-gafete.png') });
  const [ventana] = await Promise.all([p.waitForEvent('popup'), p.click('dialog [data-imprimir]')]);
  await ventana.waitForSelector('.gafete__qr svg');
  await ventana.evaluate(() => { window.print = () => {}; });
  await esperar(500);
  await ventana.screenshot({ path: path.join(OUT, 'g3-impresion.png') });
  log('impresión: medidas de la cara:', await ventana.$eval('.gafete__cara', (c) => { const r = c.getBoundingClientRect(); return `${Math.round(r.width)}×${Math.round(r.height)} px a escala`; }));
  await ventana.close();
  const qr = await p.getAttribute('dialog a[href*="gafete.php"]', 'href');
  log('QR del Hub:', qr.replace(/g=.*/, 'g=…'));

  // ------------------------------------------------------------ App de Ana
  const ctxA = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'es-MX', timezoneId: 'America/Monterrey' });
  const m = await ctxA.newPage();
  ultima = m;
  m.on('pageerror', (e) => errores.push('app: ' + e.message));
  await m.goto(`${BASE}/?empresa=demo`);
  await m.waitForSelector('.login__form');
  await m.fill('input[name=numero]', '1001');
  await m.fill('input[name=pin]', '1234');
  await m.click('.login__form .cta');
  await m.waitForSelector('.saludo__gafete');
  await esperar(1500);
  await m.screenshot({ path: path.join(OUT, 'g4-app-inicio.png') });
  await m.click('.saludo__gafete');
  await m.waitForSelector('.gafete--vivo .gafete__foto[src^="data:"]', { timeout: 15000 });
  await esperar(1300);
  const reloj1 = await m.textContent('[data-gafete-reloj]');
  await m.screenshot({ path: path.join(OUT, 'g5-app-gafete.png') });
  await esperar(1100);
  log('reloj en vivo:', reloj1, '→', await m.textContent('[data-gafete-reloj]'));
  log('gafete:', (await m.textContent('.gafete__quien')).replace(/\s+/g, ' ').trim(), '|', (await m.textContent('.gafete__chips')).replace(/\s+/g, ' ').trim());
  await m.click('[data-voltear-gafete]');
  await esperar(900);
  await m.screenshot({ path: path.join(OUT, 'g6-app-reverso.png') });
  log('reverso:', (await m.textContent('.gafete__contacto')).replace(/\s+/g, ' ').trim());
  await m.click('[data-voltear]');
  await esperar(800);
  // QR en grande para escanear
  await m.click('.gafete-acciones [data-qr-grande]');
  await m.waitForSelector('.qr-grande svg');
  await esperar(1200);
  await m.screenshot({ path: path.join(OUT, 'g6b-app-qr-grande.png') });
  log('QR en grande:', (await m.textContent('.qr-grande__reloj')).trim(), '| tamaño:', await m.$eval('.qr-grande__qr', (x) => `${Math.round(x.getBoundingClientRect().width)} px`));
  await m.click('.qr-grande');
  await m.waitForSelector('.qr-grande', { state: 'detached' });
  // Tocar el QR de la tarjeta también lo abre en grande
  await m.click('.gafete__frente .gafete__qr');
  await m.waitForSelector('.qr-grande');
  await m.keyboard.press('Escape');
  await m.waitForSelector('.qr-grande', { state: 'detached' });
  const url = await m.evaluate(async () => (await (await import('./js/db.js')).kvGet('gafete')).verificar_url);

  // Sin internet: el gafete sigue ahí
  await ctxA.setOffline(true);
  await m.reload();
  await m.waitForSelector('.saludo__gafete', { timeout: 15000 });
  await m.click('.saludo__gafete');
  await m.waitForSelector('.gafete--vivo');
  log('sin internet se ve el gafete:', !!(await m.$('.gafete__foto[src^="data:"]')), '| nota:', (await m.textContent('.vista--gafete .nota')).trim().slice(0, 40));
  await ctxA.setOffline(false);

  // ------------------------------------------------------------ Verificación del QR (otro teléfono)
  const v = await (await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true })).newPage();
  await v.goto(url);
  await v.waitForSelector('h1');
  log('verificación:', (await v.textContent('h1')).trim(), '|', (await v.textContent('.nombre')).trim());
  await v.screenshot({ path: path.join(OUT, 'g7-verificacion.png') });

  console.log('\nErrores en página:', errores.length ? errores : 'ninguno');
  await b.close();
})().catch(async (e) => {
  console.error(e);
  if (ultima) await ultima.screenshot({ path: `${OUT}/falla.png`, fullPage: true }).catch(() => {});
  process.exit(1);
});
