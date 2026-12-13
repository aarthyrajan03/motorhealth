/* How it works: a physically lit, exploded 3D model of the device (three.js r128).
   Units: 1 unit = 10 mm. Every part is modelled in its assembled position and
   slides out along its own explode vector. */
(function () {
  const PARTS = window.MH_PARTS;
  let renderer, scene, camera, controls, model, ground, raf = 0, active = false, ready = false;
  let explodeT = 1, explodeTarget = 1, selected = null, hovered = null, showCover = true;
  const P = {}, cables = [], pickables = [];
  const ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
  const V = (x, y, z) => new THREE.Vector3(x, y, z);

  // ---------------- textures ----------------
  function canvasTex(w, h, draw, color = true) {
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const g = c.getContext("2d"); draw(g, w, h);
    const t = new THREE.CanvasTexture(c);
    if (color) t.encoding = THREE.sRGBEncoding;
    t.anisotropy = 8;
    t.userData = { canvas: c, ctx: g };
    return t;
  }
  const FONT = "'IBM Plex Sans', Arial, sans-serif";
  function seed(s) { return () => (s = s * 16807 % 2147483647) / 2147483647; }

  // ---------------- materials ----------------
  const M = {
    gold: () => new THREE.MeshStandardMaterial({ color: 0xd9ad55, metalness: 1, roughness: 0.22 }),
    steel: () => new THREE.MeshStandardMaterial({ color: 0xcfd4da, metalness: 1, roughness: 0.28 }),
    brushed: () => new THREE.MeshStandardMaterial({ color: 0xb9bfc6, metalness: 1, roughness: 0.38 }),
    brass: () => new THREE.MeshStandardMaterial({ color: 0xc19a45, metalness: 1, roughness: 0.35 }),
    blackPlastic: () => new THREE.MeshStandardMaterial({ color: 0x17191c, roughness: 0.55 }),
    nylon: () => new THREE.MeshStandardMaterial({ color: 0xeee9dc, roughness: 0.6 }),
    rubber: () => new THREE.MeshStandardMaterial({ color: 0x121314, roughness: 0.85 }),
    epoxy: (map) => new THREE.MeshStandardMaterial({ color: 0xffffff, map, roughness: 0.42 }),
    fr4: () => new THREE.MeshStandardMaterial({ color: 0x8a7f5f, roughness: 0.85 })
  };

  // ---------------- geometry helpers ----------------
  function rrect(w, d, r, cx = 0, cz = 0) {
    const s = new THREE.Shape(), x = cx - w / 2, y = -cz - d / 2;
    s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
    s.lineTo(x + w, y + d - r); s.quadraticCurveTo(x + w, y + d, x + w - r, y + d);
    s.lineTo(x + r, y + d); s.quadraticCurveTo(x, y + d, x, y + d - r);
    s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
    return s;
  }
  function extrudeY(shape, h, bevel = 0.02, segs = 3) {
    const g = new THREE.ExtrudeGeometry(shape, { depth: Math.max(0.001, h - 2 * bevel), bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: segs, curveSegments: 16 });
    g.rotateX(-Math.PI / 2); g.translate(0, bevel, 0);
    return g;
  }
  function rbox(w, h, d, r, mat) { return new THREE.Mesh(extrudeY(rrect(w, d, r), h, Math.min(r * 0.6, h * 0.3)), mat); }
  function box(w, h, d, mat) { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); return m; }
  function at(o, x, y, z) { o.position.set(x, y, z); return o; }
  function cyl(r, h, mat, seg = 32) { return new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), mat); }
  // box whose top face carries a texture
  function texBox(w, h, d, topMat, sideMat) { return new THREE.Mesh(new THREE.BoxGeometry(w, h, d), [sideMat, sideMat, topMat, sideMat, sideMat, sideMat]); }

  // ---------------- PCB artwork ----------------
  // Main board 64 x 40 mm, black ENIG. Canvas top = -z, left = -x.
  const PCB = { w: 6.4, d: 4.0, y: 1.0, t: 0.16 };
  const PX = 320;
  const pcbPx = (x, z) => [(x + PCB.w / 2) * PX, (z + PCB.d / 2) * PX];
  const FOOT = {
    xiao: { x: -2.05, z: 0.15, w: 2.1, d: 1.75 },
    imu: { x: 1.45, z: -0.55, w: 2.56, d: 1.78 },
    oledHdr: { x: -1.0, z: -1.25 },
    j1: { x: 2.7, z: 1.35 }, j2: { x: -0.35, z: 1.55 },
    sw1: { x: 0.55, z: -1.72 }, sw2: { x: 2.35, z: 0.95 }
  };
  function pcbArt() {
    const W = PCB.w * PX, H = PCB.d * PX;
    const pads = [], holes = [], silk = [];
    const sq = (x, z, w, d) => pads.push([x, z, w, d]);
    const hole = (x, z, r) => { holes.push([x, z, r]); };
    // XIAO castellated pads (7 per long side)
    for (let i = 0; i < 7; i++) {
      const x = FOOT.xiao.x - 0.762 + i * 0.254;
      sq(x, FOOT.xiao.z - 0.875, 0.16, 0.22); sq(x, FOOT.xiao.z + 0.875, 0.16, 0.22);
    }
    // IMU header (1 x 8) and OLED header (1 x 4)
    for (let i = 0; i < 8; i++) hole(FOOT.imu.x - 0.889 + i * 0.254, FOOT.imu.z + 0.76, 0.09);
    for (let i = 0; i < 4; i++) hole(FOOT.oledHdr.x - 0.381 + i * 0.254, FOOT.oledHdr.z, 0.09);
    // connectors, switches
    for (let i = 0; i < 3; i++) sq(FOOT.j1.x - 0.25 + i * 0.25, FOOT.j1.z, 0.12, 0.3);
    for (let i = 0; i < 2; i++) sq(FOOT.j2.x - 0.1 + i * 0.2, FOOT.j2.z, 0.1, 0.28);
    for (let i = 0; i < 3; i++) sq(FOOT.sw1.x - 0.25 + i * 0.25, FOOT.sw1.z + 0.05, 0.12, 0.2);
    [[-0.32, -0.22], [0.32, -0.22], [-0.32, 0.22], [0.32, 0.22]].forEach(([a, b]) => sq(FOOT.sw2.x + a, FOOT.sw2.z + b, 0.14, 0.12));
    // 0603 passives: divider R1 R2, decoupling C1 C2, pull-ups R3 R4 R5
    const passives = [[-0.3, 0.4, "R1"], [-0.3, 0.7, "R2"], [-0.6, 0.95, "C1"], [0.2, 0.35, "R3"], [0.2, 0.65, "R4"], [1.95, 1.4, "R5"], [0.55, 1.0, "C2"]];
    passives.forEach(([x, z]) => { sq(x - 0.07, z, 0.07, 0.09); sq(x + 0.07, z, 0.07, 0.09); });
    // mounting holes
    const mh = [[-2.85, -1.65], [2.85, -1.65], [-2.85, 1.65], [2.85, 1.65]];

    const col = canvasTex(W, H, (g) => {
      g.fillStyle = "#0d1310"; g.fillRect(0, 0, W, H);
      // ground pour texture
      const r = seed(11); g.globalAlpha = 0.05;
      for (let i = 0; i < 2500; i++) { g.fillStyle = r() > 0.5 ? "#2a3a30" : "#000"; g.fillRect(r() * W, r() * H, 2, 2); }
      g.globalAlpha = 1;
      // traces
      g.lineCap = "round"; g.lineJoin = "round";
      const tr = (pts, w = 9) => {
        g.strokeStyle = "#1a271f"; g.lineWidth = w + 4; g.beginPath(); pts.forEach(([x, z], i) => { const [a, b] = pcbPx(x, z); i ? g.lineTo(a, b) : g.moveTo(a, b); }); g.stroke();
        g.strokeStyle = "#213328"; g.lineWidth = w; g.stroke();
      };
      for (let i = 0; i < 7; i++) { const x = FOOT.xiao.x - 0.762 + i * 0.254; tr([[x, FOOT.xiao.z - 0.875], [x, -1.0 - i * 0.05], [x + 0.6, -1.4 - i * 0.04]], 7); }
      tr([[-1.27, -1.25], [-0.6, -1.1], [0.4, -1.1], [0.8, -0.2]], 10);
      tr([[-0.89, -1.25], [-0.5, -0.95], [0.3, -0.95], [0.6, -0.1]], 10);
      tr([[FOOT.xiao.x + 0.762, 1.03], [-0.3, 1.2], [0.8, 1.2], [2.45, 1.35]], 10);
      tr([[FOOT.xiao.x + 0.508, 1.03], [-0.6, 1.35], [-0.45, 1.55]], 14);
      tr([[-0.3, 0.4], [-0.3, 0.7]], 8); tr([[-0.23, 0.4], [0.13, 0.35]], 7);
      tr([[0.2, 0.35], [0.9, 0.35], [1.2, -0.0]], 7); tr([[0.2, 0.65], [1.0, 0.65], [1.4, 0.1]], 7);
      tr([[0.55, -1.67], [0.55, -1.35], [-0.2, -1.35]], 12);
      tr([[2.03, 0.73], [1.6, 0.4], [1.0, 0.4]], 8);
      tr([[2.95, 1.35], [3.0, 0.5], [2.2, -0.0]], 8);
      // vias
      g.fillStyle = "#c9a24a";
      [[0.8, -0.2], [0.6, -0.1], [1.2, 0.0], [1.4, 0.1], [2.2, 0.0], [-0.2, -1.35], [1.0, 0.4]].forEach(([x, z]) => { const [a, b] = pcbPx(x, z); g.beginPath(); g.arc(a, b, 9, 0, 7); g.fill(); g.fillStyle = "#050605"; g.beginPath(); g.arc(a, b, 4, 0, 7); g.fill(); g.fillStyle = "#c9a24a"; });
      // pads
      g.fillStyle = "#d7ae55";
      pads.forEach(([x, z, w, d]) => { const [a, b] = pcbPx(x - w / 2, z - d / 2); g.fillRect(a, b, w * PX, d * PX); });
      holes.forEach(([x, z, r]) => { const [a, b] = pcbPx(x, z); g.fillStyle = "#d7ae55"; g.beginPath(); g.arc(a, b, r * PX, 0, 7); g.fill(); g.fillStyle = "#050605"; g.beginPath(); g.arc(a, b, r * PX * 0.5, 0, 7); g.fill(); });
      mh.forEach(([x, z]) => { const [a, b] = pcbPx(x, z); g.fillStyle = "#d7ae55"; g.beginPath(); g.arc(a, b, 0.24 * PX, 0, 7); g.fill(); g.fillStyle = "#050605"; g.beginPath(); g.arc(a, b, 0.14 * PX, 0, 7); g.fill(); });
      // silkscreen
      g.strokeStyle = "#e9ecef"; g.fillStyle = "#e9ecef"; g.lineWidth = 4;
      const outline = (x, z, w, d) => { const [a, b] = pcbPx(x - w / 2, z - d / 2); g.strokeRect(a, b, w * PX, d * PX); };
      outline(FOOT.xiao.x, FOOT.xiao.z, 2.2, 1.85); outline(FOOT.imu.x, FOOT.imu.z, 2.62, 1.84);
      outline(FOOT.j1.x, FOOT.j1.z + 0.05, 0.95, 0.55); outline(FOOT.j2.x, FOOT.j2.z + 0.05, 0.6, 0.5);
      outline(FOOT.sw2.x, FOOT.sw2.z, 0.72, 0.62); outline(FOOT.sw1.x, FOOT.sw1.z, 0.9, 0.4);
      const txt = (s, x, z, size = 34, w = 600, align = "center") => { const [a, b] = pcbPx(x, z); g.font = `${w} ${size}px ${FONT}`; g.textAlign = align; g.textBaseline = "middle"; g.fillText(s, a, b); };
      txt("U1  XIAO ESP32-S3", FOOT.xiao.x, FOOT.xiao.z + 1.18, 30);
      txt("U2  BNO085", FOOT.imu.x, FOOT.imu.z - 1.06, 30);
      txt("J1 DS18B20", FOOT.j1.x, FOOT.j1.z + 0.5, 26); txt("J2 BATT", FOOT.j2.x, FOOT.j2.z - 0.38, 26);
      txt("SW2 RELEARN", FOOT.sw2.x, FOOT.sw2.z - 0.48, 26); txt("SW1 PWR", FOOT.sw1.x + 0.85, FOOT.sw1.z + 0.02, 26);
      txt("DS1 OLED", FOOT.oledHdr.x - 0.95, FOOT.oledHdr.z, 26);
      txt("GND VCC SCL SDA", FOOT.oledHdr.x, FOOT.oledHdr.z + 0.25, 18, 500);
      passives.forEach(([x, z, n]) => txt(n, x - 0.25, z, 18, 500));
      txt("MOTORHEALTH", 0.2, 1.72, 48, 700, "left"); txt("MAIN BOARD  REV 1.2  ·  2026", 0.2, 1.88, 24, 500, "left");
      txt("+", FOOT.j2.x - 0.1, FOOT.j2.z + 0.3, 28); txt("−", FOOT.j2.x + 0.1, FOOT.j2.z + 0.3, 28);
    });
    // roughness (G) + metalness (B) packed map
    const rm = canvasTex(W, H, (g) => {
      g.fillStyle = "rgb(0,150,0)"; g.fillRect(0, 0, W, H);
      g.fillStyle = "rgb(0,55,255)";
      pads.forEach(([x, z, w, d]) => { const [a, b] = pcbPx(x - w / 2, z - d / 2); g.fillRect(a, b, w * PX, d * PX); });
      holes.forEach(([x, z, r]) => { const [a, b] = pcbPx(x, z); g.beginPath(); g.arc(a, b, r * PX, 0, 7); g.fill(); });
      mh.forEach(([x, z]) => { const [a, b] = pcbPx(x, z); g.beginPath(); g.arc(a, b, 0.24 * PX, 0, 7); g.fill(); });
    }, false);
    return { col, rm };
  }

  // ---------------- small textured parts ----------------
  function chipTex(lines, bg = "#1b1c1f", w = 256, h = 192) {
    return canvasTex(w, h, (g) => {
      g.fillStyle = bg; g.fillRect(0, 0, w, h);
      g.fillStyle = "rgba(255,255,255,.04)"; for (let i = 0; i < 600; i++) g.fillRect(Math.random() * w, Math.random() * h, 1, 1);
      g.fillStyle = "#9aa0a6"; g.textAlign = "center";
      lines.forEach((l, i) => { g.font = `${i ? 500 : 600} ${i ? 22 : 30}px ${FONT}`; g.fillText(l, w / 2, h / 2 - (lines.length - 1) * 16 + i * 34); });
      g.beginPath(); g.arc(22, 22, 8, 0, 7); g.fillStyle = "#2c2e33"; g.fill();
    });
  }
  function shieldTex() {
    return canvasTex(512, 480, (g, w, h) => {
      const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, "#d9dde1"); gr.addColorStop(1, "#c4c9ce"); g.fillStyle = gr; g.fillRect(0, 0, w, h);
      g.globalAlpha = .06; for (let y = 0; y < h; y += 3) { g.fillStyle = y % 6 ? "#fff" : "#000"; g.fillRect(0, y, w, 1); } g.globalAlpha = 1;
      g.fillStyle = "#6f757c"; g.textAlign = "center";
      g.font = `700 54px ${FONT}`; g.fillText("XIAO", w / 2, 170);
      g.font = `600 44px ${FONT}`; g.fillText("ESP32S3", w / 2, 230);
      g.font = `500 26px ${FONT}`; g.fillText("Wi-Fi · BLE 5.0", w / 2, 300); g.fillText("8MB PSRAM · 8MB FLASH", w / 2, 340);
      g.strokeStyle = "#7d838a"; g.lineWidth = 3; g.strokeRect(70, 380, 120, 60); g.font = `600 22px ${FONT}`; g.fillText("CE  FCC", 330, 418);
    });
  }
  function boardTex(bg, title, sub, pins, w = 512, h = 356) {
    return canvasTex(w, h, (g) => {
      g.fillStyle = bg; g.fillRect(0, 0, w, h);
      g.fillStyle = "rgba(255,255,255,.035)"; for (let i = 0; i < 900; i++) g.fillRect(Math.random() * w, Math.random() * h, 2, 2);
      g.fillStyle = "#d7ae55";
      [[24, 24], [w - 24, 24], [24, h - 24], [w - 24, h - 24]].forEach(([x, y]) => { g.beginPath(); g.arc(x, y, 16, 0, 7); g.fill(); g.fillStyle = "#0a0a0a"; g.beginPath(); g.arc(x, y, 9, 0, 7); g.fill(); g.fillStyle = "#d7ae55"; });
      pins.forEach((p, i) => { const x = w / 2 - (pins.length - 1) * 25 + i * 50, y = h - 34; g.fillStyle = "#d7ae55"; g.beginPath(); g.arc(x, y, 13, 0, 7); g.fill(); g.fillStyle = "#0a0a0a"; g.beginPath(); g.arc(x, y, 6, 0, 7); g.fill(); g.fillStyle = "#f2f2f2"; g.font = `600 14px ${FONT}`; g.textAlign = "center"; g.fillText(p, x, y - 22); });
      g.fillStyle = "#f2f2f2"; g.textAlign = "left"; g.font = `700 30px ${FONT}`; g.fillText(title, 46, 60); g.font = `500 20px ${FONT}`; g.fillText(sub, 46, 88);
    });
  }
  function lipoTex() {
    return canvasTex(1024, 680, (g, w, h) => {
      g.fillStyle = "#e9edf1"; g.fillRect(0, 0, w, h);
      g.fillStyle = "#1c4f9c"; g.fillRect(0, 0, w, 150);
      g.fillStyle = "#fff"; g.font = `700 78px ${FONT}`; g.fillText("3.7V  1000mAh", 50, 102);
      g.fillStyle = "#1b2430"; g.font = `600 46px ${FONT}`; g.fillText("Li-Polymer Battery", 50, 240);
      g.font = `500 34px ${FONT}`; g.fillText("Model 503450  ·  3.7Wh", 50, 300); g.fillText("Rated 3.7V  ·  Charge 4.2V max", 50, 350);
      g.fillStyle = "#c62828"; g.fillRect(50, 400, 40, 40); g.fillStyle = "#111"; g.fillRect(110, 400, 40, 40);
      g.fillStyle = "#1b2430"; g.font = `500 28px ${FONT}`; g.fillText("RED +   BLACK −   Built-in protection PCM", 170, 432);
      g.strokeStyle = "#1b2430"; g.lineWidth = 4;
      for (let i = 0; i < 4; i++) { const x = 60 + i * 120, y = 500; g.strokeRect(x, y, 90, 90); }
      g.font = `600 22px ${FONT}`; g.fillStyle = "#1b2430"; ["CE", "UN38.3", "RoHS", "♻"].forEach((s, i) => { g.textAlign = "center"; g.fillText(s, 105 + i * 120, 553); });
      g.textAlign = "left"; g.font = `500 22px ${FONT}`; g.fillText("Do not puncture, short-circuit or expose to heat above 60 °C.", 560, 540); g.fillText("Made for MotorHealth · 2026", 560, 575);
    });
  }
  function kaptonTex() {
    return canvasTex(256, 128, (g, w, h) => { const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, "#d98a1c"); gr.addColorStop(1, "#b86a0e"); g.fillStyle = gr; g.fillRect(0, 0, w, h); g.globalAlpha = .15; g.fillStyle = "#fff"; for (let i = 0; i < 40; i++) g.fillRect(Math.random() * w, Math.random() * h, 30, 1); });
  }
  let oledTex;
  function drawOled(r) {
    const g = oledTex.userData.ctx, w = 512, h = 256;
    g.fillStyle = "#03060a"; g.fillRect(0, 0, w, h);
    const st = r ? r.status : "NORMAL";
    g.fillStyle = "#9fe7ff";
    g.font = `600 26px ${FONT}`; g.textAlign = "left"; g.fillText("MOTORHEALTH  M-01", 18, 36);
    // wifi bars
    for (let i = 0; i < 4; i++) g.fillRect(450 + i * 12, 34 - i * 6 - 6, 8, 6 + i * 6);
    g.fillRect(18, 50, w - 36, 2);
    const big = r ? r.vel_ewma.toFixed(2) : "1.21";
    g.font = `700 84px ${FONT}`; g.fillText(big, 18, 140);
    const bw = g.measureText(big).width;
    g.font = `600 28px ${FONT}`; g.fillText("mm/s", 30 + bw, 140);
    g.font = `600 34px ${FONT}`; g.fillText(`${r ? r.temp_c.toFixed(1) : "44.0"} °C`, 18, 200);
    g.fillText(`${r ? r.ratio.toFixed(2) : "1.00"}×`, 220, 200);
    // status block
    g.fillStyle = st === "NORMAL" ? "#9fe7ff" : "#ffffff";
    g.fillRect(350, 165, 144, 44); g.fillStyle = "#03060a"; g.font = `700 26px ${FONT}`; g.textAlign = "center";
    g.fillText(st === "WARNING" ? "WARN" : st, 422, 196);
    g.fillStyle = "#9fe7ff"; g.textAlign = "left"; g.font = `500 20px ${FONT}`; g.fillText(`BASE ${r ? r.baseline.toFixed(2) : "1.20"}  ·  BAT ${r && r.battery_pct != null ? r.battery_pct : 92}%`, 18, 240);
    oledTex.needsUpdate = true;
  }

  // ---------------- build the device ----------------
  function addPart(id, group, off, anchor) {
    group.traverse(o => {
      if (o.isMesh) {
        o.castShadow = true; o.receiveShadow = true;
        o.material = Array.isArray(o.material) ? o.material.map(m => m.clone()) : o.material.clone();
        o.userData.part = id; pickables.push(o);
      }
    });
    P[id] = { group, off, anchor };
    model.add(group);
  }

  function build() {
    model = new THREE.Group(); scene.add(model);

    // --- base housing (PETG, visible layer lines) ---
    const layers = canvasTex(8, 64, (g) => { g.fillStyle = "#808080"; g.fillRect(0, 0, 8, 64); g.fillStyle = "#5a5a5a"; for (let y = 0; y < 64; y += 8) g.fillRect(0, y, 8, 3); }, false);
    layers.wrapS = layers.wrapT = THREE.RepeatWrapping; layers.repeat.set(1, 6);
    const petg = new THREE.MeshPhysicalMaterial({ color: 0x3b424d, roughness: 0.5, clearcoat: 0.15, clearcoatRoughness: 0.6, bumpMap: layers, bumpScale: 0.004 });
    const base = new THREE.Group();
    const BW = 7.2, BD = 4.8, BR = 0.55;
    const wallS = rrect(BW, BD, BR); wallS.holes.push(rrect(BW - 0.36, BD - 0.36, BR - 0.18));
    base.add(new THREE.Mesh(extrudeY(wallS, 1.3, 0.03), petg));
    base.add(new THREE.Mesh(extrudeY(rrect(BW, BD, BR), 0.22, 0.03), petg));
    // standoffs with brass inserts
    [[-2.85, -1.65], [2.85, -1.65], [-2.85, 1.65], [2.85, 1.65]].forEach(([x, z]) => {
      base.add(at(cyl(0.26, 0.8, petg), x, 0.6, z));
      base.add(at(cyl(0.15, 0.06, M.brass(), 20), x, 1.0, z));
    });
    // battery cradle ribs
    [-2.6, 2.6].forEach(x => base.add(at(box(0.08, 0.25, 3.0, petg), x, 0.32, 0.2)));
    // cable gland on +x wall and USB-C cut-out on -x wall
    const gland = at(cyl(0.3, 0.28, M.rubber()), 3.72, 0.95, 1.35); gland.rotation.z = Math.PI / 2; base.add(gland);
    const nut = at(new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.12, 6), M.blackPlastic()), 3.62, 0.95, 1.35); nut.rotation.z = Math.PI / 2; base.add(nut);
    base.add(at(rbox(0.05, 0.38, 1.0, 0.12, M.rubber()), -3.6, 1.05, 0.15));
    // rubber feet
    [[-3, -1.9], [3, -1.9], [-3, 1.9], [3, 1.9]].forEach(([x, z]) => base.add(at(cyl(0.28, 0.06, M.rubber()), x, -0.03, z)));
    addPart("base", base, V(0, -1.35, 0), V(-3.1, 0.6, 2.4));

    // --- LiPo battery ---
    const bat = new THREE.Group();
    const lipoTop = new THREE.MeshStandardMaterial({ map: lipoTex(), roughness: 0.45, metalness: 0.0 });
    const foil = new THREE.MeshStandardMaterial({ color: 0xc8ccd2, metalness: 0.85, roughness: 0.35 });
    const pouch = texBox(4.6, 0.5, 3.2, lipoTop, foil); at(pouch, 0.25, 0.48, 0.2); bat.add(pouch);
    bat.add(at(rbox(4.66, 0.48, 3.26, 0.08, foil), 0.25, 0.22, 0.2));
    bat.add(at(box(0.25, 0.04, 3.0, foil), -2.18, 0.46, 0.2)); // seal flap
    const kap = new THREE.MeshStandardMaterial({ map: kaptonTex(), roughness: 0.3, transparent: true, opacity: 0.92 });
    bat.add(at(box(0.55, 0.36, 1.6, kap), -2.25, 0.46, 0.8)); // PCM under kapton
    addPart("battery", bat, V(0, -0.55, 0), V(1.6, 0.74, 0.6));

    // --- main PCB ---
    const art = pcbArt();
    const pcbMat = new THREE.MeshStandardMaterial({ map: art.col, roughnessMap: art.rm, metalnessMap: art.rm, roughness: 1, metalness: 1 });
    const pcbBot = new THREE.MeshStandardMaterial({ color: 0x0e1411, roughness: 0.6 });
    const edge = M.fr4();
    const pcb = new THREE.Group();
    const board = new THREE.Mesh(new THREE.BoxGeometry(PCB.w, PCB.t, PCB.d), [edge, edge, pcbMat, pcbBot, edge, edge]);
    at(board, 0, PCB.y + PCB.t / 2, 0); pcb.add(board);
    const T = PCB.y + PCB.t;
    // JST connectors
    const jst = (n, x, z, pitch, h = 0.6) => {
      const g = new THREE.Group();
      g.add(at(box(n * pitch + 0.25, h, 0.5, M.nylon()), 0, h / 2, 0));
      g.add(at(box(n * pitch + 0.05, h - 0.08, 0.36, M.blackPlastic()), 0, h / 2 + 0.06, 0.08));
      for (let i = 0; i < n; i++) g.add(at(box(0.05, h - 0.1, 0.05, M.gold()), -((n - 1) * pitch) / 2 + i * pitch, h / 2, 0.08));
      return at(g, x, T, z);
    };
    pcb.add(jst(3, FOOT.j1.x, FOOT.j1.z, 0.25, 0.6));
    pcb.add(jst(2, FOOT.j2.x, FOOT.j2.z, 0.2, 0.45));
    // SMD passives
    const resTop = new THREE.MeshStandardMaterial({ color: 0x111214, roughness: 0.5 });
    const capBody = new THREE.MeshStandardMaterial({ color: 0x9a7a52, roughness: 0.55 });
    [[-0.3, 0.4, 1], [-0.3, 0.7, 1], [-0.6, 0.95, 0], [0.2, 0.35, 1], [0.2, 0.65, 1], [1.95, 1.4, 1], [0.55, 1.0, 0]].forEach(([x, z, isR]) => {
      pcb.add(at(box(0.16, 0.05, 0.08, isR ? resTop : capBody), x, T + 0.025, z));
      [-1, 1].forEach(s => pcb.add(at(box(0.03, 0.052, 0.085, M.steel()), x + s * 0.075, T + 0.026, z)));
    });
    // brass screws through mounting holes
    [[-2.85, -1.65], [2.85, -1.65], [-2.85, 1.65], [2.85, 1.65]].forEach(([x, z]) => {
      pcb.add(at(cyl(0.2, 0.07, M.steel(), 24), x, T + 0.035, z));
      pcb.add(at(box(0.26, 0.02, 0.04, M.blackPlastic()), x, T + 0.07, z));
      pcb.add(at(box(0.04, 0.02, 0.26, M.blackPlastic()), x, T + 0.07, z));
    });
    addPart("pcb", pcb, V(0, 0.55, 0), V(0.4, T, 1.4));

    // --- Seeed XIAO ESP32-S3 ---
    const xiao = new THREE.Group();
    const xt = boardTex("#14181f", "", "", [], 256, 214);
    const xTop = new THREE.MeshStandardMaterial({ map: xt, roughness: 0.55 });
    const xSide = M.fr4();
    const xb = texBox(FOOT.xiao.w, 0.1, FOOT.xiao.d, xTop, xSide); at(xb, FOOT.xiao.x, T + 0.05 + 0.02, FOOT.xiao.z); xiao.add(xb);
    for (let i = 0; i < 7; i++) [-1, 1].forEach(s => xiao.add(at(box(0.12, 0.12, 0.06, M.gold()), FOOT.xiao.x - 0.762 + i * 0.254, T + 0.07, FOOT.xiao.z + s * 0.875)));
    const shTop = new THREE.MeshStandardMaterial({ map: shieldTex(), metalness: 1, roughness: 0.32 });
    const shSide = M.brushed();
    xiao.add(at(texBox(1.3, 0.24, 1.22, shTop, shSide), FOOT.xiao.x + 0.25, T + 0.24, FOOT.xiao.z));
    // USB-C receptacle
    const usb = rbox(0.75, 0.32, 0.9, 0.14, M.steel()); usb.rotation.y = Math.PI / 2; at(usb, FOOT.xiao.x - 0.83, T + 0.12, FOOT.xiao.z); xiao.add(usb);
    xiao.add(at(rbox(0.05, 0.18, 0.62, 0.06, M.blackPlastic()), FOOT.xiao.x - 1.26, T + 0.2, FOOT.xiao.z));
    // boot / reset buttons, LED, u.FL
    [[0.85, -0.55], [0.85, 0.55]].forEach(([dx, dz]) => { xiao.add(at(box(0.3, 0.1, 0.2, M.steel()), FOOT.xiao.x + dx, T + 0.17, FOOT.xiao.z + dz)); xiao.add(at(box(0.12, 0.08, 0.1, M.blackPlastic()), FOOT.xiao.x + dx, T + 0.24, FOOT.xiao.z + dz)); });
    xiao.add(at(box(0.08, 0.04, 0.05, new THREE.MeshStandardMaterial({ color: 0xffb04a, emissive: 0xff8a00, emissiveIntensity: 1.4 })), FOOT.xiao.x - 0.55, T + 0.14, FOOT.xiao.z - 0.6));
    xiao.add(at(cyl(0.1, 0.08, M.gold(), 20), FOOT.xiao.x + 0.95, T + 0.16, FOOT.xiao.z));
    addPart("xiao", xiao, V(0, 1.25, 0), V(FOOT.xiao.x + 0.25, T + 0.37, FOOT.xiao.z));

    // --- BNO085 IMU breakout on header ---
    const imu = new THREE.Group();
    const it = boardTex("#173a86", "BNO085", "9-DOF IMU · I²C", ["VIN", "3V", "GND", "SCL", "SDA", "INT", "RST", "PS0"]);
    const iTop = new THREE.MeshStandardMaterial({ map: it, roughness: 0.5 });
    const IY = T + 0.42;
    imu.add(at(texBox(FOOT.imu.w, 0.16, FOOT.imu.d, iTop, M.fr4()), FOOT.imu.x, IY, FOOT.imu.z));
    const chip = texBox(0.52, 0.11, 0.38, M.epoxy(chipTex(["BNO085", "CEVA 2533"])), M.blackPlastic());
    imu.add(at(chip, FOOT.imu.x + 0.15, IY + 0.135, FOOT.imu.z - 0.05));
    // STEMMA QT sockets
    [-1, 1].forEach(s => imu.add(at(box(0.3, 0.3, 0.6, M.nylon()), FOOT.imu.x + s * 1.05, IY + 0.23, FOOT.imu.z - 0.2)));
    // header: black strip + gold pins
    imu.add(at(box(2.05, 0.25, 0.25, M.blackPlastic()), FOOT.imu.x, T + 0.15, FOOT.imu.z + 0.76));
    for (let i = 0; i < 8; i++) imu.add(at(box(0.064, 0.62, 0.064, M.gold()), FOOT.imu.x - 0.889 + i * 0.254, T + 0.3, FOOT.imu.z + 0.76));
    imu.add(at(box(0.3, 0.06, 0.2, resTop), FOOT.imu.x - 0.6, IY + 0.11, FOOT.imu.z - 0.2));
    addPart("imu", imu, V(0.95, 2.05, 0.1), V(FOOT.imu.x + 0.15, IY + 0.2, FOOT.imu.z - 0.05));

    // --- 0.96" OLED module on 4-pin header ---
    const oled = new THREE.Group();
    const OY = 2.05;
    const ot = boardTex("#1d4fa6", "", "", ["GND", "VCC", "SCL", "SDA"], 512, 512);
    oled.add(at(texBox(2.73, 0.12, 2.78, new THREE.MeshStandardMaterial({ map: ot, roughness: 0.5 }), M.fr4()), FOOT.oledHdr.x, OY, FOOT.oledHdr.z + 1.18));
    oledTex = canvasTex(512, 256, () => {});
    drawOled(null);
    const glassFrame = new THREE.MeshPhysicalMaterial({ color: 0x0a0b0d, roughness: 0.08, clearcoat: 1, metalness: 0.2 });
    const screen = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: oledTex, emissiveIntensity: 1.25, roughness: 0.05, metalness: 0.1 });
    screen.userData = { keep: true };
    const glass = texBox(2.6, 0.14, 1.55, screen, glassFrame);
    glass.userData.keep = true;
    oled.add(at(glass, FOOT.oledHdr.x, OY + 0.13, FOOT.oledHdr.z + 1.28));
    // ribbon flex
    oled.add(at(box(1.0, 0.02, 0.4, new THREE.MeshStandardMaterial({ color: 0xc9892e, roughness: 0.35, metalness: 0.3 })), FOOT.oledHdr.x, OY + 0.07, FOOT.oledHdr.z + 2.2));
    // header pins down to PCB
    oled.add(at(box(1.05, 0.25, 0.25, M.blackPlastic()), FOOT.oledHdr.x, OY - 0.19, FOOT.oledHdr.z));
    for (let i = 0; i < 4; i++) oled.add(at(box(0.064, OY - T + 0.05, 0.064, M.gold()), FOOT.oledHdr.x - 0.381 + i * 0.254, (OY + T) / 2, FOOT.oledHdr.z));
    addPart("oled", oled, V(0, 3.05, -0.1), V(FOOT.oledHdr.x - 0.8, OY + 0.2, FOOT.oledHdr.z + 1.0));

    // --- slide switch ---
    const sw = new THREE.Group();
    sw.add(at(box(0.86, 0.36, 0.36, M.brushed()), FOOT.sw1.x, T + 0.18, FOOT.sw1.z));
    sw.add(at(box(0.18, 0.2, 0.3, M.blackPlastic()), FOOT.sw1.x - 0.12, T + 0.2, FOOT.sw1.z - 0.3));
    [-1, 0, 1].forEach(s => sw.add(at(box(0.05, 0.1, 0.06, M.steel()), FOOT.sw1.x + s * 0.25, T + 0.03, FOOT.sw1.z + 0.06)));
    addPart("switch", sw, V(0, 0.75, -1.9), V(FOOT.sw1.x, T + 0.38, FOOT.sw1.z));

    // --- relearn tactile button with tall cap ---
    const btn = new THREE.Group();
    btn.add(at(box(0.6, 0.32, 0.6, M.blackPlastic()), FOOT.sw2.x, T + 0.16, FOOT.sw2.z));
    btn.add(at(box(0.62, 0.04, 0.62, M.steel()), FOOT.sw2.x, T + 0.33, FOOT.sw2.z));
    const capM = new THREE.MeshPhysicalMaterial({ color: 0xf08a1c, roughness: 0.35, clearcoat: 0.6 });
    btn.add(at(cyl(0.2, 1.35, capM, 32), FOOT.sw2.x, T + 0.35 + 0.675, FOOT.sw2.z));
    btn.add(at(new THREE.Mesh(new THREE.SphereGeometry(0.2, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), capM), FOOT.sw2.x, T + 1.7, FOOT.sw2.z));
    addPart("button", btn, V(0.2, 2.45, 0.9), V(FOOT.sw2.x, T + 1.85, FOOT.sw2.z));

    // --- top cover (smoked translucent PETG) ---
    const cover = new THREE.Group();
    const CY = 1.32, CH = 1.42;
    const smoke = new THREE.MeshPhysicalMaterial({ color: 0x3a4452, roughness: 0.16, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.08, transparent: true, opacity: 0.38, depthWrite: false, side: THREE.DoubleSide });
    const cWall = rrect(BW, BD, BR); cWall.holes.push(rrect(BW - 0.36, BD - 0.36, BR - 0.18));
    const wall = new THREE.Mesh(extrudeY(cWall, CH - 0.2, 0.02), smoke); wall.position.y = CY; cover.add(wall);
    const roofS = rrect(BW, BD, BR);
    roofS.holes.push(rrect(2.45, 1.4, 0.08, FOOT.oledHdr.x, FOOT.oledHdr.z + 1.28));
    const hp = new THREE.Path(); hp.absarc(FOOT.sw2.x, -FOOT.sw2.z, 0.26, 0, Math.PI * 2, true); roofS.holes.push(hp);
    const roof = new THREE.Mesh(extrudeY(roofS, 0.2, 0.04), smoke); roof.position.y = CY + CH - 0.2; cover.add(roof);
    const win = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.02, transmission: 0, transparent: true, opacity: 0.12, clearcoat: 1, depthWrite: false });
    cover.add(at(box(2.45, 0.02, 1.4, win), FOOT.oledHdr.x, CY + CH - 0.05, FOOT.oledHdr.z + 1.28));
    [[-2.85, -1.65], [2.85, -1.65], [-2.85, 1.65], [2.85, 1.65]].forEach(([x, z]) => {
      cover.add(at(cyl(0.2, 0.06, M.steel(), 24), x, CY + CH + 0.03, z));
      cover.add(at(box(0.24, 0.02, 0.04, M.blackPlastic()), x, CY + CH + 0.06, z));
      cover.add(at(box(0.04, 0.02, 0.24, M.blackPlastic()), x, CY + CH + 0.06, z));
    });
    addPart("cover", cover, V(0, 4.8, 0), V(2.9, CY + CH, -1.2));

    // --- DS18B20 waterproof probe ---
    const probe = new THREE.Group();
    const PRX = 4.75, PRY = 0.3;
    const tube = cyl(0.3, 4.2, M.steel(), 40); tube.rotation.x = Math.PI / 2; at(tube, PRX, PRY, 0.3); probe.add(tube);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.3, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), M.steel()); tip.rotation.x = Math.PI / 2; at(tip, PRX, PRY, 2.4); probe.add(tip);
    const shrink = cyl(0.33, 0.9, new THREE.MeshPhysicalMaterial({ color: 0x111215, roughness: 0.4, clearcoat: 1 }), 32); shrink.rotation.x = Math.PI / 2; at(shrink, PRX, PRY, -2.15); probe.add(shrink);
    const taper = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.33, 0.3, 32), M.rubber()); taper.rotation.x = -Math.PI / 2; at(taper, PRX, PRY, -2.75); probe.add(taper);
    addPart("probe", probe, V(1.0, 1.0, 0), V(PRX, PRY + 0.3, 0.6));

    // --- cables (rebuilt as parts move) ---
    const wp = (id, x, y, z) => () => P[id].group.position.clone().add(V(x, y, z));
    cables.push({ r: 0.07, mat: new THREE.MeshStandardMaterial({ color: 0x141518, roughness: 0.45 }), pts: [
      wp("pcb", FOOT.j1.x, T + 0.35, FOOT.j1.z + 0.15), wp("pcb", FOOT.j1.x + 0.35, T + 0.25, FOOT.j1.z + 0.15),
      wp("base", 3.55, 0.95, 1.35), wp("base", 4.0, 0.95, 1.35), wp("probe", PRX, PRY + 0.2, -3.6), wp("probe", PRX, PRY, -2.85)] });
    [[0x2a2b2e, -0.1, 0.0], [0xc62828, 0.1, 0.0]].forEach(([c, dx]) => cables.push({ r: 0.035, mat: new THREE.MeshStandardMaterial({ color: c, roughness: 0.4 }), pts: [
      wp("battery", -2.5, 0.5, 1.2 + dx), wp("battery", -2.75, 0.55, 1.75 + dx), wp("pcb", -1.3, PCB.y - 0.1, 2.25), wp("pcb", FOOT.j2.x + dx, T + 0.55, 2.05), wp("pcb", FOOT.j2.x + dx, T + 0.3, FOOT.j2.z + 0.18)] }));
    cables.forEach(c => { c.mesh = new THREE.Mesh(new THREE.BufferGeometry(), c.mat); c.mesh.castShadow = true; model.add(c.mesh); });
  }

  function updateCables() {
    cables.forEach(c => {
      const curve = new THREE.CatmullRomCurve3(c.pts.map(f => f()), false, "centripetal");
      c.mesh.geometry.dispose();
      c.mesh.geometry = new THREE.TubeGeometry(curve, 80, c.r, 10, false);
    });
  }

  // ---------------- UI ----------------
  const ORDER = ["cover", "oled", "button", "xiao", "imu", "switch", "pcb", "probe", "battery", "base"];
  const byId = Object.fromEntries(PARTS.map(p => [p.id, p]));
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  function buildUI() {
    const list = document.getElementById("partsList");
    list.innerHTML = `<h2>Parts</h2><ol>${ORDER.map((id, i) => `<li><button data-id="${id}"><span class="n">${i + 1}</span>${esc(byId[id].name)}</button></li>`).join("")}</ol>`;
    list.addEventListener("click", e => { const b = e.target.closest("button"); if (b) select(b.dataset.id); });
    const hs = document.getElementById("hotspots");
    hs.innerHTML = ORDER.map((id, i) => `<button class="hs" data-id="${id}" aria-label="${esc(byId[id].name)}"><span class="n">${i + 1}</span><span class="t">${esc(byId[id].name)}</span></button>`).join("");
    hs.addEventListener("click", e => { const b = e.target.closest(".hs"); if (b) select(b.dataset.id); });
    hs.addEventListener("pointerover", e => { const b = e.target.closest(".hs"); hovered = b ? b.dataset.id : null; });
    hs.addEventListener("pointerout", () => { hovered = null; });
    document.getElementById("explode").addEventListener("input", e => { explodeTarget = e.target.value / 100; });
    const spin = document.getElementById("spinBtn");
    spin.addEventListener("click", () => { controls.autoRotate = !controls.autoRotate; spin.setAttribute("aria-pressed", controls.autoRotate); });
    const sh = document.getElementById("shellBtn");
    sh.addEventListener("click", () => { showCover = !showCover; P.cover.group.visible = showCover; sh.setAttribute("aria-pressed", showCover); });
    document.getElementById("resetBtn").addEventListener("click", () => { frame(); select(null); });
    select(null);
  }
  function select(id) {
    selected = id === selected ? null : id;
    document.querySelectorAll("#partsList button, .hs").forEach(b => b.classList.toggle("on", b.dataset.id === selected));
    const box = document.getElementById("partInfo");
    if (!selected) {
      box.innerHTML = `<h2>Inside the device</h2><p>Ten parts work together to turn motor vibration and heat into a clear Normal, Warning or Alarm.</p><p class="hint">Pick a numbered part on the model or in the list.</p>`;
      return;
    }
    const p = byId[selected], n = ORDER.indexOf(selected) + 1;
    box.innerHTML = `<div class="pi-h"><span class="n">${n}</span><div><h2>${esc(p.name)}</h2><p class="pn">${esc(p.pn)}</p></div><button class="x" aria-label="Close">×</button></div>
      <dl><dt>What it is</dt><dd>${esc(p.what)}</dd><dt>What it does</dt><dd>${esc(p.does)}</dd><dt>Data it gives</dt><dd>${esc(p.data)}</dd><dt>Why it matters</dt><dd>${esc(p.why)}</dd></dl>`;
    box.querySelector(".x").onclick = () => select(selected);
    if (selected === "cover" && !showCover) document.getElementById("shellBtn").click();
  }

  // ---------------- scene ----------------
  function frame() {
    const el = document.getElementById("scene"), narrow = el.clientWidth < 760;
    const d = narrow ? 1.25 : 1.18;
    camera.position.set(13 * d, 10.5 * d, 17 * d);
    controls.target.set(0.7, 2.6, 0);
    controls.update();
  }
  function init() {
    const el = document.getElementById("scene");
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: false });
    } catch (e) {
      document.getElementById("sceneLoading").textContent = "3D needs WebGL, which this browser has turned off.";
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.9;
    renderer.physicallyCorrectLights = true;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    el.appendChild(renderer.domElement);

    scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new THREE.RoomEnvironment(), 0.04).texture;

    camera = new THREE.PerspectiveCamera(30, 1, 0.1, 200);
    controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true; controls.dampingFactor = 0.07;
    controls.autoRotate = true; controls.autoRotateSpeed = 0.55;
    controls.minDistance = 6; controls.maxDistance = 40; controls.maxPolarAngle = Math.PI * 0.82;
    controls.enablePan = false;

    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(6, 14, 8); key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0004; key.shadow.radius = 4;
    Object.assign(key.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 40 });
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x8fb4ff, 1.2); rim.position.set(-8, 6, -8); scene.add(rim);
    scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x101318, 0.5));

    ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.ShadowMaterial({ opacity: 0.32 }));
    ground.rotation.x = -Math.PI / 2; ground.position.y = -1.75; ground.receiveShadow = true; scene.add(ground);

    build();
    // plastics and boards reflect the room less than metals do
    model.traverse(o => { if (!o.isMesh) return; (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { if (!m.userData.lin) { m.color && m.color.convertSRGBToLinear(); if (m.emissive && !m.emissiveMap) m.emissive.convertSRGBToLinear(); m.userData.lin = 1; } if (m.metalness !== undefined && m.metalness < 0.5 && !m.metalnessMap) m.envMapIntensity = 0.45; if (m.metalnessMap) m.envMapIntensity = 0.7; }); });
    buildUI();
    frame();
    resize();
    window.addEventListener("resize", resize);

    // picking
    let down = null;
    renderer.domElement.addEventListener("pointerdown", e => { down = [e.clientX, e.clientY]; });
    renderer.domElement.addEventListener("pointerup", e => {
      if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
      const id = pick(e); if (id) select(id);
    });
    renderer.domElement.addEventListener("pointermove", e => { if (e.buttons) return; const id = pick(e); hovered = id; renderer.domElement.style.cursor = id ? "pointer" : "grab"; });
    document.getElementById("sceneLoading").hidden = true;
    ready = true;
  }
  function pick(e) {
    const r = renderer.domElement.getBoundingClientRect();
    mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(mouse, camera);
    const hit = ray.intersectObjects(pickables.filter(o => o.userData.part !== "cover" || showCover), false)[0];
    return hit ? hit.object.userData.part : null;
  }
  function resize() {
    if (!renderer) return;
    const el = document.getElementById("scene"), w = el.clientWidth, h = el.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  const ease = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  const tmp = new THREE.Vector3();
  function loop(now) {
    raf = requestAnimationFrame(loop);
    const s = now / 1000;
    explodeT += (explodeTarget - explodeT) * 0.08;
    const e = ease(Math.max(0, Math.min(1, explodeT)));
    model.position.y = Math.sin(s * 0.9) * 0.08;
    Object.entries(P).forEach(([id, p], i) => {
      const bob = Math.sin(s * 1.3 + i * 0.9) * 0.06 * e;
      p.group.position.copy(p.off).multiplyScalar(e); p.group.position.y += bob;
      const glow = id === selected ? 0.55 + 0.25 * Math.sin(s * 4) : id === hovered ? 0.35 : 0;
      p.group.traverse(o => {
        if (!o.isMesh || o.userData.keep) return;
        (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { if (m.emissive && !m.userData.keep && !m.emissiveMap) { m.emissive.setHex(0x2f6dff); m.emissiveIntensity = glow; } });
      });
    });
    updateCables();
    controls.update();
    renderer.render(scene, camera);
    // hotspots
    const el = document.getElementById("scene"), W = el.clientWidth, H = el.clientHeight;
    document.querySelectorAll(".hs").forEach(b => {
      const p = P[b.dataset.id];
      if (!p || (b.dataset.id === "cover" && !showCover)) { b.hidden = true; return; }
      tmp.copy(p.anchor).add(p.group.position).add(model.position).project(camera);
      b.hidden = tmp.z > 1 || (e < 0.3 && b.dataset.id !== selected);
      b.style.transform = `translate(${(tmp.x * 0.5 + 0.5) * W}px, ${(-tmp.y * 0.5 + 0.5) * H}px)`;
      b.classList.toggle("hov", b.dataset.id === hovered);
    });
  }

  window.MH_HIW = {
    show() {
      active = true;
      if (!ready) init();
      if (!ready) return;
      resize();
      if (!raf) raf = requestAnimationFrame(loop);
    },
    hide() { active = false; if (raf) cancelAnimationFrame(raf); raf = 0; },
    setReading(r) { if (oledTex && r) drawOled(r); }
  };
})();
