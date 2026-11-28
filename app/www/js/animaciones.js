// Animaciones de los avisos (las usan la app y la vista previa del Hub).
// Son pequeñas, solo CSS, y se apagan con «Reducir movimiento» del teléfono.

export const ANIMACIONES = {
  saludo: { emoji: '👋', nombre: 'Bienvenida' },
  celebracion: { emoji: '🎉', nombre: 'Celebración' },
  destellos: { emoji: '✨', nombre: 'Destellos' },
  cohete: { emoji: '🚀', nombre: 'Cohete' },
};

const COLORES = ['#3D7CBA', '#C9A93E', '#8A84DA', '#E39AA6', '#6FB58A'];

/** HTML de la animación (decorativa: aria-hidden). '' si no hay. */
export function animacionHtml(tipo) {
  const a = ANIMACIONES[tipo];
  if (!a) return '';
  let extra = '';
  if (tipo === 'celebracion') {
    // Confeti con posiciones fijas (se ve igual siempre, sin azar)
    extra = Array.from({ length: 20 }, (_, i) => {
      const ang = (i / 20) * Math.PI * 2;
      const dist = 70 + (i % 4) * 18;
      return `<i class="anima__confeti" style="--x:${Math.round(Math.cos(ang) * dist * 1.5)}px;--y:${Math.round(Math.sin(ang) * dist - 20)}px;--r:${(i * 47) % 360}deg;--d:${(i % 5) * 40}ms;--c:${COLORES[i % COLORES.length]}"></i>`;
    }).join('');
  } else if (tipo === 'destellos') {
    extra = [[-58, -22, 0], [52, -30, 260], [-40, 30, 520], [60, 24, 780]]
      .map(([x, y, d]) => `<i class="anima__chispa" style="--x:${x}px;--y:${y}px;--d:${d}ms">✦</i>`).join('');
  } else if (tipo === 'cohete') {
    extra = '<i class="anima__estela"></i>';
  }
  return `<div class="anima anima--${tipo}" aria-hidden="true">${extra}<span class="anima__emoji">${a.emoji}</span></div>`;
}
