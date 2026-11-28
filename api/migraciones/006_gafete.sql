-- Migración 006: gafete virtual (foto, tipo de sangre y contacto de emergencia).
-- Impórtala en phpMyAdmin (tu base → Importar) si ya tenías la base creada.
-- Si importas schema.sql desde cero, NO hace falta.
SET NAMES utf8mb4;

ALTER TABLE empleados
  ADD COLUMN tipo_sangre         VARCHAR(3) CHARACTER SET ascii NULL AFTER cp,
  ADD COLUMN emergencia_nombre   VARCHAR(120) NULL AFTER tipo_sangre,
  ADD COLUMN emergencia_telefono VARCHAR(10) CHARACTER SET ascii NULL AFTER emergencia_nombre,
  ADD COLUMN foto                VARCHAR(80) CHARACTER SET ascii NULL AFTER emergencia_telefono,
  ADD COLUMN gafete_version      SMALLINT UNSIGNED NOT NULL DEFAULT 1 AFTER foto;
