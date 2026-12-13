/* Content for the How it works page: parts, readings, signal chain. */
window.MH_PARTS = [
  {
    id: "cover", name: "Top cover", pn: "3D-printed PETG, smoked",
    what: "The lid of the enclosure, with a window over the OLED screen.",
    does: "Keeps dust, oil mist and fingers away from the electronics while you can still read the screen.",
    data: "None. It protects the parts that do the measuring.",
    why: "Factory floors are dirty. A sealed case lets the device sit on a running motor for days."
  },
  {
    id: "oled", name: "0.96\" OLED display", pn: "SSD1306, 128 × 64, I²C",
    what: "A small self-lit screen on top of the device.",
    does: "Shows the live velocity, temperature and status so a technician can check the motor without a phone or laptop.",
    data: "Displays mm/s, °C, status and the Wi-Fi state.",
    why: "Gives an answer at the machine, even when the network is down."
  },
  {
    id: "xiao", name: "Seeed XIAO ESP32-S3", pn: "ESP32-S3R8, dual-core 240 MHz, Wi-Fi",
    what: "The microcontroller: the brain of the device.",
    does: "Reads both sensors, turns acceleration into velocity, runs the EWMA filter, compares it with the baseline, decides the status and uploads a reading every 3 seconds.",
    data: "Velocity RMS, EWMA, baseline ratio, temperature rise rate, status, Wi-Fi signal (RSSI).",
    why: "Doing the maths on the device means the dashboard always receives a clean, decided result."
  },
  {
    id: "imu", name: "BNO085 IMU", pn: "9-axis, 400 Hz, I²C breakout",
    what: "A motion sensor with an accelerometer, gyroscope and magnetometer.",
    does: "Feels the motor shaking. The firmware takes the linear acceleration, integrates it into velocity and calculates the RMS value.",
    data: "Vibration velocity in mm/s RMS, the unit ISO 10816 uses to judge machine health.",
    why: "Bearing wear, misalignment and imbalance all show up as rising vibration weeks before a breakdown."
  },
  {
    id: "probe", name: "DS18B20 temperature probe", pn: "Waterproof stainless probe, 1-Wire, ±0.5 °C",
    what: "A sealed steel temperature sensor on a cable.",
    does: "Touches the motor casing and reports its temperature. The firmware also works out how fast it is rising.",
    data: "Casing temperature in °C and rise rate in °C per minute.",
    why: "Overload, poor cooling and failing bearings make a motor run hot. A fast rise is an early warning on its own."
  },
  {
    id: "pcb", name: "Custom main PCB", pn: "2-layer FR-4, 1.6 mm, designed in Fusion",
    what: "The board that connects every part.",
    does: "Carries the I²C and 1-Wire buses, the battery voltage divider, the button and the switch, with no loose wires.",
    data: "Battery voltage through the divider, read by the ESP32.",
    why: "A soldered board survives vibration far better than jumper wires, which matters on a shaking motor."
  },
  {
    id: "button", name: "Relearn button", pn: "6 × 6 mm tactile switch",
    what: "A push button on the side of the device.",
    does: "Hold it while the motor runs healthy and the device learns a new baseline for that motor.",
    data: "Logs a 'Baseline relearned' event with the new baseline value.",
    why: "Every motor vibrates differently. Learning its own normal lets one device move from motor to motor."
  },
  {
    id: "switch", name: "Power switch", pn: "SPDT slide switch",
    what: "The on/off switch.",
    does: "Cuts the battery from the circuit so it does not drain in storage.",
    data: "None.",
    why: "A portable tool should keep its charge between jobs."
  },
  {
    id: "battery", name: "3.7 V LiPo battery", pn: "Single cell, 1000 mAh, JST-PH",
    what: "The rechargeable battery.",
    does: "Powers the device on its own. The XIAO charges it over USB-C.",
    data: "Battery voltage and percentage, shown under Device health.",
    why: "No power cable means it can be clipped onto any motor in seconds."
  },
  {
    id: "base", name: "Base housing", pn: "3D-printed PETG",
    what: "The bottom half of the enclosure.",
    does: "Holds the battery and the PCB, and sits flat on the motor so vibration passes straight into the sensor.",
    data: "None. A rigid base keeps the readings honest.",
    why: "A loose or soft mount soaks up vibration and makes a worn motor look healthy."
  }
];

window.MH_READINGS = [
  ["Velocity RMS", "mm/s", "BNO085 + ESP32", "2.8 warning · 7.1 alarm", "The ISO 10816 measure of how hard the machine is shaking."],
  ["EWMA", "mm/s", "ESP32", "—", "A smoothed velocity that ignores one-off knocks and shows the real trend."],
  ["Baseline", "mm/s", "ESP32 (relearn button)", "—", "The motor's own healthy vibration level."],
  ["Baseline ratio", "×", "ESP32", "1.5× warning · 2.5× alarm", "How far the motor has drifted from its healthy self. Catches wear early."],
  ["Temperature", "°C", "DS18B20", "70 warning · 90 alarm", "Heat from overload, poor cooling or friction."],
  ["Rise rate", "°C/min", "ESP32", "—", "A fast rise warns before the limit is reached."],
  ["Status", "Normal · Warning · Alarm", "ESP32", "Worst of all checks", "One clear answer for anyone looking."],
  ["Battery", "V and %", "Voltage divider on PCB", "Below 15 % is low", "Tells you when to recharge the device."],
  ["Wi-Fi signal", "dBm", "ESP32", "Below −80 is weak", "Explains gaps in the data."]
];

window.MH_STEPS = [
  ["Sense", "The BNO085 samples acceleration at 400 Hz and the DS18B20 reads the casing temperature."],
  ["Convert", "The ESP32 integrates acceleration into velocity and takes the RMS over the window, in mm/s."],
  ["Smooth", "An EWMA filter removes one-off knocks so only the true trend remains."],
  ["Compare", "EWMA is divided by the learned baseline and checked with the ISO and temperature limits."],
  ["Report", "Status shows on the OLED and the reading goes over Wi-Fi to the database. This page updates live."]
];
