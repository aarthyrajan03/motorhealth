# MotorHealth

Live condition monitoring for electric motors. A portable device (Seeed XIAO ESP32-S3, BNO085 IMU, DS18B20 probe) measures vibration and casing temperature, compares the motor with its own learned healthy baseline, and sends a reading every 3 seconds. This website shows it live.

- **Dashboard**: status, health score, ISO 10816 gauges, vibration trend with baseline bands, temperature trend, event log, device health and CSV export.
- **How it works**: an interactive exploded 3D model of the device. Click any part to see what it is, what it measures and why it matters.

Without database keys the site runs on realistic simulated data, so you can see it working straight away.

## Files

| Path | What it is |
|---|---|
| `index.html` | The page |
| `style.css` | All styling |
| `config.js` | **Your settings**: Supabase URL and anon key, device ID, thresholds |
| `data.js` | Loads live data from Supabase, or simulates it |
| `dashboard.js` | Charts, gauges, status, log |
| `hiw.js` | The 3D model (three.js) |
| `parts.js` | Text for every part and reading |
| `schema.sql` | Database table, security rules and realtime |
| `supabase_upload.ino` | ESP32 code that uploads a reading |

## 1. Put the site on GitHub Pages

1. Create a public repo, for example `motorhealth`, and upload every file in this folder (keep the folders).
2. Repo **Settings → Pages**: Source = *Deploy from a branch*, Branch = `main`, folder `/ (root)`. Save.
3. In **Custom domain** type `motorhealth.my` and save.

## 2. Point motorhealth.my to GitHub (Exabytes)

In the Exabytes client area → your domain → **DNS Management**:

| Type | Name | Value |
|---|---|---|
| A | @ | 185.199.108.153 |
| A | @ | 185.199.109.153 |
| A | @ | 185.199.110.153 |
| A | @ | 185.199.111.153 |
| CNAME | www | `YOUR-GITHUB-USERNAME.github.io` |

Delete the old parking A record. Wait from a few minutes up to 48 hours, then tick **Enforce HTTPS** in GitHub Pages settings.

## 3. Set up the database (Supabase, free)

1. Create a project at supabase.com.
2. **SQL Editor → New query**, paste `schema.sql`, and click **Run**. The last result shows the device token: copy it into the firmware.
3. **Project Settings → API Keys**: copy the *publishable* key (`sb_publishable_…`) into `config.js`.
   Never use a secret key (`sb_secret_…`) on the website.
4. Push the change to GitHub. The badge at the top right changes from *Demo data* to *Live · Supabase*.

Security: anyone can **read** readings (that is what the public dashboard needs), but only a request carrying your device token can **add** one, and nobody can edit or delete them.

## 4. Send data from the ESP32

1. Copy `supabase_upload.ino` into your sketch.
2. Create `secrets.h` with your Wi-Fi, Supabase URL, anon key, `DEVICE_ID` and the same token. Keep it on your computer only. Never upload it to GitHub.
3. Call `uploadReading(...)` once per 3-second cycle. `status` must be `NORMAL`, `WARNING` or `ALARM`.
4. After the relearn button finishes, send one reading with the event `"BASELINE_RELEARN"`.

In Wokwi, use the network `Wokwi-GUEST` with no password.

## Thresholds

Set in both `config.js` and the firmware: vibration 2.8 mm/s warning and 7.1 mm/s alarm (ISO 10816), baseline ratio 1.5× warning and 2.5× alarm, temperature 70 °C warning and 90 °C alarm.

## Notes

- The free Supabase project pauses after about a week with no traffic. Open the Supabase dashboard and resume it before a presentation.
- The 3D model is drawn in code, to the real part sizes. The enclosure shape (smoked top cover, base housing) is a design suggestion. Change it in `hiw.js` to match yours.
