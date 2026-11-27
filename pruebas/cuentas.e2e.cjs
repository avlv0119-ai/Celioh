// Prueba del Hub: cambiar el código de empresa, administradores y «Mi cuenta».
// node pruebas/cuentas.e2e.cjs ./capturas   (con scripts/servir-local.sh corriendo y la base recién cargada)
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const OUT = process.argv[2] || '.';
fs.mkdirSync(OUT, { recursive: true });
const BASE = process.env.CELIOH_APP || 'http://localhost:8080';
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log('•', ...a);
let ultima = null;

async function entrarHub(b, correo, password) {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 960 }, locale: 'es-MX', timezoneId: 'America/Monterrey' });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(BASE).origin });
  const p = await ctx.newPage();
  ultima = p;
  await p.goto(`${BASE}/admin/`);
  await p.fill('input[name=correo]', correo);
  await p.fill('input[name=password]', password);
  await p.click('button[type=submit]');
  return p;
}

(async () => {
  const b = await chromium.launch({ args: JSON.parse(process.env.CELIOH_CHROME_ARGS || '[]') });
  const errores = [];
  const p = await entrarHub(b, 'admin@celioh.demo', 'Celioh2026!');
  p.on('pageerror', (e) => errores.push(e.message));
  await p.waitForSelector('.kpi');

  // 1) Código de empresa
  await p.click('.lateral__item[data-ruta=configuracion]');
  await p.waitForSelector('[data-form=empresa] [name=codigo]');
  await p.fill('[data-form=empresa] [name=nombre]', 'Asinmex');
  await p.fill('[data-form=empresa] [name=codigo]', '');
  await p.type('[data-form=empresa] [name=codigo]', 'Asinmex');
  log('código escrito:', await p.inputValue('[data-form=empresa] [name=codigo]'));
  await p.click('[data-form=empresa] button[type=submit]');
  await p.waitForSelector('dialog[open] .texto');
  log('confirmación:', (await p.textContent('dialog[open] .texto')).trim());
  await p.screenshot({ path: path.join(OUT, 'c1-confirmar-codigo.png') });
  await p.click('dialog[open] button[type=submit]');
  await p.waitForSelector('.aviso--ok');
  log('aviso:', (await p.textContent('.aviso--ok')).trim());
  await esperar(400);
  log('link para colaboradores:', (await p.textContent('.link-app a')).trim(), '| encabezado:', (await p.textContent('.barra__empresa span')).trim());
  await p.screenshot({ path: path.join(OUT, 'c2-empresa.png') });

  // La app entra con el código nuevo usando el link
  const ctxM = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'es-MX', timezoneId: 'America/Monterrey' });
  const m = await ctxM.newPage();
  m.on('pageerror', (e) => errores.push('app: ' + e.message));
  await m.goto(await p.getAttribute('.link-app a', 'href'));
  await m.waitForSelector('.login__form');
  log('app: empresa prellenada =', await m.inputValue('input[name=empresa]'));
  await m.fill('input[name=numero]', '2001');
  await m.fill('input[name=pin]', '3456');
  await m.click('.login__form .cta');
  await m.waitForSelector('.cta[data-checar]');
  log('app: entró con el código nuevo');
  await ctxM.close();

  // 2) Nuevo administrador
  ultima = p;
  await p.waitForSelector('[data-admins] .tabla tbody tr');
  log('administradores al inicio:', await p.$$eval('[data-admins] .tabla tbody tr', (x) => x.map((r) => r.textContent.replace(/\s+/g, ' ').trim())));
  await p.click('[data-nuevo-admin]');
  await p.waitForSelector('dialog[open] form');
  await p.fill('dialog[open] [name=nombre]', 'Laura Méndez');
  await p.fill('dialog[open] [name=correo]', 'Laura@Asinmex.example');
  await p.click('dialog[open] [data-generar=password]');
  const generada = await p.inputValue('dialog[open] [name=password]');
  log('contraseña generada:', generada.length, 'caracteres');
  await p.screenshot({ path: path.join(OUT, 'c3-nuevo-admin.png') });
  await p.click('dialog[open] button[type=submit]');
  await p.waitForSelector('dialog[open] .acceso');
  log('datos de acceso:', (await p.textContent('dialog[open] .acceso')).replace(/\s+/g, ' ').trim());
  await p.click('dialog[open] [data-copiar]');
  await esperar(300);
  const copiado = await p.evaluate(() => navigator.clipboard.readText());
  log('copiado al portapapeles trae correo y contraseña:', copiado.includes('laura@asinmex.example') && copiado.includes(generada));
  log('botón dice:', (await p.textContent('dialog[open] [data-copiar]')).trim(), '| ¿aviso de error?', !!(await p.$('.aviso--error')));
  await p.screenshot({ path: path.join(OUT, 'c4-acceso.png') });
  await p.click('dialog[open] [data-cerrar]');
  await esperar(400);

  // Correo repetido
  await p.click('[data-nuevo-admin]');
  await p.waitForSelector('dialog[open] form');
  await p.fill('dialog[open] [name=nombre]', 'Otra');
  await p.fill('dialog[open] [name=correo]', 'laura@asinmex.example');
  await p.fill('dialog[open] [name=password]', 'ClaveLarga1');
  await p.click('dialog[open] button[type=submit]');
  await p.waitForFunction(() => document.querySelector('dialog[open] .form__error')?.textContent);
  log('correo repetido:', await p.textContent('dialog[open] .form__error'));
  await p.click('dialog[open] [data-cerrar]');
  await esperar(300);

  // 3) La nueva administradora entra y cambia su contraseña en «Mi cuenta»
  const l = await entrarHub(b, 'laura@asinmex.example', generada);
  l.on('pageerror', (e) => errores.push('laura: ' + e.message));
  await l.waitForSelector('.kpi');
  log('Laura ve la empresa:', (await l.textContent('.barra__empresa span')).trim());
  await l.click('[data-perfil]');
  await l.click('[data-menu-cuenta]');
  await l.waitForSelector('dialog[open] [name=password]');
  await l.fill('dialog[open] [name=password]', 'MiClaveNueva9');
  await l.fill('dialog[open] [name=confirmar]', 'MiClaveNueva9');
  log('pide la actual:', await l.$eval('dialog[open] [data-actual]', (x) => !x.hidden));
  await l.click('dialog[open] button[type=submit]');
  log('sin la actual:', await l.textContent('dialog[open] .form__error'));
  await l.fill('dialog[open] [name=password_actual]', generada);
  await l.fill('dialog[open] [name=nombre]', 'Laura Méndez (RH)');
  await l.screenshot({ path: path.join(OUT, 'c5-mi-cuenta.png') });
  await l.click('dialog[open] button[type=submit]');
  await l.waitForSelector('.aviso--ok');
  log('Mi cuenta:', (await l.textContent('.aviso--ok')).trim(), '| menú:', (await l.textContent('.perfil-menu__quien')).replace(/\s+/g, ' ').trim());
  await l.context().close();
  const l2 = await entrarHub(b, 'laura@asinmex.example', 'MiClaveNueva9');
  await l2.waitForSelector('.kpi');
  log('entra con su contraseña nueva');
  await l2.context().close();

  // 4) Desactivar y reactivar
  ultima = p;
  await p.reload();
  await p.waitForSelector('[data-admins] .tabla tbody tr');
  await esperar(300);
  const fila = p.locator('[data-admins] tbody tr', { hasText: 'laura@asinmex.example' });
  log('último acceso de Laura:', (await fila.locator('td').nth(1).textContent()).trim());
  await fila.locator('[data-activo]').click();
  await p.waitForSelector('dialog[open] .btn--peligro');
  await p.click('dialog[open] .btn--peligro');
  await p.waitForSelector('[data-admins] .badge--off');
  log('desactivada:', (await fila.textContent()).replace(/\s+/g, ' ').includes('Desactivado'));
  const l3 = await entrarHub(b, 'laura@asinmex.example', 'MiClaveNueva9');
  await l3.waitForSelector('.login__error, [role=alert]:not(:empty), .form__error:not(:empty)', { timeout: 10000 }).catch(() => {});
  log('Laura desactivada no entra:', !(await l3.$('.kpi')));
  await l3.context().close();
  ultima = p;
  await p.screenshot({ path: path.join(OUT, 'c6-administradores.png') });
  await fila.locator('[data-activo]').click();
  await p.waitForSelector('dialog[open] .btn--primario');
  await p.click('dialog[open] button[type=submit]');
  await p.waitForFunction(() => !document.querySelector('[data-admins] .badge--off'));
  log('reactivada');

  // 5) Mi cuenta del admin principal (correo nuevo)
  await p.click('[data-mi-cuenta]');
  await p.waitForSelector('dialog[open] [name=correo]');
  await p.fill('dialog[open] [name=correo]', 'rh@asinmex.example');
  await p.fill('dialog[open] [name=password_actual]', 'Celioh2026!');
  await p.click('dialog[open] button[type=submit]');
  await p.waitForSelector('.aviso--ok');
  await esperar(300);
  log('correo del admin principal:', (await p.textContent('.perfil-menu__quien span')).trim());

  // 6) Auditoría
  await p.click('.lateral__item[data-ruta=auditoria]');
  await p.waitForSelector('.pagina-cab h1:has-text("Auditoría")');
  await p.waitForSelector('.tabla-scroll > .tabla > tbody tr');
  const aud = await p.textContent('.tabla-scroll > .tabla > tbody');
  log('auditoría:', ['Alta de administrador', 'Administrador desactivado', 'Cambio de configuración'].map((t) => `${t}: ${aud.includes(t)}`).join(' | '));

  console.log('\nErrores en página:', errores.length ? errores : 'ninguno');
  await b.close();
})().catch(async (e) => {
  console.error(e);
  if (ultima) await ultima.screenshot({ path: `${OUT}/falla.png`, fullPage: true }).catch(() => {});
  process.exit(1);
});
