-- ============================================================================
-- Celioh. — Esquema MySQL / MariaDB (utf8mb4)
-- Compatible con MySQL 5.7+, MySQL 8 y MariaDB 10.3+ (Hostinger).
--
-- Reglas del modelo:
--   * Todo pertenece a una organización (multiempresa). La API filtra SIEMPRE
--     por la organización del token, nunca por un parámetro del cliente.
--   * Las horas se guardan en UTC. La zona horaria IANA de la sede se guarda
--     junto a cada checada para mostrarla en hora local.
--   * Las checadas son inmutables: las correcciones viven en `correcciones`
--     y se auditan en `auditoria`.
-- ============================================================================

SET NAMES utf8mb4;
SET time_zone = '+00:00';

-- ---------------------------------------------------------------------------
-- Organizaciones (empresas)
-- ---------------------------------------------------------------------------
CREATE TABLE organizaciones (
  id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  codigo        VARCHAR(30)  CHARACTER SET ascii NOT NULL,   -- se escribe en el login
  nombre        VARCHAR(150) NOT NULL,
  zona_horaria  VARCHAR(40)  NOT NULL DEFAULT 'America/Monterrey',
  activo        TINYINT(1)   NOT NULL DEFAULT 1,
  creado_en     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_org_codigo (codigo)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- Sedes: geocerca, zona horaria y clima
-- ---------------------------------------------------------------------------
CREATE TABLE sedes (
  id               INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organizacion_id  INT UNSIGNED NOT NULL,
  nombre           VARCHAR(120) NOT NULL,
  ciudad           VARCHAR(120) NULL,                -- "Monterrey, NL" (tarjeta del reloj)
  latitud          DECIMAL(10,7) NOT NULL,
  longitud         DECIMAL(10,7) NOT NULL,
  radio_metros     INT UNSIGNED NOT NULL DEFAULT 150,
  pedir_foto       TINYINT(1)   NOT NULL DEFAULT 0,          -- selfie al checar en esta sede
  zona_horaria     VARCHAR(40)  NOT NULL DEFAULT 'America/Monterrey',
  activo           TINYINT(1)   NOT NULL DEFAULT 1,
  creado_en        DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  actualizado_en   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY ix_sedes_org (organizacion_id),
  CONSTRAINT fk_sedes_org FOREIGN KEY (organizacion_id) REFERENCES organizaciones(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- Horarios (turnos fijos). Si la salida es menor que la entrada, cruza medianoche.
-- dias: días ISO separados por coma (1 = lunes … 7 = domingo).
-- semana: horas distintas por día (p. ej. sábado medio día). Si es NULL, todos
-- los días de "dias" usan hora_entrada / hora_salida / comida_min.
-- ---------------------------------------------------------------------------
CREATE TABLE horarios (
  id               INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organizacion_id  INT UNSIGNED NOT NULL,
  nombre           VARCHAR(120) NOT NULL,
  hora_entrada     TIME NOT NULL,
  hora_salida      TIME NOT NULL,
  dias             VARCHAR(20) CHARACTER SET ascii NOT NULL DEFAULT '1,2,3,4,5',
  tolerancia_min   SMALLINT UNSIGNED NOT NULL DEFAULT 10,
  comida_min       SMALLINT UNSIGNED NOT NULL DEFAULT 60,
  semana           TEXT NULL,      -- JSON por día: {"1":{"entrada":"09:00","salida":"18:00","comida_min":60}, …}
  activo           TINYINT(1) NOT NULL DEFAULT 1,
  creado_en        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY ix_horarios_org (organizacion_id),
  CONSTRAINT fk_horarios_org FOREIGN KEY (organizacion_id) REFERENCES organizaciones(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- Empleados (colaboradores)
-- ---------------------------------------------------------------------------
CREATE TABLE empleados (
  id                     INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organizacion_id        INT UNSIGNED NOT NULL,
  numero_empleado        VARCHAR(20)  NOT NULL,
  nombre                 VARCHAR(120) NOT NULL,
  departamento           VARCHAR(80)  NULL,
  -- Ficha del colaborador (solo la ve el administrador, salvo puesto, unidad e ingreso)
  unidad                 VARCHAR(120) NULL,
  puesto                 VARCHAR(120) NULL,
  salario                DECIMAL(12,2) NULL,
  salario_periodo        ENUM('diario','semanal','quincenal','mensual') NULL,
  fecha_ingreso          DATE NULL,
  nss                    CHAR(11) CHARACTER SET ascii NULL,
  rfc                    VARCHAR(13) NULL,
  curp                   CHAR(18) CHARACTER SET ascii NULL,
  correo                 VARCHAR(190) NULL,
  celular                VARCHAR(10) CHARACTER SET ascii NULL,
  calle                  VARCHAR(150) NULL,
  numero_domicilio       VARCHAR(20) NULL,
  colonia                VARCHAR(120) NULL,
  cp                     CHAR(5) CHARACTER SET ascii NULL,
  -- Gafete virtual
  tipo_sangre            VARCHAR(3) CHARACTER SET ascii NULL,   -- A+, O-, …
  emergencia_nombre      VARCHAR(120) NULL,
  emergencia_telefono    VARCHAR(10) CHARACTER SET ascii NULL,
  foto                   VARCHAR(80) CHARACTER SET ascii NULL,  -- foto del gafete (almacén privado)
  gafete_version         SMALLINT UNSIGNED NOT NULL DEFAULT 1,  -- al reponer el gafete sube y el QR anterior deja de valer
  pin_hash               VARCHAR(255) NOT NULL,                 -- password_hash()
  modalidad              ENUM('home_office','sitio') NOT NULL DEFAULT 'sitio',
  sede_id                INT UNSIGNED NULL,                     -- obligatoria si modalidad = sitio
  horario_id             INT UNSIGNED NULL,
  activo                 TINYINT(1) NOT NULL DEFAULT 1,         -- baja lógica
  intentos_fallidos      TINYINT UNSIGNED NOT NULL DEFAULT 0,
  bloqueado_hasta        DATETIME NULL,                         -- UTC
  ultima_sincronizacion  DATETIME NULL,                         -- UTC
  pendientes_reportadas  INT UNSIGNED NOT NULL DEFAULT 0,
  creado_en              DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  actualizado_en         DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_emp_numero (organizacion_id, numero_empleado),
  KEY ix_emp_sede (sede_id),
  CONSTRAINT fk_emp_org     FOREIGN KEY (organizacion_id) REFERENCES organizaciones(id),
  CONSTRAINT fk_emp_sede    FOREIGN KEY (sede_id)    REFERENCES sedes(id) ON DELETE SET NULL,
  CONSTRAINT fk_emp_horario FOREIGN KEY (horario_id) REFERENCES horarios(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- Administradores del Hub (correo único global)
-- ---------------------------------------------------------------------------
CREATE TABLE administradores (
  id                 INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organizacion_id    INT UNSIGNED NOT NULL,
  correo             VARCHAR(190) NOT NULL,
  nombre             VARCHAR(120) NOT NULL,
  rol                ENUM('admin','rh') NOT NULL DEFAULT 'admin',  -- en su empresa
  superadmin         TINYINT(1) NOT NULL DEFAULT 0,               -- dueño: ve y administra todas las empresas
  password_hash      VARCHAR(255) NOT NULL,
  activo             TINYINT(1) NOT NULL DEFAULT 1,
  intentos_fallidos  TINYINT UNSIGNED NOT NULL DEFAULT 0,
  bloqueado_hasta    DATETIME NULL,
  creado_en          DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_admin_correo (correo),
  CONSTRAINT fk_admin_org FOREIGN KEY (organizacion_id) REFERENCES organizaciones(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Acceso de una cuenta a otras empresas (además de la suya), con su rol en cada una
CREATE TABLE administrador_empresas (
  administrador_id  INT UNSIGNED NOT NULL,
  organizacion_id   INT UNSIGNED NOT NULL,
  rol               ENUM('admin','rh') NOT NULL DEFAULT 'rh',
  creado_por        INT UNSIGNED NULL,
  creado_en         DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (administrador_id, organizacion_id),
  KEY ix_adm_emp_org (organizacion_id),
  CONSTRAINT fk_adm_emp_admin FOREIGN KEY (administrador_id) REFERENCES administradores(id) ON DELETE CASCADE,
  CONSTRAINT fk_adm_emp_org   FOREIGN KEY (organizacion_id) REFERENCES organizaciones(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- Sesiones: solo se guarda el SHA-256 del token, nunca el token.
-- ---------------------------------------------------------------------------
CREATE TABLE sesiones (
  id               BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  token_hash       CHAR(64) CHARACTER SET ascii NOT NULL,
  tipo             ENUM('empleado','admin') NOT NULL,
  usuario_id       INT UNSIGNED NOT NULL,
  organizacion_id  INT UNSIGNED NOT NULL,
  expira_en        DATETIME NOT NULL,                 -- UTC
  creado_en        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ultimo_uso       DATETIME NULL,
  user_agent       VARCHAR(255) NULL,
  desafio          VARCHAR(64) CHARACTER SET ascii NULL,   -- reto WebAuthn de registro
  desafio_expira   DATETIME NULL,
  UNIQUE KEY uq_token (token_hash),
  KEY ix_sesion_usuario (tipo, usuario_id),
  KEY ix_sesion_expira (expira_en)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- Credenciales biométricas (WebAuthn / passkeys). La huella o el rostro
-- NUNCA salen del teléfono: solo se guarda la llave pública.
-- ---------------------------------------------------------------------------
CREATE TABLE credenciales_biometricas (
  id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  empleado_id     INT UNSIGNED NOT NULL,
  credencial_id   VARCHAR(512) CHARACTER SET ascii NOT NULL,  -- base64url
  llave_publica   TEXT NOT NULL,                              -- PEM (SPKI)
  algoritmo       SMALLINT NOT NULL,                          -- -7 ES256, -257 RS256
  contador        INT UNSIGNED NOT NULL DEFAULT 0,
  user_agent      VARCHAR(255) NULL,
  creado_en       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ultimo_uso      DATETIME NULL,
  UNIQUE KEY uq_cred (credencial_id),
  KEY ix_cred_emp (empleado_id),
  CONSTRAINT fk_cred_emp FOREIGN KEY (empleado_id) REFERENCES empleados(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- Checadas (eventos originales, inmutables)
-- ---------------------------------------------------------------------------
CREATE TABLE checadas (
  id                    BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  uuid                  CHAR(36) CHARACTER SET ascii NOT NULL,   -- generado en el teléfono
  organizacion_id       INT UNSIGNED NOT NULL,
  empleado_id           INT UNSIGNED NOT NULL,
  sede_id               INT UNSIGNED NULL,
  tipo                  ENUM('entrada','salida_comer','regreso_comer','salida') NOT NULL,

  -- Hora
  ocurrida_utc          DATETIME(3) NOT NULL,         -- hora del teléfono convertida a UTC
  zona_horaria          VARCHAR(40) NOT NULL,         -- IANA de la sede al momento de checar
  fecha_local           DATE NOT NULL,                -- día en la zona de la sede (para filtros)
  ts_dispositivo_ms     BIGINT NOT NULL,              -- tal cual llegó del teléfono

  -- Ubicación
  latitud               DECIMAL(10,7) NULL,
  longitud              DECIMAL(10,7) NULL,
  precision_m           DECIMAL(8,2) NULL,
  modalidad             ENUM('home_office','sitio') NOT NULL,
  dentro_radio_app      TINYINT(1) NULL,              -- lo que calculó el teléfono
  distancia_m           DECIMAL(10,2) NULL,           -- recalculada en el servidor
  fuera_radio           TINYINT(1) NOT NULL DEFAULT 0,
  ubicacion_simulada    TINYINT(1) NULL,              -- Android avisó que la ubicación es falsa (app de GPS falso)
  foto                  VARCHAR(80) CHARACTER SET ascii NULL,  -- selfie al checar (si la sede la pide)

  -- Verificación de identidad
  verificacion          ENUM('biometria_web','biometria_nativa','pin','ninguna') NOT NULL DEFAULT 'ninguna',
  biometria_valida      TINYINT(1) NULL,              -- firma WebAuthn verificada en el servidor

  -- Antitrampa de hora
  perf_now_ms           DECIMAL(15,3) NULL,
  ancla_servidor_ms     BIGINT NULL,                  -- hora del servidor en el último contacto
  ancla_dispositivo_ms  BIGINT NULL,                  -- hora del teléfono en ese contacto
  ancla_perf_ms         DECIMAL(15,3) NULL,           -- performance.now() en ese contacto (misma sesión)
  desfase_sync_ms       BIGINT NULL,                  -- reloj del teléfono − servidor al sincronizar
  max_visto_ms          BIGINT NULL,                  -- hora más alta que el teléfono había visto antes
  sospechosa            TINYINT(1) NOT NULL DEFAULT 0,
  motivo_sospecha       VARCHAR(255) NULL,

  -- Corte de nómina
  fuera_de_corte        TINYINT(1) NOT NULL DEFAULT 0,
  corte_aplicable_utc   DATETIME NULL,                -- corte que cierra el periodo de la checada

  origen                ENUM('pwa','android','android_bg','admin') NOT NULL DEFAULT 'pwa',
  recibida_utc          DATETIME(3) NOT NULL,

  UNIQUE KEY uq_checada_uuid (uuid),
  KEY ix_chec_org_fecha (organizacion_id, fecha_local),
  KEY ix_chec_emp_fecha (empleado_id, ocurrida_utc),
  KEY ix_chec_flags (organizacion_id, sospechosa, fuera_radio, fuera_de_corte),
  CONSTRAINT fk_chec_org  FOREIGN KEY (organizacion_id) REFERENCES organizaciones(id),
  CONSTRAINT fk_chec_emp  FOREIGN KEY (empleado_id)     REFERENCES empleados(id),
  CONSTRAINT fk_chec_sede FOREIGN KEY (sede_id)         REFERENCES sedes(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- Correcciones versionadas. La más reciente de cada checada es la vigente.
--   ajustar: cambia tipo y/o hora      anular: deja la checada sin efecto
--   agregar: checada creada por un admin (origen = 'admin')
-- ---------------------------------------------------------------------------
CREATE TABLE correcciones (
  id                  BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organizacion_id     INT UNSIGNED NOT NULL,
  checada_id          BIGINT UNSIGNED NOT NULL,
  accion              ENUM('ajustar','anular','agregar') NOT NULL,
  tipo_nuevo          ENUM('entrada','salida_comer','regreso_comer','salida') NULL,
  ocurrida_utc_nueva  DATETIME(3) NULL,
  fecha_local_nueva   DATE NULL,
  motivo              VARCHAR(500) NOT NULL,
  admin_id            INT UNSIGNED NOT NULL,
  creado_en           DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY ix_corr_checada (checada_id, id),
  KEY ix_corr_org (organizacion_id),
  CONSTRAINT fk_corr_checada FOREIGN KEY (checada_id) REFERENCES checadas(id),
  CONSTRAINT fk_corr_admin   FOREIGN KEY (admin_id)   REFERENCES administradores(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- Auditoría: quién, qué, cuándo, motivo, antes y después
-- ---------------------------------------------------------------------------
CREATE TABLE auditoria (
  id               BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organizacion_id  INT UNSIGNED NOT NULL,
  actor_tipo       ENUM('admin','empleado','sistema') NOT NULL,
  actor_id         INT UNSIGNED NULL,
  actor_nombre     VARCHAR(150) NULL,
  accion           VARCHAR(60)  NOT NULL,      -- p. ej. empleado.crear, checada.corregir
  entidad          VARCHAR(40)  NOT NULL,
  entidad_id       BIGINT UNSIGNED NULL,
  motivo           VARCHAR(500) NULL,
  antes            TEXT NULL,                  -- JSON
  despues          TEXT NULL,                  -- JSON
  ip               VARCHAR(45)  NULL,
  creado_en        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY ix_aud_org_fecha (organizacion_id, creado_en),
  KEY ix_aud_entidad (entidad, entidad_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- Configuración por organización (clave/valor)
-- ---------------------------------------------------------------------------
CREATE TABLE configuracion (
  organizacion_id  INT UNSIGNED NOT NULL,
  clave            VARCHAR(50) CHARACTER SET ascii NOT NULL,
  valor            VARCHAR(255) NOT NULL,
  PRIMARY KEY (organizacion_id, clave),
  CONSTRAINT fk_conf_org FOREIGN KEY (organizacion_id) REFERENCES organizaciones(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- Web Push (iPhone y navegadores)
-- ---------------------------------------------------------------------------
CREATE TABLE suscripciones_push (
  id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  empleado_id     INT UNSIGNED NOT NULL,
  endpoint        TEXT NOT NULL,
  endpoint_hash   CHAR(64) CHARACTER SET ascii NOT NULL,
  p256dh          VARCHAR(255) CHARACTER SET ascii NOT NULL,
  auth            VARCHAR(64)  CHARACTER SET ascii NOT NULL,
  user_agent      VARCHAR(255) NULL,
  creado_en       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ultimo_envio    DATETIME NULL,
  fallos          TINYINT UNSIGNED NOT NULL DEFAULT 0,
  UNIQUE KEY uq_push_endpoint (endpoint_hash),
  KEY ix_push_emp (empleado_id),
  CONSTRAINT fk_push_emp FOREIGN KEY (empleado_id) REFERENCES empleados(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE envios_push (
  id               BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organizacion_id  INT UNSIGNED NOT NULL,
  empleado_id      INT UNSIGNED NOT NULL,
  motivo           VARCHAR(60) NOT NULL,
  codigo_http      SMALLINT NULL,
  enviado_en       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY ix_envios_org (organizacion_id, enviado_en)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;


-- ---------------------------------------------------------------------------
-- Avisos (comunicados de RH y avisos automáticos del sistema)
-- Los destinatarios se fijan al enviar: así hay acuse de lectura por persona
-- y los colaboradores nuevos no reciben avisos viejos.
-- ---------------------------------------------------------------------------
CREATE TABLE avisos (
  id                     INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organizacion_id        INT UNSIGNED NOT NULL,
  titulo                 VARCHAR(120) NOT NULL,
  mensaje                TEXT NOT NULL,
  imagenes               TEXT NULL,                  -- JSON: [{archivo, ancho, alto}]
  animacion              VARCHAR(20) NULL,           -- saludo, celebracion, destellos, cohete
  importancia            ENUM('normal','importante') NOT NULL DEFAULT 'normal',
  requiere_confirmacion  TINYINT(1) NOT NULL DEFAULT 0,
  categoria              ENUM('aviso','correccion','nomina','flujo','solicitud','encuesta') NOT NULL DEFAULT 'aviso',
  audiencia              ENUM('todos','sede','departamento','unidad','personas') NOT NULL DEFAULT 'todos',
  audiencia_detalle      VARCHAR(255) NULL,          -- nombre de la sede, departamento o unidad
  creado_por             INT UNSIGNED NULL,          -- administrador (NULL = sistema)
  creado_en              DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expira_en              DATETIME NULL,              -- UTC; NULL = no vence
  retirado_en            DATETIME NULL,              -- retirado por RH: ya no se muestra
  push_enviados          INT UNSIGNED NOT NULL DEFAULT 0,
  push_entregados        INT UNSIGNED NOT NULL DEFAULT 0,
  KEY ix_avisos_org (organizacion_id, creado_en),
  CONSTRAINT fk_avisos_org FOREIGN KEY (organizacion_id) REFERENCES organizaciones(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE avisos_destinatarios (
  aviso_id       INT UNSIGNED NOT NULL,
  empleado_id    INT UNSIGNED NOT NULL,
  leido_en       DATETIME NULL,
  confirmado_en  DATETIME NULL,
  PRIMARY KEY (aviso_id, empleado_id),
  KEY ix_avdest_emp (empleado_id, aviso_id),
  CONSTRAINT fk_avdest_aviso FOREIGN KEY (aviso_id) REFERENCES avisos(id) ON DELETE CASCADE,
  CONSTRAINT fk_avdest_emp FOREIGN KEY (empleado_id) REFERENCES empleados(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- Flujos automáticos de avisos (bienvenida a nuevo ingreso y recurrentes)
-- ---------------------------------------------------------------------------
CREATE TABLE flujos (
  id                INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organizacion_id   INT UNSIGNED NOT NULL,
  nombre            VARCHAR(120) NOT NULL,
  tipo              ENUM('ingreso','recurrente') NOT NULL,
  activo            TINYINT(1) NOT NULL DEFAULT 1,
  audiencia         ENUM('todos','sede','unidad','departamento') NOT NULL DEFAULT 'todos',
  audiencia_valor   VARCHAR(120) NULL,                -- id de sede, unidad o departamento
  audiencia_detalle VARCHAR(255) NULL,
  frecuencia        ENUM('diaria','semanal','mensual') NULL,   -- solo recurrentes
  dia               TINYINT UNSIGNED NULL,            -- semanal: 1 = lunes … 7; mensual: 1 … 28
  hora              CHAR(5) CHARACTER SET ascii NOT NULL DEFAULT '09:00',  -- hora local de la empresa
  enviar_push       TINYINT(1) NOT NULL DEFAULT 1,
  activo_desde      DATETIME NOT NULL,                -- UTC: no se envía nada que tocara antes
  creado_por        INT UNSIGNED NULL,
  creado_en         DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY ix_flujos_org (organizacion_id, activo),
  CONSTRAINT fk_flujos_org FOREIGN KEY (organizacion_id) REFERENCES organizaciones(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE flujo_pasos (
  id                     INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  flujo_id               INT UNSIGNED NOT NULL,
  orden                  TINYINT UNSIGNED NOT NULL DEFAULT 0,
  dias_despues           SMALLINT UNSIGNED NOT NULL DEFAULT 0,   -- ingreso: días desde su fecha de ingreso
  titulo                 VARCHAR(120) NOT NULL,
  mensaje                TEXT NOT NULL,
  imagenes               TEXT NULL,
  animacion              VARCHAR(20) NULL,
  importancia            ENUM('normal','importante') NOT NULL DEFAULT 'normal',
  requiere_confirmacion  TINYINT(1) NOT NULL DEFAULT 0,
  KEY ix_pasos_flujo (flujo_id, orden),
  CONSTRAINT fk_pasos_flujo FOREIGN KEY (flujo_id) REFERENCES flujos(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Qué ya se envió (para no repetir): clave = «e<empleado>» en ingreso, «r<fecha>» en recurrentes
CREATE TABLE flujo_envios (
  id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  flujo_paso_id  INT UNSIGNED NOT NULL,
  clave          VARCHAR(40) CHARACTER SET ascii NOT NULL,
  aviso_id       INT UNSIGNED NULL,
  enviado_en     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_envio (flujo_paso_id, clave),
  CONSTRAINT fk_envio_paso FOREIGN KEY (flujo_paso_id) REFERENCES flujo_pasos(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- Recibos de nómina (CFDI timbrados que sube RH; el colaborador los ve en la app)
-- ---------------------------------------------------------------------------
CREATE TABLE recibos_nomina (
  id                  INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organizacion_id     INT UNSIGNED NOT NULL,
  empleado_id         INT UNSIGNED NOT NULL,
  uuid                CHAR(36) CHARACTER SET ascii NOT NULL,     -- folio fiscal del SAT
  serie               VARCHAR(25) NULL,
  folio               VARCHAR(40) NULL,
  emisor_rfc          VARCHAR(13) NOT NULL,
  emisor_nombre       VARCHAR(254) NULL,
  receptor_rfc        VARCHAR(13) NOT NULL,
  tipo_nomina         CHAR(1) NOT NULL DEFAULT 'O',             -- O = ordinaria, E = extraordinaria
  fecha_pago          DATE NOT NULL,
  periodo_inicio      DATE NOT NULL,
  periodo_fin         DATE NOT NULL,
  dias_pagados        DECIMAL(8,3) NULL,
  total_percepciones  DECIMAL(14,2) NOT NULL DEFAULT 0,
  total_deducciones   DECIMAL(14,2) NOT NULL DEFAULT 0,
  total_otros_pagos   DECIMAL(14,2) NOT NULL DEFAULT 0,
  neto                DECIMAL(14,2) NOT NULL,
  detalle             MEDIUMTEXT NULL,                          -- JSON: percepciones, deducciones, otros pagos
  fecha_timbrado      DATETIME NULL,
  archivo_xml         VARCHAR(120) CHARACTER SET ascii NOT NULL,
  archivo_pdf         VARCHAR(120) CHARACTER SET ascii NULL,
  lote                CHAR(36) CHARACTER SET ascii NULL,        -- una subida del Hub
  subido_por          INT UNSIGNED NULL,
  subido_en           DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  visto_en            DATETIME NULL,                            -- UTC, primera vez que lo abrió
  acuse_en            DATETIME NULL,                            -- UTC, «Recibí mi recibo»
  retirado_en         DATETIME NULL,
  retirado_motivo     VARCHAR(255) NULL,
  UNIQUE KEY uq_recibo_uuid (organizacion_id, uuid),
  KEY ix_recibo_emp (empleado_id, fecha_pago),
  KEY ix_recibo_org (organizacion_id, fecha_pago),
  KEY ix_recibo_lote (lote),
  CONSTRAINT fk_recibo_org FOREIGN KEY (organizacion_id) REFERENCES organizaciones(id),
  CONSTRAINT fk_recibo_emp FOREIGN KEY (empleado_id) REFERENCES empleados(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- Solicitudes del colaborador: vacaciones, permisos, incapacidades,
-- justificantes (retardo o falta) y checadas olvidadas. RH las aprueba o
-- rechaza en el Hub y el colaborador recibe la respuesta como aviso.
-- ---------------------------------------------------------------------------
CREATE TABLE solicitudes (
  id               INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organizacion_id  INT UNSIGNED NOT NULL,
  empleado_id      INT UNSIGNED NOT NULL,
  tipo             ENUM('vacaciones','permiso','incapacidad','justificante','checada') NOT NULL,
  fecha_inicio     DATE NOT NULL,
  fecha_fin        DATE NOT NULL,
  dias             DECIMAL(5,1) NOT NULL DEFAULT 0,       -- días laborables que abarca (vacaciones: los que descuenta)
  con_goce         TINYINT(1) NULL,                       -- permiso: con o sin goce de sueldo (lo decide RH)
  subtipo          VARCHAR(30) NULL,                      -- justificante: retardo | falta; checada: entrada | salida…
  hora             CHAR(5) CHARACTER SET ascii NULL,      -- checada olvidada: hora local
  motivo           VARCHAR(500) NULL,
  archivo          VARCHAR(80) CHARACTER SET ascii NULL,  -- foto o PDF del documento (incapacidad, receta…)
  estado           ENUM('pendiente','aprobada','rechazada','cancelada') NOT NULL DEFAULT 'pendiente',
  respuesta        VARCHAR(500) NULL,
  resuelto_por     INT UNSIGNED NULL,
  resuelto_en      DATETIME NULL,
  checada_id       BIGINT UNSIGNED NULL,                  -- checada que se agregó al aprobar una checada olvidada
  creado_en        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY ix_sol_org (organizacion_id, estado, creado_en),
  KEY ix_sol_emp (empleado_id, fecha_inicio),
  CONSTRAINT fk_sol_org FOREIGN KEY (organizacion_id) REFERENCES organizaciones(id),
  CONSTRAINT fk_sol_emp FOREIGN KEY (empleado_id) REFERENCES empleados(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Ajustes al saldo de vacaciones (saldo inicial al empezar con Celioh, días
-- pagados, correcciones). El saldo = días generados por aniversarios + ajustes
-- − vacaciones aprobadas.
CREATE TABLE vacaciones_ajustes (
  id               INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organizacion_id  INT UNSIGNED NOT NULL,
  empleado_id      INT UNSIGNED NOT NULL,
  dias             DECIMAL(5,1) NOT NULL,                 -- positivo suma, negativo resta
  motivo           VARCHAR(255) NOT NULL,
  admin_id         INT UNSIGNED NULL,
  creado_en        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY ix_vacaj_emp (empleado_id),
  CONSTRAINT fk_vacaj_emp FOREIGN KEY (empleado_id) REFERENCES empleados(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- Encuestas (clima laboral, confirmaciones, NOM-035)
-- preguntas: JSON [{id, tipo: opcion|varias|escala|si_no|texto, texto, opciones[], obligatoria}]
-- En las anónimas no se guarda quién contestó qué: encuesta_destinatarios sabe
-- quién ya respondió y encuesta_respuestas guarda las respuestas sin nombre.
-- ---------------------------------------------------------------------------
CREATE TABLE encuestas (
  id                INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organizacion_id   INT UNSIGNED NOT NULL,
  titulo            VARCHAR(120) NOT NULL,
  descripcion       TEXT NULL,
  plantilla         VARCHAR(30) NULL,                     -- nom035_guia1, clima…
  anonima           TINYINT(1) NOT NULL DEFAULT 1,
  preguntas         MEDIUMTEXT NOT NULL,
  audiencia         ENUM('todos','sede','departamento','unidad') NOT NULL DEFAULT 'todos',
  audiencia_detalle VARCHAR(255) NULL,
  estado            ENUM('activa','cerrada') NOT NULL DEFAULT 'activa',
  cierra_el         DATE NULL,
  aviso_id          INT UNSIGNED NULL,
  creado_por        INT UNSIGNED NULL,
  creado_en         DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY ix_enc_org (organizacion_id, estado),
  CONSTRAINT fk_enc_org FOREIGN KEY (organizacion_id) REFERENCES organizaciones(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE encuesta_destinatarios (
  encuesta_id    INT UNSIGNED NOT NULL,
  empleado_id    INT UNSIGNED NOT NULL,
  respondida_en  DATETIME NULL,
  PRIMARY KEY (encuesta_id, empleado_id),
  KEY ix_encdest_emp (empleado_id),
  CONSTRAINT fk_encdest_enc FOREIGN KEY (encuesta_id) REFERENCES encuestas(id) ON DELETE CASCADE,
  CONSTRAINT fk_encdest_emp FOREIGN KEY (empleado_id) REFERENCES empleados(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE encuesta_respuestas (
  id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  encuesta_id   INT UNSIGNED NOT NULL,
  empleado_id   INT UNSIGNED NULL,                        -- NULL si la encuesta es anónima
  respuestas    TEXT NOT NULL,                            -- JSON {id_pregunta: valor}
  fecha         DATE NOT NULL,                            -- solo el día (no la hora) para no delatar a nadie
  KEY ix_encresp_enc (encuesta_id),
  CONSTRAINT fk_encresp_enc FOREIGN KEY (encuesta_id) REFERENCES encuestas(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;


-- ============================================================================
-- DATOS DE PRUEBA (DEMO) — bórralos antes de usar en producción.
--   Empresa:  código "demo"
--   Admin:    admin@celioh.demo  /  Celioh2026!
--   Empleados (número / PIN):
--     1001 / 1234  Ana López (DEMO)       home office, con sede para clima
--     1002 / 2345  Bruno Garza (DEMO)     home office, sin sede
--     2001 / 3456  Carla Treviño (DEMO)   sitio: Oficina Centro (150 m)
--     2002 / 4567  Diego Salinas (DEMO)   sitio: Planta Apodaca (300 m), turno nocturno
-- ============================================================================

INSERT INTO organizaciones (id, codigo, nombre, zona_horaria) VALUES
  (1, 'demo', 'Celioh Demo S.A. de C.V.', 'America/Monterrey');

INSERT INTO sedes (id, organizacion_id, nombre, ciudad, latitud, longitud, radio_metros, zona_horaria) VALUES
  (1, 1, 'Oficina Centro (DEMO)', 'Monterrey, NL', 25.6694000, -100.3097000, 150, 'America/Monterrey'),
  (2, 1, 'Planta Apodaca (DEMO)', 'Apodaca, NL',   25.7817000, -100.1883000, 300, 'America/Monterrey');

INSERT INTO horarios (id, organizacion_id, nombre, hora_entrada, hora_salida, dias, tolerancia_min, comida_min, semana) VALUES
  (1, 1, 'Jornada estándar (L–V)', '09:00:00', '18:00:00', '1,2,3,4,5',   10, 60, NULL),
  (2, 1, 'Turno nocturno (L–S)',   '22:00:00', '06:00:00', '1,2,3,4,5,6', 10, 30, NULL),
  (3, 1, 'Oficina con sábado',     '09:00:00', '18:00:00', '1,2,3,4,5,6', 10, 60,
   '{"1":{"entrada":"09:00","salida":"18:00","comida_min":60},"2":{"entrada":"09:00","salida":"18:00","comida_min":60},"3":{"entrada":"09:00","salida":"18:00","comida_min":60},"4":{"entrada":"09:00","salida":"18:00","comida_min":60},"5":{"entrada":"09:00","salida":"18:00","comida_min":60},"6":{"entrada":"09:00","salida":"14:00","comida_min":0}}');

INSERT INTO empleados (id, organizacion_id, numero_empleado, nombre, departamento, unidad, puesto, fecha_ingreso, pin_hash, modalidad, sede_id, horario_id) VALUES
  (1, 1, '1001', 'Ana López (DEMO)',     'Recursos Humanos', 'Corporativo', 'Analista de RH',    '2023-02-15', '$2y$10$Qm4AvhxQMYhLIeZRE/rFVOnUwMgs/ObS7pC4xooczAG3IMeGM22gK', 'home_office', 1,    1),
  (2, 1, '1002', 'Bruno Garza (DEMO)',   'Sistemas',         'Corporativo', 'Desarrollador',     '2022-08-01', '$2y$10$j7xHEQ2iVX.T3L3o7BHXT.prKI4ZBZ2MdsTFO3EFpFXMvUa6rbtyG', 'home_office', NULL, 3),
  (3, 1, '2001', 'Carla Treviño (DEMO)', 'Ventas',           'Oficina Centro (DEMO)', 'Ejecutiva de ventas', '2024-01-08', '$2y$10$fVtaRdBOvr8YqDAqjPQDB.z6jTnDT.NfVsMsqv0sQDJc4.ibnVAmG', 'sitio', 1, 1),
  (4, 1, '2002', 'Diego Salinas (DEMO)', 'Producción',       'Planta Apodaca (DEMO)', 'Operador',    '2021-05-20', '$2y$10$25GP30KW1vOt1BnXRDo8lOQb0U1mnrBo3cIyocEAPA/bBdDoj6AAO', 'sitio', 2, 2);

INSERT INTO administradores (id, organizacion_id, correo, nombre, rol, superadmin, password_hash) VALUES
  (1, 1, 'admin@celioh.demo', 'Administrador (DEMO)', 'admin', 1, '$2y$10$ns5XisrCWAtiRwxHMBRU4.ImXNpVMSAsMoZ6jF9a7omFcSYzgxwUq'),
  (2, 1, 'rh@celioh.demo',    'Recursos Humanos (DEMO)', 'rh', 0, '$2y$10$ns5XisrCWAtiRwxHMBRU4.ImXNpVMSAsMoZ6jF9a7omFcSYzgxwUq');

INSERT INTO configuracion (organizacion_id, clave, valor) VALUES
  (1, 'corte_dia', '4'),                 -- 1 = lunes … 7 = domingo (4 = jueves)
  (1, 'corte_hora', '20:00'),
  (1, 'recordatorio_hora', '16:00'),
  (1, 'tolerancia_reloj_min', '5'),
  (1, 'precision_max_m', '100'),
  (1, 'biometria', 'opcional'),          -- opcional | requerida
  (1, 'ultimo_recordatorio', '');

INSERT INTO avisos (id, organizacion_id, titulo, mensaje, importancia, requiere_confirmacion, audiencia, creado_por) VALUES
  (1, 1, 'Bienvenida a Celioh. (DEMO)',
   'A partir de hoy registramos la asistencia desde el teléfono. Si no tienes señal, tu checada se guarda y se envía sola cuando vuelvas a tener internet. El corte de nómina es los jueves a las 8:00 p. m.',
   'importante', 1, 'todos', 1);

INSERT INTO avisos_destinatarios (aviso_id, empleado_id) VALUES (1, 1), (1, 2), (1, 3), (1, 4);
