-- Migración: avisos y notificaciones.
-- Solo si importaste schema.sql ANTES de que existiera este apartado.
-- phpMyAdmin → tu base → Importar → este archivo.
SET NAMES utf8mb4;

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
  importancia            ENUM('normal','importante') NOT NULL DEFAULT 'normal',
  requiere_confirmacion  TINYINT(1) NOT NULL DEFAULT 0,
  categoria              ENUM('aviso','correccion') NOT NULL DEFAULT 'aviso',
  audiencia              ENUM('todos','sede','departamento','personas') NOT NULL DEFAULT 'todos',
  audiencia_detalle      VARCHAR(255) NULL,          -- nombre de la sede o del departamento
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

