// Prueba de punta a punta: avisos con imagen y por unidad, y recibos de nómina (Hub → app).
// node pruebas/recibos.e2e.cjs ./capturas   (con scripts/servir-local.sh corriendo y la base recién cargada)
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const OUT = process.argv[2] || '.';
fs.mkdirSync(OUT, { recursive: true });
const BASE = process.env.CELIOH_APP || 'http://localhost:8080';
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log('•', ...a);
let ultima = null;

(async () => {
  const { cfdiNomina, pdfEjemplo } = await import('./cfdi-ejemplo.mjs');
  const dir = path.join(OUT, 'archivos');
  fs.mkdirSync(dir, { recursive: true });
  // Recibos: Ana (por N° 1001) con PDF, Carla (por N° 2001) sin PDF, uno sin colaborador y un PDF sobrante
  fs.writeFileSync(path.join(dir, 'NOM-1001-quincena21.xml'), cfdiNomina({ numero: '1001', rfc: 'LOPA900101AAA', nombre: 'ANA LÓPEZ (PRUEBA)',
    percepciones: [['001', 'Sueldo', 9800], ['019', 'Horas extra', 650]], deducciones: [['002', 'ISR', 1120.5], ['001', 'IMSS', 260.1]] }));
  fs.writeFileSync(path.join(dir, 'NOM-1001-quincena21.pdf'), pdfEjemplo('Recibo de Ana (PRUEBA)'));
  fs.writeFileSync(path.join(dir, 'NOM-2001-quincena21.xml'), cfdiNomina({ numero: '2001', rfc: 'TELC900101AB1' }));
  fs.writeFileSync(path.join(dir, 'NOM-9999-quincena21.xml'), cfdiNomina({ numero: '9999', rfc: 'NADI800101AAA', curp: 'XXXX000000XXXXXX00', nombre: 'NADIE (PRUEBA)' }));
  fs.writeFileSync(path.join(dir, 'suelto.pdf'), pdfEjemplo('Sin XML'));

  const b = await chromium.launch({ args: JSON.parse(process.env.CELIOH_CHROME_ARGS || '[]') });
  const errores = [];
  const ctx = await b.newContext({ viewport: { width: 1440, height: 960 }, locale: 'es-MX', timezoneId: 'America/Monterrey' });
  const p = await ctx.newPage();
  ultima = p;
  p.on('pageerror', (e) => errores.push('hub: ' + e.message));
  await p.goto(`${BASE}/admin/`);
  await p.fill('input[name=correo]', 'admin@celioh.demo');
  await p.fill('input[name=password]', 'Celioh2026!');
  await p.click('button[type=submit]');
  await p.waitForSelector('.kpi');

  // Imagen para el aviso: una captura del propio Hub (PNG grande, el Hub la achica)
  const cartel = path.join(dir, 'cartel.png');
  await p.screenshot({ path: cartel });

  // 1) Aviso con imagen para una unidad
  await p.click('.lateral__item[data-ruta=avisos]');
  await p.waitForSelector('[data-nuevo]');
  await p.click('[data-nuevo]');
  await p.waitForSelector('dialog [name=titulo]');
  await p.fill('dialog [name=titulo]', 'Posada de fin de año (PRUEBA)');
  await p.fill('dialog [name=mensaje]', 'Viernes 19 de diciembre a las 7 p. m. Te esperamos con tu familia.');
  await p.setInputFiles('dialog [data-subir-imagen]', cartel);
  await p.waitForSelector('dialog .imagen-aviso img', { timeout: 20000 });
  await p.check('dialog [name=audiencia][value=unidad]');
  await p.selectOption('dialog [name=unidad]', 'Corporativo');
  await esperar(300);
  log('destinatarios:', (await p.textContent('dialog [data-conteo]')).trim(), '| vista previa con imagen:', !(await p.$eval('dialog [data-vista=imagen]', (x) => x.hidden)));
  await p.screenshot({ path: path.join(OUT, 'r1-aviso-imagen.png') });
  await p.click('dialog button[type=submit]');
  await p.waitForSelector('.aviso-card__imgs img');
  log('tarjeta con imagen; para:', (await p.textContent('.aviso-card .texto-sec')).trim().split('·')[0]);

  // 2) Subir recibos
  await p.click('.lateral__item[data-ruta=nomina]');
  await p.waitForSelector('.pagina-cab h1:has-text("Recibos de nómina")');
  await p.waitForSelector('[data-tabla] .estado-vacio');
  await p.click('.pagina-cab [data-subir]');
  await p.waitForSelector('dialog [name=archivos]');
  await p.setInputFiles('dialog [name=archivos]', fs.readdirSync(dir).filter((f) => /\.(xml|pdf)$/.test(f)).map((f) => path.join(dir, f)));
  log('elegidos:', (await p.textContent('dialog [data-elegidos]')).trim());
  await p.click('dialog [data-revisar]');
  await p.waitForSelector('dialog [data-p="2"]:not([hidden]) .mosaico-mini', { timeout: 30000 });
  log('revisión:', (await p.textContent('dialog [data-p="2"] .mosaico-mini')).replace(/\s+/g, ' ').trim());
  log('errores:', (await p.$$eval('dialog .errores li', (x) => x.map((l) => l.textContent))).join(' / '));
  log('PDF sobrante avisado:', (await p.textContent('dialog [data-p="2"]')).includes('suelto.pdf'));
  await p.screenshot({ path: path.join(OUT, 'r2-revision.png') });
  await p.click('dialog [data-confirmar]');
  await p.waitForSelector('dialog [data-p="3"] h3:has-text("subido")', { timeout: 30000 });
  log('resultado:', (await p.textContent('dialog [data-p="3"] .resultado-import')).replace(/\s+/g, ' ').trim());
  await p.click('dialog [data-p="3"] [data-cerrar]');
  await p.waitForSelector('[data-tabla] tbody tr');
  log('tabla:', await p.$$eval('[data-tabla] tbody tr', (x) => x.map((r) => r.querySelector('strong').textContent + ' ' + r.querySelector('td.num').textContent.trim())));
  await p.screenshot({ path: path.join(OUT, 'r3-recibos-hub.png') });

  // 3) App de Ana (unidad Corporativo)
  const ctxM = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'es-MX', timezoneId: 'America/Monterrey' });
  const m = await ctxM.newPage();
  ultima = m;
  m.on('pageerror', (e) => errores.push('app: ' + e.message));
  await m.goto(`${BASE}/?empresa=demo`);
  await m.waitForSelector('.login__form');
  await m.fill('input[name=numero]', '1001');
  await m.fill('input[name=pin]', '1234');
  await m.click('.login__form .cta');
  await m.waitForSelector('.cta[data-checar]');
  await esperar(1500);
  await m.click('.campana');
  await m.waitForSelector('.aviso-item');
  await esperar(500);
  log('avisos de Ana:', await m.$$eval('.aviso-item strong', (x) => x.map((s) => s.textContent)));
  await m.screenshot({ path: path.join(OUT, 'r4-app-avisos.png') });
  await m.click('.aviso-item:has-text("Posada")');
  await m.waitForSelector('.aviso-hoja__imgs img');
  await m.waitForFunction(() => document.querySelector('.aviso-hoja__imgs img').complete && document.querySelector('.aviso-hoja__imgs img').naturalWidth > 0);
  log('imagen en el aviso:', await m.$eval('.aviso-hoja__imgs img', (i) => `${i.naturalWidth}×${i.naturalHeight}`));
  await m.screenshot({ path: path.join(OUT, 'r5-app-aviso-imagen.png') });
  await m.click('[data-accion="cerrar-hoja"]');
  await esperar(400);

  await m.click('.nav__item[data-ir=perfil]');
  await m.waitForSelector('[data-ir=recibos]');
  log('perfil:', (await m.textContent('[data-ir=recibos]')).replace(/\s+/g, ' ').trim());
  await m.click('[data-ir=recibos]');
  await m.waitForSelector('.recibo-item');
  log('recibos de Ana:', await m.$$eval('.recibo-item', (x) => x.map((r) => r.textContent.replace(/\s+/g, ' ').trim())));
  await m.screenshot({ path: path.join(OUT, 'r6-app-recibos.png') });
  await m.click('.recibo-item');
  await m.waitForSelector('.recibo-hoja');
  await m.waitForFunction(() => !document.querySelector('[data-archivo="pdf"]').hasAttribute('aria-disabled'));
  const url = await m.getAttribute('[data-archivo="pdf"]', 'href');
  const r = await m.evaluate(async (u) => { const x = await fetch(u); return `${x.status} ${x.headers.get('content-type')}`; }, url);
  log('Ver PDF →', r);
  log('detalle:', (await m.textContent('.recibo-hoja__neto')).replace(/\s+/g, ' ').trim(), '|', await m.$$eval('.recibo-hoja__seccion h3', (x) => x.map((h) => h.textContent).join(', ')));
  await m.screenshot({ path: path.join(OUT, 'r7-app-recibo.png'), fullPage: true });
  await m.click('[data-acuse]');
  await m.waitForSelector('.aviso:has-text("RH verá")', { timeout: 10000 }).catch(() => {});
  await esperar(500);

  // Sin internet: la lista se sigue viendo
  await ctxM.setOffline(true);
  await m.reload();
  await m.waitForSelector('.cta[data-checar]', { timeout: 15000 });
  await m.click('.nav__item[data-ir=perfil]');
  await m.click('[data-ir=recibos]');
  await m.waitForSelector('.recibo-item');
  log('sin internet ve sus recibos:', await m.$$eval('.recibo-item', (x) => x.length), '| nota:', (await m.textContent('.nota')).trim().slice(0, 40));
  await ctxM.setOffline(false);

  // 4) Carla no ve el aviso de la unidad Corporativo
  const ctxC = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'es-MX', timezoneId: 'America/Monterrey' });
  const c = await ctxC.newPage();
  await c.goto(`${BASE}/?empresa=demo`);
  await c.waitForSelector('.login__form');
  await c.fill('input[name=numero]', '2001');
  await c.fill('input[name=pin]', '3456');
  await c.click('.login__form .cta');
  await c.waitForSelector('.cta[data-checar]');
  await esperar(1500);
  await c.click('.campana');
  await c.waitForSelector('.aviso-item');
  log('avisos de Carla:', await c.$$eval('.aviso-item strong', (x) => x.map((s) => s.textContent)));

  // 5) El Hub ve el acuse de Ana
  ultima = p;
  await p.reload();
  await p.waitForSelector('[data-tabla] tbody tr');
  log('en el Hub:', await p.$$eval('[data-tabla] tbody tr', (x) => x.map((r) => `${r.querySelector('strong').textContent}: ${r.querySelectorAll('td')[3].textContent.replace(/\s+/g, ' ').trim()}`)));
  log('resumen:', (await p.textContent('[data-resumen]')).replace(/\s+/g, ' ').trim());
  await p.screenshot({ path: path.join(OUT, 'r8-hub-acuse.png') });

  console.log('\nErrores en página:', errores.length ? errores : 'ninguno');
  await b.close();
})().catch(async (e) => {
  console.error(e);
  if (ultima) await ultima.screenshot({ path: `${OUT}/falla.png`, fullPage: true }).catch(() => {});
  process.exit(1);
});
