// Prueba del Hub y la app: colaboradores de sitio sin sede.
//  - Importar un Excel cuyas UNIDADES aún no son sedes (se importan con advertencia).
//  - Aviso en Inicio y en Colaboradores, alta manual sin sede.
//  - En la app: banner y bloqueo al checar.
//  - «Asignar sede» por unidad y la app ya puede checar.
// node pruebas/sin-sede.e2e.cjs ./capturas   (con scripts/servir-local.sh corriendo y la base recién cargada)
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const OUT = process.argv[2] || '.';
fs.mkdirSync(OUT, { recursive: true });
const BASE = process.env.CELIOH_APP || 'http://localhost:8080';
const XLSX = require(path.join(__dirname, '../admin/vendor/xlsx.full.min.js'));
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log('•', ...a);
let ultima = null;

(async () => {
  // Excel: 3 en «Sucursal Norte», 2 en «Sucursal Sur» (no son sedes) y 1 en una sede que sí existe
  const filas = [
    ['UNIDAD', 'N° EMPLEADO', 'NOMBRE', 'PUESTO'],
    ['Sucursal Norte', 'N01', 'Norte Uno (PRUEBA)', 'Cajero'],
    ['Sucursal Norte', 'N02', 'Norte Dos (PRUEBA)', 'Cajero'],
    ['Sucursal Norte', 'N03', 'Norte Tres (PRUEBA)', 'Gerente'],
    ['Sucursal Sur', 'S01', 'Sur Uno (PRUEBA)', 'Cajero'],
    ['Sucursal Sur', 'S02', 'Sur Dos (PRUEBA)', 'Cajero'],
    ['Oficina Centro (DEMO)', 'C01', 'Centro Uno (PRUEBA)', 'Auxiliar'],
  ];
  const libro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet(filas), 'Personal');
  const archivo = path.join(OUT, 'personal-sin-sedes.xlsx');
  fs.writeFileSync(archivo, XLSX.write(libro, { type: 'buffer', bookType: 'xlsx' }));

  const b = await chromium.launch({ args: JSON.parse(process.env.CELIOH_CHROME_ARGS || '[]') });
  const ctx = await b.newContext({ viewport: { width: 1440, height: 960 }, locale: 'es-MX', timezoneId: 'America/Monterrey' });
  const p = await ctx.newPage();
  ultima = p;
  const errores = [];
  p.on('pageerror', (e) => errores.push(e.message));

  await p.goto(`${BASE}/admin/`);
  await p.fill('input[name=correo]', 'admin@celioh.demo');
  await p.fill('input[name=password]', 'Celioh2026!');
  await p.click('button[type=submit]');
  await p.waitForSelector('.kpi');

  // 1) Importar (modalidad «En sitio», sin sede elegida)
  await p.click('.lateral__item[data-ruta=colaboradores]');
  await p.waitForSelector('.persona');
  await p.click('[data-importar]');
  await p.waitForSelector('dialog .importar');
  await p.setInputFiles('dialog [name=archivo]', archivo);
  await p.click('dialog [data-revisar]');
  await p.waitForSelector('dialog [data-p="2"]:not([hidden]) .mosaico-mini', { timeout: 20000 });
  log('vista previa:', (await p.textContent('dialog .mosaico-mini')).replace(/\s+/g, ' ').trim());
  log('advertencias:', await p.$$eval('dialog .advertencias li', (x) => x.length), '| errores:', await p.$$eval('dialog .errores li', (x) => x.length));
  log('nota unidades:', (await p.textContent('dialog [data-p="2"] .nota--info')).replace(/\s+/g, ' ').trim());
  await p.screenshot({ path: path.join(OUT, 's1-importar-vista.png') });
  await p.click('dialog [data-confirmar]');
  await p.waitForSelector('dialog [data-p="3"]:not([hidden])', { timeout: 30000 });
  log('resultado:', (await p.textContent('dialog .resultado-import p')).trim(), '|',
    (await p.$$eval('dialog [data-p="3"] .nota--err', (x) => x.map((n) => n.textContent.replace(/\s+/g, ' ').trim()).find((t) => t.includes('sin sede')))));
  await p.screenshot({ path: path.join(OUT, 's1b-importar-resultado.png') });
  await p.click('dialog [data-p="3"] [data-cerrar]');
  await esperar(800);

  // 2) Inicio avisa
  await p.click('.lateral__item[data-ruta=inicio]');
  await p.waitForSelector('.bento > .nota');
  log('Inicio:', (await p.textContent('.bento > .nota')).replace(/\s+/g, ' ').trim());
  await p.screenshot({ path: path.join(OUT, 's2-inicio.png') });
  await p.click('[data-ir-sin-sede]');
  await p.waitForSelector('[data-sin-sede]:not([hidden]) .nota');
  await esperar(300);
  log('filtro «sin sede»:', await p.$$eval('.tabla tbody tr', (x) => x.length), 'filas; insignias:', await p.$$eval('.tabla .badge--err', (x) => x.filter((b) => b.textContent.includes('Sin sede')).length));
  await p.screenshot({ path: path.join(OUT, 's3-colaboradores-sin-sede.png') });

  // 3) Alta manual de sitio sin sede
  await p.click('[data-nuevo]');
  await p.waitForSelector('dialog form');
  await p.fill('dialog [name=numero]', 'M01');
  await p.fill('dialog [name=nombre]', 'Manual Sin Sede (PRUEBA)');
  await p.fill('dialog [name=pin]', '7777');
  log('etiqueta sede:', (await p.textContent('dialog [data-sede-opcional]')).trim());
  await p.click('dialog button[type=submit]');
  await p.waitForSelector('.aviso--info');
  log('aviso al guardar:', (await p.textContent('.aviso--info')).trim());
  await esperar(600);
  log('barra:', (await p.textContent('[data-sin-sede] .nota')).replace(/\s+/g, ' ').trim());

  // 4) App del colaborador sin sede
  const ctxM = await b.newContext({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'es-MX', timezoneId: 'America/Monterrey',
    geolocation: { latitude: 25.6694, longitude: -100.3097, accuracy: 15 }, permissions: ['geolocation'],
  });
  const m = await ctxM.newPage();
  ultima = m;
  m.on('pageerror', (e) => errores.push('app: ' + e.message));
  await m.goto(`${BASE}/?empresa=demo`);
  await m.waitForSelector('.login__form');
  await m.fill('input[name=numero]', 'M01');
  await m.fill('input[name=pin]', '7777');
  await m.click('.login__form .cta');
  await m.waitForSelector('.cta[data-checar]');
  await esperar(800);
  log('app banner:', (await m.textContent('.banner--sol p')).trim(), '| lugar:', (await m.textContent('.cielo__lugar')).trim());
  await m.screenshot({ path: path.join(OUT, 's4-app-sin-sede.png') });
  await m.click('.cta[data-checar]');
  await m.waitForSelector('.resultado--error');
  log('app al checar:', (await m.textContent('.resultado--error h2')).trim());
  await m.click('.resultado [data-accion="cerrar-hoja"]').catch(() => {});

  // 5) Asignar sede por unidad
  ultima = p;
  await p.click('[data-asignar-sede]');
  await p.waitForSelector('dialog .lista-check');
  log('grupos:', (await p.$$eval('dialog .lista-check .check', (x) => x.map((l) => l.textContent.replace(/\s+/g, ' ').trim()))).join(' | '));
  log('botón sin elegir:', (await p.textContent('dialog [type=submit]')).trim(), await p.$eval('dialog [type=submit]', (x) => x.disabled));
  await p.check('dialog .lista-check .check:has-text("Sucursal Norte") input');
  await p.selectOption('dialog [name=sede_id]', { label: 'Planta Apodaca (DEMO) · 300 m' });
  await p.screenshot({ path: path.join(OUT, 's5-asignar-sede.png') });
  await p.click('dialog [type=submit]');
  await p.waitForSelector('.aviso--ok');
  log('aviso:', (await p.textContent('.aviso--ok')).trim());
  // El diálogo vuelve a abrirse con los que faltan
  await p.waitForSelector('dialog .lista-check');
  await esperar(300);
  log('grupos restantes:', (await p.$$eval('dialog .lista-check .check', (x) => x.map((l) => l.textContent.replace(/\s+/g, ' ').trim()))).join(' | '));
  for (const c of await p.$$('dialog .lista-check input')) await c.check();
  await p.selectOption('dialog [name=sede_id]', { label: 'Oficina Centro (DEMO) · 150 m' });
  await p.click('dialog [type=submit]');
  await p.waitForFunction(() => !document.querySelector('dialog[open]'));
  await esperar(800);
  log('barra después:', await p.$eval('[data-sin-sede]', (x) => (x.hidden ? 'oculta' : x.textContent.trim())));
  await p.selectOption('[name=sede]', '');
  await esperar(300);
  await p.screenshot({ path: path.join(OUT, 's6-colaboradores-con-sede.png') });

  // 6) La app recibe su sede al volver a abrir y ya puede checar
  ultima = m;
  await m.reload();
  await m.waitForSelector('.cta[data-checar]');
  await esperar(1500);
  log('app banner después:', (await m.$('.banner--sol')) ? (await m.textContent('.banner--sol p')).trim() : 'sin banner', '| lugar:', (await m.textContent('.cielo__lugar')).trim());
  await m.click('.cta[data-checar]');
  await m.waitForSelector('.resultado', { timeout: 40000 });
  log('app al checar:', (await m.textContent('.resultado h2')).trim(), '|', (await m.textContent('.resultado .badge').catch(() => '')).trim());

  // 7) Auditoría
  ultima = p;
  await p.click('.lateral__item[data-ruta=auditoria]');
  await p.waitForSelector('.pagina-cab h1:has-text("Auditoría")');
  await p.waitForSelector('.tabla-scroll > .tabla > tbody tr');
  const texto = await p.textContent('.tabla-scroll > .tabla > tbody');
  log('auditoría registra la asignación:', texto.includes('Sede asignada a varios colaboradores'), '| la importación:', texto.includes('Importación de colaboradores (Excel)'));

  console.log('\nErrores en página:', errores.length ? errores : 'ninguno');
  await b.close();
})().catch(async (e) => {
  console.error(e);
  if (ultima) await ultima.screenshot({ path: `${OUT}/falla.png`, fullPage: true }).catch(() => {});
  process.exit(1);
});
