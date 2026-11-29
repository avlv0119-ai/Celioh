-- Migración 007: roles (Administrador / RH), dueño de la plataforma y acceso a varias empresas.
-- Impórtala en phpMyAdmin (tu base → Importar) si ya tenías la base creada.
-- Si importas schema.sql desde cero, NO hace falta.
SET NAMES utf8mb4;

ALTER TABLE administradores
  ADD COLUMN rol        ENUM('admin','rh') NOT NULL DEFAULT 'admin' AFTER nombre,
  ADD COLUMN superadmin TINYINT(1) NOT NULL DEFAULT 0 AFTER rol;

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

-- El dueño de la plataforma: la primera cuenta de administrador que se creó (la tuya).
-- Desde el Hub (Mis empresas) puede darle este acceso a alguien más.
UPDATE administradores SET superadmin = 1
 WHERE id = (SELECT id FROM (SELECT MIN(id) AS id FROM administradores WHERE activo = 1) AS primero);
