// Prueba de punta a punta: incapacidad con la cámara de la app (cámara simulada) y con «Elegir archivo».
// node pruebas/incapacidad.e2e.cjs foto.jpg   (con scripts/servir-local.sh corriendo y la base recién cargada)
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'es-MX', timezoneId: 'America/Monterrey', permissions: ['camera'] });
  const m = await ctx.newPage();
  const err = []; m.on('pageerror', (e) => err.push(e.message));
  await m.goto((process.env.CELIOH_APP || 'http://localhost:8080') + '/?empresa=demo'); await m.waitForSelector('.login__form');
  await m.fill('input[name=numero]', '1001'); await m.fill('input[name=pin]', '1234'); await m.click('.login__form .cta');
  await m.waitForSelector('.cta[data-checar]'); await m.waitForTimeout(1500);
  const ayer = new Intl.DateTimeFormat('sv-SE').format(new Date(Date.now() - 86400000));
  const abrir = async () => {
    await m.click('.nav__item[data-ir=inicio]').catch(() => {});
    await m.click('.fila-enlace[data-ir=solicitudes]'); await m.waitForSelector('[data-nueva-solicitud]');
    await m.click('[data-nueva-solicitud]'); await m.waitForSelector('[data-tipo-sol=incapacidad]'); await m.waitForTimeout(400);
    await m.click('[data-tipo-sol=incapacidad]'); await m.waitForSelector('[data-doc-camara]');
    await m.fill('.form-sol [name=fecha_inicio]', ayer); await m.fill('.form-sol [name=fecha_fin]', ayer);
  };
  // 1) Sin documento: avisa
  await abrir();
  await m.click('.form-sol [type=submit]'); await m.waitForTimeout(300);
  console.log('sin foto:', await m.textContent('.form-sol .campo__error'));
  await m.screenshot({ path: 'i1-form.png' });
  // 2) Con la cámara de la app
  await m.click('[data-doc-camara]');
  await m.waitForSelector('.selfie--doc [data-s=foto]:not([disabled])', { timeout: 20000 });
  await m.waitForTimeout(500);
  await m.screenshot({ path: 'i2-camara.png' });
  await m.click('.selfie--doc [data-s=foto]');
  await m.waitForSelector('[data-doc-vista] img');
  await m.waitForTimeout(300);
  await m.screenshot({ path: 'i3-vista.png' });
  await m.click('.form-sol [type=submit]');
  await m.waitForSelector('.solicitud-item', { timeout: 20000 }); await m.waitForTimeout(800);
  console.log('enviada con cámara:', await m.$$eval('.solicitud-item', (x) => x.map((i) => i.textContent.replace(/\s+/g, ' ').trim())));
  // 3) Elegir archivo (galería)
  await m.click('.cabecera .volver').catch(() => {});
  await m.click('.nav__item[data-ir=inicio]'); await m.waitForTimeout(500);
  const otro = new Intl.DateTimeFormat('sv-SE').format(new Date(Date.now() - 5 * 86400000));
  await m.click('.fila-enlace[data-ir=solicitudes]'); await m.waitForSelector('[data-nueva-solicitud]');
  await m.click('[data-nueva-solicitud]'); await m.waitForSelector('[data-tipo-sol=incapacidad]'); await m.waitForTimeout(400);
  await m.click('[data-tipo-sol=incapacidad]'); await m.waitForSelector('[data-doc-camara]');
  await m.fill('.form-sol [name=fecha_inicio]', otro); await m.fill('.form-sol [name=fecha_fin]', otro);
  await m.setInputFiles('.form-sol [name=archivo]', process.argv[2]);
  await m.waitForSelector('[data-doc-vista] img');
  await m.click('.form-sol [type=submit]');
  await m.waitForFunction(() => document.querySelectorAll('.solicitud-item').length === 2, null, { timeout: 20000 });
  console.log('enviada con archivo: 2 solicitudes');
  console.log('errores:', err);
  await b.close();
})();
