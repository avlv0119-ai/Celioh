-- Migración 005: solicitudes (vacaciones, permisos, incapacidades, justificantes
-- y checadas olvidadas), encuestas y NOM-035, selfie al checar y ubicación falsa.
-- Impórtala en phpMyAdmin (tu base → Importar) si ya tenías la base creada.
-- Si importas schema.sql desde cero, NO hace falta.
SET NAMES utf8mb4;

ALTER TABLE avisos
  MODIFY categoria ENUM('aviso','correccion','nomina','flujo','solicitud','encuesta') NOT NULL DEFAULT 'aviso';

ALTER TABLE sedes
  ADD COLUMN pedir_foto TINYINT(1) NOT NULL DEFAULT 0 AFTER radio_metros;

ALTER TABLE checadas
  ADD COLUMN ubicacion_simulada TINYINT(1) NULL AFTER fuera_radio,
  ADD COLUMN foto VARCHAR(80) CHARACTER SET ascii NULL AFTER ubicacion_simulada;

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

