CREATE DATABASE IF NOT EXISTS maize_ews;
USE maize_ews;

CREATE TABLE IF NOT EXISTS devices (
  device_id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(60) NOT NULL UNIQUE,
  gas_stack_base FLOAT NULL,
  gas_ref_base FLOAT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS risk_rules (
  rule_id INT AUTO_INCREMENT PRIMARY KEY,
  temp_warn FLOAT NOT NULL, temp_high FLOAT NOT NULL,
  hum_warn FLOAT NOT NULL, hum_high FLOAT NOT NULL,
  gas_warn FLOAT NOT NULL, gas_high FLOAT NOT NULL,
  n_readings INT NOT NULL,
  fan_on FLOAT NOT NULL, fan_off FLOAT NOT NULL
);
INSERT INTO risk_rules (temp_warn,temp_high,hum_warn,hum_high,gas_warn,gas_high,n_readings,fan_on,fan_off)
SELECT 25,28,65,70,0.20,0.50,3,28,26 WHERE NOT EXISTS (SELECT 1 FROM risk_rules);

CREATE TABLE IF NOT EXISTS readings (
  reading_id BIGINT AUTO_INCREMENT PRIMARY KEY,
  device_id INT NOT NULL,
  temperature FLOAT, humidity FLOAT,
  gas_stack FLOAT, gas_ref FLOAT,
  gas_d FLOAT NULL,
  temp_level ENUM('NORMAL','WARNING','HIGH') NOT NULL,
  hum_level  ENUM('NORMAL','WARNING','HIGH') NOT NULL,
  gas_level  ENUM('NORMAL','WARNING','HIGH') NOT NULL,
  risk_level ENUM('NORMAL','WARNING','HIGH') NOT NULL,
  fan_state TINYINT(1) NOT NULL DEFAULT 0,
  recorded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (device_id) REFERENCES devices(device_id)
);

CREATE TABLE IF NOT EXISTS alerts (
  alert_id BIGINT AUTO_INCREMENT PRIMARY KEY,
  device_id INT NOT NULL,
  reading_id BIGINT NOT NULL,
  level ENUM('WARNING','HIGH') NOT NULL,
  message VARCHAR(255) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (device_id) REFERENCES devices(device_id),
  FOREIGN KEY (reading_id) REFERENCES readings(reading_id)
);

CREATE TABLE IF NOT EXISTS fan_actions (
  action_id BIGINT AUTO_INCREMENT PRIMARY KEY,
  device_id INT NOT NULL,
  action ENUM('ON','OFF') NOT NULL,
  reason VARCHAR(100),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (device_id) REFERENCES devices(device_id)
);
