-- Migración 003: avisos con imágenes y por unidad, y recibos de nómina.
-- Impórtala en phpMyAdmin (tu base → Importar) si ya tenías la base creada.
-- Si importas schema.sql desde cero, NO hace falta.
SET NAMES utf8mb4;

ALTER TABLE avisos
  MODIFY categoria ENUM('aviso','correccion','nomina') NOT NULL DEFAULT 'aviso',
  MODIFY audiencia ENUM('todos','sede','departamento','unidad','personas') NOT NULL DEFAULT 'todos',
  ADD COLUMN imagenes TEXT NULL AFTER mensaje;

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
