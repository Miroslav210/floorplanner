/**
 * Enterprise Network CAD – podstránka Kabeláž (2D)
 * Vyblednutý pôdorys + trasy káblov, pohľad na rack, tabuľka portov pre Packet Tracer.
 */
import { buildModel, DEFAULTS, TYPES, GROUPS, SW_COLORS, VLANS } from './model.js';

const $ = id => document.getElementById(id);
const NS = 'http://www.w3.org/2000/svg';
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = v => String(Math.round(v * 10) / 10).replace('.', ',');

const st = {
  data: null, source: '', settings: {}, model: null,
  b: 0, f: 0, color: 'group', sel: null, selSw: null, rack: null,
  tab: 'ports', allFloors: false, filter: '', vb: null
};

// ---------- načítanie ----------
function loadSettings() {
  try { st.settings = JSON.parse(localStorage.getItem('fp-kab-settings') || '{}'); } catch (e) { st.settings = {}; }
}
function saveSettings() { try { localStorage.setItem('fp-kab-settings', JSON.stringify(st.settings)); } catch (e) {} }

async function loadData() {
  try {
    const saved = localStorage.getItem('fp-kab-json');
    if (saved) { st.data = JSON.parse(saved); st.source = localStorage.getItem('fp-kab-json-name') || 'importovaný JSON'; return; }
  } catch (e) {}
  try {
    const res = await fetch('NEXUS_navrh_budovy.json', { cache: 'no-store' });
    st.data = await res.json();
    st.source = 'NEXUS_navrh_budovy.json (z webu)';
  } catch (e) {
    st.data = { buildings: [] };
    st.source = 'nenačítané – použi Import JSON';
  }
}

function rebuild() {
  st.model = buildModel(st.data, st.settings);
  st.b = Math.min(st.b, st.model.buildings.length - 1);
  const b = curB();
  if (b) st.f = Math.min(st.f, b.floors.length - 1);
}
const curB = () => st.model.buildings[st.b];
const curF = () => curB() && curB().floors[st.f];
const FLOOR_COLORS = ['#0ea5e9', '#a855f7', '#f59e0b', '#10b981'];
const cableColor = c => st.color === 'sw' && c.sw ? SW_COLORS[(c.sw.idx - 1) % SW_COLORS.length] : GROUPS[c.group].color;

// ---------- hlavička ----------
function renderTabs() {
  const bt = $('buildingTabs'); bt.innerHTML = '';
  st.model.buildings.forEach((b, i) => {
    const btn = document.createElement('button');
    btn.className = 'tab-btn' + (i === st.b ? ' active' : '');
    btn.textContent = b.name;
    btn.onclick = () => { st.b = i; st.f = 0; st.sel = null; st.selSw = null; st.rack = null; st.vb = null; renderAll(); };
    bt.appendChild(btn);
  });
  const ft = $('floorTabs'); ft.innerHTML = '';
  (curB() ? curB().floors : []).forEach((f, i) => {
    const btn = document.createElement('button');
    btn.className = 'tab-btn' + (i === st.f ? ' active' : '');
    btn.textContent = f.name;
    btn.onclick = () => { st.f = i; st.vb = null; st.rack = null; st.sel = null; st.selSw = null; renderAll(); };
    ft.appendChild(btn);
  });
  document.querySelectorAll('#colorTabs .tab-btn').forEach(b => b.classList.toggle('active', b.dataset.color === st.color));
}

// ---------- pôdorys ----------
function el(tag, attrs = {}, parent) {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(e);
  return e;
}
const ptsAttr = pts => pts.map(p => `${Math.round(p.x)},${Math.round(p.y)}`).join(' ');

function fitView(f) {
  const rs = f.rooms.length ? f.rooms : [{ x: 0, y: 0, w: 2750, h: 1560 }];
  const x0 = Math.min(...rs.map(r => r.x)) - 120, x1 = Math.max(...rs.map(r => r.x + r.w)) + 120;
  const y0 = Math.min(...rs.map(r => r.y)) - 120, y1 = Math.max(...rs.map(r => r.y + r.h)) + 120;
  const wrap = $('planWrap').getBoundingClientRect();
  const ar = wrap.width / Math.max(1, wrap.height);
  let w = x1 - x0, h = y1 - y0;
  if (w / h < ar) { const nw = h * ar; return { x: x0 - (nw - w) / 2, y: y0, w: nw, h }; }
  const nh = w / ar; return { x: x0, y: y0 - (nh - h) / 2, w, h: nh };
}
function applyVb() { const v = st.vb; $('plan').setAttribute('viewBox', `${v.x} ${v.y} ${v.w} ${v.h}`); }

function iconG(dev, x, y, size, color, parent) {
  if (typeof getDeviceIconKey !== 'function') return;
  const key = getDeviceIconKey(dev);
  if (!key) return;
  const g = el('g', { transform: `translate(${x - size / 2},${y - size / 2}) scale(${size / 24})`, fill: 'none', stroke: color, 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'pointer-events': 'none' }, parent);
  g.innerHTML = DEVICE_ICON_PATHS[key];
}

function laneKeys(cables) {
  const keys = [...new Set(cables.map(c => st.color === 'sw' && c.sw ? c.sw.label : c.group))];
  return k => keys.indexOf(k) - (keys.length - 1) / 2;
}

function shiftPts(pts, dx, dy, keepFirst) {
  return pts.map((p, i) => {
    if (keepFirst && i === 0) return p;
    if (keepFirst && i === 1) return { x: p.x, y: p.y + dy };
    return { x: p.x + dx, y: p.y + dy };
  });
}

function renderPlan() {
  const svg = $('plan'); svg.innerHTML = '';
  const b = curB(), f = curF();
  if (!f) return;
  if (!st.vb) st.vb = fitView(f);
  applyVb();

  const gRooms = el('g', { class: 'rooms' }, svg);
  f.rooms.forEach(r => {
    el('rect', { x: r.x, y: r.y, width: r.w, height: r.h, class: 'room' }, gRooms);
  });
  if (f.drawData) el('image', { href: f.drawData, x: 0, y: 0, width: 2750, height: 1560, class: 'walls-img', preserveAspectRatio: 'none' }, gRooms);
  f.rooms.forEach(r => {
    const t = el('text', { x: r.x + 12, y: r.y + 30, class: 'room-label' }, gRooms);
    t.textContent = r.name;
  });

  // ostatné bloky – len obrys
  const gDev = el('g', { class: 'devs' }, svg);
  f.devices.filter(d => !TYPES[d.kind] && !['RACK', 'RISER', 'FIBER_IN'].includes(d.kind)).forEach(d => {
    el('rect', { x: d.x, y: d.y, width: d.w || 40, height: d.h || 40, rx: 4, class: 'dev-ghost' }, gDev);
  });

  // žľab na chodbe
  if (f.endpoints && f.endpoints.length) {
    const xs = f.rooms.map(r => r.x).concat(f.rooms.map(r => r.x + r.w));
    el('line', { x1: Math.min(...xs) + 20, x2: Math.max(...xs) - 20, y1: f.trunkY, y2: f.trunkY, class: 'tray' }, svg);
    const t = el('text', { x: Math.min(...xs) + 30, y: f.trunkY - 34, class: 'tray-label' }, svg);
    t.textContent = 'káblový žľab nad podhľadom (2,85 m)';
  }

  // káble: tie, čo začínajú na tomto podlaží, a tie, čo tadiaľto prechádzajú
  const gCab = el('g', { class: 'cables' }, svg);
  const segsHere = [];
  st.model.cables.filter(c => c.building === b).forEach(c => c.segs.forEach(sg => { if (sg.floor === f) segsHere.push({ c, sg }); }));
  const lane = laneKeys(segsHere.map(x => x.c));
  const passing = new Map();
  segsHere.filter(x => x.sg.kind !== 'horiz').forEach(({ c, sg }) => {
    if (!passing.has(c.floor)) passing.set(c.floor, { list: [], sg });
    passing.get(c.floor).list.push(c);
  });
  const own = segsHere.filter(x => x.sg.kind === 'horiz').sort((a, b2) => (a.c === st.sel) - (b2.c === st.sel));
  // zväzky z iných podlaží (jedna hrubá čiara za podlažie)
  [...passing.entries()].forEach(([fl, info], i) => {
    const off = 24 + i * 26;
    const pts = info.sg.pts.map((p, k) => ({ x: p.x + off, y: p.y + (k === 0 ? 0 : off) }));
    const hasSel = st.sel && info.list.includes(st.sel);
    const g = el('g', { class: 'bundle' + (st.sel && !hasSel ? ' dim' : '') }, gCab);
    if (pts.length > 1) {
      el('polyline', { points: ptsAttr(pts), class: 'line', stroke: FLOOR_COLORS[fl.index % FLOOR_COLORS.length] }, g);
      if (hasSel) el('polyline', { points: ptsAttr(pts), class: 'sel-core', stroke: cableColor(st.sel) }, g);
    } else {
      el('circle', { cx: pts[0].x, cy: pts[0].y, r: 16, class: 'pass-dot', fill: FLOOR_COLORS[fl.index % FLOOR_COLORS.length] }, g);
    }
    const lp = pts[0];
    const t = el('text', { x: lp.x + 26, y: lp.y - 8 - i * 28, class: 'riser-label' }, g);
    t.textContent = `⇅ ${info.list.length} káblov z ${fl.name}` + (info.sg.kind === 'shift' ? ' (prechod v žľabe)' : info.sg.kind === 'pass' ? ' (len prechádzajú)' : '');
    const tt = el('title', {}, g); tt.textContent = `Zväzok ${info.list.length} káblov z ${fl.name} – klik zobrazí ich zoznam`;
    g.addEventListener('click', ev => { ev.stopPropagation(); st.tab = 'ports'; st.allFloors = true; $('allFloorsChk').checked = true; st.filter = fl.name; $('tableFilter').value = fl.name; renderTable(); });
  });
  own.forEach(({ c, sg }) => {
    const k = st.color === 'sw' && c.sw ? c.sw.label : c.group;
    const off = lane(k) * 6;
    if (sg.pts.length < 2) return;
    const pts = shiftPts(sg.pts, off, off, true);
    const color = cableColor(c);
    const g = el('g', { class: 'cable' + (st.sel === c ? ' sel' : '') + (st.sel && st.sel !== c ? ' dim' : '') + (c.ok ? '' : ' over'), 'data-id': c.id }, gCab);
    el('polyline', { points: ptsAttr(pts), class: 'hit' }, g);
    el('polyline', { points: ptsAttr(pts), class: 'line', stroke: color }, g);
    g.addEventListener('click', ev => { ev.stopPropagation(); select(c); });
    const title = el('title', {}, g); title.textContent = `${c.label} → ${c.sw ? c.sw.label + ' ' + c.swPort : '—'} · ${fmt(c.length)} m`;
  });

  // racky, stúpačky
  const gInfra = el('g', { class: 'infra' }, svg);
  f.devices.filter(d => d.kind === 'RACK').forEach(d => {
    const rk = b.racks.find(r => r.dev === d);
    const g = el('g', { class: 'rack' + (st.rack === rk ? ' active' : '') }, gInfra);
    el('rect', { x: d.x, y: d.y, width: d.w, height: d.h, rx: 3 }, g);
    iconG(d, d.c.x, d.c.y, 34, '#fff', g);
    g.addEventListener('click', ev => { ev.stopPropagation(); st.rack = rk; renderRack(); renderPlan(); });
    const tt = el('title', {}, g); tt.textContent = d.name;
  });
  f.devices.filter(d => d.kind === 'RISER' || d.kind === 'FIBER_IN').forEach(d => {
    const g = el('g', { class: 'riser' + (d.kind === 'FIBER_IN' ? ' fiber-in' : '') }, gInfra);
    el('rect', { x: d.x, y: d.y, width: d.w, height: d.h, rx: 3 }, g);
    const tt = el('title', {}, g); tt.textContent = d.name;
  });
  const riserOwn = st.model.cables.filter(c => c.floor === f && c.segs.length > 1);
  if (riserOwn.length) {
    const p = riserOwn[0].segs[0].riser;
    const t = el('text', { x: p.x + 30, y: p.y + 60, class: 'riser-label' }, gInfra);
    t.textContent = `↓ ${riserOwn.length} káblov do stúpačky`;
  }

  // optika medzi budovami
  st.model.fibers.forEach(fb => {
    [[fb.floorA, fb.ptsA, `optika do ${fb.buildingB.name} · ${fb.length} m`], [fb.floorB, fb.ptsB, `optika z ${fb.buildingA.name} · ${fb.length} m`]].forEach(([fl, pts, txt]) => {
      if (fl !== f || pts.length < 2) return;
      el('polyline', { points: ptsAttr(pts), class: 'fiber' }, svg);
      const e = pts[pts.length - 1 === 0 ? 0 : (fl === fb.floorA ? pts.length - 1 : 0)];
      const t = el('text', { x: e.x + 14, y: e.y - 14, class: 'fiber-label' }, svg); t.textContent = '🟡 ' + txt;
    });
  });

  // koncové zariadenia
  const gEp = el('g', { class: 'eps' }, svg);
  (f.endpoints || []).forEach(d => {
    const c = d.cable; if (!c) return;
    const color = cableColor(c);
    const g = el('g', { class: 'ep' + (st.sel === c ? ' sel' : '') + (st.sel && st.sel !== c ? ' dim' : '') }, gEp);
    if (c.outlet.kind === 'stena') {
      el('line', { x1: d.c.x, y1: d.c.y, x2: c.outlet.x, y2: c.outlet.y, class: 'patch', stroke: color }, g);
      el('rect', { x: c.outlet.x - 7, y: c.outlet.y - 7, width: 14, height: 14, class: 'outlet', stroke: color }, g);
    }
    const s = Math.max(26, Math.min(40, Math.min(d.w || 40, d.h || 40)));
    el('rect', { x: d.c.x - s / 2, y: d.c.y - s / 2, width: s, height: s, rx: 6, fill: color, class: 'ep-body' }, g);
    iconG(d, d.c.x, d.c.y, s * 0.72, '#fff', g);
    const tt = el('title', {}, g); tt.textContent = `${c.label} · ${d.name}`;
    g.addEventListener('click', ev => { ev.stopPropagation(); select(c); });
  });

  // popisok vybraného kábla
  if (st.sel && st.sel.floor === f) {
    const d = st.sel.device;
    const t = el('text', { x: d.c.x + 26, y: d.c.y - 22, class: 'sel-label' }, svg);
    t.textContent = `${st.sel.label} → ${st.sel.sw ? st.sel.sw.label + ' ' + st.sel.swPort : ''} · ${fmt(st.sel.length)} m`;
  }

  renderLegend();
  renderStats();
}

function renderLegend() {
  const f = curF();
  const cs = st.model.cables.filter(c => c.building === curB() && c.segs.some(s => s.floor === f));
  let items;
  if (st.color === 'sw') {
    const sws = [...new Map(cs.filter(c => c.sw).map(c => [c.sw.label, c.sw])).values()];
    items = sws.map(sw => [SW_COLORS[(sw.idx - 1) % SW_COLORS.length], sw.label]);
  } else {
    const gs = [...new Set(cs.map(c => c.group))];
    items = Object.entries(GROUPS).filter(([k]) => gs.includes(k) || (k === 'fiber' && st.model.fibers.some(fb => fb.floorA === f || fb.floorB === f))).map(([, g]) => [g.color, g.label]);
  }
  $('planLegend').innerHTML = items.map(([c, l]) => `<span><i style="background:${c}"></i>${esc(l)}</span>`).join('') +
    `<span class="lg-pass"><i></i>zväzok z iného podlažia (cez stúpačku)</span>`;
}

function renderStats() {
  const f = curF();
  const own = st.model.cables.filter(c => c.floor === f);
  const max = own.reduce((m, c) => c.length > m.length ? c : m, { length: 0 });
  const total = own.reduce((s, c) => s + c.length, 0);
  const over = own.filter(c => !c.ok).length;
  $('planStats').innerHTML = `
    <b>${esc(curB().name)} · ${esc(f.name)}</b>
    <span>${own.length} káblov Cat6 · spolu ${Math.round(total)} m</span>
    <span>najdlhší ${esc(max.label || '—')}: ${fmt(max.length)} m ${over ? `<em class="bad">· ${over} nad ${st.model.settings.maxLink} m!</em>` : `<em class="good">· všetky do ${st.model.settings.maxLink} m ✓</em>`}</span>
    <span>rack: ${esc(f.rack ? f.rack.name : '—')}${f.rack && f.rack.floor !== f ? ` (${esc(f.rack.floor.name)})` : ''}</span>
    <span class="muted">zdroj: ${esc(st.source)}</span>`;
}

// ---------- pan / zoom ----------
function setupPanZoom() {
  const svg = $('plan');
  svg.addEventListener('wheel', ev => {
    ev.preventDefault();
    const r = svg.getBoundingClientRect(), v = st.vb;
    const mx = v.x + (ev.clientX - r.left) / r.width * v.w, my = v.y + (ev.clientY - r.top) / r.height * v.h;
    const k = ev.deltaY > 0 ? 1.15 : 1 / 1.15;
    const nw = Math.max(200, Math.min(6000, v.w * k)), kk = nw / v.w;
    st.vb = { x: mx - (mx - v.x) * kk, y: my - (my - v.y) * kk, w: nw, h: v.h * kk };
    applyVb();
  }, { passive: false });
  let drag = null;
  svg.addEventListener('pointerdown', ev => { drag = { x: ev.clientX, y: ev.clientY, vb: { ...st.vb }, moved: false }; });
  window.addEventListener('pointermove', ev => {
    if (!drag) return;
    const dx = ev.clientX - drag.x, dy = ev.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
    if (!drag.moved) return;
    const r = svg.getBoundingClientRect();
    st.vb = { ...drag.vb, x: drag.vb.x - dx / r.width * drag.vb.w, y: drag.vb.y - dy / r.height * drag.vb.h };
    applyVb();
  });
  window.addEventListener('pointerup', () => { if (drag && drag.moved) svg.dataset.dragged = '1'; drag = null; setTimeout(() => { delete svg.dataset.dragged; }, 0); });
  svg.addEventListener('click', () => { if (svg.dataset.dragged) return; if (st.sel || st.selSw) { st.sel = null; st.selSw = null; renderAll(); } });
  svg.addEventListener('click', ev => { if (svg.dataset.dragged) ev.stopImmediatePropagation(); }, true);
  svg.addEventListener('dblclick', () => { st.vb = fitView(curF()); applyVb(); });
  window.addEventListener('resize', () => { st.vb = fitView(curF()); applyVb(); });
}

// ---------- výber ----------
function select(c, scroll = true) {
  st.sel = c; st.selSw = null;
  const bi = st.model.buildings.indexOf(c.building), fi = c.building.floors.indexOf(c.floor);
  if (bi !== st.b || fi !== st.f) { st.b = bi; st.f = fi; st.vb = null; }
  st.rack = c.rack;
  renderAll();
  if (scroll) { const row = document.querySelector(`#tableScroll tr[data-id="${c.id}"]`); if (row) row.scrollIntoView({ block: 'nearest' }); }
}

// ---------- detail ----------
function pathText(c) {
  const parts = [];
  c.segs.forEach(sg => {
    if (sg.kind === 'horiz') parts.push(sg.floor === c.rack.floor ? `${sg.floor.name}: žľab na chodbe → rack` : `${sg.floor.name}: žľab na chodbe → stúpačka`);
    else if (sg.kind === 'shift') parts.push(`${sg.floor.name}: vodorovný prechod (posunutá stúpačka)`);
    else if (sg.kind === 'pass') parts.push(`${sg.floor.name}: stúpačkou dole`);
    else if (sg.kind === 'riser') parts.push(`${sg.floor.name}: zo stúpačky do racku`);
  });
  return parts;
}

function switchConfig(sw) {
  const ports = Object.entries(sw.portMap).map(([p, d]) => ({ p: +p, d, vlan: TYPES[d.kind].vlan, voice: d.kind === 'VOIP' }));
  const ranges = [];
  ports.sort((a, b) => a.p - b.p).forEach(x => {
    const last = ranges[ranges.length - 1];
    if (last && last.vlan === x.vlan && last.voice === x.voice && last.to === x.p - 1) last.to = x.p;
    else ranges.push({ from: x.p, to: x.p, vlan: x.vlan, voice: x.voice });
  });
  const used = [...new Set(ports.map(x => x.vlan))].sort((a, b) => a - b);
  const r = x => x.from === x.to ? `fa0/${x.from}` : `fa0/${x.from}-${x.to}`;
  let s = `enable\nconf t\nhostname ${sw.label}\n`;
  VLANS.filter(([id]) => used.includes(id) || (id === 10 && used.includes(20))).forEach(([id, name]) => { s += `vlan ${id}\n name ${name}\n`; });
  ranges.forEach(x => {
    s += `interface range ${r(x)}\n switchport mode access\n`;
    if (x.voice) s += ` switchport access vlan 10\n switchport voice vlan 20\n`;
    else s += ` switchport access vlan ${x.vlan}\n`;
  });
  const maxUsed = Math.max(0, ...ports.map(x => x.p));
  if (maxUsed < sw.ports) s += `interface range fa0/${maxUsed + 1}-${sw.ports}\n shutdown\n`;
  s += `interface gi0/1\n switchport mode trunk\n description uplink\nend\nwr`;
  return s;
}

function renderDetail() {
  const box = $('detail');
  const c = st.sel;
  if (st.selSw) {
    const sw = st.selSw;
    const used = Object.keys(sw.portMap).length;
    const link = st.model.links.find(l => l.a === sw.label);
    box.innerHTML = `
      <div class="side-title">Switch</div>
      <div class="d-head"><b>${esc(sw.label)}</b><span>${esc(sw.model)}</span></div>
      <div class="d-grid">
        <span>Podlažie</span><b>${esc(sw.floor.name)}</b>
        <span>Obsadené porty</span><b>${used} / ${sw.ports} (rezerva ${sw.ports - used})</b>
        <span>Uplink</span><b>${link ? `Gi0/1 → ${esc(link.b)} ${esc(link.bp)}` : '—'}</b>
      </div>
      <div class="side-title" style="margin-top:8px">Konfigurácia pre Packet Tracer</div>
      <pre class="cfg" id="cfgText">${esc(switchConfig(sw))}</pre>
      <button class="secondary" id="copyCfg">📋 Kopírovať</button>`;
    $('copyCfg').onclick = () => { navigator.clipboard && navigator.clipboard.writeText(switchConfig(sw)); $('copyCfg').textContent = '✓ Skopírované'; };
    return;
  }
  if (!c) {
    const f = curF();
    const sws = f.switches || [];
    box.innerHTML = `
      <div class="side-title">Podlažie ${esc(f.name)}</div>
      <p class="muted small">Klikni na kábel alebo zariadenie v pôdoryse, na port v racku alebo na riadok v tabuľke.</p>
      <div class="d-grid">
        <span>Rack</span><b>${esc(f.rack ? f.rack.name : '—')}</b>
        <span>Switche</span><b>${sws.map(s => `<a href="#" data-sw="${esc(s.label)}">${esc(s.label)}</a> (${Object.keys(s.portMap).length}/${s.ports})`).join('<br>') || '—'}</b>
      </div>
      <div class="side-title" style="margin-top:8px">VLAN</div>
      <div class="vlans">${VLANS.map(([id, n, d]) => `<span><b>${id}</b> ${n} <i>${d}</i></span>`).join('')}</div>`;
    box.querySelectorAll('[data-sw]').forEach(a => a.onclick = e => { e.preventDefault(); st.selSw = sws.find(s => s.label === a.dataset.sw); st.sel = null; st.rack = f.rack; renderAll(); });
    return;
  }
  const S = st.model.settings;
  const pct = Math.min(100, c.length / S.maxLink * 100);
  const t = TYPES[c.type];
  box.innerHTML = `
    <div class="side-title">Kábel</div>
    <div class="d-head"><i class="sw" style="background:${cableColor(c)}"></i><b>${esc(c.label)}</b><span>${esc(c.device.name)}</span></div>
    <div class="d-grid">
      <span>Miestnosť</span><b>${esc(c.room)} (${esc(c.floor.name)})</b>
      <span>Zásuvka</span><b>${esc(c.outlet.id)} · ${c.outlet.kind === 'strop' ? 'strop' : c.outlet.kind === 'bod' ? 'pri zariadení' : 'stena'}, ${fmt(c.outlet.h)} m</b>
      <span>Patch panel</span><b>${esc(c.pp)} port ${esc(c.ppPort)}</b>
      <span>Switch</span><b class="big">${esc(c.sw ? c.sw.label : '—')} · ${esc(c.swPort)}</b>
      <span>Rack</span><b>${esc(c.rack.name)}</b>
      <span>VLAN</span><b>${c.type === 'VOIP' ? 'voice 20 (data 10)' : c.vlan}${c.poe ? ' · PoE' : ''}</b>
      <span>Typ kábla</span><b>Cat6 U/UTP</b>
    </div>
    <div class="len ${c.ok ? '' : 'bad'}">
      <div class="len-top"><b>${fmt(c.length)} m</b><span>${c.ok ? '✓ v limite' : '✗ nad limit'} ${S.maxLink} m</span></div>
      <div class="bar"><i style="width:${pct}%"></i></div>
      <div class="muted small">vodorovne ${fmt(c.horiz)} m · zvisle ${fmt(c.vert)} m · rezerva ${fmt(S.slackOutlet + S.slackRack)} m</div>
    </div>
    <div class="side-title" style="margin-top:8px">Trasa</div>
    <ol class="route">${pathText(c).map(p => `<li>${esc(p)}</li>`).join('')}</ol>
    <div class="side-title" style="margin-top:8px">Packet Tracer</div>
    <div class="pt">${esc(c.label)} <code>${c.type === 'AP' ? 'Port 0' : 'FastEthernet0'}</code> ↔ ${esc(c.sw ? c.sw.label : '')} <code>${esc(c.swPort)}</code><br><span class="muted small">kábel: Copper Straight-Through${t.poe ? ' · switch 3560-24PS dá PoE' : ''}</span></div>`;
}

// ---------- rack ----------
function renderRack() {
  const b = curB();
  if (!st.rack || st.rack.building !== b) st.rack = (curF() && curF().rack) || b.racks[0];
  const rt = $('rackTabs'); rt.innerHTML = '';
  b.racks.forEach(rk => {
    const btn = document.createElement('button');
    btn.className = 'tab-btn' + (rk === st.rack ? ' active' : '');
    btn.textContent = rk.role === 'ACCESS' ? rk.name.replace(/^Rack\s*/i, '').replace(/\s*\(.*\)/, '') : rk.role === 'DIST' ? 'IDF' : rk.role;
    btn.title = rk.name;
    btn.onclick = () => { st.rack = rk; renderRack(); renderPlan(); };
    rt.appendChild(btn);
  });
  const rk = st.rack;
  $('rackRoom').textContent = rk ? `· ${rk.floor.name}${rk.dev.room ? ', ' + rk.dev.room.name : ''}` : '';
  const view = $('rackView'); view.innerHTML = '';
  if (!rk) return;
  const U = 14, W = 282, L = 20, top = 6;
  const svg = el('svg', { width: W + L + 6, height: 42 * U + top * 2, class: 'rack-svg' }, view);
  el('rect', { x: L - 4, y: top - 4, width: W + 8, height: 42 * U + 8, rx: 4, class: 'rk-frame' }, svg);
  for (let u = 1; u <= 42; u++) {
    const y = top + (42 - u) * U;
    const t = el('text', { x: L - 8, y: y + U * 0.7, class: 'rk-u' }, svg); t.textContent = u;
    el('rect', { x: L, y, width: W, height: U, class: 'rk-slot' }, svg);
  }
  rk.items.forEach(it => {
    const size = it.size || 1;
    const y = top + (42 - (it.u + size - 1)) * U;
    const g = el('g', { class: `rk-item k-${it.kind}` + (st.selSw === it ? ' sel' : '') }, svg);
    el('rect', { x: L + 1, y: y + 1, width: W - 2, height: size * U - 2, rx: 2, class: 'rk-body' }, g);
    const lbl = el('text', { x: L + 6, y: y + U * 0.72 + (size - 1) * U / 2, class: 'rk-label' }, g);
    lbl.textContent = it.label;
    const tt = el('title', {}, g); tt.textContent = `${it.label} · ${it.model || ''} · U${it.u}${size > 1 ? '–' + (it.u + size - 1) : ''}`;
    if (it.kind === 'sw' || it.kind === 'pp') {
      const n = it.ports, px0 = L + 58, pw = 7.4, gap = 1.3;
      for (let p = 1; p <= n; p++) {
        const d = it.portMap[p];
        const cx = px0 + (p - 1) * (pw + gap) + Math.floor((p - 1) / 6) * 3;
        const c = d && d.cable;
        const r = el('rect', { x: cx, y: y + 3.5, width: pw, height: U - 7, rx: 1, class: 'port' + (c ? '' : ' free') + (c && st.sel === c ? ' on' : ''), fill: c ? cableColor(c) : '' }, g);
        const t2 = el('title', {}, r); t2.textContent = c ? `${it.kind === 'sw' ? 'Fa0/' + p : 'port ' + String(p).padStart(2, '0')} → ${c.label} (${c.device.name}, ${c.room})` : `${it.kind === 'sw' ? 'Fa0/' + p : 'port ' + p} – voľný`;
        if (c) r.addEventListener('click', ev => { ev.stopPropagation(); select(c); });
      }
      if (it.kind === 'sw') {
        ['Gi0/1', 'Gi0/2'].forEach((nm, i) => {
          const up = i === 0;
          const r = el('rect', { x: L + W - 22 + i * 10, y: y + 3.5, width: 9, height: U - 7, rx: 1, class: 'port gi' + (up ? ' up' : ' free') }, g);
          const t3 = el('title', {}, r); const l = st.model.links.find(x => x.a === it.label); t3.textContent = up && l ? `${nm} → ${l.b} ${l.bp} (uplink)` : `${nm} – voľný`;
        });
      }
      if (it.kind === 'sw') g.addEventListener('click', () => { st.selSw = it; st.sel = null; renderDetail(); renderRack(); });
    }
  });
}

// ---------- tabuľka ----------
function renderTable() {
  const box = $('tableScroll');
  document.querySelectorAll('#tableTabs .tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === st.tab));
  const q = st.filter.trim().toLowerCase();
  const match = arr => !q || arr.join(' ').toLowerCase().includes(q);
  if (st.tab === 'ports') {
    const b = curB(), f = curF();
    const rows = st.model.cables.filter(c => c.building === b && (st.allFloors || c.floor === f))
      .map(c => ({ c, cells: [c.floor.name, c.label, c.device.name, c.room, c.outlet.id, `${c.pp}:${c.ppPort}`, c.sw ? c.sw.label : '—', c.swPort, c.type === 'VOIP' ? '10 + voice 20' : String(c.vlan), c.poe ? 'áno' : '', fmt(c.length) + ' m', c.ok ? '✓' : '✗ > ' + st.model.settings.maxLink + ' m'] }))
      .filter(r => match(r.cells));
    box.innerHTML = `<table><thead><tr><th>Podlažie</th><th>Označenie</th><th>Zariadenie</th><th>Miestnosť</th><th>Zásuvka</th><th>Patch panel</th><th>Switch</th><th>Port</th><th>VLAN</th><th>PoE</th><th>Dĺžka</th><th>90 m</th></tr></thead><tbody>${
      rows.map(r => `<tr data-id="${esc(r.c.id)}" class="${st.sel === r.c ? 'sel' : ''} ${r.c.ok ? '' : 'bad'}">${r.cells.map((v, i) => i === 1 ? `<td><i class="sw" style="background:${cableColor(r.c)}"></i>${esc(v)}</td>` : `<td>${esc(v)}</td>`).join('')}</tr>`).join('')
    }</tbody></table>`;
    box.querySelectorAll('tr[data-id]').forEach(tr => tr.onclick = () => select(st.model.cables.find(c => c.id === tr.dataset.id), false));
  } else if (st.tab === 'links') {
    const rows = st.model.links.filter(l => st.allFloors || l.building === curB() || /DIST|CORE/.test(l.b)).map(l => [l.a, l.ap, l.b, l.bp, l.medium, l.note || '']).filter(match);
    box.innerHTML = `<table><thead><tr><th>Zariadenie A</th><th>Port A</th><th>Zariadenie B</th><th>Port B</th><th>Kábel</th><th>Poznámka</th></tr></thead><tbody>${rows.map(r => `<tr>${r.map(v => `<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  } else {
    box.innerHTML = `<table><thead><tr><th>Položka (obe budovy)</th><th>Množstvo</th><th>Poznámka</th></tr></thead><tbody>${st.model.bom.map(r => `<tr>${r.map(v => `<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  }
}

function exportCsv() {
  const q = v => `"${String(v).replace(/"/g, '""')}"`;
  const lines = [['Budova', 'Podlažie', 'Označenie', 'Zariadenie', 'Miestnosť', 'Zásuvka', 'Patch panel', 'PP port', 'Switch', 'Port', 'VLAN', 'PoE', 'Dĺžka (m)', 'Rack'].map(q).join(';')];
  st.model.cables.forEach(c => lines.push([c.building.name, c.floor.name, c.label, c.device.name, c.room, c.outlet.id, c.pp, c.ppPort, c.sw ? c.sw.label : '', c.swPort, c.type === 'VOIP' ? '10 + voice 20' : c.vlan, c.poe ? 'áno' : '', fmt(c.length), c.rack.name].map(q).join(';')));
  lines.push('');
  lines.push(['Zariadenie A', 'Port A', 'Zariadenie B', 'Port B', 'Kábel', 'Poznámka'].map(q).join(';'));
  st.model.links.forEach(l => lines.push([l.a, l.ap, l.b, l.bp, l.medium, l.note || ''].map(q).join(';')));
  const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'NEXUS_kabelaz_porty.csv'; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---------- parametre ----------
const SETTINGS_FORM = [
  ['buildingGap', 'Vzdialenosť budov A – B po trase optiky', 'm'],
  ['floorH', 'Výška podlažia (strop + doska)', 'm'],
  ['trayH', 'Výška káblového žľabu', 'm'],
  ['slackRack', 'Rezerva v racku (servisná slučka)', 'm'],
  ['reservePorts', 'Voľné porty na každom switchi (rezerva)', 'ks'],
  ['maxLink', 'Limit dĺžky Cat6', 'm']
];
function renderSettings() {
  const S = { ...DEFAULTS, ...st.settings };
  $('settingsForm').innerHTML = SETTINGS_FORM.map(([k, l, u]) => `<label class="set-row"><span>${l}</span><input type="number" step="0.1" data-k="${k}" value="${S[k]}" /> <i>${u}</i></label>`).join('');
  $('settingsForm').querySelectorAll('input').forEach(inp => inp.onchange = () => {
    const v = parseFloat(inp.value);
    if (!isNaN(v)) { st.settings[inp.dataset.k] = v; saveSettings(); rebuild(); st.sel = null; st.selSw = null; st.rack = null; renderAll(); }
  });
}

// ---------- všetko ----------
function renderAll() {
  renderTabs();
  renderPlan();
  renderDetail();
  renderRack();
  renderTable();
}

function setupUi() {
  document.querySelectorAll('#colorTabs .tab-btn').forEach(b => b.onclick = () => { st.color = b.dataset.color; renderAll(); });
  document.querySelectorAll('#tableTabs .tab-btn').forEach(b => b.onclick = () => { st.tab = b.dataset.tab; renderTable(); });
  $('allFloorsChk').onchange = e => { st.allFloors = e.target.checked; renderTable(); };
  $('tableFilter').oninput = e => { st.filter = e.target.value; renderTable(); };
  $('toggleTableBtn').onclick = () => { $('tableWrap').classList.toggle('collapsed'); $('toggleTableBtn').textContent = $('tableWrap').classList.contains('collapsed') ? '▴' : '▾'; st.vb = fitView(curF()); applyVb(); };
  $('exportCsvBtn').onclick = exportCsv;
  $('importJsonBtn').onclick = () => $('importJsonInput').click();
  $('importJsonInput').onchange = e => {
    const file = e.target.files[0]; if (!file) return;
    const rd = new FileReader();
    rd.onload = () => {
      try {
        const data = JSON.parse(rd.result);
        if (!data.buildings) throw new Error('chýba "buildings"');
        st.data = data; st.source = file.name;
        try { localStorage.setItem('fp-kab-json', rd.result); localStorage.setItem('fp-kab-json-name', file.name); } catch (er) {}
        st.b = 0; st.f = 0; st.sel = null; st.selSw = null; st.rack = null; st.vb = null;
        rebuild(); renderAll();
      } catch (er) { console.warn('Import JSON zlyhal', er); $('planStats').innerHTML = `<em class="bad">Súbor sa nepodarilo načítať: ${esc(er.message)}</em>`; }
    };
    rd.readAsText(file);
    e.target.value = '';
  };
  $('settingsBtn').onclick = () => { renderSettings(); $('settingsModal').hidden = false; };
  $('settingsClose').onclick = () => { $('settingsModal').hidden = true; };
  $('settingsReset').onclick = () => { st.settings = {}; saveSettings(); rebuild(); renderSettings(); renderAll(); };
  const themeBtn = $('themeToggleBtn');
  const setThemeLabel = () => { themeBtn.textContent = document.documentElement.dataset.theme === 'dark' ? '☀️' : '🌙'; };
  setThemeLabel();
  themeBtn.onclick = () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('fp-theme', next); } catch (e) {}
    setThemeLabel();
  };
  window.addEventListener('keydown', e => { if (e.key === 'Escape') { st.sel = null; st.selSw = null; renderAll(); } });
}

(async function init() {
  loadSettings();
  await loadData();
  rebuild();
  setupUi();
  setupPanZoom();
  renderAll();
  window.__kab = st; // ladenie
})();
