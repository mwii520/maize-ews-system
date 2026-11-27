/*
 * config.h - Maize Storage Early Warning System (ESP32 node)
 * ------------------------------------------------------------------
 * All hardware pins and default operating values for the prototype.
 * Change the pins here to match your wiring, then re-flash.
 *
 * Target board : ESP32 DevKit / WROOM-32 (30-pin or 38-pin NodeMCU-style)
 * Case study   : Savannah Commodities Grain Processing Plant, Mukono
 * Proposal     : "An IoT-Based Early Warning System for Maize Storage
 *                Losses" - Mwiza Dorothy, S25B13/093, B35241, UCU
 * ------------------------------------------------------------------
 */
#ifndef MAIZE_EWS_CONFIG_H
#define MAIZE_EWS_CONFIG_H

#define FW_VERSION "1.0.0"

/* ------------------------------------------------------------------
 * PINS
 * ------------------------------------------------------------------
 * GAS SENSORS MUST USE ADC1 (GPIO 32-39).
 * ADC2 is claimed by the Wi-Fi driver and cannot be read while Wi-Fi
 * is on - this is stated in the proposal, Section 3.5 (Hardware).
 *
 * GPIO 34, 35, 36 and 39 are input-only pins on the ESP32, which is
 * exactly what an analogue sensor input needs. GPIO 37 and 38 are NOT
 * used because they are not broken out on the 30-pin DevKit boards.
 * ------------------------------------------------------------------ */
#define PIN_MQ_STACK1   34   // MQ-135 inside stack 1 of sacks   (ADC1_CH6)
#define PIN_MQ_STACK2   35   // MQ-135 inside stack 2 of sacks   (ADC1_CH7)
#define PIN_MQ_REF      36   // MQ-135 reference, store air      (ADC1_CH0, VP)

#define PIN_I2C_SDA     21   // SHT3x data    (standard ESP32 I2C SDA)
#define PIN_I2C_SCL     22   // SHT3x clock   (standard ESP32 I2C SCL)

#define PIN_RELAY       26   // relay module IN -> fan
#define PIN_STATUS_LED   2   // built-in LED on most DevKit boards

/* Relay modules are sold as both active-high and active-low.
 * Set this to match the module you have BEFORE switching the fan on.
 * The configuration tool prints the module type during the wiring test. */
#define RELAY_ACTIVE_LOW_DEFAULT true

/* ------------------------------------------------------------------
 * MQ-135 analogue front end
 * ------------------------------------------------------------------
 * The MQ-135 runs from 5 V (its heater is specified at 5 V), so its
 * output can reach 5 V. The ESP32 analogue input is limited to 3.3 V,
 * so a voltage divider scales it down:
 *
 *        sensor out ----[ R1 10k ]----+---- to ESP32 GPIO
 *                                    |
 *                                   [ R2 20k ]
 *                                    |
 *                                   GND
 *
 *   Vgpio = Vsensor * R2 / (R1 + R2) = Vsensor * 20/30 = 0.667
 *   Vsensor(max) = 3.3 / 0.667 = 4.95 V   -> full scale, no clipping
 *
 * Set the divider resistors here so the firmware can report the true
 * sensor voltage as well as the raw ADC counts.
 * ------------------------------------------------------------------ */
#define MQ_R1_OHMS      10000.0f
#define MQ_R2_OHMS      20000.0f
#define ADC_MAX_COUNTS  4095.0f
#define ADC_FULL_SCALE_V 3.3f

/* Analogue read settings. 12-bit width and the widest attenuation give
 * the full 0-3.3 V span. */
#define ADC_WIDTH_BITS  12

/* ------------------------------------------------------------------
 * Sensor warm-up
 * ------------------------------------------------------------------
 * MQ-135 metal-oxide sensors need a burn-in before the reading is
 * stable. 24-48 hours is ideal for a brand-new sensor; a few minutes
 * is enough for a repeating pattern. The configuration tool runs this
 * countdown before it records the clean-air baseline.
 * ------------------------------------------------------------------ */
#define WARMUP_DEFAULT_SECONDS  180    // 3 minutes default, configurable

/* How many analogue samples to average per reading (reduces noise). */
#define MQ_SAMPLES               16
/* Number of readings averaged into one reported gas value. */
#define GAS_SMOOTHING            4

/* ------------------------------------------------------------------
 * Local fan rule (runs on the ESP32, works with no internet)
 * ------------------------------------------------------------------
 * Hysteresis: switch on above T_FAN_ON, off only after the store has
 * cooled to T_FAN_OFF. The gap stops the relay chattering.
 * Values follow the proposal, Table "Example risk limits".
 * ------------------------------------------------------------------ */
#define T_FAN_ON_DEFAULT   28.0f   // deg C, design parameter
#define T_FAN_OFF_DEFAULT  26.0f   // deg C, must be below T_FAN_ON

/* ------------------------------------------------------------------
 * Reporting
 * ------------------------------------------------------------------ */
#define DEFAULT_INTERVAL_MS   5000   // one reading every 5 s
#define MIN_INTERVAL_MS       1000
#define MAX_INTERVAL_MS      60000

#define DEFAULT_BACKEND       "http://192.168.43.1:3000"
#define DEFAULT_DEVICE_NAME   "stack-1"

#define HTTP_TIMEOUT_MS       4000

/* ------------------------------------------------------------------
 * Serial console
 * ------------------------------------------------------------------ */
#define SERIAL_BAUD           115200
#define CLI_LINE_MAX          192

#endif /* MAIZE_EWS_CONFIG_H */
