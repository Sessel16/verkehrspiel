const MODES = {
  tram:   { name: 'Tram',   pre: 'T', cost: 80000,  cap: 100, v: 9,  run: 60,  col: '#e4572e' },
  subway: { name: 'U-Bahn', pre: 'U', cost: 250000, cap: 300, v: 16, run: 150, col: '#2e86e4' },
  rail:   { name: 'S-Bahn', pre: 'S', cost: 180000, cap: 250, v: 20, run: 120, col: '#2ea65a' }
};
const STOP_COST = 4000, GAP = 80, DWELL = 15;
const S = { money: 600000, t: 6*3600, speed: 5, graphs: {}, stops: [], lines: [], vehicles: [], tool: null, pick: [], nid: 1 };
const $ = id => document.getElementById(id);
const map = L.map('map', { preferCanvas: true }).setView([48.2082, 16.3738], 12);
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap-Mitwirkende', maxZoom: 19 }).addTo(map);
const netLayer = L.layerGroup().addTo(map);

function toast(t) { const e = $('toast'); e.textContent = t; e.style.display = 'block'; clearTimeout(toast.h); toast.h = setTimeout(() => e.style.display = 'none', 3500); }
const euro = n => Math.round(n).toLocaleString('de-DE') + ' €';
function hud() {
  $('money').textContent = euro(S.money);
  const d = Math.floor(S.t / 86400) + 1, m = Math.floor(S.t % 86400 / 60);
  $('clock').textContent = `Tag ${d} ${String(Math.floor(m/60)).padStart(2,'0')}:${String(m%60).padStart(2,'0')}`;
}

// ---------- Stadt laden ----------
async function loadCity() {
  const q = $('city').value.trim(); if (!q) return;
  $('hint').textContent = 'Suche Stadt …';
  try {
    const r = await (await fetch('https://nominatim.openstreetmap.org/search?format=json&limit=1&q=' + encodeURIComponent(q))).json();
    if (!r.length) { $('hint').textContent = 'Stadt nicht gefunden.'; return; }
    const lat = +r[0].lat, lon = +r[0].lon, dl = 0.07, dn = 0.07 / Math.cos(lat * Math.PI / 180);
    map.setView([lat, lon], 13);
    $('hint').textContent = 'Lade Gleisnetz von OpenStreetMap … (kann bis zu einer Minute dauern)';
    const b = `${lat-dl},${lon-dn},${lat+dl},${lon+dn}`;
    const query = `[out:json][timeout:90];(way["railway"="tram"](${b});way["railway"="subway"](${b});way["railway"~"^(light_rail|rail)$"]["service"!~"yard|siding|spur|crossover"](${b}););out geom;`;
    let data;
    for (const url of ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter']) {
      try { const res = await fetch(url, { method: 'POST', body: 'data=' + encodeURIComponent(query) }); data = await res.json(); break; } catch (e) {}
    }
    if (!data) { $('hint').textContent = 'Overpass nicht erreichbar. Versuch es gleich nochmal.'; return; }
    resetWorld();
    const by = { tram: [], subway: [], rail: [] };
    for (const w of data.elements) if (w.geometry) by[w.tags.railway === 'tram' ? 'tram' : w.tags.railway === 'subway' ? 'subway' : 'rail'].push(w);
    for (const m in by) {
      S.graphs[m] = Net.build(by[m]);
      for (const w of by[m]) L.polyline(w.geometry.map(p => [p.lat, p.lon]), { color: MODES[m].col, weight: 2, opacity: .6, interactive: false }).addTo(netLayer);
    }
    $('hint').textContent = `Netz geladen: ${by.tram.length} Tram-, ${by.subway.length} U-Bahn-, ${by.rail.length} S-Bahn-Gleisabschnitte. Wähle ein Werkzeug.`;
  } catch (e) { $('hint').textContent = 'Fehler beim Laden: ' + e.message; }
}
function resetWorld() {
  S.vehicles.forEach(v => v.mk.remove()); S.stops.forEach(s => s.mk.remove()); S.lines.forEach(l => l.pl.remove());
  Object.assign(S, { graphs: {}, stops: [], lines: [], vehicles: [], pick: [], money: 600000, t: 6*3600 });
  netLayer.clearLayers(); setTool(null); renderLines(); renderStops();
}

// ---------- Werkzeuge ----------
function setTool(tool, m) {
  S.tool = tool ? { tool, m } : null; S.pick.forEach(s => s.mk.getElement()?.firstChild.classList.remove('sel')); S.pick = [];
  document.querySelectorAll('.tool').forEach(b => b.classList.toggle('on', !!tool && b.dataset.tool === tool && b.dataset.m === m));
  $('finish').hidden = $('cancel').hidden = tool !== 'line';
  if (tool === 'stop') $('hint').textContent = `Klicke auf ein ${MODES[m].name}-Gleis, um eine Haltestelle (${euro(STOP_COST)}) zu bauen.`;
  if (tool === 'line') $('hint').textContent = `Klicke ${MODES[m].name}-Haltestellen in Fahrtrichtung an, dann „Linie fertig“.`;
}
document.querySelectorAll('.tool').forEach(b => b.onclick = () => setTool(b.dataset.tool, b.dataset.m));
$('cancel').onclick = () => setTool(null);
$('load').onclick = loadCity;
document.querySelectorAll('.spd button').forEach(b => b.onclick = () => { S.speed = +b.dataset.s; document.querySelectorAll('.spd button').forEach(x => x.classList.toggle('on', x === b)); });

map.on('click', e => {
  if (!S.tool || S.tool.tool !== 'stop') return;
  const m = S.tool.m, g = S.graphs[m];
  if (!g) return toast('Lade zuerst eine Stadt.');
  if (S.money < STOP_COST) return toast('Nicht genug Geld.');
  const n = Net.nearest(g, [e.latlng.lat, e.latlng.lng], 60);
  if (n < 0) return toast(`Hier liegt kein ${MODES[m].name}-Gleis.`);
  if (S.stops.some(s => s.m === m && s.node === n)) return toast('Hier gibt es schon eine Haltestelle.');
  const name = prompt('Name der Haltestelle:', 'Haltestelle ' + S.nid); if (name === null) return;
  addStop(m, n, name || 'Haltestelle ' + S.nid); S.money -= STOP_COST; hud();
});
function addStop(m, node, name) {
  const s = { id: S.nid++, m, node, name, wait: 0 };
  s.mk = L.marker(g2ll(m, node), { icon: L.divIcon({ className: '', html: '<div class="stopm">H</div>', iconSize: [22, 22] }), title: name }).addTo(map);
  s.mk.bindTooltip(name); s.mk.on('click', ev => { L.DomEvent.stopPropagation(ev); pickStop(s); });
  S.stops.push(s); renderStops();
}
function renderStops() {
  const b = $('stoplist'); b.innerHTML = ''; $('nstops').textContent = S.stops.length;
  if (!S.stops.length) { b.textContent = 'Noch keine Haltestellen.'; return; }
  for (const s of S.stops) {
    const d = document.createElement('button'); d.className = 'st'; d.innerHTML = '<i></i><span></span>';
    d.firstChild.style.background = MODES[s.m].col; d.lastChild.textContent = s.name;
    d.onclick = () => map.setView(g2ll(s.m, s.node), 16); b.appendChild(d);
  }
}
const g2ll = (m, n) => S.graphs[m].pts[n];
function pickStop(s) {
  if (!S.tool || S.tool.tool !== 'line') return;
  if (s.m !== S.tool.m) return toast('Falsche Verkehrsart.');
  S.pick.push(s); s.mk.getElement().firstChild.classList.add('sel');
}
$('finish').onclick = () => {
  const m = S.tool.m; if (S.pick.length < 2) return toast('Wähle mindestens 2 Haltestellen.');
  const r = Net.route(S.graphs[m], S.pick.map(s => s.node));
  if (!r) return toast('Keine Gleisverbindung zwischen diesen Haltestellen.');
  const n = S.lines.filter(l => l.m === m).length + 1;
  const l = { id: S.nid++, m, name: MODES[m].pre + n, stops: S.pick.slice(), r };
  l.pl = L.polyline(r.pts, { color: MODES[m].col, weight: 6, opacity: .9, interactive: false }).addTo(map);
  S.lines.push(l); setTool(null); renderLines(); toast(`Linie ${l.name} gebaut (${(r.len/1000).toFixed(1)} km).`);
};
function renderLines() {
  const box = $('lines'); box.innerHTML = '';
  if (!S.lines.length) box.textContent = 'Noch keine Linien.';
  for (const l of S.lines) {
    const d = document.createElement('div'); d.className = 'ln'; d.style.borderColor = MODES[l.m].col;
    const cnt = S.vehicles.filter(v => v.l === l).length;
    d.innerHTML = '<b></b><small></small>'; d.firstChild.textContent = l.name + ' · ' + l.stops[0].name + ' ⇄ ' + l.stops[l.stops.length-1].name;
    d.lastChild.textContent = `${cnt} Fahrzeuge · ${(l.r.len/1000).toFixed(1)} km`;
    const b = document.createElement('button'); b.textContent = `${MODES[l.m].name} kaufen (${euro(MODES[l.m].cost)})`; b.onclick = () => buy(l); d.appendChild(b);
    box.appendChild(d);
  }
}
function buy(l) {
  const M = MODES[l.m]; if (S.money < M.cost) return toast('Nicht genug Geld.');
  S.money -= M.cost;
  const v = { id: S.nid++, l, s: l.r.stopS[0], dir: 1, next: 1, dwell: 0, pax: [] };
  v.mk = L.marker(l.r.pts[0], { icon: L.divIcon({ className: '', html: `<div class="veh" style="background:${M.col}"></div>`, iconSize: [14, 14] }), interactive: false, zIndexOffset: 500 }).addTo(map);
  S.vehicles.push(v); renderLines(); renderStops(); hud();
}

// ---------- Simulation ----------
function step(dt) {
  S.t += dt;
  for (const s of S.stops) s.wait = Math.min(120, s.wait + dt * 0.05);
  for (const v of S.vehicles) {
    const M = MODES[v.l.m], r = v.l.r, sd = r.stopS;
    S.money -= M.run / 3600 * dt;
    if (v.dwell > 0) { v.dwell -= dt; continue; }
    const blocked = S.vehicles.some(o => o !== v && o.l === v.l && o.dir === v.dir && (o.s - v.s) * v.dir >= 0 && Math.abs(o.s - v.s) < GAP && (Math.abs(o.s - v.s) > 0 || o.id < v.id));
    if (blocked) continue;
    v.s += v.dir * M.v * dt;
    if ((v.s - sd[v.next]) * v.dir >= 0) {
      v.s = sd[v.next]; const at = v.next, st = v.l.stops[at];
      v.pax = v.pax.filter(p => { if (p.d === at || at === 0 || at === sd.length - 1) { S.money += 1.2 + Math.abs(sd[p.d] - p.o) / 1000 * 0.9; return false; } return true; });
      if (at === 0) v.dir = 1; else if (at === sd.length - 1) v.dir = -1;
      v.next = at + v.dir;
      const free = M.cap - v.pax.length, n = Math.floor(Math.min(st.wait, free)); st.wait -= n;
      for (let i = 0; i < n; i++) { const lo = Math.min(at + v.dir, v.next >= 0 ? v.next : 0), cands = v.dir > 0 ? sd.length - 1 - at : at; v.pax.push({ o: sd[at], d: at + v.dir * (1 + Math.floor(Math.random() * cands)) }); }
      v.dwell = DWELL;
    }
  }
}
let last = performance.now();
function frame(now) {
  const dt = Math.min((now - last) / 1000, 0.25) * S.speed; last = now;
  if (S.vehicles.length || S.stops.length) { const k = Math.max(1, Math.ceil(dt / 0.5)); for (let i = 0; i < k; i++) step(dt / k); }
  for (const v of S.vehicles) v.mk.setLatLng(Net.pos(v.l.r, v.s));
  hud(); requestAnimationFrame(frame);
}
requestAnimationFrame(frame); renderLines(); renderStops(); hud();
