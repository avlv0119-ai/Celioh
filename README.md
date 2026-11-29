# Celioh.

**Tu tiempo, en armonía.** Reloj checador para empresas en México donde el teléfono del colaborador *es* el reloj. Funciona sin internet: cada checada se guarda primero en el teléfono y se envía sola cuando hay señal.

| Pieza | Qué es | Dónde vive |
|---|---|---|
| **Celioh. Mobile** (`app/www`) | PWA en HTML, CSS y JavaScript vanilla, sin build | Tu subdominio de Hostinger (o GitHub Pages) y dentro del APK |
| **App Android** (`app/`) | La misma PWA empaquetada con Capacitor 8 | APK que instalas en los teléfonos |
| **API** (`api/`) | PHP 8 sin frameworks + MySQL | Hostinger (hosting compartido) |
| **Hub** (`admin/`) | Panel web del administrador | Mismo lugar que la app, en `/admin` |

**Forma recomendada:** todo en la carpeta de un subdominio de Hostinger (por ejemplo `celioh.tu-dominio.com`):
- App: `https://celioh.tu-dominio.com/`
- Hub: `https://celioh.tu-dominio.com/admin/`
- API: `https://celioh.tu-dominio.com/api/`

Así la app encuentra la API sola, no hay que configurar CORS ni Face ID, y no dependes de GitHub Pages. Ver la [sección 2](#2-subir-todo-a-hostinger).

**Colaboradores:** ficha completa (unidad, puesto, salario, fecha de ingreso, NSS, RFC, CURP, correo, celular y domicilio), con importación y exportación de Excel. **Horarios** con horas distintas por día (por ejemplo, sábado medio día). Ver la [sección 10](#colaboradores-y-horarios).

**Avisos:** RH puede mandar comunicados a todo el equipo, a una sede, a un departamento o a personas específicas. Llegan a la bandeja de la app aunque el colaborador esté sin señal, pueden pedir confirmación de «Enterado» y el Hub muestra quién los leyó. Ver la [sección 10](#avisos-y-notificaciones).

```
Celioh/
├── app/
│   ├── www/                 ← la PWA (también es el webDir de Capacitor)
│   │   ├── index.html · sw.js · manifest.webmanifest · config.js
│   │   ├── css/  (tokens.css = design system compartido con el Hub)
│   │   ├── js/   (app, checar, sync, db, geo, reloj, biometria, push, vistas…)
│   │   ├── runners/background.js   ← sincronización en segundo plano (Android)
│   │   ├── fonts/ · img/ · vendor/capacitor.js
│   ├── capacitor.config.json · package.json
│   ├── scripts/configurar-android.mjs
│   └── assets/              ← fuentes para íconos y splash de Android
├── api/
│   ├── schema.sql · config.example.php · .htaccess · hora.php
│   ├── empleado/  (login, perfil, sincronizar, historial, biometria, push, avisos)
│   ├── admin/     (sesion, resumen, empleados, sedes, horarios, checadas,
│   │               correcciones, avisos, configuracion, auditoria, push_prueba)
│   ├── migraciones/ (cambios para bases ya importadas)
│   ├── lib/  ·  cron/recordatorio_corte.php  ·  tools/
├── admin/                   ← Hub (index.html, css/, js/, vendor/ Leaflet y SheetJS)
├── pruebas/                 ← pruebas automáticas (API y punta a punta)
├── scripts/servir-local.sh
├── .github/workflows/pages.yml
├── PRUEBAS.md               ← lista de pruebas manuales
└── README.md
```

---

## Índice

1. [Datos de prueba](#1-datos-de-prueba)
2. [Subir todo a Hostinger](#2-subir-todo-a-hostinger)
3. [Generar las llaves VAPID (notificaciones)](#3-generar-las-llaves-vapid)
4. [(Opcional) Publicar también en GitHub Pages](#4-opcional-publicar-también-en-github-pages)
5. [Configurar el cron del corte de nómina](#5-configurar-el-cron-del-corte-de-nómina)
6. [Generar el APK de Android con Capacitor](#6-generar-el-apk-de-android)
7. [Instalar en iPhone](#7-instalar-en-iphone)
8. [Pasar a producción](#8-pasar-a-producción)
9. [Probar en tu computadora](#9-probar-en-tu-computadora)
10. [Cómo funciona](#10-cómo-funciona)
11. [Seguridad](#11-seguridad)
12. [Limitaciones conocidas y siguientes fases](#12-limitaciones-conocidas-y-siguientes-fases)

---

## 1. Datos de prueba

`api/schema.sql` crea las tablas y una empresa **DEMO**. Todos los datos de prueba llevan «(DEMO)» en el nombre.

| Quién | Acceso | Modalidad |
|---|---|---|
| Administrador | `admin@celioh.demo` / `Celioh2026!` | Hub |
| Ana López | empresa `demo`, número **1001**, PIN **1234** | Home office (con sede para clima) |
| Bruno Garza | empresa `demo`, número **1002**, PIN **2345** | Home office, sin sede |
| Carla Treviño | empresa `demo`, número **2001**, PIN **3456** | Sitio: Oficina Centro, 150 m |
| Diego Salinas | empresa `demo`, número **2002**, PIN **4567** | Sitio: Planta Apodaca, 300 m, turno nocturno |

También hay un aviso DEMO de bienvenida, importante y con confirmación, enviado a los 4 colaboradores.

Las sedes DEMO están en Monterrey. Para probar «dentro del radio» desde otra ciudad, edita la sede en el Hub y colócala tocando el mapa donde estés.

---

## 2. Subir todo a Hostinger

Necesitas un plan de Hostinger con PHP 8.1 o mayor, MySQL y SSL (incluidos en los planes compartidos).

### 2.1 Base de datos
1. En **hPanel → Bases de datos → Bases de datos MySQL**, crea la base y su usuario. Anota los **cuatro** datos: nombre de la base (`u123456789_celioh`), usuario, contraseña y host (casi siempre `localhost`).
2. En **phpMyAdmin**, elige la base, ve a **Importar** y sube `api/schema.sql`.

> **¿Ya tenías la base creada con una versión anterior?** Importa en orden las migraciones que te falten de `api/migraciones/`; cada una solo agrega lo nuevo:
> - `001_avisos.sql`: avisos y notificaciones.
> - `002_ficha_y_horarios.sql`: ficha del colaborador y horarios por día.
> - `003_imagenes_unidad_recibos.sql`: avisos con imágenes y por unidad, y recibos de nómina.
> - `004_flujos_animaciones.sql`: flujos automáticos de avisos y animación al abrir un aviso.
> - `005_solicitudes_encuestas.sql`: solicitudes (vacaciones, permisos, incapacidades, justificantes, checadas olvidadas), encuestas y NOM-035, selfie al checar y ubicación falsa.
> - `006_gafete.sql`: gafete virtual (foto, tipo de sangre y contacto de emergencia).
> - `007_roles_empresas.sql`: roles (Administrador / RH), dueño de la plataforma y acceso a varias empresas. Deja como **dueño** a la primera cuenta de administrador que se creó.
>
> Si importas `schema.sql` por primera vez, no hace falta ninguna.

### 2.2 Subdominio con SSL
1. En **hPanel → Dominios → Subdominios**, crea el subdominio (por ejemplo `celioh`) con su carpeta (por ejemplo `Celioh`).
2. En **hPanel → Seguridad → SSL**, comprueba que el subdominio tenga **SSL activo**. Sin HTTPS no funcionan el GPS, el modo sin internet ni las notificaciones.
3. En **hPanel → Avanzado → Configuración de PHP**, elige **PHP 8.2** o mayor.

### 2.3 Subir los archivos a la carpeta del subdominio
La carpeta debe quedar así:
```
Celioh/                  ← carpeta del subdominio
├── index.html, sw.js, config.js, manifest.webmanifest, .htaccess
├── css/  js/  fonts/  img/  vendor/
├── admin/               ← Hub
└── api/                 ← API (con su config.php)
```
- Copia el **contenido** de `app/www/` (sin `runners/`), la carpeta `admin/` y la carpeta `api/`.
- Lo más fácil: sube un ZIP con eso y usa **Extraer** en el Administrador de archivos. Extraer conserva los `.htaccess`, que son indispensables. Si usas FTP, activa la opción de mostrar archivos ocultos.
- No cambies nada en `config.js`: con `API_URL: ''` la app usa sola la carpeta `api/` del mismo sitio.

### 2.4 Crear `api/config.php`
1. Dentro de `api/`, duplica `config.example.php` y nómbralo **`config.php`**.
2. Llena la sección `db` con tus cuatro datos.
3. Deja `webauthn` vacío: Face ID / huella toma el subdominio solo.
4. En `cors_origenes` basta con `https://localhost` (la app Android).
5. `config.php` contiene secretos: **nunca** lo subas a GitHub (ya está en `.gitignore`).

### 2.5 Comprobar
- `https://celioh.tu-dominio.com/api/hora.php` debe responder `{"ok":true,"version":"1.0.0","servidor_ms":…}`.
- `https://celioh.tu-dominio.com/api/config.php` debe dar **403 Forbidden**, lo que confirma que el `.htaccess` protege los secretos.
- `https://celioh.tu-dominio.com/admin/` debe abrir el Hub. Entra con `admin@celioh.demo` / `Celioh2026!`; si entra, la base y la API están bien conectadas.

> Si la app dice «Inicia sesión para continuar» aunque el PIN sea correcto, el servidor no está pasando el encabezado `Authorization`. Revisa que `api/.htaccess` se haya subido.

## 3. Generar las llaves VAPID

Las llaves VAPID permiten mandar notificaciones Web Push al iPhone. Se generan **una sola vez**: si las cambias, cada teléfono tendrá que volver a activar los recordatorios.

**Opción A: con SSH en Hostinger (recomendada).** Activa SSH en **hPanel → Avanzado → Acceso SSH** y ejecuta:
```bash
cd ~/domains/tu-dominio.com/public_html/api
```
```bash
php tools/generar_vapid.php
```
Copia el bloque `'vapid' => [...]` que imprime dentro de `config.php` y cambia `sujeto` por un correo tuyo (`mailto:rh@tu-empresa.com`).

**Opción B: en tu computadora con PHP**, ejecuta el mismo comando desde la carpeta `api/` del repositorio.

**Opción C: con Node**, ejecuta el comando de abajo. Pega `Public Key` en `publica` y `Private Key` en `privada`; el formato es compatible.
```bash
npx web-push generate-vapid-keys
```

Para comprobar, ve a **Hub → Configuración → Notificaciones y servidor**: debe decir «Configurado».

---

## 4. (Opcional) Publicar también en GitHub Pages

Si ya subiste todo al subdominio (sección 2), **puedes saltarte esta sección**. GitHub Pages solo sirve si quieres la app en `https://avlv0119-ai.github.io/Celioh/` con la API en Hostinger.

1. **Dirección de la API:** en GitHub ve a **Settings → Secrets and variables → Actions → Variables** y crea `CELIOH_API_URL` con la dirección completa de tu API (`https://celioh.tu-dominio.com/api`). El workflow la escribe en `config.js` al publicar.
2. **Ajustes en `api/config.php`:**
   ```php
   'cors_origenes' => ['https://avlv0119-ai.github.io', 'https://localhost'],
   'webauthn' => ['rp_id' => 'avlv0119-ai.github.io', 'origenes' => ['https://avlv0119-ai.github.io']],
   ```
   Face ID solo funciona en el dominio donde se activó: si usas los dos sitios, cada colaborador lo activa en el que use.
3. **Publicar:** une la rama a `main` y en **Settings → Pages → Source** elige **GitHub Actions**.

Cada vez que cambies archivos de la app o del Hub, sube la versión en **tres lugares**: `VERSION` en `app/www/config.js`, `VERSION` en `app/www/sw.js` y todas las `?v=` de `admin/index.html`.
- Así los teléfonos descargan la app nueva y el navegador nunca mezcla archivos viejos de su caché con los nuevos.
- La prueba `pruebas/version.test.mjs` revisa que coincidan y que todos los módulos del Hub estén en su lista.

## 5. Configurar el cron del corte de nómina

El día del corte (por defecto jueves), desde la hora del recordatorio (16:00) y antes del corte (20:00, hora de Monterrey), el servidor manda un push a quien tenga checadas pendientes o no haya sincronizado ese día. Se manda **un solo recordatorio por empresa al día**.

1. Ve a **hPanel → Avanzado → Cron Jobs**.
2. Elige **Personalizado**, con frecuencia **cada 15 minutos** (`*/15 * * * *`).
3. En el comando escribe:
   ```
   /usr/bin/php /home/uXXXXXXXXX/domains/tu-dominio.com/public_html/Celioh/api/cron/recordatorio_corte.php
   ```
   Usa la ruta real de tu carpeta. En el Administrador de archivos, entra a `api/cron/` y copia la ruta que aparece arriba; empieza con `/home/u…`.
4. Guarda. El script calcula la hora en la zona de cada empresa, así que no importa la zona horaria del servidor de Hostinger.

**El comando exacto para tu servidor** (con tu ruta real) aparece en **Hub → Configuración → Salud del sistema → Cómo configurar el cron**, con botón para copiar.

**Si el cron no corre** (la Salud del sistema sigue diciendo que nunca ha corrido): muchas veces el cron de Hostinger usa una versión de PHP más vieja que la del sitio. Usa la **opción 2** que muestra el Hub, el cron por dirección web, que usa el mismo PHP que tu sitio:
```
wget -q -O /dev/null "https://tu-sitio/api/cron_web.php?clave=…"
```
La clave sale del servidor (no la compartas). El botón **Correr el cron ahora** del Hub la prueba al momento.

Para probarlo por SSH sin esperar al jueves:
```bash
php ~/domains/tu-dominio.com/public_html/api/cron/recordatorio_corte.php --simular --forzar
```
`--simular` solo muestra a quién le tocaría, sin enviar nada. `--forzar` ignora el día y la hora.

El día y la hora del corte se cambian en **Hub → Configuración → Corte de nómina**.

Este mismo cron también:
- **Respalda la base de datos** una vez al día (se guardan los últimos 14 en `api/archivos/respaldos`, que no se abre desde la web). Los ves y descargas en **Hub → Configuración → Salud del sistema y respaldos**. Para restaurar uno: phpMyAdmin → tu base → Importar → el `.sql.gz`.
- Ejecuta los **flujos de avisos** y deja una marca para que el Hub sepa que el cron está vivo.

Las fotos, PDF y XML (selfies, incapacidades, recibos) viven en `api/archivos`: inclúyela en los respaldos de Hostinger (hPanel → Archivos → Respaldos).

---

## 6. Generar el APK de Android

La app Android es la misma carpeta `app/www`; no hay build de JavaScript.

### 6.1 Requisitos (una vez)
- **Node.js 20 o mayor**.
- **Android Studio** (trae el SDK de Android y Java 21).

**Antes de compilar**, escribe en `app/www/config.js` la dirección completa de tu API (`API_URL: 'https://celioh.tu-dominio.com/api'`). Dentro del APK la app no está en tu subdominio, así que no puede adivinarla.

### 6.2 Crear el proyecto Android (una vez)
```bash
cd app
```
```bash
npm install
```
```bash
npx cap add android
```
```bash
node scripts/configurar-android.mjs
```
```bash
npm run android:iconos
```
- `configurar-android.mjs` agrega los permisos (ubicación, notificaciones, biometría) y la carpeta del motor JavaScript que exige el background runner. Puedes correrlo varias veces sin problema.
- `android:iconos` es opcional: genera los íconos y la pantalla de inicio a partir de `app/assets/`.

### 6.3 Compilar el APK
**Con Android Studio:**
```bash
npx cap open android
```
Después, en el menú, elige **Build → Build App Bundle(s) / APK(s) → Build APK(s)**.

**Desde la terminal:**
```bash
npm run android:apk
```
El APK queda en `app/android/app/build/outputs/apk/debug/app-debug.apk`. Cópialo al teléfono y ábrelo; Android pedirá permitir «instalar apps de origen desconocido».

Para un APK de producción firmado, usa **Build → Generate Signed Bundle / APK** en Android Studio y guarda el `.jks` en un lugar seguro, nunca en el repositorio.

### 6.4 Actualizaciones sin reinstalar (desde la 1.5)
Desde la versión 1.5 la app Android **se actualiza sola**: al abrirla con internet le pregunta a tu servidor si hay una versión nueva, la descarga (revisando cada archivo con su huella) y la usa la siguiente vez que se abre. Así, cada ZIP que subas a Hostinger llega también a Android, sin recompilar ni reinstalar.

- Solo hay que **compilar e instalar el APK una vez** con la 1.5 (trae el plugin nativo que hace la descarga).
- Si una versión nueva no logra arrancar dos veces seguidas, Android **regresa sola** a la que venía en el APK.
- Un APK nuevo siempre usa su propia copia (lo descargado antes se ignora).
- Hay que recompilar solo cuando cambie la parte nativa (permisos, plugins). En ese caso subimos `NATIVO_MIN` en `config.js` y los teléfonos con el APK viejo dejan de recibir actualizaciones en vivo hasta reinstalar.

Si cambias la parte nativa:
```bash
npm run android:sync
```
Luego vuelve a compilar.

### 6.5 Notas de Android
- **Sincronización con la app cerrada.** El background runner corre cada ~15 minutos; es el mínimo que permite Android, y el sistema puede retrasarlo para ahorrar batería. En teléfonos Xiaomi, Huawei, Samsung y Oppo conviene desactivar la optimización de batería de Celioh. (guía por marca: <https://dontkillmyapp.com>).
- **Biometría.** Usa la huella o el reconocimiento facial del sistema (BiometricPrompt). Celioh. nunca recibe la huella ni el rostro.
- **Recordatorios y avisos.** En Android son notificaciones locales del runner, así que no se necesita Firebase. En cada revisión (~15 min), el runner también pregunta si RH mandó avisos nuevos y los muestra como notificación.

---

## 7. Instalar en iPhone

En iPhone, Celioh. es una PWA instalada en la pantalla de inicio. Si alguien la abre en Safari sin instalarla, la app bloquea el checado y muestra la guía:

1. Abre **https://avlv0119-ai.github.io/Celioh/** en **Safari**.
2. Toca **Compartir** (el cuadro con la flecha). En iOS 26, si no lo ves, toca primero **•••**.
3. Elige **Agregar a pantalla de inicio** y luego **Agregar**.
4. Abre Celioh. desde el ícono nuevo e inicia sesión **con internet** la primera vez.
5. En **Perfil**, activa **Face ID** y **Recordatorios** (las notificaciones requieren iOS 16.4 o posterior).

¿Por qué es obligatorio instalarla? Safari puede borrar los datos de sitios no instalados que llevan días sin usarse, y eso perdería checadas guardadas sin internet. Además, en iPhone las notificaciones solo funcionan con la app instalada.

---

## 8. Pasar a producción

**Opción A: usar la empresa DEMO como la tuya** (no requiere SSH). Las contraseñas y PIN de prueba están publicados en este README, así que haz los pasos 1 a 3 **antes** de cargar a tu gente:
1. **Mi cuenta** (menú de tu nombre, arriba a la derecha): pon tu correo real y una contraseña nueva.
2. **Colaboradores:** da de baja a Ana, Bruno, Carla y Diego (DEMO) con **Más → Dar de baja**.
3. **Configuración → Empresa:** escribe el nombre y el código de tu empresa (por ejemplo `asinmex`). El código anterior sigue funcionando para no dejar fuera a nadie.
4. **Configuración → Administradores del Hub:** agrega a las demás personas de RH, cada una con su propio correo.
5. Ajusta o quita las sedes y horarios DEMO, y retira el aviso de bienvenida en **Avisos**.

**Opción B: crear una empresa nueva** con su administrador (por SSH, desde `public_html/api`):
   ```bash
   php tools/crear_empresa.php --codigo=miempresa --nombre="Mi Empresa S.A. de C.V." --correo=rh@miempresa.com --admin="Nombre de RH" --clave="Una-Contraseña-Larga"
   ```
2. Entra al Hub con ese correo y crea, en este orden, **Sedes** (tocando el mapa), **Horarios** (en Configuración) y **Colaboradores**.
3. Cuando ya no necesites la empresa DEMO, desactívala. Así no se borra nada, pero ya nadie puede entrar con ella:
   ```sql
   UPDATE organizaciones SET activo = 0 WHERE codigo = 'demo';
   ```
4. Comparte con tus colaboradores el link que aparece en **Configuración → Empresa** (por ejemplo `https://celioh.tu-dominio.com/?empresa=miempresa`; ya trae el código), o el APK.

¿Un PIN olvidado? En **Hub → Colaboradores → Editar** escribe un PIN nuevo; eso también desbloquea la cuenta. ¿Cambió de teléfono? Usa **Más → Restablecer Face ID / huella**.

---

## 9. Probar en tu computadora

Necesitas PHP 8.1+, MySQL o MariaDB y Node 20+.

1. Crea la base local e importa el esquema:
   ```bash
   mysql -u root -e "CREATE DATABASE celioh CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
   ```
   ```bash
   mysql -u root celioh < api/schema.sql
   ```
2. Crea `api/config.php` con tus datos locales:
   - `cors_origenes`: `['http://localhost:8080']`
   - `webauthn`: `['rp_id' => 'localhost', 'origenes' => ['http://localhost:8080']]`
3. Levanta la app, el Hub y la API:
   ```bash
   bash scripts/servir-local.sh
   ```
   Abre `http://localhost:8080/?empresa=demo` y `http://localhost:8080/admin/`. En localhost, `config.js` apunta solo a la API en el puerto 8090.
4. (Opcional) Genera dos semanas de checadas de ejemplo mediante la API real:
   ```bash
   CELIOH_API=http://127.0.0.1:8090/api node pruebas/generar-datos-demo.mjs
   ```

### Pruebas automáticas
Primero vuelve a cargar la base desde `api/schema.sql`. Después corre:
```bash
CELIOH_API=http://127.0.0.1:8090/api CELIOH_CONFIG=$PWD/api/config.php node --test --test-concurrency=1 "pruebas/*.test.mjs"
```
Son 94 pruebas de la API. Cubren:
- Login y bloqueo de cuentas.
- Idempotencia por UUID.
- Geocerca.
- Antitrampa de hora.
- Corte de nómina.
- Firmas WebAuthn.
- Hub, correcciones y auditoría.
- Avisos: audiencias, lectura y confirmación, retiro y avisos de corrección.
- Ficha del colaborador (validación y duplicados), importación de Excel y horarios por día.
- Aislamiento entre empresas.
- Solicitudes y saldo de vacaciones, prenómina, encuestas y NOM-035, selfie y ubicación falsa, salud y respaldos, gafete virtual.

Pruebas de punta a punta con Playwright (necesitan `npm i -D playwright`):
```bash
node pruebas/app.e2e.cjs ./capturas
```
```bash
node pruebas/hub.e2e.cjs ./capturas
```
- `app.e2e.cjs` revisa checar en línea, sin internet, recargar sin señal, el envío al volver la señal, el rechazo fuera del radio, los avisos (incluida la lectura sin señal) y la pantalla de instalación del iPhone.
- `hub.e2e.cjs` revisa el login, los KPIs, filtros, el ajuste auditado, el Excel, las altas, el mapa y el envío de avisos.
- `ficha.e2e.cjs` revisa el editor de horarios, la importación de un Excel real con tus columnas, la ficha y la exportación.
- `gafete.e2e.cjs` (`node pruebas/gafete.e2e.cjs ./capturas foto.jpg`) revisa la foto y los datos del gafete en el Hub, la impresión a tamaño credencial, el gafete en la app (reloj, reverso, sin internet) y la página de verificación del QR.
- `v15.e2e.cjs` revisa solicitudes (app → Hub → app), encuestas, la selfie al checar (con una cámara simulada), la prenómina con su Excel y la salud del sistema.

La lista de pruebas manuales en teléfonos reales está en **[PRUEBAS.md](PRUEBAS.md)**.

---

## 10. Cómo funciona

### Checar (un toque)
1. **Identidad.** Si el colaborador activó Face ID o huella, se le pide en ese momento. En iPhone se usa WebAuthn: la firma queda atada a esa checada exacta y el servidor la verifica al sincronizar, aunque se haya checado sin internet. Si cancela, se usa el PIN, verificado en el teléfono contra un hash PBKDF2.
2. **Ubicación.** Se lee el GPS, que funciona sin datos. Si la precisión es peor de 100 m, la app avisa y sigue intentando. Después de 25 s, el colaborador puede reintentar o registrar con esa precisión, que queda guardada.
3. **Geocerca.** Los colaboradores **de sitio** solo pueden checar dentro del radio de su sede (fórmula de Haversine); fuera del radio no se guarda nada. Los de **home office** checan desde cualquier lugar y también se guarda su ubicación.
4. **Guardar.** La checada se guarda primero en **IndexedDB** con:
   - UUID generado en el teléfono, colaborador y tipo.
   - Hora del dispositivo, `performance.now()` y ancla de hora.
   - Latitud, longitud y precisión.
   - Si estaba dentro del radio y su estado (`pendiente`).
5. **Enviar.** Se manda en un solo POST con todas las pendientes. La pantalla solo dice «Confirmada» si el servidor la confirmó; si no, dice «Guardada en el teléfono · pendiente de envío».

### Cola de sincronización
- **Cuándo se envía:** al abrir la app, al recuperar la conexión (evento `online`), después de cada checada y cada minuto mientras haya pendientes.
- **Chrome/Android web:** además usa Background Sync desde el service worker.
- **App Android:** la app copia la cola al background runner, que la envía cada ~15 min aunque la app esté cerrada (no puede leer IndexedDB). `@capacitor/network` dispara el envío al volver la señal.
- **iPhone:** no permite sincronizar en segundo plano. Por eso hay un **banner rojo** permanente con las checadas sin enviar y un **push** el día del corte.
- **Nunca duplica:** el servidor ignora los UUID repetidos, así que reenviar la cola (desde la app, el runner o el service worker) no crea checadas dobles.

### Antitrampa de hora
Cada respuesta del servidor deja un «ancla»: la hora del servidor, la del teléfono y `performance.now()`. La app también recuerda la hora más alta que ha visto. Al sincronizar, el servidor **marca como sospechosa** (nunca rechaza) una checada si pasa alguna de estas seis cosas:
1. Su hora está en el futuro.
2. El reloj del teléfono está desfasado más de la tolerancia (5 min por defecto).
3. Su hora es anterior al último contacto con el servidor.
4. Con la app abierta, la hora no cuadra con el tiempo transcurrido de `performance.now()`.
5. El reloj cambió entre el último contacto y el envío.
6. El reloj retrocedió respecto a la hora más alta vista.

El motivo queda escrito en la checada y se ve en el Hub.

### Corte de nómina
- Se configura en el Hub; por defecto es el jueves a las 20:00, America/Monterrey.
- Cada checada guarda el corte que cierra su periodo. Si llega al servidor después de ese corte, conserva su fecha y hora original y se marca **fuera de corte**.

### Correcciones y auditoría
- La checada original **nunca se modifica**. Ajustar, anular o agregar una checada olvidada crea una corrección versionada, con motivo obligatorio.
- Todo cambio en el Hub queda en **Auditoría**: quién, qué, cuándo, motivo, antes y después.

### Colaboradores y horarios
**Ficha del colaborador** (Hub → Colaboradores → Editar). Por secciones:
- **Datos laborales:** unidad, puesto, departamento, fecha de ingreso, y salario con su periodo (diario, semanal, quincenal o mensual).
- **Identificación:** NSS (11 dígitos), RFC (13) y CURP (18).
- **Contacto y domicilio:** correo, celular (10 dígitos), calle, número, colonia y CP (5).

Los formatos se validan y se normalizan:
- RFC y CURP se guardan en mayúsculas, sin espacios.
- El NSS y el CP recuperan el cero inicial que quita Excel.
- Al celular se le quita el +52.

Si una CURP, RFC o NSS ya pertenece a otro colaborador activo, el Hub lo avisa. Salario, NSS, RFC, CURP y domicilio **solo los ve el administrador**; la app del colaborador solo muestra su puesto, unidad y fecha de ingreso.

**Importar desde Excel** (Hub → Colaboradores → Importar Excel):
1. Sube tu archivo (`.xlsx`, `.xls` o `.csv`). Se reconocen las columnas `UNIDAD`, `N° EMPLEADO`, `NOMBRE`, `PUESTO`, `SALARIO`, `FECHA DE INGRESO`, `NSS`, `RFC`, `CURP`, `CORREO ELECTRONICO`, `CELULAR`, `CALLE`, `NUMERO`, `COLONIA` y `CP`, en cualquier orden y aunque haya títulos arriba. Hay una plantilla descargable.
2. Elige qué se aplica a los nuevos:
   - Modalidad.
   - Sede (o «usar la UNIDAD si se llama igual que una sede»).
   - Horario.
   - Si el salario del archivo es diario, semanal, quincenal o mensual.
3. Revisa la vista previa: nuevos, actualizaciones y errores fila por fila.
4. Importa:
   - Si el N° de empleado ya existe, se actualiza su ficha; las celdas vacías no borran datos.
   - A cada nuevo se le genera un **PIN de 4 dígitos**, que descargas en un Excel para entregarlo. Se muestra una sola vez.

**Colaboradores de sitio sin sede.** Se pueden guardar (a mano o al importar) aunque todavía no existan sus sedes:
- Quedan marcados «Sin sede: no puede checar». Su app les pide hablar con RH y no los deja checar, porque sin sede no hay geocerca.
- Al importar, la vista previa lista las UNIDADES que no se llaman igual que ninguna sede. Si creas esas sedes con el mismo nombre y vuelves a importar el archivo, se asignan solas.
- O usa **Colaboradores → Asignar sede**: eliges una sede por cada UNIDAD y se asigna a todos de un jalón. El Inicio del Hub avisa mientras haya alguien sin sede.

**Exportar** genera un Excel con las mismas columnas, más departamento, modalidad, sede, horario y estado. Se puede volver a importar.

**Horarios** (Hub → Horarios): editor semanal donde cada día laboral tiene su entrada, salida y minutos de comida. Ejemplos:
- Lunes a viernes de 9 a 18 con 60 min de comida, y sábado de 9 a 14 sin comida.
- Si la salida es antes que la entrada, el turno termina al día siguiente (nocturno).

La puntualidad, las horas esperadas, el estado de hoy en el Hub y «Mi horario» en la app usan el turno de cada día.

### Avisos y notificaciones
- **Hub → Avisos → Nuevo aviso:**
  - Título y mensaje.
  - A quién: todo el equipo, una sede, una **unidad**, un departamento o personas específicas (con buscador). El Hub muestra en vivo cuántos lo recibirán.
  - Hasta **4 imágenes** (carteles, fotos, menús). El Hub las achica antes de subirlas y el servidor las vuelve a guardar sin metadatos (por ejemplo, sin la ubicación GPS de la foto). En la app se ven en la bandeja y en grande al abrir el aviso, también sin internet una vez descargadas; en Android la notificación muestra la imagen.
  - Importancia: normal o importante.
  - Opcional: pedir confirmación de «Enterado».
  - Vigencia: sin vencimiento, 1, 7 o 30 días.
  - Notificación al teléfono.
  - Una vista previa muestra cómo se verá en la app.
- **Destinatarios:** se fijan al enviar, así hay acuse por persona y los colaboradores nuevos no reciben avisos viejos.
- **En la app:**
  - Una campana con contador lleva a la bandeja.
  - Los avisos importantes o pendientes de confirmar aparecen en Inicio.
  - La bandeja se guarda en el teléfono. «Leído» y «Enterado» funcionan sin señal y se registran al sincronizar.
- **Notificación al teléfono:**
  - **iPhone:** Web Push a quien activó «Recordatorios» en su perfil. Al tocarla, abre el aviso.
  - **Android:** el runner revisa los avisos nuevos cada ~15 min y los notifica.
  - El envío es en paralelo, así que un aviso a cientos de personas no tarda minutos.
- **En el Hub, por cada aviso:**
  - Leído por *N de M* y, si aplica, confirmado por *N de M*.
  - El detalle por persona.
  - **Recordar**: notifica de nuevo solo a quien no lo ha leído o confirmado.
  - **Retirar**: deja de verse en los teléfonos y se conservan las lecturas.
  - Todo queda en Auditoría.
- **Avisos automáticos:** cuando RH ajusta, anula o agrega una checada, el colaborador recibe un aviso con el cambio y el motivo. Se ven en la pestaña «Automáticos».

### Flujos automáticos de avisos (Hub → Avisos → Flujos)
Avisos que se mandan solos. Hay plantillas listas para empezar:
- **Bienvenida a nuevo ingreso:** una serie de avisos (hasta 10), cada uno en un día contado desde la **fecha de ingreso** de cada persona; si no tiene fecha, cuenta desde su alta en Celioh. Ejemplo: día 0 «¡Bienvenido!», día 1 «Cómo checar» y día 7 «Tu primera semana».
- **Recurrente:** un aviso todos los días, cada semana (un día) o cada mes (del 1 al 28), a la hora elegida.
- Para todo el equipo, una sede, una unidad o un departamento. Cada aviso del flujo puede llevar imágenes, animación, «Importante» y «Enterado».
- En el título y el mensaje, `{nombre}` se cambia por el nombre de la persona y `{empresa}` por el de la empresa.

**Cómo se envían:**
- Nunca se manda lo que tocaba antes de activar el flujo, salvo que marques «Incluir a quienes ingresaron en los últimos 7 días». Al reanudar un flujo en pausa, tampoco se manda lo que tocó durante la pausa.
- Cada aviso llega **una sola vez** por persona (bienvenida) o por fecha (recurrente), aunque varios procesos revisen al mismo tiempo.
- Revisan qué toca: el cron (cada 15 min; el mismo de `recordatorio_corte.php` ya lo hace), el Hub al abrir Avisos y la app de cada persona al pedir su bandeja.
- Sin cron, la bienvenida llega igual cuando la persona abre la app, pero la notificación al teléfono y los recurrentes a su hora necesitan el cron.
- Prueba sin esperar: `php api/cron/flujos.php --empresa=demo --ahora=2026-12-01T15:00Z`.

### Animaciones
- Cualquier aviso (o aviso de un flujo) puede abrirse con una animación pequeña: 👋 bienvenida, 🎉 celebración (confeti), ✨ destellos o 🚀 cohete. El Hub la muestra en la vista previa.
- La app y el Hub tienen transiciones suaves al cambiar de pantalla, al abrir hojas y diálogos, y en las listas.
- Todo se apaga si el teléfono o la computadora tienen activado «Reducir movimiento».
- **Animación al abrir la app**: solo el logo: el punto de «Celioh.» aparece al centro, vuela a su lugar mientras se escribe la marca y la pantalla se levanta (~1 s). La app carga por debajo, así que no se pierde tiempo. Sale completa la primera vez del día; después, una versión corta (~½ s). Con «Reducir movimiento» no hay animación.
- **Sin zoom en la app** (iPhone y Android): no se puede pellizcar ni hacer doble toque para acercar; si algo llega a acercar la pantalla, vuelve sola a su tamaño. El tamaño de letra del teléfono se sigue respetando. Se aplica al subir la actualización (iPhone/navegador) y al recompilar el APK (Android).

### Recibos de nómina
**Celioh no timbra.** Timbrar un CFDI de nómina solo lo puede hacer un PAC autorizado por el SAT, y todos cobran por timbre. Celioh guarda y muestra los recibos que **ya timbró** tu sistema de nómina o tu contador.

- **Hub → Recibos de nómina → Subir recibos:**
  - Elige todos los XML y PDF a la vez.
  - Cada PDF se une con su XML por el mismo nombre de archivo o por su folio fiscal (UUID).
  - La revisión previa lee cada XML (CFDI 4.0 o 3.3 con complemento de nómina 1.2 y timbre fiscal) y lo asigna al colaborador por **RFC**, luego **CURP** y luego **N° de empleado**.
  - Muestra qué está listo, qué ya estaba (no se duplica), qué tiene errores (no es de nómina, no está timbrado, no hay colaborador…) y qué PDF sobra.
  - Al subir, se avisa a cada colaborador con «Ya está tu recibo de nómina» (bandeja y notificación).
- **En el Hub, por fecha de pago:** recibos, cuántos lo abrieron, cuántos confirmaron de recibido y el total neto. Puedes ver el PDF, descargar el XML o **Quitar** un recibo (por ejemplo, si se canceló ante el SAT); queda en Auditoría con el motivo y, si lo vuelves a subir, se restaura.
- **En la app (Perfil → Recibos de nómina):**
  - Neto, periodo, percepciones, deducciones y folio fiscal; la lista se ve también sin internet.
  - **Ver PDF** y **Descargar XML** (con internet).
  - **Confirmo que recibí mi recibo**: RH ve la fecha del acuse.
- **Privacidad:** cada colaborador solo ve los suyos. Los archivos se guardan en una carpeta que la web no puede abrir (`api/archivos/`, o la que pongas en `almacen` de `config.php`; mejor si está fuera de `public_html`). Se descargan con un enlace firmado que vence en 15 minutos.
- **Respaldo:** incluye la carpeta de archivos en tus respaldos, además de la base de datos.

### Solicitudes y vacaciones (Hub → Solicitudes)
- Desde la app (**Inicio → Vacaciones y permisos** o **Perfil**) cada quien pide: **vacaciones**, **permiso** (días u horas), **incapacidad** (con foto del papel del IMSS), **justificante** (retardo, falta o salida temprano) u **olvidé checar**.
- La app calcula los días laborables según su horario y sin festivos de ley («Son 4 días laborables; Navidad no cuenta»).
- RH aprueba o rechaza (el rechazo pide motivo) y a la persona le llega un aviso con la respuesta. Al aprobar una checada olvidada, la checada se agrega sola a su historial (marcada «agregada por RH»). Un permiso se marca con o sin goce de sueldo.
- **Registrar ausencia**: RH captura lo que le entregan en papel (queda aprobado).
- **Saldo de vacaciones (LFT art. 76, reforma 2023)**: 12 días el primer año, 14 el segundo… 22 del 6.º al 10.º y +2 cada 5 años. Celioh suma los días en cada aniversario a partir de la fecha en que empiezan a usarlo; el saldo que cada persona traía se captura una vez con **Capturar saldos** (plantilla de Excel). También hay ajustes manuales con motivo.
- Festivos de ley (art. 74) incluidos: 1 ene, 1.er lunes de feb, 3.er lunes de mar, 1 may, 16 sep, 3.er lunes de nov, 25 dic y el 1 oct de cada seis años. Los días propios de la empresa se agregan en Configuración.

### Prenómina (Hub → Prenómina)
Por persona y periodo (por defecto, el último corte cerrado): días programados y trabajados, faltas (y justificadas), retardos y minutos, horas trabajadas, **horas extra dobles y triples** (LFT 66–68: las primeras 9 de cada semana dobles, el resto triples, desde un mínimo configurable), descansos y festivos trabajados, domingos trabajados (prima dominical), vacaciones, permisos con y sin goce, incapacidad y jornadas sin salida. Se exporta a Excel con tres hojas (Prenómina, Por día y Notas) para tu contador. **Celioh no calcula montos**: entrega los conceptos.

### Encuestas y NOM-035 (Hub → Encuestas)
- Plantillas: **NOM-035 Guía de referencia I** (acontecimientos traumáticos severos), **clima laboral** (anónima) y **confirmar asistencia**; o en blanco (sí/no, opción, varias, escala 1–5, texto).
- Llegan a la app como aviso (con notificación) y se contestan ahí. Las preguntas condicionales aparecen solas (en la Guía I, las secciones II a IV solo si contestó «sí» en la I).
- En las **anónimas** no se guarda quién contestó qué (ni la hora) y los resultados se muestran desde 3 respuestas.
- La **Guía I** nunca es anónima: el Hub lista a quién canalizar a valoración clínica según el criterio de la norma. Las Guías II y III (riesgo psicosocial) no están incluidas todavía.
- Resultados con barras, promedio y comentarios; exportación a Excel; recordatorio a quien falta; cerrar y reabrir.

### Selfie al checar y ubicación falsa
- **Selfie**: se activa por sede (Hub → Sedes → «Pedir selfie al checar») y para home office en Configuración. La app abre la cámara frontal en el flujo de checar; la foto (480 px) viaja con la checada (también sin internet) y solo RH la ve en el detalle de la checada. Si no hay cámara o permiso, se puede seguir sin foto y la checada queda marcada para revisión. **Antes de activarla, avisa a tu equipo (aviso de privacidad).**
- **Ubicación falsa**: en Android, la app pregunta al sistema si la ubicación viene de una app de GPS falso y la checada queda marcada. En todas las plataformas, el servidor marca las **ubicaciones imposibles** (más de 5 km a más de 200 km/h desde la checada anterior) y la precisión de 0 m.

### Gafete virtual (app → botón «Gafete» en Inicio o Perfil → Mi gafete)
- Credencial con foto, nombre, puesto, área, número de empleado, año de ingreso y tipo de sangre; al tocarla se voltea y muestra el **contacto de emergencia** (con botón para llamar).
- **QR de verificación** (en la app: botón **Mostrar QR**, o tocar el QR, lo abre en grande y en blanco y negro para que la cámara lo lea fácil): quien lo escanea (guardia, cliente) abre una página que dice «Colaborador activo» con su foto, nombre y puesto. Deja de valer si la persona se da de baja o si RH **repone** el gafete (por ejemplo, si perdió el teléfono). No muestra NSS, domicilio ni el contacto de emergencia.
- **Contra capturas de pantalla**: reloj con segundos y un brillo que recorre la tarjeta; una foto no se mueve.
- **Sin internet**: se guarda en el teléfono. Quien escanea el QR sí necesita internet.
- **En el Hub**: la ficha del colaborador tiene la sección «Gafete y emergencias» (foto, tipo de sangre, contacto). La foto se recorta cuadrada y se le quitan los metadatos. En la tabla, el ícono de gafete abre la vista previa con **Imprimir** (frente y reverso a tamaño credencial, 54 × 85.6 mm) y **Reponer**.
- El Excel de colaboradores importa y exporta «TIPO DE SANGRE», «CONTACTO DE EMERGENCIA» y «TELEFONO DE EMERGENCIA».

### Salud del sistema (Hub → Configuración, y aviso en Inicio)
Revisa que el cron corra, que haya respaldos recientes, que nadie use la contraseña de la demo, que no queden colaboradores DEMO, que las notificaciones y la clave `secreto` estén configuradas.

### Roles y varias empresas
Cada cuenta del Hub tiene un **rol** en cada empresa:

| | Administrador | Recursos Humanos (RH) |
|---|---|---|
| Inicio, asistencia y correcciones de checadas | ✅ | ✅ |
| Solicitudes, saldos de vacaciones y prenómina | ✅ | ✅ |
| Colaboradores (ficha, importar, gafete) y horarios | ✅ | ✅ |
| Avisos, flujos, encuestas y recibos de nómina | ✅ | ✅ |
| Sedes | ✅ crear y cambiar | solo ver |
| Configuración de la empresa (corte, políticas, código) | ✅ | ❌ |
| Cuentas del Hub (dar de alta, roles) | ✅ | ❌ (solo «Mi cuenta») |
| Salud del sistema, respaldos y auditoría | ✅ | ❌ |

Los permisos se revisan en el servidor (no basta con esconder el menú). Siempre debe quedar al menos un administrador en cada empresa, y nadie puede cambiar su propio rol.

**Varias empresas:** una misma cuenta (mismo correo y contraseña) puede tener acceso a varias empresas, con un rol distinto en cada una. Para dar acceso, en **Configuración → Administradores** de esa empresa da de alta su correo: si ya tiene cuenta en otra empresa, no se crea otra, solo se le da acceso. Quien tiene varias ve el **selector de empresa** en el encabezado y la página **Mis empresas**.

**Dueño de la plataforma:** ve todas las empresas, entra a cualquiera como administrador, crea empresas nuevas (**Mis empresas → Nueva empresa**, con su primer administrador) y puede dar este acceso a otra cuenta (**Dueños**). La migración 007 deja como dueño a la primera cuenta que se creó.

**Mis empresas:** cómo va cada empresa hoy (checaron, trabajando, en comida, por revisar, solicitudes) y las **checadas de todas las empresas juntas**, con filtros por fecha, empresa y persona, y exportación a Excel.

### Empresa y administradores
- **Código de empresa** (Configuración → Empresa): es lo que tus colaboradores escriben al iniciar sesión.
  - Solo minúsculas, números o guion, y no puede repetirse con otra empresa.
  - Al cambiarlo, el anterior se sigue aceptando: así no se quedan fuera los teléfonos que renuevan su sesión ni los links viejos. Cada teléfono guarda el código nuevo la siguiente vez que abre la app con internet.
- **Administradores del Hub** (Configuración): todos tienen acceso completo a la empresa y cada quien entra con su correo.
  - Al crear uno, el Hub muestra sus datos de acceso para copiarlos; la contraseña no se vuelve a mostrar.
  - **Editar** permite poner una contraseña nueva, lo que cierra sus sesiones abiertas.
  - **Desactivar** le quita el acceso de inmediato y conserva su historial. No puedes desactivarte a ti mismo.
  - Si alguien se bloquea por intentos fallidos, aparece **Desbloquear**.
- **Mi cuenta** (menú de tu nombre): cambia tu nombre, correo o contraseña. Para cambiar el correo o la contraseña pide la actual, y cierra tus otras sesiones.
- Todo queda en **Auditoría** (sin contraseñas).

### Multiempresa
- Cada tabla lleva `organizacion_id` y la API filtra siempre por la empresa del token, nunca por un parámetro del navegador.
- La prueba automática «aislamiento» comprueba que un administrador de otra empresa no puede ver ni tocar datos ajenos.

---

## 11. Seguridad

- **PINs y contraseñas:** se guardan con `password_hash`. Hay bloqueo de 15 min tras 5 intentos fallidos y el mensaje de error es el mismo para empresa, número o PIN incorrectos.
- **Consultas:** siempre con **PDO y sentencias preparadas** (sin emulación).
- **Tokens:** son 32 bytes aleatorios y en la base solo se guarda su SHA-256. Los de colaborador vencen a los 30 días y se renuevan al sincronizar; los de administrador vencen a las 8 horas.
- **CORS:** solo acepta orígenes de la lista blanca de `config.php`.
- **Secretos:** la base y las llaves VAPID viven solo en `config.php` (en `.gitignore`), y el `.htaccess` bloquea `lib/`, `cron/`, `tools/` y `config.php`.
- **Archivos privados:** selfies, incapacidades, recibos y respaldos viven en `api/archivos` (bloqueada desde la web). Se abren con enlaces firmados que vencen en 15 minutos; una selfie solo la abre un administrador de esa empresa. Las imágenes se recodifican (sin metadatos ni GPS).
- **Encuestas anónimas:** no guardan quién contestó qué ni la hora (solo el día) y no muestran resultados con menos de 3 respuestas.
- **Respaldos:** no incluyen los tokens de sesión; si en el servidor hay varias empresas, un administrador de empresa no puede descargarlos.
- **Ubicación:** solo se toma al checar; no hay rastreo continuo.
- **Biometría:** la del propio teléfono. Celioh. nunca recibe ni guarda rostros ni huellas.
- **Hub:** la sesión del administrador vive en `sessionStorage` y se borra al cerrar la pestaña.

No afirmamos cumplimiento legal (LFPDPPP, NOM-035, etc.) sin una revisión específica. Publica un aviso de privacidad que mencione la ubicación al checar.

---

## 12. Limitaciones conocidas y siguientes fases

**Limitaciones conocidas:**
- **GPS y fraude:** el GPS no garantiza que no haya fraude. Android avisa de las apps de GPS falso y el servidor detecta saltos imposibles, pero en iPhone y en el navegador una ubicación simulada con cuidado puede pasar. La selfie por sede ayuda donde importa.
- **`performance.now()`:** se reinicia al cerrar la app. Si alguien adelanta el reloj, checa sin señal y luego lo regresa antes de sincronizar, solo se detecta si la app siguió abierta o si hubo un contacto posterior con el servidor.
- **Fuentes externas:** Open-Meteo (clima) y Nominatim (búsqueda de direcciones en el Hub) son servicios gratuitos con límites de uso. Si fallan, la checada y el mapa siguen funcionando.
- **Logo:** está trazado a partir de **Utendo** (LyonsType, comercial). Los archivos de la fuente **no** se incluyen en el repositorio.
- **iOS:** no permite sincronización en segundo plano en PWAs; por eso existen el banner rojo y el push del corte.

**Siguientes fases** (fuera de esta entrega, según la especificación):
- Avisos programados (enviar en una fecha futura) y avisos con archivos adjuntos.
- Tiempo extra autorizado previamente y turnos rotativos o flexibles.
- NOM-035 Guías II y III (riesgo psicosocial y entorno organizacional).
- Roles de supervisor, RRHH y nóminas, más el superadministrador Nembo.
- Importar colaboradores desde CSV o Excel.
- Reportes en PDF.
- Modo oscuro.
