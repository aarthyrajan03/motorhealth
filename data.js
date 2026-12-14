/* Data layer: live Supabase readings, or a realistic simulator when not configured. */
(function () {
  const C = window.MH_CONFIG;
  const listeners = [];
  const state = { mode: "demo", rows: [], error: null };

  // --- shared helpers -------------------------------------------------------
  function classify(r) {
    const vibA = r.ratio >= C.RATIO_ALARM || r.vel_ewma >= C.VIB_ALARM_MMS;
    const vibW = r.ratio >= C.RATIO_WARN || r.vel_ewma >= C.VIB_WARN_MMS;
    const tA = r.temp_c >= C.TEMP_ALARM_C, tW = r.temp_c >= C.TEMP_WARN_C;
    if (vibA || tA) return "ALARM";
    if (vibW || tW) return "WARNING";
    return "NORMAL";
  }
  function normalise(r) {
    const o = {
      t: new Date(r.created_at).getTime(),
      vel_rms: +r.vel_rms, vel_ewma: +r.vel_ewma, baseline: +r.baseline,
      temp_c: +r.temp_c, temp_rate: r.temp_rate == null ? null : +r.temp_rate,
      battery_v: r.battery_v == null ? null : +r.battery_v,
      battery_pct: r.battery_pct == null ? null : +r.battery_pct,
      rssi: r.rssi == null ? null : +r.rssi,
      event: r.event || null
    };
    o.ratio = r.ratio != null ? +r.ratio : (o.baseline > 0 ? o.vel_ewma / o.baseline : 0);
    o.status = r.status || (o.baseline > 0 ? classify(o) : "LEARNING");
    return o;
  }
  function emit(kind) { listeners.forEach(f => f(kind, state)); }

  // --- demo simulator --------------------------------------------------------
  // A 40-minute story that repeats: healthy → bearing wear drift → alarm →
  // motor stopped for maintenance → baseline relearned → healthy again.
  const CYCLE = 40 * 60e3;
  let origin = 0, ewma = null, lastP = null;
  function rnd(seed) { let s = seed % 2147483647; if (s <= 0) s += 2147483646; return () => (s = s * 16807 % 2147483647) / 2147483647; }
  const noise = rnd(7);
  function sim(t) {
    const p = ((t - origin) % CYCLE + CYCLE) % CYCLE / 60e3; // minutes into cycle
    const cycleNo = Math.floor((t - origin) / CYCLE);
    const base = (cycleNo + (p >= 36 ? 1 : 0)) % 2 ? 1.12 : 1.2;
    let target, running = true, ev = null;
    if (p < 15) target = base * (1 + 0.04 * Math.sin(p));
    else if (p < 30) target = base * (1 + 1.05 * Math.pow((p - 15) / 15, 1.6));
    else if (p < 34) target = base * (2.1 + 0.6 * ((p - 30) / 4));
    else if (p < 36) { target = 0.08; running = false; }
    else target = base * 0.98;
    const knock = noise() < 0.015 ? 1.8 : 1;
    const raw = Math.max(0.02, target * (1 + (noise() - 0.5) * 0.28) * knock);
    ewma = ewma == null ? raw : 0.12 * raw + 0.88 * ewma;
    let b = base;
    if (lastP != null && lastP < 36 && p >= 36) ev = "BASELINE_RELEARN";
    if (lastP != null && lastP < 34 && p >= 34) ev = "MOTOR_STOPPED";
    lastP = p;
    const heat = running ? 36 + 7 * (ewma / base) + (p > 28 && p < 34 ? (p - 28) * 3.2 : 0) : 46 - (p - 34) * 3;
    const temp = heat + 1.2 * Math.sin(t / 5e5) + (noise() - 0.5) * 0.3;
    const hrs = ((t % 864e5) / 36e5);
    const bv = 4.15 - 0.42 * (hrs / 24) + (noise() - 0.5) * 0.01;
    return {
      created_at: new Date(t).toISOString(),
      vel_rms: +raw.toFixed(3), vel_ewma: +ewma.toFixed(3), baseline: b,
      temp_c: +temp.toFixed(2), battery_v: +bv.toFixed(3),
      battery_pct: Math.round(Math.max(0, Math.min(100, (bv - 3.3) / 0.9 * 100))),
      rssi: Math.round(-60 + (noise() - 0.5) * 8), event: ev
    };
  }
  function addRates(rows) {
    // temperature rise rate over ~60 s
    let j = 0;
    for (let i = 0; i < rows.length; i++) {
      while (rows[i].t - rows[j].t > 60e3) j++;
      const dt = (rows[i].t - rows[j].t) / 60e3;
      if (rows[i].temp_rate == null) rows[i].temp_rate = dt > 0.2 ? (rows[i].temp_c - rows[j].temp_c) / dt : 0;
    }
    return rows;
  }
  function startDemo() {
    state.mode = "demo";
    const now = Date.now(), step = C.SAMPLE_PERIOD_S * 1e3;
    origin = now - 27 * 60e3; // land "now" in the warning drift
    const rows = [];
    for (let t = now - 864e5; t <= now; t += step) rows.push(normalise(sim(t)));
    state.rows = addRates(rows);
    emit("reset");
    setInterval(() => {
      const r = normalise(sim(Date.now()));
      state.rows.push(r);
      addRates(state.rows.slice(-40)); // rate for the new row
      if (state.rows.length > 30000) state.rows.splice(0, 1000);
      emit("append");
    }, step);
  }

  // --- live Supabase --------------------------------------------------------
  let client = null;
  async function loadLive(rangeMs) {
    const since = new Date(Date.now() - rangeMs).toISOString();
    const all = [];
    for (let from = 0; from < 40000; from += 1000) {
      const { data, error } = await client.from("readings").select("*")
        .eq("device_id", C.DEVICE_ID).gte("created_at", since)
        .order("created_at", { ascending: true }).range(from, from + 999);
      if (error) throw error;
      all.push(...data);
      if (data.length < 1000) break;
    }
    state.rows = addRates(all.map(normalise));
  }
  async function startLive() {
    state.mode = "live";
    client = window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY);
    try {
      await loadLive(864e5);
      emit("reset");
    } catch (e) {
      state.error = e.message || String(e);
      emit("error");
      return;
    }
    client.channel("readings-" + C.DEVICE_ID)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "readings", filter: "device_id=eq." + C.DEVICE_ID },
        payload => {
          state.rows.push(normalise(payload.new));
          addRates(state.rows.slice(-40));
          emit("append");
        })
      .subscribe(s => { state.realtime = s; emit("conn"); });
  }

  window.MH_DATA = {
    state, classify,
    on(f) { listeners.push(f); },
    start() {
      if (C.SUPABASE_URL && C.SUPABASE_ANON_KEY && !/PASTE/.test(C.SUPABASE_ANON_KEY) && window.supabase) startLive();
      else startDemo();
    }
  };
})();
