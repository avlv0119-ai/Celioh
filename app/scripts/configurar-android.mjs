#!/usr/bin/env node
// Ajusta el proyecto Android que genera `npx cap add android`.
// Es idempotente: puedes correrlo las veces que quieras (lo hacen los scripts de npm).
//
//  1. build.gradle: agrega la carpeta del motor JS del background runner (lo pide su documentación).
//  2. AndroidManifest.xml: permisos de ubicación, notificaciones, biometría, cámara (selfie) y red.
//  3. Plugin nativo de Celioh (nativo/CeliohNativo.java): ubicación falsa y actualización en vivo.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const android = path.join(raiz, 'android');

if (!fs.existsSync(android)) {
  console.error('No existe app/android. Primero corre: npx cap add android');
  process.exit(1);
}

// 1) build.gradle
const gradle = path.join(android, 'app', 'build.gradle');
let g = fs.readFileSync(gradle, 'utf8');
const libsRunner = "dirs '../../node_modules/@capacitor/background-runner/android/src/main/libs', 'libs'";
if (!g.includes('@capacitor/background-runner/android/src/main/libs')) {
  if (/flatDir\s*\{/.test(g)) {
    g = g.replace(/flatDir\s*\{/, (m) => `${m}\n            ${libsRunner}`);
  } else {
    g += `\nrepositories {\n    flatDir {\n        ${libsRunner}\n    }\n}\n`;
  }
  fs.writeFileSync(gradle, g);
  console.log('✓ build.gradle: motor JS del background runner');
} else {
  console.log('· build.gradle ya estaba listo');
}

// 2) AndroidManifest.xml
const manifiesto = path.join(android, 'app', 'src', 'main', 'AndroidManifest.xml');
let m = fs.readFileSync(manifiesto, 'utf8');
const permisos = [
  '<uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION" />',
  '<uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" />',
  '<uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />',
  '<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />',
  '<uses-permission android:name="android.permission.USE_BIOMETRIC" />',
  '<uses-permission android:name="android.permission.CAMERA" />',
  '<uses-feature android:name="android.hardware.camera.front" android:required="false" />',
  '<uses-feature android:name="android.hardware.location.gps" android:required="false" />',
];
const faltantes = permisos.filter((p) => !m.includes(p.match(/android:name="([^"]+)"/)[1]));
if (faltantes.length) {
  m = m.replace('</manifest>', `\n    <!-- Celioh. -->\n    ${faltantes.join('\n    ')}\n</manifest>`);
  console.log(`✓ AndroidManifest.xml: ${faltantes.length} permiso(s) agregados`);
} else {
  console.log('· AndroidManifest.xml ya tenía los permisos');
}

// Sin rastreo continuo: el background runner declara ubicación en segundo plano,
// pero Celioh. solo toma la ubicación al checar. Se quita al combinar manifiestos.
if (!m.includes('xmlns:tools=')) {
  m = m.replace('<manifest ', '<manifest xmlns:tools="http://schemas.android.com/tools" ');
}
if (!m.includes('ACCESS_BACKGROUND_LOCATION')) {
  m = m.replace('</manifest>', '    <uses-permission android:name="android.permission.ACCESS_BACKGROUND_LOCATION" tools:node="remove" />\n</manifest>');
  console.log('✓ AndroidManifest.xml: sin ubicación en segundo plano');
}
fs.writeFileSync(manifiesto, m);

// 3) Plugin nativo
const paquete = path.join(android, 'app', 'src', 'main', 'java', 'mx', 'celioh', 'app');
fs.mkdirSync(paquete, { recursive: true });
fs.copyFileSync(path.join(raiz, 'nativo', 'CeliohNativo.java'), path.join(paquete, 'CeliohNativo.java'));
const actividad = path.join(paquete, 'MainActivity.java');
let a = fs.existsSync(actividad) ? fs.readFileSync(actividad, 'utf8') : '';
if (!a.includes('CeliohNativo')) {
  a = `package mx.celioh.app;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(CeliohNativo.class); // antes de super.onCreate
        super.onCreate(savedInstanceState);
    }
}
`;
  fs.writeFileSync(actividad, a);
  console.log('✓ MainActivity: plugin CeliohNativo registrado');
} else {
  console.log('· MainActivity ya registraba CeliohNativo');
}

console.log('\nListo. Abre el proyecto con: npx cap open android');
