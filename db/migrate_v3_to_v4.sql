-- =====================================================================
-- migrate_v3_to_v4.sql
-- Adds the sensors table and per-sensor readings so each stack can
-- have its own gas sensor, and the store has a reference (control) sensor.
-- This enables the differential comparison: maize stack vs. control.
-- =====================================================================

USE maize_ews;

-- ---------------------------------------------------------------------
-- sensors - individual sensors on a device, each attached to a stack
-- (or NULL for the store-air reference sensor)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS sensors (
  sensor_id    INT AUTO_INCREMENT PRIMARY KEY,
  device_id    INT NOT NULL,
  stack_id     INT NULL,                       -- NULL = store-air reference
  sensor_type  ENUM('TEMP_HUM','GAS_STACK','GAS_REF') NOT NULL,
  label        VARCHAR(60)  NULL,
  model        VARCHAR(60)  NULL,
  gpio_pin     INT          NULL,
  unit         VARCHAR(16)  NULL,
  baseline     FLOAT        NULL,
  baseline_at  TIMESTAMP    NULL,
  is_active    TINYINT(1)   NOT NULL DEFAULT 1,
  created_at   TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_sensor_device
    FOREIGN KEY (device_id) REFERENCES devices(device_id)
    ON DELETE CASCADE,
  CONSTRAINT fk_sensor_stack
    FOREIGN KEY (stack_id) REFERENCES stacks(stack_id)
    ON DELETE SET NULL
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- readings: add sensor_id and stack_id (denormalised for fast plots)
-- ---------------------------------------------------------------------
SET @has := (SELECT COUNT(*) FROM information_schema.COLUMNS
             WHERE TABLE_SCHEMA = 'maize_ews'
               AND TABLE_NAME = 'readings' AND COLUMN_NAME = 'sensor_id');
SET @sql := IF(@has = 0,
  'ALTER TABLE readings
      ADD COLUMN sensor_id INT NULL AFTER reading_id,
      ADD COLUMN stack_id  INT NULL AFTER sensor_id,
      ADD CONSTRAINT fk_reading_sensor
        FOREIGN KEY (sensor_id) REFERENCES sensors(sensor_id)
        ON DELETE SET NULL,
      ADD CONSTRAINT fk_reading_stack
        FOREIGN KEY (stack_id) REFERENCES stacks(stack_id)
        ON DELETE SET NULL,
      ADD KEY idx_sensor_time (sensor_id, recorded_at),
      ADD KEY idx_stack_time  (stack_id, recorded_at)',
  'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- ---------------------------------------------------------------------
-- Seed the two sensors for the existing device 'stack-1':
--   - one TEMP_HUM (store air)
--   - one GAS_REF  (store air reference MQ-135)
--   - one GAS_STACK per non-control stack
-- ---------------------------------------------------------------------
INSERT INTO sensors (device_id, stack_id, sensor_type, label, model, gpio_pin, unit)
SELECT d.device_id, NULL, 'TEMP_HUM', 'Store air SHT3x', 'SHT31', 21, 'C'
FROM devices d WHERE d.name = 'stack-1'
  AND NOT EXISTS (SELECT 1 FROM sensors x WHERE x.device_id = d.device_id
                  AND x.sensor_type = 'TEMP_HUM' AND x.stack_id IS NULL);

INSERT INTO sensors (device_id, stack_id, sensor_type, label, model, gpio_pin, unit)
SELECT d.device_id, NULL, 'GAS_REF', 'Store air reference MQ-135', 'MQ-135', 36, 'counts'
FROM devices d WHERE d.name = 'stack-1'
  AND NOT EXISTS (SELECT 1 FROM sensors x WHERE x.device_id = d.device_id
                  AND x.sensor_type = 'GAS_REF' AND x.stack_id IS NULL);

INSERT INTO sensors (device_id, stack_id, sensor_type, label, model, gpio_pin, unit)
SELECT d.device_id, st.stack_id, 'GAS_STACK', CONCAT('MQ-135 ', st.label), 'MQ-135',
       IF(st.label = 'Stack A', 34, 35), 'ppm'
FROM devices d
JOIN stacks st ON st.store_id = d.store_id
WHERE d.name = 'stack-1' AND st.is_control = 0
  AND NOT EXISTS (SELECT 1 FROM sensors x WHERE x.device_id = d.device_id
                  AND x.stack_id = st.stack_id);

-- ---------------------------------------------------------------------
-- Baseline columns on devices are now per-sensor; keep the old ones
-- for backward compatibility but they are deprecated.
-- ---------------------------------------------------------------------
SELECT 'migrate_v3_to_v4 complete' AS result;