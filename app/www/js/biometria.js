// Face ID / huella usando las capacidades del propio teléfono.
// Nunca se guarda una foto ni una huella: el teléfono solo confirma que eres tú.
//
//  - iPhone / navegador: WebAuthn (passkeys). La firma de cada checada se
//    verifica en el servidor al sincronizar, aunque se haya checado sin internet.
//  - App Android: BiometricPrompt del sistema vía plugin de Capacitor.
//  - Respaldo: PIN verificado en el teléfono (hash PBKDF2, nunca el PIN en claro).

import { api } from './api.js';
import { kvGet, kvSet, kvDel } from './db.js';
import { esNativo, plugin } from './plataforma.js';

const b64url = {
  enc: (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''),
  dec: (txt) => Uint8Array.from(atob(txt.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((txt.length + 3) % 4)), (c) => c.charCodeAt(0)),
};

/** ¿El teléfono tiene Face ID / huella disponible? */
export async function disponible() {
  try {
    if (esNativo) {
      const B = plugin('BiometricAuthNative');
      if (!B) return false;
      const r = await B.checkBiometry();
      return !!(r && r.isAvailable);
    }
    return !!(self.PublicKeyCredential && PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable
      && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable());
  } catch {
    return false;
  }
}

/** Nombre amigable según plataforma. */
export function nombreBiometria() {
  if (/iPhone|iPad/.test(navigator.userAgent)) return 'Face ID o Touch ID';
  return 'huella o reconocimiento facial';
}

export async function activa() {
  return !!(await kvGet('biometria'));
}

/**
 * Pide al servidor el reto de registro. Se llama ANTES del toque (al abrir
 * Perfil) porque Safari exige crear la llave directo desde el toque.
 */
export async function prepararRegistro() {
  if (esNativo) return { nativo: true };
  return api('empleado/biometria.php?accion=opciones');
}

/** Registra la biometría de este teléfono. Llamar desde un toque del usuario. */
export async function registrar(empleadoId, op) {
  if (esNativo) {
    await autenticarNativo('Activa la verificación para checar');
    await kvSet('biometria', { tipo: 'nativa', empleado_id: empleadoId });
    return;
  }
  const cred = await navigator.credentials.create({
    publicKey: {
      challenge: b64url.dec(op.reto),
      rp: { id: op.rp.id, name: op.rp.nombre },
      user: { id: b64url.dec(op.usuario.id), name: op.usuario.nombre, displayName: op.usuario.nombre_visible },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
      excludeCredentials: (op.excluir || []).map((id) => ({ type: 'public-key', id: b64url.dec(id) })),
      timeout: 60000,
      attestation: 'none',
    },
  });
  const resp = cred.response;
  if (typeof resp.getPublicKey !== 'function' || typeof resp.getAuthenticatorData !== 'function') {
    throw new Error('Este navegador no permite usar la biometría con Celioh. Actualiza tu sistema.');
  }
  const credencialId = b64url.enc(cred.rawId);
  await api('empleado/biometria.php', {
    metodo: 'POST',
    cuerpo: {
      accion: 'registrar',
      credencial_id: credencialId,
      client_data_json: b64url.enc(resp.clientDataJSON),
      authenticator_data: b64url.enc(resp.getAuthenticatorData()),
      llave_publica: b64url.enc(resp.getPublicKey()),
      algoritmo: resp.getPublicKeyAlgorithm(),
    },
  });
  await kvSet('biometria', { tipo: 'web', credencial_id: credencialId, rp_id: op.rp.id, empleado_id: empleadoId });
}

export async function desactivar() {
  const b = await kvGet('biometria');
  if (b && b.tipo === 'web') {
    try { await api('empleado/biometria.php', { metodo: 'DELETE', cuerpo: { credencial_id: b.credencial_id } }); } catch { /* sin red: se queda en el servidor */ }
  }
  await kvDel('biometria');
}

async function autenticarNativo(razon) {
  // Plugin @aparajita/capacitor-biometric-auth (método nativo internalAuthenticate)
  const B = plugin('BiometricAuthNative');
  if (!B) throw new Error('Biometría no disponible');
  await B.internalAuthenticate({
    reason: razon,
    cancelTitle: 'Usar PIN',
    allowDeviceCredential: false,
    iosFallbackTitle: 'Usar PIN',
    androidTitle: 'Celioh.',
    androidSubtitle: razon,
    androidConfirmationRequired: false,
  });
}

/**
 * Pide Face ID / huella para una checada. Funciona sin internet.
 * `registro` es lo guardado en kv "biometria" (precargado antes del toque).
 * Para la web, la primera operación asíncrona es credentials.get: así Safari
 * reconoce que viene del toque del usuario.
 */
export async function verificarChecada(registro, { uuid, tipo, ts_ms }) {
  if (!registro) return null;
  if (registro.tipo === 'nativa') {
    await autenticarNativo('Confirma que eres tú para checar');
    return { verificacion: 'biometria_nativa' };
  }
  const reto = new TextEncoder().encode(`celioh|${uuid}|${tipo}|${ts_ms}`);
  const a = await navigator.credentials.get({
    publicKey: {
      challenge: reto,
      rpId: registro.rp_id,
      allowCredentials: [{ type: 'public-key', id: b64url.dec(registro.credencial_id) }],
      userVerification: 'required',
      timeout: 60000,
    },
  });
  return {
    verificacion: 'biometria_web',
    webauthn: {
      credencial_id: registro.credencial_id,
      client_data_json: b64url.enc(a.response.clientDataJSON),
      authenticator_data: b64url.enc(a.response.authenticatorData),
      firma: b64url.enc(a.response.signature),
    },
  };
}

// ---------------------------------------------------------------- PIN local
async function derivar(pin, sal, iteraciones) {
  const llave = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: sal, iterations: iteraciones }, llave, 256);
  return b64url.enc(bits);
}

/** Guarda una huella del PIN (PBKDF2) para poder verificarlo sin internet. */
export async function guardarPinLocal(pin) {
  const sal = crypto.getRandomValues(new Uint8Array(16));
  const iteraciones = 150000;
  await kvSet('pin_local', { sal: b64url.enc(sal), iteraciones, hash: await derivar(pin, sal, iteraciones) });
}

export async function verificarPinLocal(pin) {
  const p = await kvGet('pin_local');
  if (!p) return false;
  return (await derivar(pin, b64url.dec(p.sal), p.iteraciones)) === p.hash;
}
