// Prueba de punta a punta: roles y varias empresas en el Hub.
// node pruebas/roles.e2e.cjs ./capturas   (con scripts/servir-local.sh corriendo y la base recién cargada)
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const OUT = process.argv[2] || '.';
fs.mkdirSync(OUT, { recursive: true });
const BASE = process.env.CELIOH_APP || 'http://localhost:8080';
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log('•', ...a);
let ultima = null;

async function entrar(b, correo) {
  const p = await (await b.newContext({ viewport: { width: 1440, height: 960 }, locale: 'es-MX', timezoneId: 'America/Monterrey' })).newPage();
  await p.goto(`${BASE}/admin/`);
  await p.fill('input[name=correo]', correo);
  await p.fill('input[name=password]', 'Celioh2026!');
  await p.click('button[type=submit]');
  await p.waitForSelector('.kpi');
  return p;
}
const menu = (p) => p.$$eval('.lateral__item span', (x) => x.map((s) => s.textContent));

(async () => {
  const b = await chromium.launch({ args: JSON.parse(process.env.CELIOH_CHROME_ARGS || '[]') });
  const errores = [];

  // ------------------------------------------------------------ Dueño
  const p = await entrar(b, 'admin@celioh.demo');
  ultima = p;
  p.on('pageerror', (e) => errores.push('dueño: ' + e.message));
  log('menú del dueño:', (await menu(p)).join(', '));
  await p.click('.lateral__item[data-ruta=empresas]');
  await p.waitForSelector('[data-nueva-empresa]');
  await p.click('[data-nueva-empresa]');
  await p.waitForSelector('dialog [name=nombre]');
  await p.fill('dialog [name=nombre]', 'Comercial del Norte S.A. de C.V. (PRUEBA)');
  log('código sugerido:', await p.inputValue('dialog [name=codigo]'));
  await p.fill('dialog [name=admin_nombre]', 'Nora Norte');
  await p.fill('dialog [name=admin_correo]', 'nora@norte.demo');
  await p.screenshot({ path: path.join(OUT, 'e1-nueva-empresa.png') });
  await p.click('dialog [type=submit]');
  await p.waitForSelector('dialog:has-text("nora@norte.demo")', { timeout: 15000 });
  log('acceso de su administradora:', (await p.textContent('dialog')).replace(/\s+/g, ' ').match(/nora@norte\.demo/)[0]);
  await p.keyboard.press('Escape');
  await p.waitForSelector('[data-entrar]');
  await esperar(800);
  log('empresas:', await p.$$eval('.empresa-card h2', (x) => x.map((h) => h.textContent)));
  await p.screenshot({ path: path.join(OUT, 'e2-mis-empresas.png'), fullPage: true });

  // Cambiar de empresa desde el encabezado
  await p.click('[data-empresas]');
  await p.waitForSelector('.selector-empresa__lista:not([hidden])');
  await p.screenshot({ path: path.join(OUT, 'e3-selector.png') });
  await p.click('.selector-empresa__lista [data-empresa]:has-text("Comercial del Norte")');
  await p.waitForFunction(() => document.querySelector('[data-empresas] span').textContent.includes('Norte'));
  await p.click('.lateral__item[data-ruta=colaboradores]');
  await p.waitForSelector('.estado-vacio, [data-editar]');
  log('colaboradores en Norte:', await p.$$eval('[data-editar]', (x) => x.length));
  await p.click('.lateral__item[data-ruta=empresas]');
  await p.waitForSelector('[data-entrar]');
  await p.click('.empresa-card:has-text("Demo") [data-entrar]');
  await p.waitForFunction(() => document.querySelector('[data-empresas] span').textContent.includes('Demo'));
  log('de vuelta en:', (await p.textContent('[data-empresas] span')).trim());

  // ------------------------------------------------------------ RH
  const r = await entrar(b, 'rh@celioh.demo');
  ultima = r;
  r.on('pageerror', (e) => errores.push('rh: ' + e.message));
  log('menú de RH:', (await menu(r)).join(', '));
  await r.goto(`${BASE}/admin/#/configuracion`);
  await esperar(800);
  log('RH intenta Configuración → termina en:', (await r.textContent('.pagina-cab h1')).trim());
  await r.click('.lateral__item[data-ruta=sedes]');
  await r.waitForSelector('.sede, .estado-vacio');
  log('RH en Sedes:', (await r.textContent('.pagina-cab')).includes('Solo un administrador') ? 'solo ver' : 'puede editar');
  await r.click('[data-perfil]');
  await esperar(300);
  await r.screenshot({ path: path.join(OUT, 'e4-rh.png') });

  // El dueño cambia el rol de RH a Administrador y luego lo regresa
  ultima = p;
  await p.goto(`${BASE}/admin/#/configuracion`);
  await p.waitForSelector('[data-rol]');
  log('roles en Administradores:', await p.$$eval('[data-rol]', (x) => x.map((s) => s.selectedOptions[0].textContent)));
  await p.$eval('[data-admins]', (x) => x.scrollIntoView());
  await esperar(300);
  await p.screenshot({ path: path.join(OUT, 'e5-administradores.png') });

  console.log('\nErrores en página:', errores.length ? errores : 'ninguno');
  await b.close();
})().catch(async (e) => {
  console.error(e);
  if (ultima) await ultima.screenshot({ path: `${OUT}/falla.png`, fullPage: true }).catch(() => {});
  process.exit(1);
});
