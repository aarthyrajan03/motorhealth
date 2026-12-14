/* Dashboard rendering: status, KPIs, gauges, charts, log, facts, CSV. */
(function () {
  const C = window.MH_CONFIG, D = window.MH_DATA;
  const $ = id => document.getElementById(id);
  const COL = { ink: "#e8edf3", mute: "#8b96a5", grid: "rgba(255,255,255,.06)", data: "#5b9dff", raw: "rgba(91,157,255,.28)", base: "#c9d2de", ok: "#2fbf71", warn: "#f5a524", bad: "#ef4b4b" };
  const STATUS = { NORMAL: ["Normal", COL.ok], WARNING: ["Warning", COL.warn], ALARM: ["Alarm", COL.bad], OFFLINE: ["Offline", COL.mute], LEARNING: ["Learning", COL.data] };
  let range = 3600e3, vibChart, tempChart, lastDraw = 0;

  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const f = (v, d = 2) => v == null || isNaN(v) ? "—" : v.toFixed(d);
  const hhmm = t => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const hms = t => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

  function health(r) {
    const v = clamp((r.ratio - 1) / (C.RATIO_ALARM - 1), 0, 1);
    const iso = clamp((r.vel_ewma - C.VIB_WARN_MMS * 0.5) / (C.VIB_ALARM_MMS - C.VIB_WARN_MMS * 0.5), 0, 1);
    const t = clamp((r.temp_c - 45) / (C.TEMP_ALARM_C - 45), 0, 1);
    return Math.round(100 - 60 * Math.max(v, iso) - 40 * t);
  }
  function reason(r) {
    if (r.status === "LEARNING") return `Learning this motor's healthy baseline. Keep it running normally. ${f(r.vel_rms)} mm/s, ${f(r.temp_c, 1)} °C.`;
    const out = [];
    if (r.ratio >= C.RATIO_ALARM) out.push(`Vibration is ${f(r.ratio, 1)}× the healthy baseline (alarm at ${C.RATIO_ALARM}×)`);
    else if (r.ratio >= C.RATIO_WARN) out.push(`Vibration is ${f(r.ratio, 1)}× the healthy baseline (warning at ${C.RATIO_WARN}×)`);
    if (r.vel_ewma >= C.VIB_ALARM_MMS) out.push(`${f(r.vel_ewma)} mm/s is in ISO 10816 zone D`);
    else if (r.vel_ewma >= C.VIB_WARN_MMS) out.push(`${f(r.vel_ewma)} mm/s is above the ISO 10816 warning level`);
    if (r.temp_c >= C.TEMP_ALARM_C) out.push(`casing at ${f(r.temp_c, 1)} °C, above ${C.TEMP_ALARM_C} °C`);
    else if (r.temp_c >= C.TEMP_WARN_C) out.push(`casing at ${f(r.temp_c, 1)} °C, above ${C.TEMP_WARN_C} °C`);
    if (!out.length) return `Running within its healthy range: ${f(r.ratio, 2)}× baseline, ${f(r.temp_c, 1)} °C.`;
    const s = out.join("; ");
    return s[0].toUpperCase() + s.slice(1) + ".";
  }

  // ---------- gauges ----------
  function gauge(el, { value, min, max, zones, unit, label, digits }) {
    const W = 260, H = 150, cx = 130, cy = 132, R = 104, sw = 16;
    const a = v => Math.PI * (1 - (clamp(v, min, max) - min) / (max - min));
    const pt = (ang, r) => [cx + r * Math.cos(ang), cy - r * Math.sin(ang)];
    const arc = (v0, v1, color) => {
      const [x0, y0] = pt(a(v0), R), [x1, y1] = pt(a(v1), R);
      return `<path d="M${x0} ${y0} A${R} ${R} 0 0 1 ${x1} ${y1}" stroke="${color}" stroke-width="${sw}" fill="none"/>`;
    };
    const zoneSvg = zones.map(z => arc(z[0], z[1], z[2])).join("");
    const ticks = zones.slice(1).map(z => { const [x, y] = pt(a(z[0]), R + 16); return `<text x="${x}" y="${y}" class="gt">${z[0]}</text>`; }).join("");
    const na = a(value), [nx, ny] = pt(na, R - 22);
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)} ${f(value, digits)} ${esc(unit)}">
      <g opacity=".9">${zoneSvg}</g>${ticks}
      <line x1="${cx}" y1="${cy}" x2="${nx}" y2="${ny}" stroke="${COL.ink}" stroke-width="3.5" stroke-linecap="round" class="needle"/>
      <circle cx="${cx}" cy="${cy}" r="7" fill="${COL.ink}"/></svg>
      <div class="g-read"><b>${f(value, digits)}</b><span>${esc(unit)}</span></div><div class="g-lab">${esc(label)}</div>`;
  }

  // ---------- charts ----------
  Chart.defaults.color = COL.mute;
  Chart.defaults.font.family = "'IBM Plex Sans', system-ui, sans-serif";
  Chart.defaults.font.size = 12;
  // round clock ticks: every 2, 5, 10, 15, 30 min or 1, 2, 3, 4 h
  const STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 180, 240].map(m => m * 60e3);
  const timeAxis = () => ({
    type: "linear", grid: { color: COL.grid }, border: { display: false },
    afterBuildTicks: ax => {
      const span = ax.max - ax.min, room = ax.width < 520 ? 3 : 6, step = STEPS.find(s => span / s <= room) || STEPS[STEPS.length - 1];
      const off = new Date().getTimezoneOffset() * 60e3, ticks = [];
      for (let v = Math.ceil((ax.min - off) / step) * step + off; v <= ax.max; v += step) ticks.push({ value: v });
      ax.ticks = ticks;
    },
    ticks: { autoSkip: false, maxRotation: 0, callback: v => hhmm(v) }
  });
  function mkChart(canvas, datasets, yTitle) {
    return new Chart(canvas, {
      type: "line",
      data: { datasets },
      options: {
        animation: false, responsive: true, maintainAspectRatio: false, parsing: false, normalized: true,
        interaction: { mode: "index", intersect: false },
        elements: { point: { radius: 0, hoverRadius: 3 } },
        scales: { x: timeAxis(), y: { grid: { color: COL.grid }, border: { display: false }, beginAtZero: true, title: { display: true, text: yTitle } } },
        plugins: {
          legend: { display: false },
          tooltip: { backgroundColor: "#0b0e13", borderColor: "#2a3240", borderWidth: 1, padding: 10,
            callbacks: { title: it => hms(it[0].parsed.x), label: it => ` ${it.dataset.label}: ${it.parsed.y.toFixed(2)}` } }
        }
      }
    });
  }
  function initCharts() {
    vibChart = mkChart($("vibChart"), [
      { label: "Velocity RMS", data: [], borderColor: COL.raw, borderWidth: 1, tension: 0 },
      { label: "EWMA", data: [], borderColor: COL.data, borderWidth: 2.4, tension: .25 },
      { label: "Baseline", data: [], borderColor: COL.base, borderWidth: 1.4, borderDash: [5, 5], stepped: true },
      { label: "Warning 1.5×", data: [], borderColor: "rgba(245,165,36,.7)", borderWidth: 1, borderDash: [2, 3], stepped: true, fill: { target: 4 }, backgroundColor: "rgba(245,165,36,.09)" },
      { label: "Alarm 2.5×", data: [], borderColor: "rgba(239,75,75,.75)", borderWidth: 1, borderDash: [2, 3], stepped: true, fill: "end", backgroundColor: "rgba(239,75,75,.10)" }
    ], "mm/s");
    tempChart = mkChart($("tempChart"), [
      { label: "Temperature", data: [], borderColor: "#ff8a5b", borderWidth: 2.2, tension: .25, fill: "origin",
        backgroundColor: ctx => { const { chart } = ctx; const a = chart.chartArea; if (!a) return "transparent"; const g = chart.ctx.createLinearGradient(0, a.top, 0, a.bottom); g.addColorStop(0, "rgba(255,138,91,.28)"); g.addColorStop(1, "rgba(255,138,91,0)"); return g; } },
      { label: "Warning 70 °C", data: [], borderColor: "rgba(245,165,36,.7)", borderWidth: 1, borderDash: [2, 3] },
      { label: "Alarm 90 °C", data: [], borderColor: "rgba(239,75,75,.75)", borderWidth: 1, borderDash: [2, 3] }
    ], "°C");
    tempChart.options.scales.y.beginAtZero = false;
    tempChart.options.scales.y.suggestedMin = 20;
    tempChart.options.scales.y.suggestedMax = 95;
  }
  function bucket(rows, n) {
    if (rows.length <= n) return rows;
    const size = rows.length / n, out = [];
    for (let i = 0; i < n; i++) {
      const s = rows.slice(Math.floor(i * size), Math.floor((i + 1) * size));
      if (!s.length) continue;
      const m = k => s.reduce((a, r) => a + r[k], 0) / s.length;
      out.push({ t: s[s.length - 1].t, vel_rms: Math.max(...s.map(r => r.vel_rms)), vel_ewma: m("vel_ewma"), baseline: s[s.length - 1].baseline, temp_c: m("temp_c") });
    }
    return out;
  }
  function drawCharts(rows) {
    const r = bucket(rows, 600), xy = k => r.map(o => ({ x: o.t, y: o[k] }));
    const ds = vibChart.data.datasets;
    ds[0].data = xy("vel_rms"); ds[1].data = xy("vel_ewma");
    const bl = k => r.map(o => ({ x: o.t, y: o.baseline > 0 ? o.baseline * k : null }));
    ds[2].data = bl(1); ds[3].data = bl(C.RATIO_WARN); ds[4].data = bl(C.RATIO_ALARM);
    const xmin = Date.now() - range, xmax = Date.now();
    [vibChart, tempChart].forEach(c => { c.options.scales.x.min = xmin; c.options.scales.x.max = xmax; });
    const peak = Math.max(1, ...r.map(o => o.baseline * C.RATIO_ALARM), ...r.map(o => o.vel_rms));
    vibChart.options.scales.y.max = Math.ceil(peak * 1.12 * 2) / 2;
    vibChart.update("none");
    const tds = tempChart.data.datasets;
    tds[0].data = xy("temp_c");
    tds[1].data = [{ x: xmin, y: C.TEMP_WARN_C }, { x: xmax, y: C.TEMP_WARN_C }];
    tds[2].data = [{ x: xmin, y: C.TEMP_ALARM_C }, { x: xmax, y: C.TEMP_ALARM_C }];
    tempChart.update("none");
  }

  // ---------- panels ----------
  function events(rows) {
    const out = []; let prev = null;
    const label = { MOTOR_STOPPED: ["Motor stopped", "Velocity dropped near zero.", "note"], BASELINE_RELEARN: ["Baseline relearned", "", "note"], SENSOR_FAULT: ["Sensor fault", "A sensor stopped responding.", "bad"] };
    for (const r of rows) {
      if (r.event && label[r.event]) {
        const [t, d, k] = label[r.event];
        out.push({ t: r.t, title: t, detail: r.event === "BASELINE_RELEARN" ? `New baseline ${f(r.baseline)} mm/s.` : d, kind: k });
      }
      if (prev && r.status !== prev) {
        const k = r.status === "ALARM" ? "bad" : r.status === "WARNING" ? "warn" : "ok";
        out.push({ t: r.t, title: `${STATUS[prev][0]} → ${STATUS[r.status][0]}`, detail: reason(r), kind: k });
      }
      prev = r.status;
    }
    return out.reverse().slice(0, 40);
  }
  function kpi(label, val, unit, note, tone) {
    return `<div class="kpi ${tone || ""}"><span class="k-l">${esc(label)}</span><span class="k-v"><b>${val}</b><small>${esc(unit)}</small></span><span class="k-n">${note}</span></div>`;
  }
  function facts(el, list) { el.innerHTML = list.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${v}</dd></div>`).join(""); }

  function render() {
    const rows = D.state.rows;
    if (!rows.length) return;
    const last = rows[rows.length - 1], ageS = (Date.now() - last.t) / 1e3;
    const st = ageS > C.OFFLINE_AFTER_S ? "OFFLINE" : last.status;
    const view = rows.filter(r => r.t >= Date.now() - range);

    // status band
    $("statusBand").dataset.s = st;
    $("devName").textContent = C.DEVICE_NAME;
    $("statusWord").textContent = STATUS[st][0];
    $("statusWhy").textContent = st === "OFFLINE" ? `No reading for ${Math.round(ageS)} s. Check the device power and Wi-Fi.` : reason(last);
    $("lastSeen").textContent = `Last reading ${hms(last.t)}`;
    const sc = last.status === "LEARNING" ? "—" : health(last);
    $("scoreNum").textContent = sc;
    const arc = $("scoreArc"); arc.setAttribute("stroke-dasharray", `${sc === "—" ? 0 : sc} 100`);
    arc.style.stroke = sc >= 75 ? COL.ok : sc >= 45 ? COL.warn : COL.bad;

    // KPIs
    const vTone = last.vel_ewma >= C.VIB_ALARM_MMS ? "bad" : last.vel_ewma >= C.VIB_WARN_MMS ? "warn" : "";
    const rTone = last.ratio >= C.RATIO_ALARM ? "bad" : last.ratio >= C.RATIO_WARN ? "warn" : "";
    const tTone = last.temp_c >= C.TEMP_ALARM_C ? "bad" : last.temp_c >= C.TEMP_WARN_C ? "warn" : "";
    const arrow = last.temp_rate > 0.05 ? "▲" : last.temp_rate < -0.05 ? "▼" : "■";
    const sig = last.rssi == null ? "—" : last.rssi > -67 ? "Strong" : last.rssi > -80 ? "Fair" : "Weak";
    $("kpis").innerHTML = [
      kpi("Velocity (EWMA)", f(last.vel_ewma), "mm/s", `Raw ${f(last.vel_rms)} mm/s`, vTone),
      kpi("Baseline ratio", f(last.ratio), "×", `Baseline ${f(last.baseline)} mm/s`, rTone),
      kpi("Temperature", f(last.temp_c, 1), "°C", `${arrow} ${f(last.temp_rate, 1)} °C/min`, tTone),
      kpi("Battery", last.battery_pct == null ? "—" : last.battery_pct, "%", `${f(last.battery_v)} V`, last.battery_pct != null && last.battery_pct < 15 ? "warn" : ""),
      kpi("Wi-Fi", last.rssi == null ? "—" : last.rssi, "dBm", sig, last.rssi != null && last.rssi <= -80 ? "warn" : "")
    ].join("");

    // gauges
    const vmax = Math.max(11.2, C.VIB_ALARM_MMS * 1.5);
    gauge($("gVib"), { value: last.vel_ewma, min: 0, max: +vmax.toFixed(1), unit: "mm/s", label: "Vibration velocity", digits: 2,
      zones: [[0, 1.4, "#1f8f57"], [1.4, C.VIB_WARN_MMS, COL.ok], [C.VIB_WARN_MMS, C.VIB_ALARM_MMS, COL.warn], [C.VIB_ALARM_MMS, +vmax.toFixed(1), COL.bad]] });
    gauge($("gTemp"), { value: last.temp_c, min: 20, max: 110, unit: "°C", label: "Casing temperature", digits: 1,
      zones: [[20, C.TEMP_WARN_C, COL.ok], [C.TEMP_WARN_C, C.TEMP_ALARM_C, COL.warn], [C.TEMP_ALARM_C, 110, COL.bad]] });

    $("rate").innerHTML = `<b class="${last.temp_rate > 1.5 ? "up" : ""}">${arrow} ${f(last.temp_rate, 1)}</b><span>°C/min</span>`;

    // charts (throttle to 1 per second)
    if (Date.now() - lastDraw > 900) { drawCharts(view); lastDraw = Date.now(); }

    // log
    const ev = events(rows.filter(r => r.t >= Date.now() - 864e5));
    $("log").innerHTML = ev.length ? ev.map(e => `<li class="${e.kind}"><time>${hms(e.t)}</time><div><b>${esc(e.title)}</b><p>${esc(e.detail)}</p></div></li>`).join("")
      : `<li class="empty"><div><b>No events in the last 24 hours</b><p>The motor has stayed in one state.</p></div></li>`;

    // baseline facts
    const relearn = [...rows].reverse().find(r => r.event === "BASELINE_RELEARN");
    const before = relearn ? rows[rows.indexOf(relearn) - 1] : null;
    facts($("baseFacts"), [
      ["Current baseline", `${f(last.baseline)} mm/s`],
      ["Last relearned", relearn ? new Date(relearn.t).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "Not in the last 24 h"],
      ["Previous baseline", before ? `${f(before.baseline)} mm/s` : "—"],
      ["Warning at", `${f(last.baseline * C.RATIO_WARN)} mm/s (${C.RATIO_WARN}×)`],
      ["Alarm at", `${f(last.baseline * C.RATIO_ALARM)} mm/s (${C.RATIO_ALARM}×)`]
    ]);
    const n = view.length, exp = range / (C.SAMPLE_PERIOD_S * 1e3);
    facts($("devFacts"), [
      ["Device ID", esc(C.DEVICE_ID)],
      ["Connection", st === "OFFLINE" ? `<span class="tag bad">Offline</span>` : `<span class="tag ok">Online</span>`],
      ["Last seen", `${Math.max(0, Math.round(ageS))} s ago`],
      ["Battery", `${last.battery_pct ?? "—"} % · ${f(last.battery_v)} V`],
      ["Data received", `${Math.min(100, Math.round(n / exp * 100))} % of expected readings`]
    ]);
    $("csvInfo").textContent = `${n.toLocaleString()} readings in the selected range.`;
  }

  function csv() {
    const rows = D.state.rows.filter(r => r.t >= Date.now() - range);
    const head = "timestamp,vel_rms_mms,vel_ewma_mms,baseline_mms,ratio,temp_c,temp_rate_c_min,status,battery_pct,rssi_dbm,event";
    const body = rows.map(r => [new Date(r.t).toISOString(), r.vel_rms, r.vel_ewma, r.baseline, f(r.ratio, 3), r.temp_c, f(r.temp_rate, 2), r.status, r.battery_pct ?? "", r.rssi ?? "", r.event ?? ""].join(","));
    const blob = new Blob([head + "\n" + body.join("\n")], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `motorhealth_${C.DEVICE_ID}_${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
  }

  function setConn() {
    const s = D.state, el = $("conn");
    el.className = "conn " + (s.error ? "bad" : s.mode);
    el.querySelector("span").textContent = s.error ? "Database error" : s.mode === "live" ? "Live · Supabase" : "Demo data";
    el.title = s.error || (s.mode === "demo" ? "Simulated readings. Add your Supabase keys in config.js to go live." : "Receiving live readings");
    if (s.mode === "demo") $("foot").textContent = "Showing simulated demo data. Add your Supabase keys in config.js to show live readings.";
  }

  window.MH_DASH = {
    init() {
      initCharts();
      $("range").addEventListener("click", e => {
        const b = e.target.closest("button"); if (!b) return;
        range = +b.dataset.r; lastDraw = 0;
        [...$("range").children].forEach(x => x.classList.toggle("on", x === b));
        render();
      });
      $("csvBtn").addEventListener("click", csv);
      D.on(kind => { if (kind === "error") { setConn(); $("statusWhy").textContent = "Could not load readings: " + D.state.error; return; } setConn(); render(); });
      setInterval(render, 1000);
    },
    resize() { vibChart && vibChart.resize(); tempChart && tempChart.resize(); }
  };
})();
