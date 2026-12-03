/**
 * Enterprise Network CAD – obsah racku: katalóg prvkov, automatický návrh,
 * priradenie portov podľa miestností a prepojenia (uplinky).
 */

export const RACK_U = 42;

// Katalóg prvkov, ktoré sa dajú vložiť do racku
export const CATALOG = {
  sw:     { name: 'Switch',           size: 1, models: { '3560-24PS': { label: 'Cisco 3560-24PS (PoE)', ports: 24 }, '3560-48PS': { label: 'Cisco 3560-48PS (PoE)', ports: 48 }, '2960-24TT': { label: 'Cisco 2960-24TT', ports: 24 }, '2960-48TT': { label: 'Cisco 2960-48TT', ports: 48 } } },
  pp:     { name: 'Patch panel',      size: 1, models: { 'PP24': { label: 'Patch panel 24× Cat6', ports: 24 }, 'PP48': { label: 'Patch panel 48× Cat6 (2U)', ports: 48, size: 2 } } },
  core:   { name: 'Core switch',      size: 1, models: { '3650-24PS': { label: 'Cisco 3650-24PS' } } },
  router: { name: 'Router',           size: 1, models: { 'ISR4331': { label: 'Cisco ISR 4331' }, '2911': { label: 'Cisco 2911', size: 2 }, '1941': { label: 'Cisco 1941' } } },
  fw:     { name: 'Firewall',         size: 1, models: { 'ASA5506': { label: 'Cisco ASA 5506-X' } } },
  server: { name: 'Server',           size: 2, models: { 'SRV2U': { label: 'Server 2U' }, 'SRV1U': { label: 'Server 1U', size: 1 } } },
  nvr:    { name: 'NVR (kamery)',     size: 1, models: { 'NVR': { label: 'NVR záznamník kamier' } } },
  odf:    { name: 'Optický panel',    size: 1, models: { 'ODF': { label: 'Optický panel (LC)' } } },
  mgr:    { name: 'Organizér káblov', size: 1, models: { 'MGR': { label: 'Organizér 1U' } } },
  shelf:  { name: 'Polica',           size: 2, models: { 'SHELF': { label: 'Polica 2U' } } },
  pdu:    { name: 'PDU',              size: 1, models: { 'PDU': { label: 'Rozvodný panel 230 V' } } },
  ups:    { name: 'UPS',              size: 2, models: { 'UPS1500': { label: 'UPS 1500 VA' }, 'UPS3000': { label: 'UPS 3000 VA', size: 3 } } }
};
export const UPLINK_KINDS = ['sw', 'core', 'router', 'fw', 'server', 'nvr'];

export function modelInfo(it) {
  const c = CATALOG[it.kind];
  const m = (c && c.models[it.model]) || {};
  return { label: m.label || it.model || '', ports: m.ports || it.ports || 0, size: m.size || (c ? c.size : 1) };
}

const nrm = n => String(n || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();

/** Skupiny miestností (spojené miestnosti tvoria jednu skupinu). joined(r1, r2) príde z cabling.js */
export function buildGroups(rooms, joined) {
  const parent = rooms.map((_, i) => i);
  const find = i => parent[i] === i ? i : (parent[i] = find(parent[i]));
  const touch = (a, b) => {
    const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
    const oz = Math.min(a.z + a.d, b.z + b.d) - Math.max(a.z, b.z);
    return (Math.abs(ox) < 0.03 && oz > 0.1) || (Math.abs(oz) < 0.03 && ox > 0.1);
  };
  for (let i = 0; i < rooms.length; i++) for (let j = i + 1; j < rooms.length; j++) {
    if (touch(rooms[i], rooms[j]) && joined(rooms[i], rooms[j])) parent[find(i)] = find(j);
  }
  const map = new Map();
  rooms.forEach((r, i) => {
    const k = find(i);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(r);
  });
  const groups = [...map.values()].map(rs => {
    const names = [...new Set(rs.map(r => r.name))];
    return { key: 'g:' + rs.map(r => r.id).sort().join('+'), name: names.join(' + '), rooms: rs };
  });
  // rovnaké názvy odlíšime číslom (Kancelária 1, Kancelária 2 …)
  const cnt = {};
  groups.forEach(g => { cnt[nrm(g.name)] = (cnt[nrm(g.name)] || 0) + 1; });
  const seen = {};
  groups.forEach(g => { if (cnt[nrm(g.name)] > 1) { seen[nrm(g.name)] = (seen[nrm(g.name)] || 0) + 1; g.name += ' ' + seen[nrm(g.name)]; } });
  groups.forEach(g => g.rooms.forEach(r => { r.group = g; }));
  return groups;
}

/** Automatický návrh racku: veľké miestnosti majú vlastný switch, malé sa spoja na spoločný. */
export function autoItems(f, isMdf, ports = 24) {
  const counts = new Map();
  f.endpoints.forEach(e => {
    const k = e.room ? e.room.group.key : 'g:none';
    counts.set(k, (counts.get(k) || 0) + 1);
  });
  const order = [...f.groups.map(g => g.key), 'g:none'].filter(k => counts.get(k));
  const sws = [];
  // veľké skupiny (aspoň polovica switcha) dostanú vlastné switche
  order.filter(k => counts.get(k) >= ports / 2).forEach(k => {
    const n = Math.ceil(counts.get(k) / ports);
    for (let i = 0; i < n; i++) sws.push({ rooms: [k], free: ports });
  });
  // malé skupiny sa spoja (first fit)
  let shared = null;
  order.filter(k => counts.get(k) < ports / 2).forEach(k => {
    const n = counts.get(k);
    if (!shared || shared.free < n) { shared = { rooms: [], free: ports }; sws.push(shared); }
    shared.rooms.push(k);
    shared.free -= n;
  });
  if (!sws.length) sws.push({ rooms: [], free: ports });

  const items = [];
  sws.forEach((s, i) => {
    const n = i + 1;
    items.push({ id: `pp${n}`, kind: 'pp', model: 'PP24', label: `PP${f.code}-${n}`, pairSw: `sw${n}` });
    items.push({ id: `mgr${n}`, kind: 'mgr', model: 'MGR', label: 'Organizér' });
    items.push({ id: `sw${n}`, kind: 'sw', model: '3560-24PS', label: `SW${f.code}-${n}`, rooms: s.rooms });
  });
  items.push({ id: 'odf', kind: 'odf', model: 'ODF', label: `ODF${f.code}` });
  if (isMdf) {
    items.push({ id: 'core', kind: 'core', model: '3650-24PS', label: 'CORE' });
    items.push({ id: 'r1', kind: 'router', model: 'ISR4331', label: 'R1' });
  }
  // uplinky
  sws.forEach((s, i) => {
    const sw = items.find(it => it.id === `sw${i + 1}`);
    sw.uplink = isMdf ? { port: 'Gi0/1', to: 'core', toPort: `Gi1/0/${i + 1}` } : { port: 'Gi0/1', to: 'odf', toPort: `${i + 1}` };
  });
  if (isMdf) items.find(it => it.id === 'core').uplink = { port: 'Gi1/0/24', to: 'r1', toPort: 'Gi0/0/0' };
  layoutTop(items);
  items.push({ id: 'pdu', kind: 'pdu', model: 'PDU', label: 'PDU', u: 3 });
  items.push({ id: 'ups', kind: 'ups', model: 'UPS1500', label: 'UPS', u: 1 });
  return items;
}

function layoutTop(items) {
  let u = RACK_U + 1;
  items.forEach(it => { const s = modelInfo(it).size; u -= s; it.u = u; });
}

export function sizeOf(it) { return modelInfo(it).size; }

/** Nájde voľné miesto pre prvok danej veľkosti (zhora). */
export function findFreeU(items, size, skip = null) {
  const used = new Set();
  items.forEach(it => { if (it === skip) return; for (let k = 0; k < sizeOf(it); k++) used.add(it.u + k); });
  for (let u = RACK_U - size + 1; u >= 1; u--) {
    let ok = true;
    for (let k = 0; k < size; k++) if (used.has(u + k)) { ok = false; break; }
    if (ok) return u;
  }
  return null;
}

/** Posun prvku o 1U hore / dole (ak tam je iný prvok, vymenia sa). */
export function moveItem(items, id, dir) {
  const it = items.find(x => x.id === id);
  if (!it) return;
  const s = sizeOf(it);
  const at = u => items.find(x => x !== it && x.u <= u && x.u + sizeOf(x) - 1 >= u);
  if (dir > 0) {
    if (it.u + s > RACK_U) return;
    const other = at(it.u + s);
    if (!other) { it.u += 1; return; }
    other.u = it.u;
    it.u = it.u + sizeOf(other);
  } else {
    if (it.u <= 1) return;
    const other = at(it.u - 1);
    if (!other) { it.u -= 1; return; }
    it.u = other.u;
    other.u = other.u + s;
  }
}

/**
 * Priradí koncovým zariadeniam porty: najprv ručné presuny (override sw+port),
 * potom podľa miestností priradených k switchom, zvyšok do ľubovoľného voľného portu.
 */
export function assignPorts(f, items, overrides) {
  const sws = items.filter(it => it.kind === 'sw');
  const used = new Map(sws.map(s => [s.id, new Map()]));
  const res = new Map();
  const take = (sw, port, ep, how) => { used.get(sw.id).set(port, ep); res.set(ep, { sw, port, how }); };
  const freePort = sw => { const n = modelInfo(sw).ports; for (let p = 1; p <= n; p++) if (!used.get(sw.id).has(p)) return p; return null; };

  f.endpoints.forEach(ep => {
    const ov = overrides[`${f.id}:${ep.id}`];
    if (!ov || !ov.sw) return;
    const sw = sws.find(s => s.id === ov.sw);
    if (!sw) return;
    const p = ov.port && !used.get(sw.id).has(ov.port) && ov.port <= modelInfo(sw).ports ? ov.port : freePort(sw);
    if (p) take(sw, p, ep, 'ručne');
  });
  f.endpoints.forEach(ep => {
    if (res.has(ep)) return;
    const gk = ep.room ? ep.room.group.key : 'g:none';
    for (const sw of sws.filter(s => (s.rooms || []).includes(gk))) {
      const p = freePort(sw);
      if (p) { take(sw, p, ep, 'miestnosť'); return; }
    }
  });
  f.endpoints.forEach(ep => {
    if (res.has(ep)) return;
    for (const sw of sws) { const p = freePort(sw); if (p) { take(sw, p, ep, 'mimo priradenia'); return; } }
  });
  return { res, used };
}

/** Prepojenia v racku (uplinky) ako zoznam riadkov pre nákres a CSV. */
export function rackLinks(f, items, mdfFloor, idfIndex) {
  const byId = id => items.find(it => it.id === id);
  const out = [];
  items.forEach(it => {
    if (!it.uplink || !it.uplink.to) return;
    const to = byId(it.uplink.to);
    if (!to) return;
    const l = { from: it, fromPort: it.uplink.port || '', to, toPort: it.uplink.toPort || '', medium: 'patch kábel' };
    if (to.kind === 'odf' && mdfFloor && f !== mdfFloor) {
      const core = mdfFloor.rack.items.find(x => x.kind === 'core');
      l.medium = 'optika cez ODF';
      l.remote = core ? `${core.label} Gi1/1/${idfIndex(f, it)}` : 'MDF';
    }
    out.push(l);
  });
  return out;
}
