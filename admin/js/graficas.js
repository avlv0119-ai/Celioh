// Gráficas del Hub en SVG/HTML plano (sin librerías).
// Especificaciones: barras ≤ 24 px, punta redondeada 4 px y base recta, cuadrícula
// de 1 px recesiva, una sola etiqueta directa, tooltip al pasar el cursor o enfocar,
// y vista de tabla para cada gráfica. Paleta validada (ver css/admin.css, --viz-*).

import { esc, fmtNum } from './comun.js';

const ALTO = 220;
const MARGEN = { arriba: 28, derecha: 8, abajo: 44, izquierda: 40 };

/** Escala "bonita" para el eje Y. */
function ejeLimpio(max) {
  if (max <= 0) return { tope: 10, paso: 2 };
  const crudo = max / 4;
  const mag = 10 ** Math.floor(Math.log10(crudo));
  const paso = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((p) => p >= crudo);
  return { tope: Math.ceil(max / paso) * paso, paso };
}

/** Ruta de una barra con punta redondeada (4 px) y base recta. */
function rutaBarra(x, y, w, h, r = 4) {
  if (h <= 0) return '';
  r = Math.min(r, h, w / 2);
  return `M${x},${y + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h} Z`;
}

/**
 * Columnas por día.
 * datos: [{ etiqueta, sub, valor (horas), destacado (bool), futuro (bool) }]
 */
export function graficaColumnas(contenedor, datos, { unidad = 'h', titulo = '' } = {}) {
  const ancho = Math.max(320, contenedor.clientWidth || 640);
  const w = ancho - MARGEN.izquierda - MARGEN.derecha;
  const h = ALTO - MARGEN.arriba - MARGEN.abajo;
  const max = Math.max(...datos.map((d) => d.valor), 0);
  const { tope, paso } = ejeLimpio(max);
  const banda = w / datos.length;
  const grosor = Math.min(24, banda * 0.55);
  const y = (v) => MARGEN.arriba + h - (v / tope) * h;

  let grid = '';
  for (let v = 0; v <= tope + 1e-9; v += paso) {
    grid += `<line x1="${MARGEN.izquierda}" x2="${ancho - MARGEN.derecha}" y1="${y(v)}" y2="${y(v)}" class="g-grid${v === 0 ? ' g-base' : ''}"/>
      <text x="${MARGEN.izquierda - 8}" y="${y(v) + 4}" class="g-eje" text-anchor="end">${fmtNum(v, paso < 1 ? 1 : 0)}</text>`;
  }
  const destacado = datos.findIndex((d) => d.destacado);
  let barras = '';
  datos.forEach((d, i) => {
    const cx = MARGEN.izquierda + banda * i + banda / 2;
    const x = cx - grosor / 2;
    const alto = (d.valor / tope) * h;
    const clase = d.destacado ? 'g-barra g-barra--acento' : 'g-barra';
    barras += `
      <g class="g-punto" tabindex="0" role="listitem" aria-label="${esc(d.etiqueta)} ${esc(d.sub || '')}: ${fmtNum(d.valor, 1)} ${unidad}" data-i="${i}">
        <rect x="${cx - banda / 2}" y="${MARGEN.arriba}" width="${banda}" height="${h}" class="g-zona"/>
        ${d.futuro ? '' : `<path d="${rutaBarra(x, y(d.valor), grosor, alto)}" class="${clase}"/>`}
        <text x="${cx}" y="${ALTO - 24}" class="g-eje g-eje--x${d.destacado ? ' g-eje--fuerte' : ''}" text-anchor="middle">${esc(d.etiqueta)}</text>
        <text x="${cx}" y="${ALTO - 8}" class="g-eje g-eje--sub" text-anchor="middle">${esc(d.sub || '')}</text>
      </g>`;
  });
  // Una sola etiqueta directa: el día destacado (hoy)
  let etiqueta = '';
  if (destacado >= 0 && !datos[destacado].futuro) {
    const d = datos[destacado];
    const cx = MARGEN.izquierda + banda * destacado + banda / 2;
    const texto = `${fmtNum(d.valor, 1)} ${unidad}`;
    const anchoTxt = texto.length * 7.5 + 16;
    const ty = Math.max(4, y(d.valor) - 30);
    etiqueta = `<g class="g-etiqueta" aria-hidden="true"><rect x="${cx - anchoTxt / 2}" y="${ty}" width="${anchoTxt}" height="22" rx="11"/>
      <text x="${cx}" y="${ty + 15}" text-anchor="middle">${esc(texto)}</text></g>`;
  }

  contenedor.innerHTML = `
    <div class="grafica">
      <svg viewBox="0 0 ${ancho} ${ALTO}" width="100%" height="${ALTO}" role="img" aria-label="${esc(titulo)}">
        ${grid}<g role="list">${barras}</g>${etiqueta}
      </svg>
      <div class="g-tooltip" role="status" hidden></div>
    </div>`;
  activarTooltip(contenedor, (i) => {
    const d = datos[i];
    return d.futuro ? `<strong>${esc(d.etiqueta)} ${esc(d.sub || '')}</strong><span>Aún no transcurre</span>`
      : `<strong>${esc(d.etiqueta)} ${esc(d.sub || '')}</strong><span><i class="g-muestra${d.destacado ? ' g-muestra--acento' : ''}"></i>${fmtNum(d.valor, 1)} ${unidad} trabajadas</span>`;
  });
}

function activarTooltip(contenedor, contenido) {
  const g = contenedor.querySelector('.grafica');
  const tip = g.querySelector('.g-tooltip');
  const mostrar = (el) => {
    tip.innerHTML = contenido(Number(el.dataset.i));
    tip.hidden = false;
    const rc = g.getBoundingClientRect();
    const re = el.getBoundingClientRect();
    const x = Math.min(Math.max(re.left - rc.left + re.width / 2, 70), rc.width - 70);
    tip.style.left = `${x}px`;
    tip.style.top = `${Math.max(0, re.top - rc.top + 8)}px`;
    g.querySelectorAll('.g-activo').forEach((a) => a.classList.remove('g-activo'));
    el.classList.add('g-activo');
  };
  const ocultar = () => { tip.hidden = true; g.querySelectorAll('.g-activo').forEach((a) => a.classList.remove('g-activo')); };
  g.querySelectorAll('[data-i]').forEach((el) => {
    el.addEventListener('pointerenter', () => mostrar(el));
    el.addEventListener('focus', () => mostrar(el));
    el.addEventListener('blur', ocultar);
  });
  g.addEventListener('pointerleave', ocultar);
}

/**
 * Barra segmentada alta (un todo dividido en partes) + leyenda con conteos.
 * partes: [{ id, etiqueta, valor, clase (color), icono }]
 */
export function barraSegmentada(contenedor, partes, { total, titulo = '' } = {}) {
  const suma = total ?? partes.reduce((s, p) => s + p.valor, 0);
  const visibles = partes.filter((p) => p.valor > 0);
  contenedor.innerHTML = `
    <div class="segmentada" role="img" aria-label="${esc(titulo)}: ${partes.map((p) => `${p.etiqueta} ${p.valor}`).join(', ')}">
      ${suma === 0 ? '<div class="segmentada__vacia"></div>' : visibles.map((p) => {
        const pct = (p.valor / suma) * 100;
        return `<div class="segmentada__parte ${p.clase}" style="flex-grow:${p.valor}" title="${esc(p.etiqueta)}: ${p.valor} (${fmtNum(pct)}%)">
          ${pct >= 12 ? `<span>${fmtNum(pct)}%</span>` : ''}
        </div>`;
      }).join('')}
    </div>`;
}

/** Tabla accesible equivalente a una gráfica. */
export function tablaDatos(filas, columnas) {
  return `
    <table class="tabla tabla--compacta">
      <thead><tr>${columnas.map((c) => `<th scope="col" class="${c.num ? 'num' : ''}">${esc(c.titulo)}</th>`).join('')}</tr></thead>
      <tbody>${filas.map((f) => `<tr>${columnas.map((c) => `<td class="${c.num ? 'num' : ''}">${esc(c.valor(f))}</td>`).join('')}</tr>`).join('')}</tbody>
    </table>`;
}
