# Pruebas manuales de Celioh.

Hazlas en teléfonos reales, con la API en Hostinger y la app publicada (ver [README](README.md)). Marca cada casilla al terminar.
Usa los datos DEMO: empresa `demo`; Carla **2001 / 3456** (sitio, 150 m) y Ana **1001 / 1234** (home office).

**Antes de empezar:** en el Hub, edita **Oficina Centro (DEMO)** y colócala tocando el mapa **donde estás tú**, con radio de 150 m. Así podrás probar «dentro» y «fuera» del radio.

---

## A. Las cuatro pruebas principales

### 1. Checar sin internet
**iPhone** (app instalada) y **Android** (APK):
- [ ] Inicia sesión con internet como Carla (2001 / 3456).
- [ ] Activa el **modo avión** (puedes dejar el Wi-Fi apagado y el GPS encendido).
- [ ] Cierra la app por completo y vuelve a abrirla. **Esperado:** abre normal, sin pantalla de error, y el indicador dice «Sin conexión».
- [ ] Toca **Registrar entrada**. **Esperado:**
  - Pide Face ID / huella (si lo activaste), luego obtiene la ubicación.
  - Termina con «Entrada guardada» y la insignia lavanda **«Guardada en el teléfono · pendiente de envío»**.
  - Nunca dice «Confirmada».
- [ ] **Esperado:** aparece el **banner rojo** «Tienes 1 checada sin enviar. Conéctate a internet.» en todas las pestañas.
- [ ] Registra también **Salir a comer**. **Esperado:** el banner dice «2 checadas» y en «Registros de hoy» ambas dicen «Pendiente de envío».
- [ ] En el Hub (otra computadora con internet), **Asistencia**. **Esperado:** esas checadas **todavía no** aparecen.

### 2. Sincronizar al volver la señal
- [ ] Quita el modo avión con la app **abierta**. **Esperado:**
  - En pocos segundos aparece «2 checadas enviadas».
  - El banner rojo desaparece.
  - Los registros cambian a **«Confirmada»**.
- [ ] Repite con la app **cerrada**:
  - Haz 1 checada sin señal y cierra la app. Quita el modo avión y **no abras** la app.
  - **Android:** espera ~15 a 30 min (background runner). **Esperado:** la checada aparece en el Hub sin haber abierto la app.
  - **iPhone:** iOS no permite enviar en segundo plano. **Esperado:** se envía en cuanto abres la app.
- [ ] En el Hub → **Asistencia**. **Esperado:**
  - Están las checadas con la **hora en que se tomaron** (no la hora de envío).
  - En el detalle, «Recibida en el servidor» muestra la hora real de llegada.
- [ ] **Sin duplicados:** sin señal, toca **Perfil → Sincronizar ahora** varias veces y luego conéctate. **Esperado:** cada checada aparece **una sola vez** en el Hub.

### 3. Intentar checar fuera del radio
- [ ] Como Carla (sitio), aléjate más de 150 m de la sede, o en el Hub mueve la sede a otro lugar y en la app toca **Perfil → Sincronizar ahora**.
- [ ] Toca **Registrar entrada**. **Esperado:**
  - Aparece «Estás fuera de tu zona de trabajo», con la distancia y el radio permitido.
  - Dice «No se guardó ninguna checada» y no aparece nada pendiente.
- [ ] Prueba lo mismo **sin internet**. **Esperado:** el bloqueo funciona igual, porque la sede y su radio quedaron guardados en el teléfono.
- [ ] Inicia sesión como Ana (home office) en ese mismo lugar. **Esperado:**
  - Sí puede checar.
  - En el Hub la checada trae ubicación y distancia, sin la marca «Fuera de radio».

### 4. Instalar en iPhone
- [ ] Abre la URL de la app en **Safari** sin instalarla. **Esperado:**
  - Pantalla «Instala Celioh. en tu iPhone» con 2 pasos ilustrados y flechas animadas.
  - **No** aparece el login ni hay forma de checar.
- [ ] Sigue los pasos: **Compartir → Agregar a pantalla de inicio → Agregar**.
- [ ] Abre desde el ícono. **Esperado:** abre a pantalla completa (sin la barra de Safari), con el login.
- [ ] Inicia sesión. En **Perfil**, activa **Face ID** y **Recordatorios**. **Esperado:** iOS pide permiso para notificaciones y Face ID; los interruptores quedan encendidos.
- [ ] En el Hub → **Configuración → Notificación de prueba**, envíasela a esa persona. **Esperado:** llega la notificación al iPhone; al tocarla, abre Celioh.

---

## B. Pruebas complementarias

### Antitrampa de hora
- [ ] Con internet, abre la app (eso deja el ancla de hora). Activa el modo avión.
- [ ] En el teléfono, desactiva «Fecha y hora automáticas» y atrasa el reloj 1 hora.
- [ ] Checa, vuelve a poner la hora automática y conéctate. **Esperado:**
  - En el Hub la checada aparece **«Sospechosa»** (no se rechaza).
  - El motivo dice, por ejemplo, «Hora anterior al último contacto con el servidor».

### Corte de nómina
- [ ] En **Hub → Configuración**, pon el corte **hoy**, unos minutos después de la hora actual.
- [ ] Sin internet, checa **antes** del corte. Conéctate **después** del corte. **Esperado:**
  - La checada conserva su hora original y aparece **«Fuera de corte»**.
  - El filtro «Fuera de corte» de Asistencia la muestra.
- [ ] Recordatorio push:
  - Configura el recordatorio unos minutos en el futuro.
  - Deja un colaborador sin sincronizar ese día.
  - Espera a que corra el cron. **Esperado:** le llega «Hoy es el corte de nómina» una sola vez.

### Jornada y acciones válidas
- [ ] Sin jornada iniciada. **Esperado:** solo aparece «Registrar entrada».
- [ ] En jornada. **Esperado:** aparecen «Salir a comer» y «Registrar salida»; se puede salir sin comer.
- [ ] En comida. **Esperado:** aparece «Regresar de comer».
- [ ] Toca dos veces seguidas la misma acción. **Esperado:** la app pide confirmar «Ya registraste… ¿registrar otra vez?».
- [ ] Como Diego (turno nocturno 22:00–06:00), checa entrada en la noche y salida en la madrugada. **Esperado:** las horas cuentan completas en el día de la entrada.

### Sesión
- [ ] En el Hub, en el colaborador, usa **Más → Cerrar sus sesiones**. Luego checa sin internet y conéctate. **Esperado:**
  - Aparece «Tu sesión venció. Ingresa tu PIN…».
  - Al escribir el PIN, se envían las checadas guardadas.
- [ ] Intenta **Cerrar sesión** con checadas pendientes. **Esperado:** no lo permite y explica por qué.
- [ ] PIN incorrecto 5 veces. **Esperado:** bloqueo de 15 minutos. En el Hub, «Desbloquear» lo libera.

### Hub
- [ ] **Colaboradores:** alta de uno de sitio **sin sede**. **Esperado:**
  - Se guarda con el aviso «no podrá checar hasta que le asignes una».
  - En la lista aparece «Sin sede: no puede checar». En su app sale un banner y al tocar «Registrar entrada» dice «No tienes sede asignada».
  - Asígnale sede: al volver a abrir la app ya puede checar.
- [ ] **Sedes:** crea una sede tocando el mapa y ajusta el radio. **Esperado:** el círculo cambia en vivo.
- [ ] **Asistencia → detalle:** ajusta la hora con motivo. **Esperado:**
  - La fila dice «Corregida» y muestra la hora original.
  - En **Auditoría** aparece el cambio con antes y después.
- [ ] **Anular** una checada. **Esperado:** deja de contar en horas y en el Excel queda como «Anulada».
- [ ] **Exportar a Excel** con filtros. **Esperado:** el archivo trae las hojas «Checadas» y «Jornadas» (horas por colaborador y día).
- [ ] Inicia sesión con un administrador de **otra empresa**. **Esperado:** no ve colaboradores ni checadas de la empresa DEMO.

### Avisos y notificaciones
- [ ] En el Hub → **Avisos → Nuevo aviso**, elige «Una sede» (Oficina Centro), «Importante» y «Pedir confirmación de enterado». **Esperado:** el contador dice cuántos lo recibirán y la vista previa refleja el texto.
- [ ] Envíalo con «Enviar notificación al teléfono». **Esperado:**
  - **iPhone** (con Recordatorios activos): llega la notificación con «⚠» y al tocarla abre el aviso.
  - **Android:** llega como notificación en la siguiente revisión (~15 min), aunque la app esté cerrada.
- [ ] Un colaborador de **otra sede**. **Esperado:** no lo ve.
- [ ] En la app de Carla. **Esperado:** la campana muestra el contador y el aviso aparece destacado en Inicio. Al tocar «Enterado», el Hub muestra «Confirmado por 1».
- [ ] **Sin señal:** abre la bandeja, lee un aviso y luego conéctate. **Esperado:** en el Hub aparece como leído.
- [ ] **Recordar.** **Esperado:** solo reciben la notificación quienes no lo han confirmado.
- [ ] **Retirar.** **Esperado:** desaparece de los teléfonos al sincronizar.
- [ ] Corrige una checada de Carla en Asistencia. **Esperado:** le llega el aviso «RH ajustó una de tus checadas» con el motivo.

### Avisos con imágenes y por unidad
- [ ] **Hub → Avisos → Nuevo aviso:** agrega 2 fotos del celular y elige «Una unidad». **Esperado:**
  - Las fotos aparecen como miniaturas y en la vista previa.
  - El contador dice cuántos de esa unidad lo recibirán.
- [ ] Envíalo. **Esperado:** solo lo ven los de esa unidad; en su app la bandeja muestra las miniaturas y, al abrirlo, las imágenes en grande.
- [ ] Abre ese aviso una vez con internet y luego en modo avión. **Esperado:** las imágenes se siguen viendo.
- [ ] Intenta subir un archivo que no sea imagen (PDF, SVG). **Esperado:** no lo acepta.

### Flujos y animaciones
- [ ] **Hub → Avisos → Flujos → Bienvenida a nuevo ingreso.** Cambia la hora a 2 minutos después de ahora y actívalo. Da de alta a alguien con fecha de ingreso de hoy. **Esperado:**
  - A esa hora le llega «¡Bienvenido a …, <su nombre>!» con la mano que saluda.
  - Al día siguiente le llega «Cómo registrar tu entrada».
  - Nadie más lo recibe y no se repite.
- [ ] **Recordatorio cada semana:** elige hoy y una hora cercana. **Esperado:** llega una vez a la hora; en pausa no llega.
- [ ] Manda un aviso con **Celebración**. **Esperado:** al abrirlo en la app sale confeti; con «Reducir movimiento» activado, se ve fijo.
- [ ] En la app, cambia de pantalla. **Esperado:** las secciones entran suavemente.
- [ ] Intenta pellizcar o hacer doble toque para acercar en iPhone y Android. **Esperado:** no hace zoom.
- [ ] Cierra la app por completo y ábrela. **Esperado:** la primera vez del día, solo el logo: el punto de «Celioh.» aparece al centro y vuela a su lugar mientras se escribe la marca y aparece la pantalla de inicio (~1 s). Las siguientes veces del día, una versión corta.

### Recibos de nómina
- [ ] Pide a tu contador los **XML y PDF timbrados** de una quincena. En **Hub → Recibos de nómina → Subir recibos**, elígelos todos. **Esperado:** la revisión asigna cada uno a su colaborador y explica los que no se encontraron (agrega su RFC en su ficha y vuelve a subirlos).
- [ ] Sube. **Esperado:** a cada colaborador le llega «Ya está tu recibo de nómina».
- [ ] En la app: **Perfil → Recibos de nómina → el recibo.** **Esperado:**
  - Neto, percepciones y deducciones correctas.
  - **Ver PDF** abre el PDF y **Descargar XML** baja el XML.
  - **Confirmo que recibí mi recibo** → en el Hub aparece «Recibido» con la fecha.
- [ ] Otro colaborador **no** ve ese recibo.
- [ ] Copia el enlace de un PDF y ábrelo 20 minutos después. **Esperado:** «El enlace venció».
- [ ] Sube los mismos archivos otra vez. **Esperado:** «Ya estaban»; no se duplican.
- [ ] **Quitar** un recibo con motivo. **Esperado:** deja de verse en la app y queda en Auditoría.
- [ ] **En Hostinger:** abre `https://celioh.tu-dominio.com/api/archivos/`. **Esperado:** «Forbidden» (la carpeta no se puede ver desde la web).

### Solicitudes y vacaciones
- [ ] En el Hub → Solicitudes → Saldos de vacaciones → **Capturar saldos**: descarga la plantilla, pon 10 a una persona y súbela. **Esperado:** su saldo dice 10 días.
- [ ] En la app de esa persona → Inicio → **Vacaciones y permisos** → Pedir algo → Vacaciones, elige lunes a viernes. **Esperado:** «Son 5 días laborables» (o menos si hay festivo, con su nombre).
- [ ] Pide más días de los que tiene. **Esperado:** «Solo tienes 10 días disponibles…».
- [ ] En el Hub aparece la solicitud en Inicio y en el menú (insignia). Apruébala. **Esperado:** en la app llega un aviso «✓ Aprobada: Vacaciones…» y el saldo baja.
- [ ] Pide «Olvidé checar» de ayer a las 6:05 p. m.; en el Hub apruébala. **Esperado:** la checada aparece en Asistencia como agregada por RH.
- [ ] Pide una incapacidad con foto. **Esperado:** en el Hub, «Ver documento» abre la foto.

### Prenómina
- [ ] Hub → Prenómina. **Esperado:** el último corte cerrado, con faltas, retardos, horas extra y ausencias por persona. Toca a alguien para ver su detalle por día.
- [ ] **Exportar a Excel**. **Esperado:** un archivo con hojas Prenómina, Por día y Notas.

### Encuestas y NOM-035
- [ ] Hub → Encuestas → Nueva → Clima laboral → Enviar. **Esperado:** en la app aparece «Encuesta por contestar» en Inicio y como aviso.
- [ ] Contéstala. **Esperado:** «¡Gracias por contestar!» y ya no aparece. En el Hub, los resultados se muestran a partir de 3 respuestas.
- [ ] NOM-035: contesta «sí» en «¿Asaltos?» y «sí» en dos preguntas de la sección IV. **Esperado:** en los resultados, esa persona aparece en «Requieren valoración clínica».

### Selfie y ubicación falsa
- [ ] Hub → Sedes → edita una sede → «Pedir selfie al checar». En la app de alguien de esa sede, checa. **Esperado:** aparece el paso «Foto» con la cámara frontal; en el Hub, el detalle de la checada muestra la selfie.
- [ ] Niega el permiso de cámara y continúa sin foto. **Esperado:** la checada se guarda pero queda «sospechosa: Sin selfie».
- [ ] En Android, con una app de GPS falso activa, checa. **Esperado:** la checada queda marcada «Ubicación falsa».

### Android: actualización en vivo
- [ ] Con el APK 1.5 instalado, sube una versión nueva al servidor (por ejemplo cambia `VERSION` en `config.js`). Abre la app con internet, ciérrala y vuelve a abrirla. **Esperado:** Perfil muestra la versión nueva sin reinstalar.

### Roles y varias empresas
- [ ] Entra al Hub con la cuenta de RH. **Esperado:** el menú no tiene Configuración ni Auditoría; en Sedes no hay «Nueva sede» ni «Editar».
- [ ] Con tu cuenta (dueño): **Mis empresas → Nueva empresa**. **Esperado:** se crea con su código y te muestra la contraseña de su administrador.
- [ ] Cambia de empresa con el selector del encabezado. **Esperado:** colaboradores, asistencia y todo el Hub son de la empresa elegida.
- [ ] En **Mis empresas**, revisa las checadas de todas juntas y exporta el Excel.
- [ ] En Configuración → Administradores de la segunda empresa, da de alta el correo de una cuenta de la primera. **Esperado:** «ya tenía cuenta» y esa persona ve las dos empresas.

### Gafete virtual
- [ ] Hub → Colaboradores → Editar → **Gafete y emergencias**: sube una foto, elige tipo de sangre y escribe un contacto de emergencia. Guarda.
- [ ] En la app de esa persona toca **Gafete** (Inicio). **Esperado:** su foto, nombre, puesto, número, año de ingreso, tipo de sangre, el QR y el reloj con segundos avanzando. Tócalo: se voltea y muestra el contacto de emergencia.
- [ ] Toca **Mostrar QR** y escanéalo con la cámara de otro teléfono. **Esperado:** «Colaborador activo» con su foto y puesto.
- [ ] En el Hub → Colaboradores → ícono de gafete → **Reponer**. Escanea el QR viejo. **Esperado:** «Este gafete fue reemplazado».
- [ ] Activa el modo avión y abre el gafete. **Esperado:** se ve igual (guardado en el teléfono).
- [ ] **Imprimir**: sale el frente y el reverso a tamaño credencial (54 × 85.6 mm al imprimir al 100 %).

### Salud del sistema
- [ ] Hub → Configuración → **Salud del sistema y respaldos**. **Esperado:** dice si el cron corre, si hay respaldos, si la cuenta demo sigue con su contraseña y si hay colaboradores DEMO. **Respaldar ahora** crea uno y se puede descargar.

### Colaboradores y horarios
- [ ] **Hub → Horarios → Nuevo horario:** lunes a viernes 9–18 con 60 min de comida y sábado 9–14 sin comida. **Esperado:** el resumen en vivo dice «Lun–Vie … · Sáb …» y las horas por semana.
- [ ] Asígnalo a un colaborador. En su app, **Mi jornada → Mi horario**. **Esperado:** muestra los dos turnos. Un sábado a las 9:05, la puntualidad dice «A tiempo».
- [ ] **Hub → Colaboradores → Editar:** escribe un RFC o una CURP mal formados. **Esperado:** el Hub marca el campo y no guarda.
- [ ] **Importar Excel:** sube tu archivo de personal real. **Esperado:** la vista previa muestra nuevos, actualizaciones y errores por fila.
- [ ] Importa como «En sitio» con UNIDADES que todavía no son sedes. **Esperado:**
  - Se importan con la advertencia «Sin sede» (no son errores).
  - La vista previa lista esas UNIDADES con cuántos colaboradores tiene cada una.
  - El Inicio del Hub y Colaboradores avisan cuántos no pueden checar.
- [ ] **Colaboradores → Asignar sede.** **Esperado:** aparecen agrupados por UNIDAD. Elige una sede por grupo; al terminar el aviso desaparece.
- [ ] Importa. **Esperado:** descargas el Excel de PIN iniciales y un colaborador nuevo entra con su número y ese PIN.
- [ ] **Exportar Excel.** **Esperado:** sale con tus columnas y se puede volver a importar sin errores.
- [ ] En la app, **Perfil**. **Esperado:** se ven el puesto, la unidad y la fecha de ingreso, **pero no** el salario, NSS, RFC ni CURP.

### Empresa y administradores
- [ ] **Configuración → Empresa:** cambia el código (por ejemplo `asinmex`). **Esperado:**
  - Pide confirmar.
  - El link para colaboradores se actualiza y abre la app con el código ya escrito.
  - Un colaborador entra con el código nuevo; el anterior también sigue entrando.
- [ ] Intenta el código de otra empresa o uno con espacios. **Esperado:** no lo permite y dice por qué.
- [ ] **Administradores del Hub → Nuevo administrador** con «Generar». **Esperado:** muestra correo, contraseña y dirección para copiar; esa persona entra al Hub.
- [ ] Con esa persona, **Mi cuenta → Cambiar contraseña**. **Esperado:** pide la contraseña actual; después entra solo con la nueva.
- [ ] **Desactivar** a esa persona. **Esperado:** su sesión abierta deja de funcionar y ya no puede entrar; al **Reactivar**, sí.
- [ ] Intenta desactivarte a ti. **Esperado:** no hay botón para hacerlo.
- [ ] **Auditoría** muestra el alta, la desactivación y el cambio de código, sin contraseñas.

### Accesibilidad
- [ ] Navega el Hub solo con el teclado (Tab, Enter, Escape). **Esperado:** el foco siempre es visible y Escape cierra los diálogos, incluso con el foco en el mapa.
- [ ] Activa **Reducir movimiento** en el teléfono. **Esperado:** las flechas animadas y las transiciones se detienen.
- [ ] Revisa con VoiceOver o TalkBack que los estados se lean como texto («Pendiente de envío», «Confirmada»…), no solo como color.

---

## C. Resultado de las pruebas automáticas (entorno de desarrollo)

| Prueba | Resultado |
|---|---|
| `pruebas/api.test.mjs` + `pruebas/admin.test.mjs` + `pruebas/recibos.test.mjs` + `pruebas/version.test.mjs` + `pruebas/flujos.test.mjs` (56 casos) | ✅ 56/56 |
| `pruebas/flujos.test.mjs` (API): bienvenida personalizada por días y una sola vez, alta posterior sin cron, recurrente en su fecha, pausa, animaciones | ✅ |
| `pruebas/solicitudes.test.mjs` (API): saldo LFT y captura masiva, días laborables con festivos, saldo insuficiente, sin encimarse, aprobar (aviso y saldo), rechazo con motivo, con/sin goce, checada olvidada agregada, incapacidad con foto y enlace firmado, justificante, cancelar, registro de RH | ✅ |
| `pruebas/prenomina.test.mjs` (API): semana armada con 9 h extra dobles + 0.5 triples, retardo de 25 min, falta, falta justificada, vacaciones, descanso y domingo trabajados | ✅ |
| `pruebas/encuestas.test.mjs` (API): anónima sin nombres y oculta con menos de 3, condicionales, una sola respuesta, NOM-035 Guía I (criterio de valoración), cerrar | ✅ |
| `pruebas/antifraude.test.mjs` (API): selfie por sede y enlace firmado, sin selfie, selfie dañada, ubicación falsa, viaje imposible, selfie en home office | ✅ |
| `pruebas/sistema.test.mjs` (API): salud del sistema, latido del cron, respaldo, descarga y restauración en una base vacía | ✅ |
| `pruebas/roles.test.mjs` (API): RH hace el día a día pero no configura (403 en el servidor), roles al dar de alta, siempre queda un administrador, el dueño crea empresas y entra a cualquiera, checadas de todas las empresas, una cuenta con distinto rol en dos empresas | ✅ |
| `pruebas/roles.e2e.cjs`: nueva empresa con su administrador, Mis empresas, selector de empresa, menú de RH y redirección, Sedes solo lectura | ✅ |
| `pruebas/gafete.test.mjs` (API): ficha con tipo de sangre y emergencia, foto recortada, QR firmado (activo, alterado, de otra persona, reemplazado, baja), sin datos sensibles en la verificación | ✅ |
| `pruebas/gafete.e2e.cjs`: foto y datos en el Hub, vista e impresión a tamaño credencial, gafete en la app con reloj en vivo, reverso, sin internet y verificación del QR | ✅ |
| `pruebas/v15.e2e.cjs`: pedir vacaciones y checada olvidada en la app → aprobar en el Hub → aviso y saldo en la app; encuesta de clima de punta a punta; checar con selfie y verla en el Hub; prenómina con Excel; salud del sistema | ✅ |
| `pruebas/flujos.e2e.cjs`: plantillas, editor con vista previa animada, flujo recurrente con próximo envío, aviso con confeti, el nuevo ingreso recibe su bienvenida animada, viewport y gestos sin zoom | ✅ |
| `pruebas/recibos.e2e.cjs`: aviso con imagen para una unidad (solo le llega a esa unidad), subir XML+PDF con revisión (sin colaborador, PDF sobrante, sin PDF), aviso automático, recibo en la app (detalle, PDF, acuse, sin internet) y acuse en el Hub | ✅ |
| `pruebas/version.test.mjs`: misma versión en config.js, sw.js y el Hub; todos los módulos del Hub en su import map | ✅ |
| Navegador con archivos de una versión vieja en caché (7 días, como el hosting antes) que abre el Hub actualizado: con 1.2.3 seguía viendo el Hub viejo; con 1.2.4 carga la versión nueva a la primera | ✅ |
| `pruebas/ficha.e2e.cjs`: horario por día, importación de un Excel con tus columnas (título arriba, fechas de Excel, ceros perdidos, +52, errores), PIN, ficha, exportación | ✅ |
| Cifrado Web Push (aes128gcm) y firma VAPID, descifrado con Node | ✅ |
| Push en lote en paralelo (curl_multi) a un receptor de prueba, descifrado con Node | ✅ |
| Runner de Android simulado en Node contra la API: envía la cola y notifica avisos nuevos sin repetirlos | ✅ |
| `pruebas/app.e2e.cjs`: en línea, sin red, recarga sin red, reenvío al volver la señal, fuera de radio, avisos (destacado, «Enterado», aviso nuevo al volver la señal, lectura sin señal), PIN incorrecto, pantalla de instalación en iPhone | ✅ |
| `pruebas/hub.e2e.cjs`: login, KPIs, tooltip, filtros, ajuste auditado, Excel, alta, mapa, avisos, auditoría, vista móvil | ✅ |
| `pruebas/cuentas.e2e.cjs`: cambio de código con confirmación y link, la app entra con el código nuevo, alta de administrador con contraseña generada y copiar, correo repetido, «Mi cuenta» pide la actual, desactivar/reactivar, auditoría | ✅ |
| `pruebas/sin-sede.e2e.cjs`: importar con UNIDADES que no son sedes, avisos en Inicio y Colaboradores, alta sin sede, bloqueo en la app, «Asignar sede» por unidad y la app ya checa | ✅ |
| Compilación del APK de depuración (Capacitor 8 + background runner + plugins) | ✅ `app-debug.apk` |

Lo que solo puede probarse en teléfonos reales:
- Face ID / huella reales.
- Push en iPhone.
- Background runner con la app cerrada.
- GPS en exteriores.
