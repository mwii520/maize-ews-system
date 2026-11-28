-- =====================================================================
-- maize_ews - full target database design (9 tables)
-- =====================================================================
-- "An IoT-Based Early Warning System for Maize Storage Losses:
--  A Case Study of Savannah Commodities Grain Processing Plant,
--  Lwanyonyi, Mukono"
--  Mwiza Dorothy - S25B13/093 - B35241 - Uganda Christian University
--
-- This is the TARGET design described in the proposal, Chapter 3,
-- Section "System Design". It matches the entity relationship diagram
-- (Figure: ERD). Every relationship is named with one verb and carries
-- a 1 at the parent end and an M at the child end.
--
-- The running prototype uses the simplified five-table design in
-- schema_v1.sql (devices, readings, risk_rules, alerts, fan_actions),
-- which the proposal explicitly allows for the prototype stage. This
-- file is the design the system grows into.
--
-- Relationship verbs
--   store    CONTAINS    stack
--   store    USES        device
--   store    DEFINES     risk_rule
--   device   HAS         sensor
--   stack    HAS         sensor
--   sensor   PRODUCES    reading
--   stack    RAISES      alert
--   user     RESOLVES    alert
--   device   RECORDS     fan_action
-- =====================================================================

CREATE DATABASE IF NOT EXISTS maize_ews;
USE maize_ews;

-- ---------------------------------------------------------------------
-- users - people who sign in to the mobile application
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
  user_id       INT AUTO_INCREMENT PRIMARY KEY,
  username      VARCHAR(60)  NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,          -- bcrypt, never plain text
  full_name     VARCHAR(120) NULL,
  role          ENUM('ADMIN','STORE_MANAGER','OBSERVER') NOT NULL DEFAULT 'STORE_MANAGER',
  phone         VARCHAR(20)  NULL,              -- for SMS escalation, optional
  location      VARCHAR(160) NULL,              -- where the account is based
  is_active     TINYINT(1)   NOT NULL DEFAULT 1,
  created_at    TIMESTAMP    DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- stores - a grain store at a site (1 store, M stacks)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS stores (
  store_id   INT AUTO_INCREMENT PRIMARY KEY,
  user_id    INT NULL,                          -- owner account
  name       VARCHAR(120) NOT NULL,
  location   VARCHAR(160) NULL,                 -- Lwanyonyi, Mukono
  company    VARCHAR(120) NULL,                 -- Savannah Commodities
  capacity_bags INT       NULL,
  created_at TIMESTAMP   DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_store_user
    FOREIGN KEY (user_id) REFERENCES users(user_id)
    ON DELETE CASCADE,
  KEY idx_store_user (user_id)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- stacks - one stack of sacks inside a store (1 store, M stacks)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS stacks (
  stack_id    INT AUTO_INCREMENT PRIMARY KEY,
  store_id    INT NOT NULL,
  label       VARCHAR(60)  NOT NULL,            -- "Stack A"
  grain_type  VARCHAR(40)  DEFAULT 'maize',
  bag_count   INT          NULL,
  is_control  TINYINT(1)   NOT NULL DEFAULT 0,  -- 1 = dry control jar/stack
  created_at  TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_stack_store
    FOREIGN KEY (store_id) REFERENCES stores(store_id)
    ON DELETE CASCADE,
  UNIQUE KEY uq_store_stack (store_id, label)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- devices - ESP32 nodes (1 store, M devices)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS devices (
  device_id       INT AUTO_INCREMENT PRIMARY KEY,
  store_id        INT NULL,
  name            VARCHAR(60)  NOT NULL UNIQUE, -- "stack-1"
  mac_address     VARCHAR(20)  NULL,
  firmware_ver    VARCHAR(20)  NULL,
  ip_address      VARCHAR(45)  NULL,
  last_seen_at    TIMESTAMP NULL,
  gas_stack_base  FLOAT NULL,                   -- G_s0, clean-air baseline
  gas_ref_base    FLOAT NULL,                   -- G_r0, clean-air baseline
  baseline_at     TIMESTAMP NULL,
  created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_device_store
    FOREIGN KEY (store_id) REFERENCES stores(store_id)
    ON DELETE SET NULL
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- sensors - the individual sensors on a device
--   (1 device, M sensors)  and  (1 stack, M sensors)
-- A sensor belongs to exactly one stack, except the clean-air
-- reference sensor, whose stack_id is NULL because it measures store
-- air away from the stacks.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS sensors (
  sensor_id    INT AUTO_INCREMENT PRIMARY KEY,
  device_id    INT NOT NULL,
  stack_id     INT NULL,                        -- NULL = store-air reference
  sensor_type  ENUM('TEMP_HUM','GAS_STACK','GAS_REF') NOT NULL,
  label        VARCHAR(60)  NULL,               -- "SHT3x store air"
  model        VARCHAR(60)  NULL,               -- "SHT31", "MQ-135"
  gpio_pin     INT          NULL,
  unit         VARCHAR(16)  NULL,               -- "C", "%RH", "counts"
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
-- readings - one measurement from one sensor (1 sensor, M readings)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS readings (
  reading_id  BIGINT AUTO_INCREMENT PRIMARY KEY,
  sensor_id   INT      NOT NULL,
  stack_id    INT      NULL,                    -- denormalised for fast plots
  value       FLOAT    NOT NULL,
  unit        VARCHAR(16) NULL,
  recorded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_reading_sensor
    FOREIGN KEY (sensor_id) REFERENCES sensors(sensor_id)
    ON DELETE CASCADE,
  CONSTRAINT fk_reading_stack
    FOREIGN KEY (stack_id) REFERENCES stacks(stack_id)
    ON DELETE SET NULL,
  KEY idx_sensor_time (sensor_id, recorded_at),
  KEY idx_stack_time  (stack_id, recorded_at)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- risk_rules - thresholds in force (1 store, M rules; store_id NULL =
-- applies to every store)
-- Values follow the proposal, Table "Example risk limits".
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS risk_rules (
  rule_id     INT AUTO_INCREMENT PRIMARY KEY,
  store_id    INT NULL,
  temp_warn   FLOAT NOT NULL,                   -- 25.0  deg C
  temp_high   FLOAT NOT NULL,                   -- 28.0  deg C
  hum_warn    FLOAT NOT NULL,                   -- 65.0  % RH
  hum_high    FLOAT NOT NULL,                   -- 70.0  % RH
  gas_warn    FLOAT NOT NULL,                   -- Tw = 0.20 (placeholder)
  gas_high    FLOAT NOT NULL,                   -- Th = 0.50 (placeholder)
  n_readings  INT   NOT NULL,                   -- persistence N = 3
  fan_on      FLOAT NOT NULL,                   -- 28.0  deg C
  fan_off     FLOAT NOT NULL,                   -- 26.0  deg C
  is_active   TINYINT(1) NOT NULL DEFAULT 1,
  created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_rule_store
    FOREIGN KEY (store_id) REFERENCES stores(store_id)
    ON DELETE CASCADE
) ENGINE=InnoDB;

INSERT INTO risk_rules (store_id,temp_warn,temp_high,hum_warn,hum_high,
                        gas_warn,gas_high,n_readings,fan_on,fan_off)
SELECT NULL,25,28,65,70,0.20,0.50,3,28,26
WHERE NOT EXISTS (SELECT 1 FROM risk_rules);

-- ---------------------------------------------------------------------
-- alerts - risk events raised for a stack (1 stack, M alerts)
--   status lifecycle: ACTIVE -> CONFIRMED or FALSE_ALARM
-- The proposal requires the store manager to mark an alert as
-- "confirmed" or "false alarm"; that label is stored here so the
-- false-alarm count can be reported.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS alerts (
  alert_id    BIGINT AUTO_INCREMENT PRIMARY KEY,
  stack_id    INT NOT NULL,
  reading_id  BIGINT NULL,
  resolved_by INT  NULL,
  level       ENUM('WARNING','HIGH') NOT NULL,
  message     VARCHAR(255) NOT NULL,
  status      ENUM('ACTIVE','CONFIRMED','FALSE_ALARM') NOT NULL DEFAULT 'ACTIVE',
  grain_treated TINYINT(1) NOT NULL DEFAULT 0,  -- raised during a treatment pause?
  created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  resolved_at TIMESTAMP NULL,
  CONSTRAINT fk_alert_stack
    FOREIGN KEY (stack_id) REFERENCES stacks(stack_id)
    ON DELETE CASCADE,
  CONSTRAINT fk_alert_reading
    FOREIGN KEY (reading_id) REFERENCES readings(reading_id)
    ON DELETE SET NULL,
  CONSTRAINT fk_alert_user
    FOREIGN KEY (resolved_by) REFERENCES users(user_id)
    ON DELETE SET NULL,
  KEY idx_stack_status (stack_id, status)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- fan_actions - log of fan/relay switching (1 device, M actions)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fan_actions (
  action_id  BIGINT AUTO_INCREMENT PRIMARY KEY,
  device_id  INT NOT NULL,
  action     ENUM('ON','OFF') NOT NULL,
  reason     VARCHAR(160) NULL,                 -- "temperature 28.4 C"
  triggered_by ENUM('LOCAL_RULE','REMOTE','MANUAL') NOT NULL DEFAULT 'LOCAL_RULE',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_fan_device
    FOREIGN KEY (device_id) REFERENCES devices(device_id)
    ON DELETE CASCADE,
  KEY idx_device_time (device_id, created_at)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- Seed data: one case-study store, two stacks, one node
-- ---------------------------------------------------------------------
INSERT INTO stores (name, location, company)
SELECT 'Grain store 1', 'Lwanyonyi, Mukono', 'Savannah Commodities Grain Processing Plant'
WHERE NOT EXISTS (SELECT 1 FROM stores);

INSERT INTO stacks (store_id, label, grain_type, is_control)
SELECT s.store_id, t.label, 'maize', t.ctrl FROM stores s
JOIN (SELECT 'Stack A' AS label, 0 AS ctrl UNION ALL
      SELECT 'Stack B', 0 UNION ALL
      SELECT 'Control (dry)', 1) t
WHERE s.name = 'Grain store 1'
  AND NOT EXISTS (SELECT 1 FROM stacks st WHERE st.store_id = s.store_id AND st.label = t.label);

INSERT INTO devices (store_id, name, mac_address)
SELECT s.store_id, 'node-1', NULL FROM stores s
WHERE s.name = 'Grain store 1'
  AND NOT EXISTS (SELECT 1 FROM devices d WHERE d.name = 'node-1');

-- One temperature/humidity sensor on the node, one reference gas sensor,
-- and one stack gas sensor per stack.
INSERT INTO sensors (device_id, stack_id, sensor_type, label, model, gpio_pin, unit)
SELECT d.device_id, NULL, 'TEMP_HUM', 'Store air SHT3x', 'SHT31', 21, 'C'
FROM devices d WHERE d.name = 'node-1'
  AND NOT EXISTS (SELECT 1 FROM sensors x WHERE x.device_id = d.device_id
                  AND x.sensor_type = 'TEMP_HUM');

INSERT INTO sensors (device_id, stack_id, sensor_type, label, model, gpio_pin, unit)
SELECT d.device_id, NULL, 'GAS_REF', 'Store air reference MQ-135', 'MQ-135', 36, 'counts'
FROM devices d WHERE d.name = 'node-1'
  AND NOT EXISTS (SELECT 1 FROM sensors x WHERE x.device_id = d.device_id
                  AND x.sensor_type = 'GAS_REF');

INSERT INTO sensors (device_id, stack_id, sensor_type, label, model, gpio_pin, unit)
SELECT d.device_id, st.stack_id, 'GAS_STACK', CONCAT('MQ-135 ', st.label), 'MQ-135',
       IF(st.label = 'Stack A', 34, 35), 'counts'
FROM devices d
JOIN stacks st ON st.store_id = d.store_id
WHERE d.name = 'node-1' AND st.is_control = 0
  AND NOT EXISTS (SELECT 1 FROM sensors x WHERE x.device_id = d.device_id
                  AND x.stack_id = st.stack_id);
