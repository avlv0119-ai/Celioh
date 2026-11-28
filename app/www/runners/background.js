/*
 * Celioh. — Background Runner de Android (@capacitor/background-runner).
 *
 * Corre en un motor JavaScript aparte (QuickJS), sin acceso a la página ni a
 * IndexedDB, cada ~15 minutos aunque la app esté cerrada (Android no permite
 * intervalos más cortos y puede retrasarlo por ahorro de batería).
 *
 * La app le copia la cola de pendientes con el evento "celiohGuardarCola".
 * El evento periódico "celiohSync" la manda al servidor. Si el servidor ya
 * tenía alguna checada (por ejemplo, la app la mandó primero), responde
 * "duplicada" y no se registra dos veces.
 *
 * También revisa si RH mandó avisos nuevos y los muestra como notificación
 * local (en Android no se necesita Firebase).
 *
 * Limitaciones del motor: fetch sin Response.ok (usamos status), sin Intl.
 */

var CLAVE_COLA = 'celioh_cola';
var CLAVE_AVISO = 'celioh_ultimo_aviso_ms';
var CLAVE_AVISO_CORTE = 'celioh_aviso_corte_ms';
var CLAVE_ULTIMO_AVISO = 'celioh_ultimo_aviso_id';

function leerCola() {
  try {
    var v = CapacitorKV.get(CLAVE_COLA);
    return v && v.value ? JSON.parse(v.value) : null;
  } catch (e) {
    return null;
  }
}

function guardarCola(cola) {
  CapacitorKV.set(CLAVE_COLA, JSON.stringify(cola));
}

function numeroKV(clave) {
  try {
    var v = CapacitorKV.get(clave);
    return v && v.value ? Number(v.value) : 0;
  } catch (e) {
    return 0;
  }
}

function minutos(hhmm) {
  var p = String(hhmm || '00:00').split(':');
  return Number(p[0]) * 60 + Number(p[1]);
}

/** ¿Estamos entre la hora del recordatorio y la hora del corte, el día del corte? */
function enVentanaDeCorte(corte, ahora) {
  if (!corte || !corte.siguiente_ms) return null;
  var siguiente = corte.siguiente_ms;
  while (siguiente <= ahora) siguiente += 7 * 86400000; // por si el perfil guardado es viejo
  var ventana = (minutos(corte.hora) - minutos(corte.recordatorio_hora)) * 60000;
  return ventana > 0 && siguiente - ahora <= ventana ? siguiente : null;
}

function notificar(id, titulo, cuerpo) {
  try {
    CapacitorNotifications.schedule([{ id: id, title: titulo, body: cuerpo, autoCancel: true }]);
  } catch (e) {
    console.error('Celioh: no se pudo notificar', e);
  }
}

function avisarPendientes(cola, ahora, motivo) {
  var n = cola.checadas.length;
  if (!n) return;
  var corte = enVentanaDeCorte(cola.corte, ahora);
  if (corte && numeroKV(CLAVE_AVISO_CORTE) !== corte) {
    notificar(2001, 'Hoy es el corte de nómina',
      'Tienes ' + n + (n === 1 ? ' checada' : ' checadas') + ' sin enviar. Conéctate a internet antes de las ' + cola.corte.hora + '.');
    CapacitorKV.set(CLAVE_AVISO_CORTE, String(corte));
    return;
  }
  // Recordatorio general: como máximo cada 4 horas
  if (ahora - numeroKV(CLAVE_AVISO) > 4 * 3600000) {
    var texto = motivo === 'sesion'
      ? 'Tu sesión venció. Abre Celioh. e ingresa tu PIN para enviar tus checadas.'
      : 'Tienes ' + n + (n === 1 ? ' checada' : ' checadas') + ' sin enviar. Conéctate a internet.';
    notificar(2002, 'Celioh.', texto);
    CapacitorKV.set(CLAVE_AVISO, String(ahora));
  }
}

// La app guarda aquí la cola de pendientes (llamado con BackgroundRunner.dispatchEvent)
addEventListener('celiohGuardarCola', function (resolve, reject, args) {
  try {
    if (args.ultimo_aviso_id && Number(args.ultimo_aviso_id) > numeroKV(CLAVE_ULTIMO_AVISO)) {
      CapacitorKV.set(CLAVE_ULTIMO_AVISO, String(args.ultimo_aviso_id)); // la app ya los mostró
    }
    guardarCola({
      api_url: String(args.api_url || ''),
      token: String(args.token || ''),
      checadas: args.checadas || [],
      corte: args.corte || null,
      ms: Date.now(),
    });
    resolve();
  } catch (e) {
    reject(e);
  }
});

/** Avisos nuevos de RH → notificación local (máximo 3 por revisión). */
async function revisarAvisos(cola) {
  var ultimo = numeroKV(CLAVE_ULTIMO_AVISO);
  var res = await fetch(cola.api_url.replace(/\/+$/, '') + '/empleado/avisos.php?desde_id=' + ultimo, {
    method: 'GET',
    headers: { Authorization: 'Bearer ' + cola.token },
  });
  if (res.status !== 200) return;
  var datos = await res.json();
  var avisos = (datos.avisos || []).slice(0, 3);
  var maximo = ultimo;
  avisos.forEach(function (a) {
    var cuerpo = String(a.mensaje || '');
    if (cuerpo.length > 160) cuerpo = cuerpo.slice(0, 157) + '…';
    notificar(3000 + (a.id % 100000), (a.importancia === 'importante' ? '⚠ ' : '') + a.titulo, cuerpo);
    if (a.id > maximo) maximo = a.id;
  });
  (datos.avisos || []).forEach(function (a) { if (a.id > maximo) maximo = a.id; });
  if (maximo > ultimo) CapacitorKV.set(CLAVE_ULTIMO_AVISO, String(maximo));
}

// Evento periódico configurado en capacitor.config.json
addEventListener('celiohSync', async function (resolve) {
  var ahora = Date.now();
  var cola = leerCola();
  try {
    if (!cola || !cola.api_url) return resolve();
    if (!cola.checadas) cola.checadas = [];
    if (!cola.token) {
      avisarPendientes(cola, ahora, 'sesion');
      return resolve();
    }
    var red = null;
    try { red = CapacitorDevice.getNetworkStatus(); } catch (e) { red = null; }
    if (red && red.connected === false) {
      avisarPendientes(cola, ahora, 'red');
      return resolve();
    }

    if (cola.checadas.length) {
      var res = await fetch(cola.api_url.replace(/\/+$/, '') + '/empleado/sincronizar.php', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + cola.token },
        // Máximo 10 por vez: con selfie cada una pesa ~40 KB (las demás salen en la siguiente vuelta)
        body: JSON.stringify({ dispositivo_ms: Date.now(), pendientes: cola.checadas.length, checadas: cola.checadas.slice(0, 10) }),
      });
      if (res.status === 401) {
        cola.token = '';
        guardarCola(cola);
        avisarPendientes(cola, ahora, 'sesion');
        return resolve();
      }
      if (res.status >= 200 && res.status < 300) {
        var datos = await res.json();
        var listos = {};
        (datos.resultados || []).forEach(function (x) {
          // registrada / duplicada / rechazada: ya no tiene caso reintentar desde aquí
          if (x.uuid) listos[x.uuid] = true;
        });
        cola.checadas = cola.checadas.filter(function (c) { return !listos[c.uuid]; });
        guardarCola(cola);
      }
      avisarPendientes(cola, ahora, 'red');
    }

    try { await revisarAvisos(cola); } catch (e) { console.error('Celioh: avisos', e); }
    resolve();
  } catch (e) {
    console.error('Celioh: error al sincronizar en segundo plano', e);
    if (cola && cola.checadas) avisarPendientes(cola, ahora, 'red');
    resolve(); // siempre resolver para que el sistema no mate la tarea
  }
});
