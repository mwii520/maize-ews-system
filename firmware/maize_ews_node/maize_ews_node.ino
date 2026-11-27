/*
 * maize_ews_node.ino - Maize Storage Early Warning System
 * ========================================================
 * ESP32 node for the final-year project
 *   "An IoT-Based Early Warning System for Maize Storage Losses:
 *    A Case Study of Savannah Commodities Grain Processing Plant,
 *    Lwanyonyi, Mukono"
 *   Mwiza Dorothy - S25B13/093 - B35241 - Uganda Christian University
 *
 * What this firmware does
 * -----------------------
 *   1. Reads store air temperature and humidity from an SHT3x over I2C.
 *   2. Reads the gas level of two MQ-135 stack sensors and one MQ-135
 *      clean-air reference sensor on ADC1 (ADC2 is unusable with Wi-Fi).
 *   3. Runs the fan rule LOCALLY, so the fan still works with no internet
 *      (Specific Objective 1 of the proposal).
 *   4. Posts readings to the Node.js backend over Wi-Fi, where the risk
 *      level (Normal / Warning / High) is computed and alerts raised.
 *   5. Exposes a serial command console used by tools/configure_sensors.py
 *      to configure Wi-Fi, back-end address, pins, baseline and warm-up.
 *
 * No external libraries are required beyond the ESP32 Arduino core:
 * the SHT3x driver is written directly against the Wire (I2C) API.
 *
 * Wiring (see config.h for the pin numbers):
 *   SHT3x  SDA -> GPIO21, SCL -> GPIO22, VCC -> 3V3, GND -> GND
 *   MQ-135 x3  VCC -> 5V, GND -> GND (common ground with the ESP32)
 *              sensor output -> 10k -> GPIO34/35/36, and 20k -> GND
 *   Relay  IN -> GPIO26, VCC -> 5V (or VIN), GND -> GND
 *   Fan    switched on the relay COM/NO side, flyback diode across a DC fan
 */

#include <Wire.h>
#include <WiFi.h>
#include <HTTPClient.h>
#include <Preferences.h>
#include "config.h"

/* ==================================================================
 * Global state
 * ================================================================== */
Preferences prefs;

String cfgSsid      = "";
String cfgPass      = "";
String cfgBackend   = DEFAULT_BACKEND;
String cfgDevice    = DEFAULT_DEVICE_NAME;
bool   cfgRelayLow  = RELAY_ACTIVE_LOW_DEFAULT;
uint32_t cfgIntervalMs = DEFAULT_INTERVAL_MS;
float  cfgFanOn     = T_FAN_ON_DEFAULT;
float  cfgFanOff    = T_FAN_OFF_DEFAULT;
uint32_t cfgWarmupS  = WARMUP_DEFAULT_SECONDS;

bool     sht3xPresent = false;
uint8_t  sht3xAddr    = 0x44;
float    temperatureC = NAN;
float    humidityPct  = NAN;
bool     tempValid    = false;

float    mqRaw[3]     = {0, 0, 0};   // averaged raw ADC counts: S1, S2, REF
bool     mqValid[3]   = {false, false, false};
float    gasSmooth[3] = {0, 0, 0};   // smoothed reported gas value
uint8_t  gasFill      = 0;

float    baseStack1 = 0, baseStack2 = 0, baseRef = 0;
bool     baselineSet = false;

bool     fanOn       = false;
bool     fanManual   = false;        // true when the CLI forces the fan
bool     fanManualOn = false;

bool     wifiUp      = false;
bool     streamOn    = false;
uint32_t warmupEndsMs = 0;           // 0 = warm-up not running
uint32_t lastReadMs   = 0;
uint32_t lastPostMs   = 0;
uint32_t bootMs       = 0;

char     cliBuf[CLI_LINE_MAX];
size_t   cliLen = 0;

static const char *MQ_LABEL[3] = { "stack1", "stack2", "ref" };
static const int   MQ_PIN[3]   = { PIN_MQ_STACK1, PIN_MQ_STACK2, PIN_MQ_REF };

/* ==================================================================
 * Small helpers
 * ================================================================== */
static String jsonEscape(const String &in) {
  String out;
  out.reserve(in.length() + 4);
  for (size_t i = 0; i < in.length(); i++) {
    char c = in[i];
    if (c == '"' || c == '\\') { out += '\\'; out += c; }
    else if ((uint8_t)c < 0x20) { out += ' '; }
    else out += c;
  }
  return out;
}

static float countsToSensorVolts(float counts) {
  float vGpio = (counts / ADC_MAX_COUNTS) * ADC_FULL_SCALE_V;
  return vGpio * (MQ_R1_OHMS + MQ_R2_OHMS) / MQ_R2_OHMS;
}

/* ==================================================================
 * SHT3x driver  (Sensirion, I2C address 0x44 or 0x45)
 * ================================================================== */
static uint8_t crc8Sensirion(const uint8_t *d, uint8_t n) {
  uint8_t crc = 0xFF;
  for (uint8_t i = 0; i < n; i++) {
    crc ^= d[i];
    for (uint8_t b = 0; b < 8; b++)
      crc = (crc & 0x80) ? (uint8_t)((crc << 1) ^ 0x31) : (uint8_t)(crc << 1);
  }
  return crc;
}

static bool sht3xSendCmd(uint8_t addr, uint16_t cmd) {
  Wire.beginTransmission(addr);
  Wire.write((uint8_t)(cmd >> 8));
  Wire.write((uint8_t)(cmd & 0xFF));
  return Wire.endTransmission() == 0;
}

/* Detect 0x44 (ADDR low, the default on most breakouts) then 0x45. */
static bool sht3xDetect() {
  const uint8_t cands[2] = { 0x44, 0x45 };
  for (uint8_t i = 0; i < 2; i++) {
    Wire.beginTransmission(cands[i]);
    if (Wire.endTransmission() == 0) { sht3xAddr = cands[i]; return true; }
  }
  return false;
}

/* Single-shot measurement, clock stretching disabled (command 0x2400). */
static bool sht3xRead(float &tC, float &rh) {
  if (!sht3xSendCmd(sht3xAddr, 0x2400)) return false;
  delay(20);                                   // conversion takes ~15 ms

  uint8_t n = Wire.requestFrom(sht3xAddr, (uint8_t)6);
  if (n != 6) return false;

  uint8_t raw[6];
  for (uint8_t i = 0; i < 6; i++) raw[i] = Wire.read();

  if (crc8Sensirion(raw, 2) != raw[2]) return false;
  if (crc8Sensirion(raw + 3, 2) != raw[5]) return false;

  uint16_t tRaw = (uint16_t)((raw[0] << 8) | raw[1]);
  uint16_t hRaw = (uint16_t)((raw[3] << 8) | raw[4]);

  tC = -45.0f + 175.0f * ((float)tRaw / 65535.0f);
  rh = 100.0f  * ((float)hRaw / 65535.0f);
  if (rh < 0) rh = 0;
  if (rh > 100) rh = 100;
  return true;
}

/* ==================================================================
 * MQ-135 driver
 * ================================================================== */
static float mqReadCounts(int pin) {
  long sum = 0;
  for (int i = 0; i < MQ_SAMPLES; i++) sum += analogRead(pin);
  return (float)sum / (float)MQ_SAMPLES;
}

static void mqSampleAll() {
  for (int i = 0; i < 3; i++) {
    mqRaw[i] = mqReadCounts(MQ_PIN[i]);
    mqValid[i] = mqRaw[i] > 1.0f;             // 0 would mean a short/open pin
    if (!isnan(gasSmooth[i]) && gasFill > 0)
      gasSmooth[i] = gasSmooth[i] + (mqRaw[i] - gasSmooth[i]) / (float)GAS_SMOOTHING;
    else
      gasSmooth[i] = mqRaw[i];
  }
  if (gasFill < 255) gasFill++;
}

/* ==================================================================
 * Fan control - runs on the ESP32 so it works with the internet down
 * ================================================================== */
static void fanWrite(bool on) {
  bool level = cfgRelayLow ? !on : on;        // active-low modules invert
  digitalWrite(PIN_RELAY, level ? HIGH : LOW);
  digitalWrite(PIN_STATUS_LED, on ? HIGH : LOW);
  fanOn = on;
}

/* Hysteresis: on above cfgFanOn, off only once below cfgFanOff. */
static void fanAuto(float tC) {
  if (fanManual) { fanWrite(fanManualOn); return; }
  if (!fanOn && tC > cfgFanOn)          fanWrite(true);
  else if (fanOn && tC < cfgFanOff)     fanWrite(false);
}

/* ==================================================================
 * Wi-Fi + uplink
 * ================================================================== */
static void wifiBegin() {
  if (cfgSsid.length() == 0) { wifiUp = false; return; }
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(cfgSsid.c_str(), cfgPass.c_str());
}

/* Defined further down; lets the serial console answer while the
   boot-time Wi-Fi wait is running, so the configuration tool never
   has to wait for the full timeout to get a PONG. */
static void cliPoll();

static bool wifiWait(uint32_t timeoutMs) {
  uint32_t start = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - start < timeoutMs) {
    cliPoll();
    delay(100);
  }
  wifiUp = (WiFi.status() == WL_CONNECTED);
  return wifiUp;
}

static String buildReadingJson() {
  String j = "{";
  j += "\"device\":\"" + jsonEscape(cfgDevice) + "\",";
  j += "\"fw\":\"" FW_VERSION "\",";
  j += "\"mac\":\"" + WiFi.macAddress() + "\",";
  j += "\"uptime_s\":" + String((uint32_t)((millis() - bootMs) / 1000)) + ",";
  j += "\"rssi\":" + String(wifiUp ? WiFi.RSSI() : 0) + ",";

  if (tempValid) {
    j += "\"temperature\":" + String(temperatureC, 1) + ",";
    j += "\"humidity\":" + String(humidityPct, 1) + ",";
  }

  j += "\"gas_stack\":" + String(gasSmooth[0], 0) + ",";
  j += "\"gas_stack2\":" + String(gasSmooth[1], 0) + ",";
  j += "\"gas_ref\":" + String(gasSmooth[2], 0) + ",";
  j += "\"gas_stack_v\":" + String(countsToSensorVolts(gasSmooth[0]), 3) + ",";
  j += "\"gas_ref_v\":" + String(countsToSensorVolts(gasSmooth[2]), 3) + ",";

  j += "\"fan_state\":";
  j += fanOn ? "1" : "0";
  j += ",\"fan_mode\":\"" ;
  j += fanManual ? (fanManualOn ? "MANUAL_ON" : "MANUAL_OFF") : "AUTO";
  j += "\"";

  if (baselineSet) {
    j += ",\"baseline\":{\"stack1\":" + String(baseStack1, 0) +
         ",\"stack2\":" + String(baseStack2, 0) +
         ",\"ref\":" + String(baseRef, 0) + "}";
  }

  j += ",\"warmup_s_left\":" +
       String(warmupEndsMs ? (uint32_t)max<long>(0, (long)(warmupEndsMs - millis()) / 1000) : 0);
  j += "}";
  return j;
}

static bool postReading() {
  if (!wifiUp || WiFi.status() != WL_CONNECTED) return false;

  HTTPClient http;
  http.setConnectTimeout(HTTP_TIMEOUT_MS);
  http.setTimeout(HTTP_TIMEOUT_MS);
  String url = cfgBackend;
  if (url.endsWith("/")) url.remove(url.length() - 1);
  url += "/api/readings";

  if (!http.begin(url)) return false;
  http.addHeader("Content-Type", "application/json");
  String body = buildReadingJson();
  int code = http.POST(body);
  http.end();
  return code >= 200 && code < 300;
}

/* ==================================================================
 * Serial command console (used by tools/configure_sensors.py)
 * ================================================================== */
/* Quote-aware argument splitter. Rewrites `line` in place: quoted
   fields may contain spaces, the quotes themselves are removed, and
   the token pointers are returned in tok[]. Returns the count. */
static int splitArgs(char *line, char *tok[], int max) {
  int n = 0;
  bool inQ = false, have = false;
  char *w = line, *start = line;
  for (char *r = line; *r; r++) {
    char c = *r;
    if (c == '"') { inQ = !inQ; if (!have) start = w; have = true; continue; }
    if (c == ' ' && !inQ) {
      if (have) {
        *w++ = '\0';
        if (n < max) tok[n++] = start;
        have = false;
      }
      continue;
    }
    if (!have) start = w;
    *w++ = c;
    have = true;
  }
  if (have && n < max) { *w = '\0'; tok[n++] = start; }
  return n;
}

static void cliPrintHelp() {
  Serial.println(
    "\n--- Maize EWS node commands -------------------------------\n"
    "  PING                     liveness check, replies PONG\n"
    "  INFO                     full status as JSON\n"
    "  READ                     one reading as JSON\n"
    "  STREAM ON|OFF            periodic JSON output\n"
    "  WIFI <ssid> <pass>       set Wi-Fi credentials and save\n"
    "  WIFI CLEAR               forget Wi-Fi credentials\n"
    "  BACKEND <url>            set backend base URL and save\n"
    "  DEVICE <name>            set device name and save\n"
    "  INTERVAL <ms>            set reporting interval (1000-60000)\n"
    "  FANON <degC> FANOFF <degC>   local fan hysteresis limits\n"
    "  RELAY ACTIVE_HIGH|ACTIVE_LOW  relay logic, then save\n"
    "  WARMUP <seconds>         start the sensor warm-up countdown\n"
    "  WARMUP STATUS            seconds left\n"
    "  BASELINE SAVE            record clean-air gas baseline\n"
    "  BASELINE SHOW            print the stored baseline\n"
    "  BASELINE CLEAR           forget the baseline\n"
    "  TEST                     self-test of every sensor and the relay\n"
    "  SCAN                     scan the I2C bus for devices\n"
    "  REBOOT                   restart the node\n"
    "  HELP                     this text\n"
    "-----------------------------------------------------------");
}

static void cliInfo() {
  String j = "{";
  j += "\"fw\":\"" FW_VERSION "\",";
  j += "\"device\":\"" + jsonEscape(cfgDevice) + "\",";
  j += "\"mac\":\"" + WiFi.macAddress() + "\",";
  j += "\"board\":\"ESP32 DevKit WROOM-32\",";
  j += "\"uptime_s\":" + String((uint32_t)((millis() - bootMs) / 1000)) + ",";
  j += "\"heap_free\":" + String((uint32_t)ESP.getFreeHeap()) + ",";

  j += "\"pins\":{\"mq_stack1\":" + String(PIN_MQ_STACK1) +
       ",\"mq_stack2\":" + String(PIN_MQ_STACK2) +
       ",\"mq_ref\":" + String(PIN_MQ_REF) +
       ",\"sda\":" + String(PIN_I2C_SDA) +
       ",\"scl\":" + String(PIN_I2C_SCL) +
       ",\"relay\":" + String(PIN_RELAY) + "},";

  j += "\"relay_active_low\":" + String(cfgRelayLow ? "true" : "false") + ",";
  j += "\"sht3x\":{\"present\":" + String(sht3xPresent ? "true" : "false") +
       ",\"addr\":\"0x" + String(sht3xAddr, HEX) + "\"},";

  j += "\"gas\":{\"stack1\":" + String(mqRaw[0], 0) +
       ",\"stack2\":" + String(mqRaw[1], 0) +
       ",\"ref\":" + String(mqRaw[2], 0) +
       ",\"stack1_v\":" + String(countsToSensorVolts(mqRaw[0]), 3) +
       ",\"ref_v\":" + String(countsToSensorVolts(mqRaw[2]), 3) + "},";

  j += "\"wifi\":{\"ssid\":\"" + jsonEscape(cfgSsid) +
       "\",\"connected\":" + String(wifiUp ? "true" : "false") +
       ",\"ip\":\"" + (wifiUp ? WiFi.localIP().toString() : String("0.0.0.0")) +
       "\",\"rssi\":" + String(wifiUp ? WiFi.RSSI() : 0) + "},";

  j += "\"backend\":\"" + jsonEscape(cfgBackend) + "\",";
  j += "\"interval_ms\":" + String(cfgIntervalMs) + ",";
  j += "\"fan\":{\"on\":" + String(fanOn ? "true" : "false") +
       ",\"mode\":\"" + (fanManual ? "MANUAL" : "AUTO") + "\"" +
       ",\"on_c\":" + String(cfgFanOn, 1) +
       ",\"off_c\":" + String(cfgFanOff, 1) + "},";

  j += "\"baseline_set\":" + String(baselineSet ? "true" : "false");
  if (baselineSet) {
    j += ",\"baseline\":{\"stack1\":" + String(baseStack1, 0) +
         ",\"stack2\":" + String(baseStack2, 0) +
         ",\"ref\":" + String(baseRef, 0) + "}";
  }
  j += "}";
  Serial.println(j);
}

static void cliTest() {
  Serial.println("{\"selftest\":{");
  bool okAll = true;

  bool det = sht3xDetect();
  Serial.printf("  \"sht3x_detect\":%s,\n", det ? "true" : "false");
  okAll &= det;

  float t = 0, h = 0;
  bool rd = det && sht3xRead(t, h);
  Serial.printf("  \"sht3x_read\":%s,\"temperature\":%.2f,\"humidity\":%.2f,\n",
                rd ? "true" : "false", t, h);
  okAll &= rd;

  Serial.println("  \"mq135\":{");
  for (int i = 0; i < 3; i++) {
    float c = mqReadCounts(MQ_PIN[i]);
    bool ok = c > 1.0f;
    okAll &= ok;
    Serial.printf("    \"%s\":{\"pin\":%d,\"counts\":%.0f,\"sensor_v\":%.3f,\"ok\":%s}%s\n",
                  MQ_LABEL[i], MQ_PIN[i], c, countsToSensorVolts(c),
                  ok ? "true" : "false", i < 2 ? "," : "");
  }
  Serial.println("  },");

  /* Pulse the relay briefly so the wiring can be confirmed by eye.
     The fan is left in the state it was in before the test. */
  bool before = fanOn;
  digitalWrite(PIN_RELAY, cfgRelayLow ? LOW : HIGH);
  delay(500);
  digitalWrite(PIN_RELAY, cfgRelayLow ? HIGH : LOW);
  delay(200);
  fanWrite(before);
  Serial.println("  \"relay_pulsed\":true,");

  Serial.printf("  \"all_ok\":%s}}\n", okAll ? "true" : "false");
}

static void cliHandle(char *line) {
  /* Split into tokens, honouring "quoted fields" so SSIDs and passwords
     with spaces or special characters survive the trip intact. */
  char *tok[8] = {0};
  int n = splitArgs(line, tok, 8);
  if (n == 0) return;
  String cmd = tok[0];
  cmd.toUpperCase();

  if (cmd == "PING")            { Serial.println("PONG maize-ews-node " FW_VERSION); return; }
  if (cmd == "HELP" || cmd == "?") { cliPrintHelp(); return; }
  if (cmd == "INFO")            { cliInfo(); return; }
  if (cmd == "READ")            { Serial.println(buildReadingJson()); return; }
  if (cmd == "TEST")            { cliTest(); return; }
  if (cmd == "SCAN") {
    /* I2C bus scan: reports every address that ACKs, so a missing
       sensor can be told apart from a mis-wired or absent bus. */
    Serial.print("{\"i2c_scan\":[");
    bool first = true, any = false;
    for (uint8_t a = 1; a < 127; a++) {
      Wire.beginTransmission(a);
      if (Wire.endTransmission() == 0) {
        if (!first) Serial.print(",");
        Serial.printf("%d", (int)a);
        first = false; any = true;
      }
    }
    Serial.print("],\"found\":");
    Serial.print(any ? "true" : "false");
    Serial.println("}");
    return;
  }
  if (cmd == "REBOOT")          { Serial.println("{\"rebooting\":true}"); delay(150); ESP.restart(); return; }

  if (cmd == "STREAM") {
    if (n < 2) { Serial.println("{\"error\":\"usage: STREAM ON|OFF\"}"); return; }
    String v = tok[1]; v.toUpperCase();
    streamOn = (v == "ON");
    Serial.println(streamOn ? "{\"stream\":true}" : "{\"stream\":false}");
    return;
  }

  if (cmd == "WIFI") {
    if (n < 2) { Serial.println("{\"error\":\"usage: WIFI <ssid> <pass>\"}"); return; }
    String a = tok[1];
    a.toUpperCase();
    if (a == "CLEAR") {
      cfgSsid = ""; cfgPass = "";
      prefs.putString("ssid", ""); prefs.putString("pass", "");
      WiFi.disconnect(true);
      wifiUp = false;
      Serial.println("{\"wifi\":\"cleared\"}");
      return;
    }
    if (n < 3) { Serial.println("{\"error\":\"usage: WIFI <ssid> <pass>\"}"); return; }
    cfgSsid = tok[1];
    cfgPass = tok[2];                       // join any further tokens so
    for (int i = 3; i < n; i++) {           // unquoted passwords with
      cfgPass += " ";                       // spaces still work
      cfgPass += tok[i];
    }
    prefs.putString("ssid", cfgSsid);
    prefs.putString("pass", cfgPass);
    Serial.println("{\"wifi\":\"saved\",\"ssid\":\"" + jsonEscape(cfgSsid) + "\"}");
    wifiBegin();
    wifiWait(12000);
    Serial.println(wifiUp ? "{\"wifi\":\"connected\",\"ip\":\"" + WiFi.localIP().toString() + "\"}"
                          : "{\"wifi\":\"connecting\"}");
    return;
  }

  if (cmd == "BACKEND") {
    if (n < 2) { Serial.println("{\"error\":\"usage: BACKEND <url>\"}"); return; }
    cfgBackend = tok[1];
    prefs.putString("backend", cfgBackend);
    Serial.println("{\"backend\":\"" + jsonEscape(cfgBackend) + "\"}");
    return;
  }

  if (cmd == "DEVICE") {
    if (n < 2) { Serial.println("{\"error\":\"usage: DEVICE <name>\"}"); return; }
    cfgDevice = tok[1];
    prefs.putString("device", cfgDevice);
    Serial.println("{\"device\":\"" + jsonEscape(cfgDevice) + "\"}");
    return;
  }

  if (cmd == "INTERVAL") {
    if (n < 2) { Serial.println("{\"error\":\"usage: INTERVAL <ms>\"}"); return; }
    long v = atol(tok[1]);
    if (v < MIN_INTERVAL_MS || v > MAX_INTERVAL_MS) {
      Serial.println("{\"error\":\"interval out of range\"}"); return;
    }
    cfgIntervalMs = (uint32_t)v;
    prefs.putUInt("interval", cfgIntervalMs);
    Serial.println("{\"interval_ms\":" + String(cfgIntervalMs) + "}");
    return;
  }

  if (cmd == "FANON" || cmd == "FANOFF") {
    if (n < 2) { Serial.println("{\"error\":\"usage: FANON <degC> / FANOFF <degC>\"}"); return; }
    float v = atof(tok[1]);
    if (cmd == "FANON") cfgFanOn = v; else cfgFanOff = v;
    if (cfgFanOff >= cfgFanOn) {
      Serial.println("{\"error\":\"FANOFF must be below FANON\"}"); return;
    }
    prefs.putFloat("fan_on", cfgFanOn);
    prefs.putFloat("fan_off", cfgFanOff);
    Serial.println("{\"fan_on_c\":" + String(cfgFanOn, 1) +
                   ",\"fan_off_c\":" + String(cfgFanOff, 1) + "}");
    return;
  }

  if (cmd == "RELAY") {
    if (n < 2) { Serial.println("{\"error\":\"usage: RELAY ACTIVE_HIGH|ACTIVE_LOW\"}"); return; }
    String v = tok[1]; v.toUpperCase();
    if (v != "ACTIVE_HIGH" && v != "ACTIVE_LOW") {
      Serial.println("{\"error\":\"expected ACTIVE_HIGH or ACTIVE_LOW\"}"); return;
    }
    cfgRelayLow = (v == "ACTIVE_LOW");
    prefs.putBool("relay_low", cfgRelayLow);
    fanWrite(fanOn);
    Serial.println("{\"relay_active_low\":" + String(cfgRelayLow ? "true" : "false") + "}");
    return;
  }

  if (cmd == "FAN") {
    if (n < 2) { Serial.println("{\"error\":\"usage: FAN AUTO|ON|OFF\"}"); return; }
    String v = tok[1]; v.toUpperCase();
    if (v == "AUTO") { fanManual = false; fanWrite(fanOn); }
    else { fanManual = true; fanManualOn = (v == "ON"); fanWrite(fanManualOn); }
    Serial.println("{\"fan_mode\":\"" + String(fanManual ? (fanManualOn ? "MANUAL_ON" : "MANUAL_OFF") : "AUTO") + "\"}");
    return;
  }

  if (cmd == "WARMUP") {
    String w = (n >= 2) ? String(tok[1]) : String("STATUS");
    w.toUpperCase();
    if (n < 2 || w == "STATUS") {
      uint32_t left = warmupEndsMs ? (uint32_t)max<long>(0, (long)(warmupEndsMs - millis()) / 1000) : 0;
      Serial.println("{\"warmup_s_left\":" + String(left) + ",\"warmup_s_total\":" + String(cfgWarmupS) + "}");
      return;
    }
    long s = atol(tok[1]);
    if (s <= 0 || s > 172800) { Serial.println("{\"error\":\"0 < seconds <= 172800\"}"); return; }
    cfgWarmupS = (uint32_t)s;
    warmupEndsMs = millis() + (uint32_t)s * 1000UL;
    Serial.println("{\"warmup_started_s\":" + String(s) + "}");
    return;
  }

  if (cmd == "BASELINE") {
    String sub = (n >= 2) ? String(tok[1]) : String("SHOW");
    sub.toUpperCase();
    if (sub == "SAVE") {
      baseStack1 = gasSmooth[0]; baseStack2 = gasSmooth[1]; baseRef = gasSmooth[2];
      baselineSet = true;
      prefs.putFloat("b_s1", baseStack1);
      prefs.putFloat("b_s2", baseStack2);
      prefs.putFloat("b_ref", baseRef);
      prefs.putBool("b_set", true);
      Serial.println("{\"baseline_saved\":{\"stack1\":" + String(baseStack1, 0) +
                     ",\"stack2\":" + String(baseStack2, 0) +
                     ",\"ref\":" + String(baseRef, 0) + "}}");
      return;
    }
    if (sub == "CLEAR") {
      baselineSet = false;
      prefs.putBool("b_set", false);
      Serial.println("{\"baseline\":\"cleared\"}");
      return;
    }
    Serial.println(baselineSet
      ? "{\"baseline\":{\"stack1\":" + String(baseStack1, 0) +
        ",\"stack2\":" + String(baseStack2, 0) +
        ",\"ref\":" + String(baseRef, 0) + "}}"
      : "{\"baseline\":null}");
    return;
  }

  Serial.println("{\"error\":\"unknown command\", \"cmd\":\"" + jsonEscape(tok[0]) + "\", \"try\":\"HELP\"}");
}

static void cliPoll() {
  while (Serial.available()) {
    char c = (char)Serial.read();
    if (c == '\r') continue;
    if (c == '\n') {
      cliBuf[cliLen] = '\0';
      if (cliLen > 0) cliHandle(cliBuf);
      cliLen = 0;
      Serial.print("> ");
      continue;
    }
    if (cliLen < CLI_LINE_MAX - 1) cliBuf[cliLen++] = c;
  }
}

/* ==================================================================
 * Setup / loop
 * ================================================================== */
void setup() {
  Serial.begin(SERIAL_BAUD);
  delay(200);
  bootMs = millis();

  Serial.println("\n=== Maize Storage Early Warning System - ESP32 node ===");
  Serial.println("Firmware " FW_VERSION "  |  " __DATE__ " " __TIME__);

  pinMode(PIN_RELAY, OUTPUT);
  pinMode(PIN_STATUS_LED, OUTPUT);
  fanWrite(false);                       // fan off at boot (relay energised off)

  prefs.begin("maize-ews", false);
  cfgSsid     = prefs.getString("ssid", "");
  cfgPass     = prefs.getString("pass", "");
  cfgBackend  = prefs.getString("backend", DEFAULT_BACKEND);
  cfgDevice   = prefs.getString("device", DEFAULT_DEVICE_NAME);
  cfgRelayLow = prefs.getBool("relay_low", RELAY_ACTIVE_LOW_DEFAULT);
  cfgIntervalMs = prefs.getUInt("interval", DEFAULT_INTERVAL_MS);
  cfgFanOn    = prefs.getFloat("fan_on", T_FAN_ON_DEFAULT);
  cfgFanOff   = prefs.getFloat("fan_off", T_FAN_OFF_DEFAULT);
  baselineSet = prefs.getBool("b_set", false);
  if (baselineSet) {
    baseStack1 = prefs.getFloat("b_s1", 0);
    baseStack2 = prefs.getFloat("b_s2", 0);
    baseRef    = prefs.getFloat("b_ref", 0);
  }

  /* Analogue front end: 12-bit, widest attenuation for the 0-3.3 V span.
     The Arduino HAL calls this ADC_11db in every core version (it maps
     to the IDF's 12 dB setting, which covers the full 0-3.3 V range). */
  analogSetWidth(ADC_WIDTH_BITS);
  analogSetAttenuation(ADC_11db);

  Wire.begin(PIN_I2C_SDA, PIN_I2C_SCL, 100000);
  sht3xPresent = sht3xDetect();

  Serial.printf("SHT3x at 0x%s : %s\n", String(sht3xAddr, HEX).c_str(),
                sht3xPresent ? "found" : "NOT FOUND (check SDA/SCL/VCC/GND)");
  Serial.printf("Relay logic  : %s\n", cfgRelayLow ? "ACTIVE LOW" : "ACTIVE HIGH");
  Serial.printf("Backend      : %s\n", cfgBackend.c_str());
  Serial.printf("Device name  : %s\n", cfgDevice.c_str());

  if (cfgSsid.length() > 0) {
    wifiBegin();
    bool ok = wifiWait(15000);
    Serial.printf("Wi-Fi        : %s (%s)\n", ok ? "connected" : "not connected",
                  ok ? WiFi.localIP().toString().c_str() : "will retry in loop");
  } else {
    wifiUp = false;
    Serial.println("Wi-Fi        : no credentials stored. Use: WIFI <ssid> <pass>");
  }

  Serial.println("Type HELP for the command list.\n> ");

  lastReadMs = millis();
  mqSampleAll();
}

void loop() {
  cliPoll();

  /* --- sampling ------------------------------------------------- */
  if (millis() - lastReadMs >= cfgIntervalMs) {
    lastReadMs = millis();

    if (sht3xPresent) {
      float t, h;
      if (sht3xRead(t, h)) { temperatureC = t; humidityPct = h; tempValid = true; }
      else { tempValid = false; sht3xPresent = sht3xDetect(); }
    }
    mqSampleAll();

    /* --- local fan rule: works with the internet down ---------- */
    if (tempValid) fanAuto(temperatureC);

    /* --- uplink ------------------------------------------------- */
    if (WiFi.status() == WL_CONNECTED) {
      wifiUp = true;
      if (millis() - lastPostMs >= cfgIntervalMs) {
        lastPostMs = millis();
        if (!postReading()) Serial.println("{\"uplink\":\"post_failed\"}");
      }
    } else {
      wifiUp = false;
      if (cfgSsid.length() && (millis() / 10000) % 3 == 0) wifiBegin();
    }

    if (streamOn) Serial.println(buildReadingJson());
  }

  delay(5);
}
