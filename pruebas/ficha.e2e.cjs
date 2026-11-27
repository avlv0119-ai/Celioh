// Prueba del Hub: horarios por día, importación de Excel (tus columnas), ficha y exportación.
// node pruebas/ficha.e2e.cjs ./capturas ./personal.xlsx   (con scripts/servir-local.sh corriendo)
const { chromium } = require('playwright');
const path = require('path'); const fs = require('fs');
const OUT = process.argv[2] || '.'; const BASE = process.env.CELIOH_APP || 'http://localhost:8080';
const esperar = (ms) => new Promise((r) => setTimeout(r, ms)); const log = (...a) => console.log('•', ...a);
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1440, height: 960 }, locale: 'es-MX', timezoneId: 'America/Monterrey', acceptDownloads: true });
  const p = await ctx.newPage(); const errores = []; p.on('pageerror', (e) => errores.push(e.message));
  await p.goto(`${BASE}/admin/`); await p.fill('input[name=correo]', 'admin@celioh.demo'); await p.fill('input[name=password]', 'Celioh2026!');
  await p.click('button[type=submit]'); await p.waitForSelector('.kpi');
  // Horarios
  await p.click('.lateral__item[data-ruta=horarios]'); await p.waitForSelector('.horario');
  log('horarios:', await p.$$eval('.horario h2', (x) => x.map((h) => h.textContent).join(' | ')));
  await p.screenshot({ path: path.join(OUT, 'f1-horarios.png') });
  await p.click('[data-nuevo]'); await p.waitForSelector('dialog .semana');
  await p.fill('dialog [name=nombre]', 'Tienda (L–S, domingo corto)');
  await p.check('dialog [name=lab-7]'); await p.fill('dialog [name=ent-7]', '10:00'); await p.fill('dialog [name=sal-7]', '15:00'); await p.fill('dialog [name=com-7]', '0');
  await p.check('dialog [name=lab-6]'); await p.fill('dialog [name=sal-6]', '14:00'); await p.fill('dialog [name=com-6]', '0');
  await esperar(200); log('resumen en vivo:', (await p.textContent('dialog [data-resumen]')).trim());
  await p.screenshot({ path: path.join(OUT, 'f2-editor-horario.png') });
  await p.click('dialog button[type=submit]'); await esperar(900);
  log('horario creado:', await p.$$eval('.horario', (x) => x.length), 'tarjetas');
  // Importar
  await p.click('.lateral__item[data-ruta=colaboradores]'); await p.waitForSelector('.persona');
  await p.click('[data-importar]'); await p.waitForSelector('dialog .importar');
  await p.setInputFiles('dialog [name=archivo]', process.argv[3]);
  await p.selectOption('dialog [name=horario_id]', { label: 'Tienda (L–S, domingo corto)' });
  await p.click('dialog [data-revisar]'); await p.waitForSelector('dialog [data-p="2"]:not([hidden]) .mosaico-mini', { timeout: 20000 });
  log('vista previa:', (await p.textContent('dialog .mosaico-mini')).replace(/\s+/g, ' ').trim());
  log('errores fila:', (await p.$$eval('dialog .errores li', (x) => x.map((l) => l.textContent))).join(' / '));
  await p.screenshot({ path: path.join(OUT, 'f3-importar-vista.png') });
  await p.click('dialog [data-confirmar]'); await p.waitForSelector('dialog [data-p="3"]:not([hidden])', { timeout: 30000 });
  log('resultado:', (await p.textContent('dialog .resultado-import p')).trim());
  const [pines] = await Promise.all([p.waitForEvent('download'), p.click('dialog [data-pines]')]);
  const destino = path.join(OUT, pines.suggestedFilename()); await pines.saveAs(destino);
  const XLSX = require(path.join(__dirname, '../admin/vendor/xlsx.full.min.js'));
  const pinesData = XLSX.utils.sheet_to_json(XLSX.read(fs.readFileSync(destino)).Sheets['PIN iniciales']);
  log('PIN descargados:', pinesData.map((r) => `${r['N° EMPLEADO']}:${String(r.PIN).length} dígitos`).join(', '), '| empresa:', pinesData[0]['CÓDIGO DE EMPRESA']);
  fs.writeFileSync(path.join(OUT, 'pines.json'), JSON.stringify(pinesData));
  await p.click('dialog [data-cerrar]'); await esperar(800);
  // Ficha
  await p.fill('[name=q]', '3001'); await esperar(900);
  await p.click('[data-editar]'); await p.waitForSelector('dialog .ficha');
  const v = await p.evaluate(() => Object.fromEntries(['numero', 'nombre', 'unidad', 'puesto', 'salario', 'salario_periodo', 'fecha_ingreso', 'nss', 'rfc', 'curp', 'correo', 'celular', 'calle', 'numero_domicilio', 'colonia', 'cp', 'horario_id', 'sede_id'].map((k) => [k, document.querySelector(`dialog [name=${k}]`).value])));
  log('ficha 3001:', JSON.stringify(v));
  await p.screenshot({ path: path.join(OUT, 'f4-ficha.png'), fullPage: false });
  await p.fill('dialog [name=rfc]', 'MAL'); await p.click('dialog button[type=submit]'); await esperar(600);
  log('RFC inválido al guardar:', await p.textContent('dialog .form__error'));
  await p.keyboard.press('Escape');
  // Exportar
  await p.fill('[name=q]', ''); await esperar(800);
  const [exp] = await Promise.all([p.waitForEvent('download'), p.click('[data-exportar]')]);
  const expPath = path.join(OUT, exp.suggestedFilename()); await exp.saveAs(expPath);
  const filas = XLSX.utils.sheet_to_json(XLSX.read(fs.readFileSync(expPath)).Sheets.Colaboradores);
  log('export columnas:', Object.keys(filas[0]).join(', '));
  log('export Ana 1001 puesto:', filas.find((r) => String(r['N° EMPLEADO']) === '1001').PUESTO);
  await p.screenshot({ path: path.join(OUT, 'f5-colaboradores.png') });
  console.log('Errores de página:', errores.length ? errores : 'ninguno');
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
