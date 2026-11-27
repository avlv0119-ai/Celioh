// Prueba de punta a punta de la PWA con Playwright (Chromium).
// Requisitos: bash scripts/servir-local.sh corriendo y la base recién cargada.
//   npm i -D playwright && npx playwright install chromium   (si no lo tienes)
//   node pruebas/app.e2e.cjs ./capturas
const { chromium, devices } = require('playwright');
const OUT = process.argv[2] || '.';
require('fs').mkdirSync(OUT, { recursive: true });
const BASE = process.env.CELIOH_APP || 'http://localhost:8080';
const OFICINA = { latitude: 25.6694, longitude: -100.3097, accuracy: 15 };
const LEJOS = { latitude: 25.6866, longitude: -100.3161, accuracy: 15 };

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log('•', ...a);
let ultimaPagina = null;

(async () => {
  const b = await chromium.launch({ args: JSON.parse(process.env.CELIOH_CHROME_ARGS || '[]') });
  const ctx = await b.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    geolocation: OFICINA, permissions: ['geolocation'], locale: 'es-MX', timezoneId: 'America/Monterrey',
  });
  const p = await ctx.newPage();
  ultimaPagina = p;
  const errores = [];
  p.on('pageerror', (e) => errores.push('pageerror: ' + e.message));
  p.on('console', (m) => { if (m.type() === 'error') errores.push('console: ' + m.text()); });

  await p.goto(`${BASE}/?empresa=demo`);
  await p.waitForSelector('.login__form');
  await p.screenshot({ path: `${OUT}/01-login.png` });
  log('login visible; empresa prellenada =', await p.inputValue('input[name=empresa]'));

  await p.fill('input[name=numero]', '2001');
  await p.fill('input[name=pin]', '3456');
  await p.click('.login__form .cta');
  await p.waitForSelector('.cta[data-checar]');
  await esperar(1200);
  await p.screenshot({ path: `${OUT}/02-inicio.png`, fullPage: true });
  log('CTA:', (await p.textContent('.cta[data-checar]')).trim());

  // Esperar a que el SW controle la página (para la prueba sin red)
  await p.evaluate(() => navigator.serviceWorker.ready);
  await p.reload();
  await p.waitForSelector('.cta[data-checar]');
  log('SW controla la página:', await p.evaluate(() => !!navigator.serviceWorker.controller));

  // 1) Checar en línea
  await p.click('.cta[data-checar]');
  await p.waitForSelector('.resultado', { timeout: 40000 });
  await esperar(300);
  await p.screenshot({ path: `${OUT}/03-resultado-online.png` });
  log('resultado en línea:', (await p.textContent('.resultado .badge')).trim());
  await p.click('.resultado [data-accion="cerrar-hoja"]');
  await esperar(400);

  // 2) Sin internet: salir a comer
  await ctx.setOffline(true);
  await esperar(300);
  await p.click('.cta[data-checar]');
  await p.waitForSelector('.resultado', { timeout: 40000 });
  await esperar(300);
  await p.screenshot({ path: `${OUT}/04-resultado-offline.png` });
  log('resultado sin red:', (await p.textContent('.resultado .badge')).trim());
  await p.click('.resultado [data-accion="cerrar-hoja"]');
  await esperar(500);
  log('banner rojo:', (await p.textContent('.banner--rojo p').catch(() => 'NO HAY BANNER')).trim());
  await p.screenshot({ path: `${OUT}/05-inicio-offline.png`, fullPage: true });

  // 3) Recargar sin internet: la app abre desde la caché
  await p.reload();
  await p.waitForSelector('.cta[data-checar]', { timeout: 10000 });
  log('abre sin red tras recargar: sí; pendientes en banner:', (await p.textContent('.banner--rojo p')).trim());

  // 4) Volver a tener señal → se envía sola
  await ctx.setOffline(false);
  await p.waitForSelector('.banner--rojo', { state: 'detached', timeout: 20000 });
  log('al volver la señal el banner desaparece');
  await esperar(800);
  await p.screenshot({ path: `${OUT}/06-inicio-sincronizado.png`, fullPage: true });

  // 5) Fuera del radio
  await ctx.setGeolocation(LEJOS);
  await p.click('.cta[data-checar]');
  // Cerca del fin del turno la app sugiere «Registrar salida»; con la jornada ya cerrada
  // vuelve a ofrecer la entrada y pide confirmar. Se confirma para llegar al GPS.
  await p.waitForSelector('.resultado--error, [data-confirmar="1"]', { timeout: 40000 });
  if (await p.$('[data-confirmar="1"]')) await p.click('[data-confirmar="1"]');
  await p.waitForSelector('.resultado--error', { timeout: 40000 });
  await p.screenshot({ path: `${OUT}/07-fuera-de-radio.png` });
  log('fuera de radio:', (await p.textContent('.resultado--error h2')).trim(), '|', (await p.textContent('.resultado--error p')).trim());
  await p.click('.resultado [data-accion="cerrar-hoja"]');
  await ctx.setGeolocation(OFICINA);

  // 6) Otras vistas
  for (const v of ['jornada', 'historial', 'perfil']) {
    await p.click(`.nav__item[data-ir="${v}"]`);
    await esperar(900);
    await p.screenshot({ path: `${OUT}/08-${v}.png`, fullPage: true });
  }

  // 7) Avisos: el de bienvenida (DEMO) es importante y pide confirmación
  await p.click('.nav__item[data-ir="inicio"]');
  await p.waitForSelector('.campana');
  log('campana:', await p.getAttribute('.campana', 'aria-label'), '| aviso destacado:', !!(await p.$('.aviso-destacado')));
  await p.screenshot({ path: `${OUT}/10-inicio-aviso.png` });
  await p.click('.aviso-destacado');
  await p.waitForSelector('.aviso-hoja [data-enterado]');
  await p.screenshot({ path: `${OUT}/11-aviso-detalle.png` });
  await p.click('.aviso-hoja [data-enterado]');
  await esperar(1500);
  log('tras «Enterado» ¿sigue destacado?', !!(await p.$('.aviso-destacado')));
  // RH manda un aviso nuevo mientras la app está abierta y sin señal
  await ctx.setOffline(true);
  const API = process.env.CELIOH_API || 'http://127.0.0.1:8090/api';
  const adm = await (await fetch(`${API}/admin/sesion.php`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ correo: 'admin@celioh.demo', password: 'Celioh2026!' }) })).json();
  await fetch(`${API}/admin/avisos.php`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adm.token}` },
    body: JSON.stringify({ titulo: 'Cambio de horario el lunes', mensaje: 'El lunes entramos a las 10:00 por mantenimiento.', audiencia: 'todos' }) });
  await ctx.setOffline(false);
  await p.waitForFunction(() => /1 sin leer/.test(document.querySelector('.campana')?.getAttribute('aria-label') || ''), null, { timeout: 20000 });
  log('aviso nuevo llegó al volver la señal:', await p.getAttribute('.campana', 'aria-label'));
  await p.click('.campana');
  await p.waitForSelector('.avisos .aviso-item');
  await esperar(300);
  await p.screenshot({ path: `${OUT}/12-avisos.png`, fullPage: true });
  log('avisos en la bandeja:', await p.$$eval('.aviso-item', (x) => x.length));
  // Leer sin señal y que se registre al volver
  await ctx.setOffline(true);
  await p.click('.aviso-item--nuevo');
  await p.waitForSelector('.aviso-hoja');
  await p.click('.aviso-hoja [data-accion="cerrar-hoja"]');
  await esperar(400);
  await ctx.setOffline(false);
  await esperar(4000);
  const lista = await (await fetch(`${API}/admin/avisos.php`, { headers: { Authorization: `Bearer ${adm.token}` } })).json();
  const nuevo = lista.avisos.find((x) => x.titulo === 'Cambio de horario el lunes');
  log('lectura hecha sin señal registrada en el servidor:', nuevo && nuevo.leidos >= 1);

  // 8) Login con PIN incorrecto (nuevo contexto)
  const ctx2 = await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'es-MX' });
  const p2 = await ctx2.newPage();
  await p2.goto(`${BASE}/?empresa=demo`);
  await p2.fill('input[name=numero]', '1001');
  await p2.fill('input[name=pin]', '0000');
  await p2.click('.login__form .cta');
  await p2.waitForFunction(() => document.querySelector('.campo__error')?.textContent.length > 0);
  log('PIN incorrecto:', await p2.textContent('.campo__error'));

  // 9) iPhone en Safari sin instalar
  const ctx3 = await b.newContext({ ...devices['iPhone 13'], locale: 'es-MX' });
  const p3 = await ctx3.newPage();
  await p3.goto(`${BASE}/`);
  await p3.waitForSelector('.instalar');
  await esperar(400);
  await p3.screenshot({ path: `${OUT}/09-instalar-iphone.png`, fullPage: true });
  log('iPhone sin instalar → pantalla de instalación; ¿hay formulario de login?', !!(await p3.$('.login__form')));

  console.log('\nErrores en consola:', errores.length ? errores : 'ninguno');
  await b.close();
})().catch(async (e) => {
  console.error(e);
  // Captura de lo que había en pantalla cuando falló
  if (ultimaPagina) await ultimaPagina.screenshot({ path: `${OUT}/falla.png`, fullPage: true }).catch(() => {});
  process.exit(1);
});
