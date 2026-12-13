/* Routing between Dashboard and How it works, plus static HIW tables. */
(function () {
  const views = ["dashboard", "how-it-works"];
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function route() {
    const v = views.includes(location.hash.slice(1)) ? location.hash.slice(1) : "dashboard";
    views.forEach(id => { document.getElementById("view-" + id).hidden = id !== v; });
    document.querySelectorAll(".tabs a").forEach(a => a.classList.toggle("on", a.dataset.view === v));
    if (v === "how-it-works") window.MH_HIW && window.MH_HIW.show();
    else { window.MH_HIW && window.MH_HIW.hide(); window.MH_DASH.resize(); }
    window.scrollTo(0, 0);
  }

  function tables() {
    document.getElementById("steps").innerHTML = window.MH_STEPS.map(([t, d], i) =>
      `<li><span class="n">${i + 1}</span><h3>${esc(t)}</h3><p>${esc(d)}</p></li>`).join("");
    const head = ["Reading", "Unit", "Comes from", "Limits", "Why it matters"];
    document.getElementById("readTbl").innerHTML = `<thead><tr>${head.map(h => `<th>${h}</th>`).join("")}</tr></thead><tbody>` +
      window.MH_READINGS.map(r => `<tr>${r.map((c, i) => `<td data-l="${head[i]}">${esc(c)}</td>`).join("")}</tr>`).join("") + "</tbody>";
    const bh = ["#", "Part", "Specification", "Role"];
    const order = ["cover", "oled", "button", "xiao", "imu", "switch", "pcb", "probe", "battery", "base"];
    const by = Object.fromEntries(window.MH_PARTS.map(p => [p.id, p]));
    document.getElementById("bomTbl").innerHTML = `<thead><tr>${bh.map(h => `<th>${h}</th>`).join("")}</tr></thead><tbody>` +
      order.map((id, i) => { const p = by[id]; return `<tr><td data-l="#">${i + 1}</td><td data-l="Part"><b>${esc(p.name)}</b></td><td data-l="Specification">${esc(p.pn)}</td><td data-l="Role">${esc(p.what)}</td></tr>`; }).join("") + "</tbody>";
  }

  window.MH_DATA.on((kind, s) => {
    if (kind === "append" || kind === "reset") { const r = s.rows[s.rows.length - 1]; if (r) window.MH_HIW.setReading(r); }
  });

  tables();
  window.MH_DASH.init();
  window.MH_DATA.start();
  window.addEventListener("hashchange", route);
  route();
})();
