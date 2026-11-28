// Prueba de punta a punta: flujos de avisos (bienvenida y recurrente), animaciones y sin zoom.
// node pruebas/flujos.e2e.cjs ./capturas   (con scripts/servir-local.sh corriendo y la base recién cargada)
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

async function llamar(ruta, token, metodo = 'GET', cuerpo) {
  const r = await fetch(`${API}/${ruta}`, { method: metodo, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
  return r.json();
}

(async () => {
  const b = await chromium.launch({ args: JSON.parse(process.env.CELIOH_CHROME_ARGS || '[]') });
  const errores = [];
  const p = await (await b.newContext({ viewport: { width: 1440, height: 960 }, locale: 'es-MX', timezoneId: 'America/Monterrey' })).newPage();
  ultima = p;
  p.on('pageerror', (e) => errores.push('hub: ' + e.message));
  await p.goto(`${BASE}/admin/`);
  await p.fill('input[name=correo]', 'admin@celioh.demo');
  await p.fill('input[name=password]', 'Celioh2026!');
  await p.click('button[type=submit]');
  await p.waitForSelector('.kpi');
  log('Hub: entradas animadas en Inicio:', await p.$eval('.bento > *', (x) => getComputedStyle(x).animationName));

  // Nuevo ingreso de hoy (antes de mandar avisos: los avisos llegan a quien existe al enviarlos)
  const admin = (await llamar('admin/sesion.php', null, 'POST', { correo: 'admin@celioh.demo', password: 'Celioh2026!' })).token;
  const hoy = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Monterrey' }).format(new Date());
  await llamar('admin/empleados.php', admin, 'POST', { numero: '3100', nombre: 'Mariana Ruiz (PRUEBA)', modalidad: 'home_office', pin: '2468', fecha_ingreso: hoy });

  // 1) Flujo de bienvenida desde la plantilla
  await p.click('.lateral__item[data-ruta=avisos]');
  await p.waitForSelector('[data-categoria=flujos]');
  await p.click('[data-categoria=flujos]');
  await p.waitForSelector('.plantilla');
  log('plantillas:', await p.$$eval('.plantilla strong', (x) => x.map((s) => s.textContent)));
  await p.screenshot({ path: path.join(OUT, 'f1-plantillas.png') });
  await p.click('.plantilla[data-plantilla=bienvenida]');
  await p.waitForSelector('dialog [data-paso]');
  log('avisos de la plantilla:', await p.$$eval('dialog [data-paso] [data-c=dias]', (x) => x.map((i) => `día ${i.value}`)));
  await p.fill('dialog [name=hora]', '00:00');
  await p.check('dialog [name=incluir_recientes]');
  await p.click('dialog [data-paso="0"] [data-c=titulo]');
  await esperar(500);
  log('vista previa:', (await p.textContent('dialog [data-vista=titulo]')).trim(), '| animación:', await p.$eval('dialog [data-vista=anima] .anima', (x) => x.className));
  await p.screenshot({ path: path.join(OUT, 'f2-editor-bienvenida.png') });
  await p.click('dialog [data-agregar-paso]');
  await p.fill('dialog [data-paso="3"] [data-c=titulo]', 'Tu primer mes, {nombre}');
  await p.fill('dialog [data-paso="3"] [data-c=mensaje]', 'Gracias por este mes.');
  await p.fill('dialog [data-paso="3"] [data-c=dias]', '30');
  await p.click('dialog button[type=submit]');
  await p.waitForSelector('.flujo-card');
  log('tarjeta:', (await p.textContent('.flujo-card .texto-sec')).replace(/\s+/g, ' ').trim());

  // 2) Recurrente semanal
  await p.click('[data-nuevo-flujo]');
  await p.waitForSelector('dialog .plantilla[data-plantilla=semanal]');
  await p.click('dialog .plantilla[data-plantilla=semanal]');
  await p.waitForSelector('dialog [name=frecuencia]');
  await p.selectOption('dialog [name=audiencia]', 'unidad');
  await p.click('dialog button[type=submit]');
  await p.waitForFunction(() => document.querySelectorAll('.flujo-card').length === 2);
  log('recurrente:', (await p.$$eval('.flujo-card', (x) => x.map((c) => c.querySelector('.texto-sec').textContent.replace(/\s+/g, ' ').trim())))[0]);
  log('próximo envío:', await p.$$eval('.flujo-card p.texto-sec', (x) => x.map((t) => t.textContent.replace(/\s+/g, ' ').trim()).find((t) => t.includes('Próximo'))));
  await p.screenshot({ path: path.join(OUT, 'f3-flujos.png') });

  // 3) Aviso normal con celebración
  await p.click('[data-categoria=aviso]');
  await p.click('[data-nuevo]');
  await p.waitForSelector('dialog [name=titulo]');
  await p.fill('dialog [name=titulo]', '¡Récord de ventas! (PRUEBA)');
  await p.fill('dialog [name=mensaje]', 'Gracias a todo el equipo.');
  await p.click('dialog .anim-opcion:has-text("Celebración")');
  await esperar(450);
  log('vista previa del aviso con animación:', await p.$eval('dialog [data-vista=anima] .anima', (x) => x.className), '| confeti:', await p.$$eval('dialog .anima__confeti', (x) => x.length));
  await p.screenshot({ path: path.join(OUT, 'f4-aviso-celebracion.png') });
  await p.click('dialog button[type=submit]');
  await p.waitForSelector('.aviso-card');

  // 4) El nuevo ingreso abre la app
  const ctxM = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'es-MX', timezoneId: 'America/Monterrey' });
  const m = await ctxM.newPage();
  ultima = m;
  m.on('pageerror', (e) => errores.push('app: ' + e.message));
  await m.goto(`${BASE}/?empresa=demo`);
  await m.waitForSelector('.login__form');
  log('app viewport:', await m.getAttribute('meta[name=viewport]', 'content'), '| touch-action:', await m.evaluate(() => getComputedStyle(document.documentElement).touchAction));
  await m.fill('input[name=numero]', '3100');
  await m.fill('input[name=pin]', '2468');
  await m.click('.login__form .cta');
  await m.waitForSelector('.cta[data-checar]');
  await esperar(1500);
  await m.click('.campana');
  await m.waitForSelector('.aviso-item');
  log('pantalla animada al entrar:', await m.$eval('#vista', (v) => v.classList.contains('vista--entra')));
  log('avisos de Mariana:', await m.$$eval('.aviso-item strong', (x) => x.map((s) => s.textContent)));
  await m.click('.aviso-item:has-text("Bienvenido")');
  await m.waitForSelector('.aviso-hoja .anima--saludo');
  await esperar(700);
  await m.screenshot({ path: path.join(OUT, 'f5-app-bienvenida.png') });
  log('mensaje:', (await m.textContent('.aviso-hoja__msg')).split('\n')[0]);
  await m.click('[data-enterado]');
  await esperar(600);
  await m.click('.aviso-item:has-text("Récord")');
  await m.waitForSelector('.aviso-hoja .anima--celebracion');
  await esperar(500);
  await m.screenshot({ path: path.join(OUT, 'f6-app-celebracion.png') });
  log('confeti en la app:', await m.$$eval('.aviso-hoja .anima__confeti', (x) => x.length));

  // Pellizco: el gesto se cancela
  const cancelado = await m.evaluate(() => {
    const ev = new Event('gesturestart', { cancelable: true });
    document.dispatchEvent(ev);
    return ev.defaultPrevented;
  });
  log('pellizco (gesturestart) cancelado:', cancelado);

  console.log('\nErrores en página:', errores.length ? errores : 'ninguno');
  await b.close();
})().catch(async (e) => {
  console.error(e);
  if (ultima) await ultima.screenshot({ path: `${OUT}/falla.png`, fullPage: true }).catch(() => {});
  process.exit(1);
});
