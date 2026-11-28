// Revisa que la versión publicada sea la misma en config.js, sw.js y el Hub, y que el
// import map del Hub incluya todos los módulos que carga (si falta uno, el navegador
// podría usar una copia vieja de su caché y el Hub fallaría con «does not provide an export»).
// node --test pruebas/version.test.mjs   (no necesita la API)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const leer = (r) => fs.readFileSync(path.join(RAIZ, r), 'utf8');

const VERSION = leer('app/www/config.js').match(/VERSION:\s*'([^']+)'/)[1];
const html = leer('admin/index.html');
const mapa = JSON.parse(html.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]).imports;

// Rutas del sitio publicado: app/www/* va a la raíz y admin/* a /admin/
const disco = (url) => (url.startsWith('/admin/') ? path.join(RAIZ, url.slice(1)) : path.join(RAIZ, 'app/www', url.slice(1)));
const resolver = (especificador, desde) => new URL(especificador, `https://x${desde}`).pathname;

test('la versión coincide en config.js, sw.js y el Hub', () => {
  assert.match(leer('app/www/sw.js'), new RegExp(`const VERSION = 'celioh-${VERSION.replace(/\./g, '\\.')}'`));
  const enHub = [...html.matchAll(/\?v=([\w.-]+)/g)].map((m) => m[1]);
  assert.ok(enHub.length > 5);
  assert.deepEqual([...new Set(enHub)], [VERSION], 'todas las ?v= del Hub deben ser la versión de config.js');
});

test('el import map del Hub incluye todos sus módulos (también los compartidos con la app)', () => {
  const mapeados = new Set(Object.keys(mapa).map((k) => resolver(k, '/admin/')));
  // Recorre el grafo de imports desde todos los módulos del Hub
  const pendientes = fs.readdirSync(path.join(RAIZ, 'admin/js')).filter((f) => f.endsWith('.js')).map((f) => `/admin/js/${f}`);
  const vistos = new Set();
  while (pendientes.length) {
    const url = pendientes.pop();
    if (vistos.has(url)) continue;
    vistos.add(url);
    const codigo = fs.readFileSync(disco(url), 'utf8');
    for (const m of codigo.matchAll(/(?:from\s+|import\s*\(\s*|^import\s+)'(\.{1,2}\/[^']+\.js)'/gm)) pendientes.push(resolver(m[1], url));
    for (const m of codigo.matchAll(/modulo:\s*'(\.\/[^']+\.js)'/g)) pendientes.push(resolver(m[1], url));
  }
  const faltan = [...vistos].filter((u) => !mapeados.has(u));
  assert.deepEqual(faltan, [], 'agrega estos módulos al import map de admin/index.html');
  for (const [clave, valor] of Object.entries(mapa)) {
    assert.equal(valor, `${clave}?v=${VERSION}`);
    assert.ok(fs.existsSync(disco(resolver(clave, '/admin/'))), `${clave} existe`);
  }
});
