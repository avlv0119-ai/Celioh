// Mapas con Leaflet + OpenStreetMap (vendor/leaflet).

const MONTERREY = [25.6866, -100.3161];
const COLOR = { celeste: '#2F567A', checada: '#A33F47' };

function nuevoMapa(el, centro, zoom) {
  const L = self.L;
  if (!L) {
    el.innerHTML = '<p class="texto-sec">No se pudo cargar el mapa.</p>';
    return null;
  }
  const m = L.map(el, { zoomControl: true, attributionControl: true }).setView(centro, zoom);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; colaboradores de <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(m);
  setTimeout(() => m.invalidateSize(), 120); // dentro de <dialog> el tamaño se conoce después
  return m;
}

/**
 * Selector de ubicación de una sede: toca el mapa o arrastra el marcador.
 * Devuelve { fijarRadio(m), mover(lat, lng), destruir() }.
 */
export function selectorUbicacion(el, { lat, lng, radio = 150 }, alCambiar) {
  const L = self.L;
  const tiene = lat != null && lng != null;
  const m = nuevoMapa(el, tiene ? [lat, lng] : MONTERREY, tiene ? 16 : 12);
  if (!m) return { fijarRadio() {}, mover() {}, destruir() {} };
  let marcador = null;
  let circulo = null;
  let r = radio;

  function poner(la, ln, centrar = false) {
    if (!marcador) {
      marcador = L.marker([la, ln], { draggable: true, keyboard: true, title: 'Ubicación de la sede' }).addTo(m);
      marcador.on('dragend', () => { const p = marcador.getLatLng(); poner(p.lat, p.lng); });
      circulo = L.circle([la, ln], { radius: r, color: COLOR.celeste, weight: 2, fillOpacity: 0.12 }).addTo(m);
    } else {
      marcador.setLatLng([la, ln]);
      circulo.setLatLng([la, ln]);
    }
    if (centrar) m.setView([la, ln], Math.max(m.getZoom(), 16));
    alCambiar({ lat: Math.round(la * 1e7) / 1e7, lng: Math.round(ln * 1e7) / 1e7 });
  }
  if (tiene) poner(lat, lng);
  m.on('click', (e) => poner(e.latlng.lat, e.latlng.lng));

  return {
    fijarRadio(nuevo) {
      r = nuevo;
      if (circulo) circulo.setRadius(nuevo);
    },
    mover(la, ln) { poner(la, ln, true); },
    destruir() { m.remove(); },
  };
}

/** Mapa de solo lectura: dónde se checó y la geocerca de la sede. */
export function mapaChecada(el, ubicacion, sede) {
  const L = self.L;
  const centro = ubicacion ? [ubicacion.lat, ubicacion.lng] : sede ? [sede.latitud, sede.longitud] : MONTERREY;
  const m = nuevoMapa(el, centro, 16);
  if (!m) return;
  const capas = [];
  if (sede) {
    const c = L.circle([sede.latitud, sede.longitud], { radius: sede.radio_metros, color: COLOR.celeste, weight: 2, fillOpacity: 0.1 })
      .addTo(m).bindTooltip(`${sede.nombre} · ${sede.radio_metros} m`);
    capas.push(c);
  }
  if (ubicacion) {
    if (ubicacion.precision_m) {
      L.circle(centro, { radius: ubicacion.precision_m, color: COLOR.checada, weight: 1, dashArray: null, fillOpacity: 0.08 }).addTo(m);
    }
    const p = L.circleMarker(centro, { radius: 7, color: '#FFFFFF', weight: 2, fillColor: COLOR.checada, fillOpacity: 1 })
      .addTo(m).bindTooltip('Lugar de la checada');
    capas.push(p);
  }
  if (capas.length > 1) {
    setTimeout(() => m.fitBounds(L.featureGroup(capas).getBounds().pad(0.25)), 150);
  }
}
