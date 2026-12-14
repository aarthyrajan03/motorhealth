/* =========================================================================
   MotorHealth configuration
   -------------------------------------------------------------------------
   1. Create a free project at https://supabase.com
   2. Run schema.sql in the Supabase SQL editor
   3. Paste the PUBLISHABLE key (starts with sb_publishable_) below
      (Project Settings → API Keys). Never put a secret key (sb_secret_)
      here: this file is public on GitHub Pages.
   Leave SUPABASE_URL empty to run the dashboard on simulated demo data.
   ========================================================================= */
window.MH_CONFIG = {
  SUPABASE_URL: "https://xhywhmwyczgsaazprdku.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_WzQyomzOw0ur5h8kvjQbAw_a-KPFchC", // sb_publishable_...
  DEVICE_ID: "M-01",           // must match DEVICE_ID in the firmware
  DEVICE_NAME: "Motor M-01",   // shown on the dashboard

  // Thresholds — keep these the same as the firmware
  VIB_WARN_MMS: 2.8,           // ISO 10816 velocity warning (mm/s RMS)
  VIB_ALARM_MMS: 7.1,          // ISO 10816 velocity alarm (mm/s RMS)
  RATIO_WARN: 1.5,             // EWMA / baseline
  RATIO_ALARM: 2.5,
  TEMP_WARN_C: 70,
  TEMP_ALARM_C: 90,

  SAMPLE_PERIOD_S: 3,          // firmware upload interval
  OFFLINE_AFTER_S: 60          // no reading for this long = device offline
};
