// Pruebas automáticas de la API de Celioh.
//
// Requisitos: la API corriendo con la base recién cargada desde api/schema.sql
// y config.php con webauthn.rp_id = "localhost", origenes = ["http://localhost:8080"].
//
//   CELIOH_API=http://127.0.0.1:8090/api node --test pruebas/
//
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

const API = process.env.CELIOH_API || 'http://127.0.0.1:8090/api';
const ORIGEN = 'http://localhost:8080';

async function llamar(ruta, { metodo = 'GET', token, cuerpo } = {}) {
  const r = await fetch(`${API}/${ruta}`, {
    method: metodo,
    headers: {
      'Content-Type': 'application/json',
      Origin: ORIGEN,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });
  const datos = await r.json();
  return { status: r.status, datos, headers: r.headers };
}

const b64url = (buf) => Buffer.from(buf).toString('base64url');
const sha256 = (x) => crypto.createHash('sha256').update(x).digest();
const uuid = () => crypto.randomUUID();

async function login(numero, pin, empresa = 'demo') {
  return llamar('empleado/login.php', { metodo: 'POST', cuerpo: { empresa, numero, pin } });
}

// Coordenadas de prueba (ver schema.sql)
const OFICINA = { lat: 25.6694, lng: -100.3097 };
const LEJOS = { lat: 25.6866, lng: -100.3161 }; // ~2 km de la Oficina Centro

function checada(extra = {}) {
  const ahora = Date.now();
  return {
    uuid: uuid(),
    tipo: 'entrada',
    ts_ms: ahora,
    perf_ms: 5000,
    lat: OFICINA.lat,
    lng: OFICINA.lng,
    precision: 12,
    dentro_radio: true,
    ancla: { servidor_ms: ahora - 1000, dispositivo_ms: ahora - 1000, perf_ms: 4000 },
    max_visto_ms: ahora - 500,
    verificacion: 'pin',
    origen: 'pwa',
    ...extra,
  };
}

let tokenCarla, tokenAna;

test('hora.php responde la hora del servidor', async () => {
  const { status, datos } = await llamar('hora.php');
  assert.equal(status, 200);
  assert.ok(Math.abs(datos.servidor_ms - Date.now()) < 60000);
});

test('CORS: solo orígenes permitidos', async () => {
  const ok = await fetch(`${API}/hora.php`, { method: 'OPTIONS', headers: { Origin: ORIGEN } });
  assert.equal(ok.headers.get('access-control-allow-origin'), ORIGEN);
  const malo = await fetch(`${API}/hora.php`, { method: 'OPTIONS', headers: { Origin: 'https://malicioso.example' } });
  assert.equal(malo.headers.get('access-control-allow-origin'), null);
});

test('login: PIN incorrecto da 401 con mensaje genérico', async () => {
  const { status, datos } = await login('1001', '0000');
  assert.equal(status, 401);
  assert.match(datos.error, /incorrectos/);
});

test('login: empresa inexistente da el mismo error', async () => {
  const { status, datos } = await login('1001', '1234', 'otra');
  assert.equal(status, 401);
  assert.match(datos.error, /incorrectos/);
});

test('login: 5 intentos fallidos bloquean la cuenta', async () => {
  for (let i = 0; i < 5; i++) await login('1002', '9999');
  const { status, datos } = await login('1002', '2345');
  assert.equal(status, 429);
  assert.equal(datos.codigo, 'bloqueado');
});

test('login correcto devuelve token y perfil para trabajar sin internet', async () => {
  const r = await login('2001', '3456');
  assert.equal(r.status, 200);
  tokenCarla = r.datos.token;
  const p = r.datos.perfil;
  assert.equal(p.empleado.modalidad, 'sitio');
  assert.equal(p.sede.radio_metros, 150);
  assert.equal(p.horario.hora_entrada, '09:00');
  assert.equal(p.corte.dia, 4);
  assert.ok(p.corte.siguiente_ms > Date.now());
  const a = await login('1001', '1234');
  tokenAna = a.datos.token;
});

test('sin token o con token falso: 401', async () => {
  assert.equal((await llamar('empleado/perfil.php')).status, 401);
  assert.equal((await llamar('empleado/perfil.php', { token: 'x'.repeat(43) })).status, 401);
});

test('sincronizar: registra y es idempotente por UUID', async () => {
  const c = checada();
  const r1 = await llamar('empleado/sincronizar.php', { metodo: 'POST', token: tokenCarla, cuerpo: { dispositivo_ms: Date.now(), checadas: [c] } });
  assert.equal(r1.status, 200);
  assert.equal(r1.datos.resultados[0].estado, 'registrada');
  assert.deepEqual(r1.datos.resultados[0].banderas, { sospechosa: false, fuera_radio: false, fuera_de_corte: false });
  // Reenvío del mismo lote (p. ej. se cortó la señal antes de recibir la respuesta)
  const r2 = await llamar('empleado/sincronizar.php', { metodo: 'POST', token: tokenCarla, cuerpo: { dispositivo_ms: Date.now(), checadas: [c, c] } });
  assert.equal(r2.datos.resultados[0].estado, 'duplicada');
  assert.equal(r2.datos.resultados[1].estado, 'duplicada');
  // Otro empleado no puede reutilizar el UUID
  const r3 = await llamar('empleado/sincronizar.php', { metodo: 'POST', token: tokenAna, cuerpo: { checadas: [c] } });
  assert.equal(r3.datos.resultados[0].estado, 'rechazada');
});

test('sincronizar: empleado de sitio fuera del radio queda marcado', async () => {
  const c = checada({ tipo: 'salida', ...LEJOS, dentro_radio: true });
  const r = await llamar('empleado/sincronizar.php', { metodo: 'POST', token: tokenCarla, cuerpo: { dispositivo_ms: Date.now(), checadas: [c] } });
  assert.equal(r.datos.resultados[0].banderas.fuera_radio, true);
});

test('sincronizar: home office nunca queda fuera de radio', async () => {
  const c = checada({ ...LEJOS });
  const r = await llamar('empleado/sincronizar.php', { metodo: 'POST', token: tokenAna, cuerpo: { dispositivo_ms: Date.now(), checadas: [c] } });
  assert.equal(r.datos.resultados[0].banderas.fuera_radio, false);
});

test('antitrampa: reloj atrasado respecto al último contacto = sospechosa (no se rechaza)', async () => {
  const ahora = Date.now();
  const c = checada({
    ts_ms: ahora - 60 * 60000, // dice que checó hace una hora…
    ancla: { servidor_ms: ahora - 10 * 60000, dispositivo_ms: ahora - 10 * 60000, perf_ms: 1000 }, // …pero habló con el servidor hace 10 min
    perf_ms: 1000 + 9 * 60000,
  });
  const r = await llamar('empleado/sincronizar.php', { metodo: 'POST', token: tokenAna, cuerpo: { dispositivo_ms: ahora, checadas: [c] } });
  assert.equal(r.datos.resultados[0].estado, 'registrada');
  assert.equal(r.datos.resultados[0].banderas.sospechosa, true);
});

test('antitrampa: hora en el futuro = sospechosa', async () => {
  const c = checada({ ts_ms: Date.now() + 2 * 3600000, ancla: null, max_visto_ms: null });
  const r = await llamar('empleado/sincronizar.php', { metodo: 'POST', token: tokenAna, cuerpo: { dispositivo_ms: Date.now(), checadas: [c] } });
  assert.equal(r.datos.resultados[0].banderas.sospechosa, true);
});

test('antitrampa: teléfono que se durmió (perf se queda corto) NO es sospechoso', async () => {
  const ahora = Date.now();
  const c = checada({
    ts_ms: ahora,
    ancla: { servidor_ms: ahora - 3 * 3600000, dispositivo_ms: ahora - 3 * 3600000, perf_ms: 1000 },
    perf_ms: 1000 + 20 * 60000, // performance.now() solo avanzó 20 min en 3 h
    max_visto_ms: ahora - 60000,
  });
  const r = await llamar('empleado/sincronizar.php', { metodo: 'POST', token: tokenAna, cuerpo: { dispositivo_ms: ahora, checadas: [c] } });
  assert.equal(r.datos.resultados[0].banderas.sospechosa, false);
});

test('corte: checada de hace 9 días llega fuera de corte y conserva su fecha', async () => {
  const hace9 = Date.now() - 9 * 86400000;
  const c = checada({ ts_ms: hace9, ancla: null, max_visto_ms: null, perf_ms: null });
  const r = await llamar('empleado/sincronizar.php', { metodo: 'POST', token: tokenAna, cuerpo: { dispositivo_ms: Date.now(), checadas: [c] } });
  assert.equal(r.datos.resultados[0].banderas.fuera_de_corte, true);
  const h = await llamar(`empleado/historial.php?desde=${new Date(hace9 - 86400000).toISOString().slice(0, 10)}`, { token: tokenAna });
  const encontrada = h.datos.checadas.find((x) => x.uuid === c.uuid);
  assert.ok(encontrada);
  assert.equal(encontrada.ocurrida_ms, hace9);
});

test('sincronizar: datos inválidos se rechazan sin tumbar el lote', async () => {
  const buena = checada();
  const r = await llamar('empleado/sincronizar.php', {
    metodo: 'POST', token: tokenAna,
    cuerpo: { checadas: [{ uuid: 'no-es-uuid', tipo: 'entrada', ts_ms: Date.now() }, { uuid: uuid(), tipo: 'siesta', ts_ms: Date.now() }, buena] },
  });
  assert.deepEqual(r.datos.resultados.map((x) => x.estado), ['rechazada', 'rechazada', 'registrada']);
});

test('historial: solo devuelve checadas propias', async () => {
  const h = await llamar('empleado/historial.php', { token: tokenCarla });
  assert.equal(h.status, 200);
  assert.ok(h.datos.checadas.length >= 2);
  const hAna = await llamar('empleado/historial.php', { token: tokenAna });
  const uuidsCarla = new Set(h.datos.checadas.map((c) => c.uuid));
  assert.ok(hAna.datos.checadas.every((c) => !uuidsCarla.has(c.uuid)));
});

test('biometría WebAuthn: registro y firma de checada verificada sin internet', async () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const op = await llamar('empleado/biometria.php?accion=opciones', { token: tokenCarla });
  assert.equal(op.status, 200);
  const credId = b64url(crypto.randomBytes(16));
  const rpHash = sha256('localhost');
  const clientCreate = Buffer.from(JSON.stringify({ type: 'webauthn.create', challenge: op.datos.reto, origin: ORIGEN }));
  const authCreate = Buffer.concat([rpHash, Buffer.from([0x45]), Buffer.from([0, 0, 0, 0])]);
  const reg = await llamar('empleado/biometria.php', {
    metodo: 'POST', token: tokenCarla,
    cuerpo: {
      accion: 'registrar', credencial_id: credId, algoritmo: -7,
      client_data_json: b64url(clientCreate), authenticator_data: b64url(authCreate),
      llave_publica: b64url(publicKey.export({ type: 'spki', format: 'der' })),
    },
  });
  assert.equal(reg.status, 200, JSON.stringify(reg.datos));

  const firmar = (c, clave = privateKey) => {
    const reto = b64url(Buffer.from(`celioh|${c.uuid}|${c.tipo}|${c.ts_ms}`));
    const client = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge: reto, origin: ORIGEN }));
    const auth = Buffer.concat([rpHash, Buffer.from([0x05]), Buffer.from([0, 0, 0, 1])]);
    const firma = crypto.sign('sha256', Buffer.concat([auth, sha256(client)]), clave);
    return { credencial_id: credId, client_data_json: b64url(client), authenticator_data: b64url(auth), firma: b64url(firma) };
  };

  const buena = checada({ tipo: 'salida_comer', verificacion: 'biometria_web' });
  buena.webauthn = firmar(buena);
  const mala = checada({ tipo: 'regreso_comer', verificacion: 'biometria_web' });
  mala.webauthn = firmar({ ...mala, tipo: 'salida' }); // firma de otra checada
  const r = await llamar('empleado/sincronizar.php', { metodo: 'POST', token: tokenCarla, cuerpo: { dispositivo_ms: Date.now(), checadas: [buena, mala] } });
  assert.equal(r.datos.resultados[0].banderas.sospechosa, false);
  assert.equal(r.datos.resultados[1].banderas.sospechosa, true);
});
