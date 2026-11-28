-- Migración 004: flujos automáticos de avisos (bienvenida a nuevo ingreso y
-- recurrentes) y animación al abrir un aviso.
-- Impórtala en phpMyAdmin (tu base → Importar) si ya tenías la base creada.
-- Si importas schema.sql desde cero, NO hace falta.
SET NAMES utf8mb4;

ALTER TABLE avisos
  MODIFY categoria ENUM('aviso','correccion','nomina','flujo') NOT NULL DEFAULT 'aviso',
  ADD COLUMN animacion VARCHAR(20) NULL AFTER imagenes;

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
