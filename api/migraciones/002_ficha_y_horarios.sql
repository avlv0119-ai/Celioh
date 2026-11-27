-- Migración 002: ficha del colaborador y horarios con horas distintas por día.
-- Impórtala en phpMyAdmin (tu base → Importar) si ya tenías la base creada.
-- Si importas schema.sql desde cero, NO hace falta.
SET NAMES utf8mb4;

ALTER TABLE empleados
  ADD COLUMN unidad           VARCHAR(120) NULL AFTER departamento,
  ADD COLUMN puesto           VARCHAR(120) NULL AFTER unidad,
  ADD COLUMN salario          DECIMAL(12,2) NULL AFTER puesto,
  ADD COLUMN salario_periodo  ENUM('diario','semanal','quincenal','mensual') NULL AFTER salario,
  ADD COLUMN fecha_ingreso    DATE NULL AFTER salario_periodo,
  ADD COLUMN nss              CHAR(11) CHARACTER SET ascii NULL AFTER fecha_ingreso,
  ADD COLUMN rfc              VARCHAR(13) NULL AFTER nss,
  ADD COLUMN curp             CHAR(18) CHARACTER SET ascii NULL AFTER rfc,
  ADD COLUMN correo           VARCHAR(190) NULL AFTER curp,
  ADD COLUMN celular          VARCHAR(10) CHARACTER SET ascii NULL AFTER correo,
  ADD COLUMN calle            VARCHAR(150) NULL AFTER celular,
  ADD COLUMN numero_domicilio VARCHAR(20) NULL AFTER calle,
  ADD COLUMN colonia          VARCHAR(120) NULL AFTER numero_domicilio,
  ADD COLUMN cp               CHAR(5) CHARACTER SET ascii NULL AFTER colonia;

ALTER TABLE horarios
  ADD COLUMN semana TEXT NULL AFTER comida_min;
