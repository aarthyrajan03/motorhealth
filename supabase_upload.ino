/* ===========================================================================
   MotorHealth — upload one reading to Supabase (Seeed XIAO ESP32-S3)
   ---------------------------------------------------------------------------
   Add this to your existing firmware. Call uploadReading(...) once per
   3-second cycle, after you have calculated velocity, EWMA, baseline,
   temperature and status. Works in Wokwi with the "Wokwi-GUEST" network.
   Put your secrets in secrets.h and never upload that file to GitHub.
   =========================================================================== */
#include <WiFi.h>
#include <HTTPClient.h>
#include <WiFiClientSecure.h>
#include "secrets.h"
/* secrets.h contains:
   #define WIFI_SSID      "Wokwi-GUEST"
   #define WIFI_PASS      ""
   #define SUPABASE_URL   "https://abcdxyz.supabase.co"
   #define SUPABASE_ANON  "your-public-anon-key"
   #define DEVICE_ID      "M-01"
   #define DEVICE_TOKEN   "the-same-token-as-in-schema.sql"
*/

void wifiConnect() {
  if (WiFi.status() == WL_CONNECTED) return;
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  uint32_t t0 = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - t0 < 10000) delay(250);
}

// event: nullptr for a normal reading, or "BASELINE_RELEARN", "MOTOR_STOPPED", "SENSOR_FAULT"
bool uploadReading(float velRms, float velEwma, float baseline, float tempC,
                   const char* status, float batteryV, int batteryPct, const char* event) {
  wifiConnect();
  if (WiFi.status() != WL_CONNECTED) return false;

  WiFiClientSecure client;
  client.setInsecure();               // fine for a student project; pin the CA for production
  HTTPClient http;
  http.begin(client, String(SUPABASE_URL) + "/rest/v1/readings");
  http.addHeader("Content-Type", "application/json");
  http.addHeader("apikey", SUPABASE_ANON);
  http.addHeader("Authorization", String("Bearer ") + SUPABASE_ANON);
  http.addHeader("Prefer", "return=minimal");
  http.addHeader("x-device-token", DEVICE_TOKEN);

  float ratio = baseline > 0 ? velEwma / baseline : 0;
  char body[360];
  snprintf(body, sizeof(body),
    "{\"device_id\":\"%s\",\"vel_rms\":%.3f,\"vel_ewma\":%.3f,\"baseline\":%.3f,\"ratio\":%.3f,"
    "\"temp_c\":%.2f,\"status\":\"%s\",\"battery_v\":%.3f,\"battery_pct\":%d,\"rssi\":%d%s%s%s}",
    DEVICE_ID, velRms, velEwma, baseline, ratio, tempC, status, batteryV, batteryPct, (int)WiFi.RSSI(),
    event ? ",\"event\":\"" : "", event ? event : "", event ? "\"" : "");

  int code = http.POST((uint8_t*)body, strlen(body));
  http.end();
  if (code != 201) { Serial.printf("Upload failed: HTTP %d\n", code); return false; }
  return true;
}

/* Example inside your 3-second loop:
   uploadReading(velRms, ewma, baseline, tempC, statusText, battV, battPct, nullptr);
   After the relearn button finishes learning:
   uploadReading(velRms, ewma, baseline, tempC, statusText, battV, battPct, "BASELINE_RELEARN");
*/
