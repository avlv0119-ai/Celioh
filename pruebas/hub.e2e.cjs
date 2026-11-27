// Prueba de punta a punta del Hub con Playwright (Chromium).
// Requisitos: bash scripts/servir-local.sh corriendo, base cargada y, de preferencia,
// datos demo (node pruebas/generar-datos-demo.mjs).
//   node pruebas/hub.e2e.cjs ./capturas
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const OUT = process.argv[2] || '.';
fs.mkdirSync(OUT, { recursive: true });
const BASE = process.env.CELIOH_APP || 'http://localhost:8080';
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log('•', ...a);

(async () => {
  const b = await chromium.launch({ args: JSON.parse(process.env.CELIOH_CHROME_ARGS || '[]') });
  const ctx = await b.newContext({ viewport: { width: 1440, height: 960 }, deviceScaleFactor: 1, locale: 'es-MX', timezoneId: 'America/Monterrey', acceptDownloads: true });
  const p = await ctx.newPage();
  const errores = [];
  p.on('pageerror', (e) => errores.push(e.message));

  await p.goto(`${BASE}/admin/`);
  await p.waitForSelector('.login__form');
  await p.fill('input[name=correo]', 'admin@celioh.demo');
  await p.fill('input[name=password]', 'mala');
  await p.click('button[type=submit]');
  await p.waitForFunction(() => document.querySelector('.form__error').textContent.length > 0);
  log('login incorrecto:', await p.textContent('.form__error'));
  await p.fill('input[name=password]', 'Celioh2026!');
  await p.click('button[type=submit]');
  await p.waitForSelector('.kpi');
  await esperar(800);
  await p.screenshot({ path: path.join(OUT, 'hub-01-inicio.png'), fullPage: true });
  log('KPIs:', (await p.$$eval('.kpi', (els) => els.map((e) => e.querySelector('h2').textContent + ' = ' + e.querySelector('.kpi__valor').textContent.trim()))).join(' | '));

  // Tooltip en la gráfica
  const barras = await p.$$('.g-punto');
  if (barras.length) { await barras[0].hover(); await esperar(200); log('tooltip:', (await p.textContent('.g-tooltip')).trim()); }

  // Asistencia
  await p.click('.lateral__item[data-ruta=asistencia]');
  await p.waitForSelector('.tabla tbody tr');
  await esperar(500);
  await p.screenshot({ path: path.join(OUT, 'hub-02-asistencia.png'), fullPage: false });
  log('filas en asistencia:', await p.$$eval('.tabla tbody tr', (r) => r.length), '| chips:', (await p.$$eval('.chip', (c) => c.map((x) => x.textContent.replace(/\s+/g, ' ').trim()))).join(', '));
  await p.click('.chip[data-estado=fuera_de_corte]');
  await esperar(700);
  log('filtro fuera de corte →', await p.$$eval('.tabla tbody tr', (r) => r.length), 'filas');
  await p.click('.chip[data-estado=""]');
  await esperar(700);

  // Detalle + ajuste
  const idAjustada = await p.getAttribute('.tabla tbody tr', 'data-id');
  await p.click('.tabla tbody tr');
  await p.waitForSelector('.detalle-grid');
  await esperar(1500);
  await p.screenshot({ path: path.join(OUT, 'hub-03-detalle.png') });
  await p.click('[data-ajustar]');
  await p.waitForSelector('dialog textarea[name=motivo]');
  await p.fill('dialog textarea[name=motivo]', 'Ajuste de prueba confirmado con el supervisor');
  await p.click('dialog button[type=submit]');
  await esperar(900);
  log('badge tras ajuste:', await p.$$eval(`.tabla tbody tr[data-id="${idAjustada}"] .badge`, (b) => b.map((x) => x.textContent.trim()).join(', ')));

  // Excel
  const [descarga] = await Promise.all([p.waitForEvent('download', { timeout: 30000 }), p.click('[data-exportar]')]);
  const destino = path.join(OUT, descarga.suggestedFilename());
  await descarga.saveAs(destino);
  log('Excel descargado:', descarga.suggestedFilename(), fs.statSync(destino).size, 'bytes');

  // Colaboradores
  await p.click('.lateral__item[data-ruta=colaboradores]');
  await p.waitForSelector('.persona');
  await p.click('[data-nuevo]');
  await p.waitForSelector('dialog form');
  await p.fill('dialog [name=numero]', `9${String(Date.now()).slice(-5)}`);
  await p.fill('dialog [name=nombre]', 'Elena Prueba (DEMO)');
  await p.click('dialog button[type=submit]');
  await esperar(500);
  log('validación sin sede/PIN:', await p.textContent('dialog .form__error'));
  await p.selectOption('dialog [name=sede_id]', { index: 1 });
  await p.fill('dialog [name=pin]', '5678');
  await p.screenshot({ path: path.join(OUT, 'hub-04-colaborador.png') });
  await p.click('dialog button[type=submit]');
  await esperar(900);
  if (await p.$('dialog[open]')) throw new Error('El diálogo siguió abierto: ' + (await p.textContent('dialog .form__error')));
  log('colaboradores en tabla:', await p.$$eval('.persona', (r) => r.length));

  // Sedes con mapa
  await p.click('.lateral__item[data-ruta=sedes]');
  await p.waitForSelector('.sede');
  await p.click('[data-editar]');
  await p.waitForSelector('.leaflet-container');
  await esperar(2500);
  await p.screenshot({ path: path.join(OUT, 'hub-05-sede-mapa.png') });
  const mapa = await p.$('.form__mapa .mapa');
  const caja = await mapa.boundingBox();
  await p.mouse.click(caja.x + caja.width * 0.6, caja.y + caja.height * 0.4);
  log('coordenadas tras tocar el mapa:', await p.textContent('[data-coords]'));
  await p.keyboard.press('Escape');

  // Avisos
  await p.click('.lateral__item[data-ruta=avisos]');
  await p.waitForSelector('.aviso-card');
  await p.click('[data-nuevo]');
  await p.waitForSelector('dialog .avisos-form');
  await p.fill('dialog [name=titulo]', 'Simulacro de evacuación');
  await p.fill('dialog [name=mensaje]', 'El viernes a las 10:00 haremos un simulacro. Sigue las indicaciones de tu brigadista.');
  await p.check('dialog [name=audiencia][value=sede]');
  await p.check('dialog [name=importancia][value=importante]');
  await p.check('dialog [name=requiere_confirmacion]');
  await esperar(300);
  log('conteo de destinatarios:', (await p.textContent('dialog [data-conteo]')).trim());
  await p.screenshot({ path: path.join(OUT, 'hub-09-nuevo-aviso.png') });
  await p.click('dialog button[type=submit]');
  await esperar(1200);
  if (await p.$('dialog[open]')) throw new Error('El aviso no se envió: ' + (await p.textContent('dialog .form__error')));
  log('avisos en la lista:', await p.$$eval('.aviso-card', (r) => r.length));
  await p.screenshot({ path: path.join(OUT, 'hub-10-avisos.png') });
  await p.click('.aviso-card [data-detalle]');
  await p.waitForSelector('.aviso-detalle .tabla');
  log('destinatarios en el detalle:', await p.$$eval('.aviso-detalle tbody tr', (r) => r.length));
  await p.keyboard.press('Escape');

  // Configuración y auditoría
  await p.click('.lateral__item[data-ruta=configuracion]');
  await p.waitForSelector('.rejilla-config');
  await esperar(300);
  await p.screenshot({ path: path.join(OUT, 'hub-06-configuracion.png'), fullPage: true });
  await p.click('.lateral__item[data-ruta=auditoria]');
  await p.waitForSelector('.tabla');
  await esperar(300);
  await p.screenshot({ path: path.join(OUT, 'hub-07-auditoria.png') });
  log('eventos de auditoría:', await p.$$eval('.tabla tbody tr', (r) => r.length));

  // Móvil
  const m = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  await m.goto(`${BASE}/admin/`);
  await m.evaluate((s) => sessionStorage.setItem('celioh_hub_sesion', s), await p.evaluate(() => sessionStorage.getItem('celioh_hub_sesion')));
  await m.reload();
  await m.waitForSelector('.kpi');
  await esperar(800);
  await m.screenshot({ path: path.join(OUT, 'hub-08-movil.png'), fullPage: true });

  console.log('\nErrores de página:', errores.length ? errores : 'ninguno');
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
