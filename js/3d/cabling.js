/**
 * Enterprise Network CAD – 3D kabeláž: návrh kabeláže z 2D JSON
 * Jednotky: 2D je v cm (1 px = 1 cm), tu všetko prepočítavame na metre.
 * Súradnice 3D: X = x/100, Z = y/100, výška (Y) od podlahy podlažia.
 */

import { buildGroups, autoItems, assignPorts, rackLinks, modelInfo, sizeOf } from './rack.js';

export const DEFAULT_SETTINGS = {
  ceilingH: 3.0,      // svetlá výška stropu
  slab: 0.3,          // hrúbka stropnej dosky
  suspH: 2.7,         // podhľad (zavesený strop)
  trayH: 2.85,        // káblový žľab nad podhľadom
  trunkH: 0.1,        // lišta nad podlahou
  outletH: 0.3,       // zásuvka nad podlahou
  maxLink: 90,        // limit Cat6 permanent link (m)
  slackOutlet: 0.5,   // rezerva pri zásuvke
  slackRack: 3.0,     // rezerva v racku (servisná slučka)
  portsPerSwitch: 24
};

// Typy sieťových zariadení (farby podľa účelu – zhodné s legendou)
export const NET_TYPES = {
  PC:   { label: 'PC',                 group: 'data', color: '#2563eb', vlan: 10, mount: 'desk' },
  NB:   { label: 'Notebook (dock)',    group: 'data', color: '#2563eb', vlan: 10, mount: 'desk' },
  VOIP: { label: 'VoIP telefón',       group: 'voip', color: '#16a34a', vlan: 20, mount: 'desk', poe: true },
  AP:   { label: 'Wi-Fi AP',           group: 'wifi', color: '#ea580c', vlan: 30, mount: 'ceiling', poe: true },
  CAM:  { label: 'IP kamera',          group: 'cam',  color: '#dc2626', vlan: 40, mount: 'ceiling', poe: true },
  PRN:  { label: 'Tlačiareň',          group: 'other', color: '#9333ea', vlan: 50, mount: 'floor' },
  TV:   { label: 'TV / Projektor',     group: 'other', color: '#9333ea', vlan: 50, mount: 'wall' },
  ACS:  { label: 'Prístupový systém',  group: 'acs',  color: '#0d9488', vlan: 60, mount: 'wall', poe: true }
};

export const CABLE_GROUPS = [
  { id: 'data',  label: 'Dáta (PC, notebook)',        color: '#2563eb' },
  { id: 'voip',  label: 'VoIP telefóny',              color: '#16a34a' },
  { id: 'wifi',  label: 'Wi-Fi AP',                    color: '#ea580c' },
  { id: 'cam',   label: 'Kamery',                      color: '#dc2626' },
  { id: 'other', label: 'Tlačiarne, TV',              color: '#9333ea' },
  { id: 'acs',   label: 'Prístupový systém (čítačky)', color: '#0d9488' },
  { id: 'bb',    label: 'Páteř – optika medzi rackmi', color: '#eab308' }
];

export const ROUTE_MODES = {
  strop:   'Po strope (káblový žľab)',
  lista:   'V lište pri podlahe, potom stúpačkou v rohu',
  podlaha: 'V podlahe (podlahový kanál)'
};

export function classify(name = '') {
  const n = name.toLowerCase();
  if (n.includes('rack')) return 'RACK';
  if (n.includes('router')) return 'ROUTER';
  if (n.includes('switch')) return 'SWITCH';
  if (n.includes('notebook')) return 'NB';
  if (/\bpc\b/.test(n)) return 'PC';
  if (n.includes('voip') || n.includes('telef')) return 'VOIP';
  if (n.includes('wi-fi') || n.includes('wifi') || /\bap\b/.test(n)) return 'AP';
  if (n.includes('kamer')) return 'CAM';
  if (n.includes('tlačiar') || n.includes('tlaciar')) return 'PRN';
  if (n.includes('tv') || n.includes('projektor')) return 'TV';
  if (n.includes('bcu') || n.includes('čítač') || n.includes('turniket')) return 'ACS';
  if (n.includes('stôl') || n.includes('stol')) return 'TABLE';
  if (/dvoj\s*dvere/.test(n)) return 'DOOR2';
  if (n.includes('dvere')) return 'DOOR';
  if (n.includes('schod')) return 'STAIRS';
  if (n.includes('wc')) return 'WC';
  if (n.includes('východ') || n.includes('vychod')) return 'EXIT';
  if (n.includes('klimat') || /kl[ií]ma/.test(n)) return 'AC';
  if (/skri[nň]/.test(n)) return 'CABINET';
  if (n.includes('recepc')) return 'RECEPTION';
  return 'OTHER';
}

/** Dvere s čítačkou (BCU) z 2D: v 3D sú to normálne dvere + samostatná čítačka na stene vedľa nich. */
export function isReaderDoor(d) {
  const t = `${d.name || ''} ${d.model || ''}`.toLowerCase();
  return d.model === 'Door-BCU' || d.model === 'Door2-BCU' || (/dvere|door/.test(t) && /[cč][ií]ta[cč]k|bcu/.test(t));
}
function classifyDevice(d) {
  if (isReaderDoor(d)) return d.model === 'Door2-BCU' || /dvoj/i.test(d.name || '') ? 'DOOR2' : 'DOOR';
  return classify(d.name);
}
/** Čítačka: na vonkajšej strane dverí (2D readerSide, inak strana mimo miestnosti), 15 cm od zárubne. */
function readerOf(door, rooms) {
  const horiz = door.w >= door.d;
  const cx = door.x + door.w / 2, cz = door.z + door.d / 2;
  const inRoom = (x, z) => rooms.some(r => x > r.x && x < r.x + r.w && z > r.z && z < r.z + r.d);
  let side = door.src.readerSide;
  if (horiz && side !== 'top' && side !== 'bottom') side = inRoom(cx, cz + 0.3) && !inRoom(cx, cz - 0.3) ? 'top' : 'bottom';
  if (!horiz && side !== 'left' && side !== 'right') side = inRoom(cx + 0.3, cz) && !inRoom(cx - 0.3, cz) ? 'left' : 'right';
  const dbl = /dvoj|Door2/i.test(`${door.name} ${door.src.model || ''}`);
  const half = (dbl ? Math.max(1.6, horiz ? door.w : door.d) : 0.9) / 2 + 0.15;
  const off = 0.06, s = 0.08;
  const x = horiz ? cx + half : cx + (side === 'left' ? -off : off);
  const z = horiz ? cz + (side === 'top' ? -off : off) : cz + half;
  return { x: x - s / 2, z: z - s / 2, w: s, d: s, id: `${door.id}-bcu`, name: `Čítačka (BCU) – ${door.name}`, kind: 'ACS', src: { ...door.src, id: `${door.id}-bcu` }, readerFor: door,
    nx: horiz ? 0 : (side === 'left' ? -1 : 1), nz: horiz ? (side === 'top' ? -1 : 1) : 0 };
}

const pad = (n, l) => String(n).padStart(l, '0');
const m = v => v / 100;

function rectOf(o) { return { x: m(o.x), z: m(o.y), w: m(o.w || 40), d: m(o.h || 40) }; }
function center(r) { return { x: r.x + r.w / 2, z: r.z + r.d / 2 }; }
function inside(p, r, tol = 0) {
  return p.x >= r.x - tol && p.x <= r.x + r.w + tol && p.z >= r.z - tol && p.z <= r.z + r.d + tol;
}
function overlap(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.z < b.z + b.d && a.z + a.d > b.z;
}

/** Nájde vodorovnú líniu (chodbu), cez ktorú prechádza najmenej miestností – tam pôjde hlavný žľab. */
// ---------- Schodisko (otvorené rameno medzi podlažiami) ----------
/**
 * Rameno schodiska podľa prvku „Schodisko“ v 2D. Dĺžka = dlhšia strana prvku, šírka aspoň 0,85 m
 * (od steny smerom do chodby). Stúpa od ľavého/horného konca (otočenie 180° v 2D = opačne).
 * allRooms = miestnosti všetkých podlaží (schodiská sú nad sebou, poloha ramena je všade rovnaká).
 */
export function stairFrame(allRooms, d, H, S) {
  const alongX = d.w >= d.d;
  const L = alongX ? d.w : d.d, Wd = alongX ? d.d : d.w;
  const lo = alongX ? d.z : d.x, a0 = alongX ? d.x : d.z;
  const wallAt = (rooms, c) => rooms.some(r => alongX
    ? (Math.abs(r.z - c) < 0.08 || Math.abs(r.z + r.d - c) < 0.08) && r.x < d.x + d.w - 0.1 && r.x + r.w > d.x + 0.1
    : (Math.abs(r.x - c) < 0.08 || Math.abs(r.x + r.w - c) < 0.08) && r.z < d.z + d.d - 0.1 && r.z + r.d > d.z + 0.1);
  const W = Math.max(Wd - 0.06, 0.85);
  const wLo = wallAt(allRooms, lo), wHi = !wLo && wallAt(allRooms, lo + Wd);
  const v0 = wLo ? lo + 0.06 : wHi ? lo + Wd - 0.06 - W : lo + Wd / 2 - W / 2;
  const rot = (((d.src && d.src.rotation) || 0) % 360 + 360) % 360;
  const dir = rot >= 180 ? -1 : 1;
  const n = Math.max(12, Math.round(H / 0.18));
  const rise = H / n;
  // otvor v strope: od miesta, kde by hlava (2,1 m) narazila do stropnej dosky
  const Uh = Math.min(L - 0.5, Math.max(0.3, (H - S.slab - 2.1 - rise) * L / (H - rise)));
  /** strany ramena bez steny na danom podlaží (0 = v=0, 1 = v=W) → tam treba zábradlie */
  const openOn = rooms => [0, 1].filter(sd => !wallAt(rooms, sd ? v0 + W + 0.06 : v0 - 0.06));
  let rotY = 0, px = a0, pz = v0, flip = false;
  if (alongX && dir < 0) { rotY = Math.PI; px = a0 + L; pz = v0 + W; flip = true; }
  if (!alongX && dir > 0) { rotY = -Math.PI / 2; px = v0 + W; pz = a0; flip = true; }
  if (!alongX && dir < 0) { rotY = Math.PI / 2; px = v0; pz = a0 + L; }
  return { d, alongX, L, W, a0, v0, dir, H, n, rise, Uh, openOn, rotY, px, pz, flip };
}
/** obdĺžnik v pôdoryse pre časť ramena u∈[u0,u1], v∈[v0,v1] */
export function frameRect(sf, u0, u1, v0 = 0, v1 = sf.W) {
  const p0 = sf.dir > 0 ? sf.a0 + u0 : sf.a0 + sf.L - u1, p1 = sf.dir > 0 ? sf.a0 + u1 : sf.a0 + sf.L - u0;
  const q0 = sf.v0 + v0, q1 = sf.v0 + v1;
  return sf.alongX ? { x0: p0, x1: p1, z0: q0, z1: q1 } : { x0: q0, x1: q1, z0: p0, z1: p1 };
}
export function toUV(sf, x, z) {
  const p = sf.alongX ? x : z, q = sf.alongX ? z : x;
  return { u: sf.dir > 0 ? p - sf.a0 : sf.a0 + sf.L - p, v: q - sf.v0 };
}
/** Otvor v podlahe nad ramenom: na otvorenej strane o kúsok širší, aby zábradlie ramena nešlo cez dosku. */
export function holeRect(sf, open) {
  return frameRect(sf, sf.Uh, sf.L, open.includes(0) ? -0.045 : -0.02, sf.W + (open.includes(1) ? 0.045 : 0.02));
}

/**
 * Káble nesmú visieť v otvore schodiska: úsek, ktorý ho pretína, obíde otvor (o 15 cm).
 * Pri strope platia otvory v podhľade, pri podlahe otvory v podlahe.
 */
function avoidHoles(pts, f, S) {
  const rectsFor = y => (y >= S.suspH - 0.1 ? f.ceilHoles : y <= 0.35 ? f.floorHoles : []);
  const m = 0.15, eq = (a, b) => Math.abs(a - b) < 1e-6;
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    let seg = [b];
    const inside = (p, R) => p.x > R.x0 && p.x < R.x1 && p.z > R.z0 && p.z < R.z1;
    if (eq(a.y, b.y)) for (const R of rectsFor(a.y)) {
      if (inside(a, R) || inside(b, R)) continue;
      const y = a.y;
      // úsek pozdĺž Z cez otvor → bokom okolo (najbližšia strana), 15 cm od hrany
      if (eq(a.x, b.x) && a.x > R.x0 - m && a.x < R.x1 + m && Math.min(a.z, b.z) < R.z1 && Math.max(a.z, b.z) > R.z0) {
        const xd = a.x - R.x0 < R.x1 - a.x ? R.x0 - m : R.x1 + m, up = b.z > a.z;
        const zi = up ? Math.max(a.z, R.z0 - m) : Math.min(a.z, R.z1 + m);
        const zo = up ? Math.min(b.z, R.z1 + m) : Math.max(b.z, R.z0 - m);
        seg = [{ x: a.x, y, z: zi }, { x: xd, y, z: zi }, { x: xd, y, z: zo }, { x: a.x, y, z: zo }, b];
        break;
      }
      if (eq(a.z, b.z) && a.z > R.z0 - m && a.z < R.z1 + m && Math.min(a.x, b.x) < R.x1 && Math.max(a.x, b.x) > R.x0) {
        const zd = a.z - R.z0 < R.z1 - a.z ? R.z0 - m : R.z1 + m, up = b.x > a.x;
        const xi = up ? Math.max(a.x, R.x0 - m) : Math.min(a.x, R.x1 + m);
        const xo = up ? Math.min(b.x, R.x1 + m) : Math.max(b.x, R.x0 - m);
        seg = [{ x: xi, y, z: a.z }, { x: xi, y, z: zd }, { x: xo, y, z: zd }, { x: xo, y, z: a.z }, b];
        break;
      }
    }
    out.push(...seg);
  }
  return clean(out);
}

function findTrunkZ(rooms, blocks = []) {
  if (!rooms.length) return 0;
  const zMin = Math.min(...rooms.map(r => r.z)), zMax = Math.max(...rooms.map(r => r.z + r.d));
  const mid = (zMin + zMax) / 2;
  let best = mid, bestScore = Infinity;
  for (let z = zMin + 0.5; z <= zMax - 0.5; z += 0.05) {
    let covered = 0;
    rooms.forEach(r => { if (z > r.z + 0.02 && z < r.z + r.d - 0.02) covered += r.w; });
    // žľab nesmie ísť ponad schodisko (otvor v strope)
    blocks.forEach(b => { if (z > b.z0 - 0.22 && z < b.z1 + 0.22) covered += 1000; });
    const score = covered * 10 + Math.abs(z - mid) * 0.1;
    if (score < bestScore) { bestScore = score; best = z; }
  }
  return Math.round(best * 100) / 100;
}

/** Najbližšia stena miestnosti k bodu – vráti bod na stene a smer normály (dovnútra miestnosti). */
function nearestWall(p, room) {
  const c = [
    { d: p.z - room.z,              pos: { x: p.x, z: room.z },          n: { x: 0, z: 1 },  axis: 'x' },
    { d: room.z + room.d - p.z,     pos: { x: p.x, z: room.z + room.d }, n: { x: 0, z: -1 }, axis: 'x' },
    { d: p.x - room.x,              pos: { x: room.x, z: p.z },          n: { x: 1, z: 0 },  axis: 'z' },
    { d: room.x + room.w - p.x,     pos: { x: room.x + room.w, z: p.z }, n: { x: -1, z: 0 }, axis: 'z' }
  ].sort((a, b) => a.d - b.d)[0];
  const inset = 0.0; // trasa ide vnútri steny, zásuvka sa kreslí na povrchu
  return { x: c.pos.x + c.n.x * inset, z: c.pos.z + c.n.z * inset, n: c.n, axis: c.axis };
}

function polyLength(pts) {
  let L = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    L += Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.z - b.z);
  }
  return L;
}
function clean(pts) {
  return pts.filter((p, i) => i === 0 || Math.abs(p.x - pts[i - 1].x) + Math.abs(p.y - pts[i - 1].y) + Math.abs(p.z - pts[i - 1].z) > 0.001);
}

// ---------- Steny ----------
const norm = n => String(n || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[0-9]/g, '').trim();
export function roomKind(name) {
  const n = norm(name);
  if (/cakare|relax|recepc|hala|lobby|open ?space|chodba|vstup|foyer|kuchyn/.test(n)) return 'open';
  return 'closed';
}
export function joined(r1, r2) {
  // rovnaký názov = jedna miestnosť poskladaná z viacerých blokov (Sklad + Sklad, Archív + Archív),
  // okrem miestností, ktoré bývajú vedľa seba samostatne (kancelárie, zasadačky, WC …)
  if (norm(r1.name) === norm(r2.name) && !/kancel|zasad|wc|toalet|serverov|lab|ucebn|trieda|sprch|satn/.test(norm(r1.name))) return true;
  const k1 = roomKind(r1.name), k2 = roomKind(r2.name);
  if (k1 === 'open' && k2 === 'open') return true;
  if ((k1 === 'open' && k2 === 'semi') || (k1 === 'semi' && k2 === 'open')) return true;
  return false;
}
const rnd = v => Math.round(v * 100) / 100;

/** Rozdelí obvody miestností na úseky stien a rozhodne, ktoré ostanú. */
function buildWallPieces(rooms, overrides = {}) {
  const x0 = Math.min(...rooms.map(r => r.x)), x1 = Math.max(...rooms.map(r => r.x + r.w));
  const z0 = Math.min(...rooms.map(r => r.z)), z1 = Math.max(...rooms.map(r => r.z + r.d));
  const edgesOf = r => [
    { axis: 'x', c: r.z, a: r.x, b: r.x + r.w, r },
    { axis: 'x', c: r.z + r.d, a: r.x, b: r.x + r.w, r },
    { axis: 'z', c: r.x, a: r.z, b: r.z + r.d, r },
    { axis: 'z', c: r.x + r.w, a: r.z, b: r.z + r.d, r }
  ];
  const all = rooms.flatMap(edgesOf);
  const pieces = new Map();
  all.forEach(e => {
    // body rezu: koncové body všetkých kolineárnych hrán
    const col = all.filter(o => o !== e && o.axis === e.axis && Math.abs(o.c - e.c) < 0.03 && o.b > e.a + 0.01 && o.a < e.b - 0.01);
    const cuts = [e.a, e.b, ...col.flatMap(o => [o.a, o.b])].filter(v => v >= e.a && v <= e.b).sort((p, q) => p - q);
    for (let i = 1; i < cuts.length; i++) {
      const a = cuts[i - 1], b = cuts[i];
      if (b - a < 0.02) continue;
      const key = `${e.axis}|${rnd(e.c)}|${rnd(a)}|${rnd(b)}`;
      const other = col.find(o => o.r !== e.r && o.a <= a + 0.01 && o.b >= b - 0.01);
      const exterior = e.axis === 'x' ? (Math.abs(e.c - z0) < 0.03 || Math.abs(e.c - z1) < 0.03) : (Math.abs(e.c - x0) < 0.03 || Math.abs(e.c - x1) < 0.03);
      let auto = true, why = '';
      if (other) { if (joined(e.r, other.r)) { auto = false; why = `spojené: ${e.r.name} + ${other.r.name}`; } }
      else if (!exterior && roomKind(e.r.name) === 'open') { auto = false; why = `otvorená miestnosť: ${e.r.name}`; }
      const prev = pieces.get(key);
      if (prev) { prev.auto = prev.auto && auto; if (!auto) prev.why = why; continue; }
      pieces.set(key, { key, axis: e.axis, c: e.c, a, b, auto, why, rooms: [e.r.name, other && other.r.name].filter(Boolean) });
    }
  });
  // obvodová stena tam, kde na obvode nie je stena žiadnej miestnosti (konce chodieb, uličky)
  const median = v => v.sort((p, q) => p - q)[Math.floor(v.length / 2)];
  const zN = median(rooms.filter(r => r.z < z0 + 0.6).map(r => r.z));
  const zS = median(rooms.filter(r => r.z + r.d > z1 - 0.6).map(r => r.z + r.d));
  const perim = (axis, c, lo, hi) => {
    // pokryté: hrany miestností na tejto línii + miestnosti, ktoré cez líniu prečnievajú
    const cov = all.filter(e => e.axis === axis && Math.abs(e.c - c) < 0.03).map(e => [e.a, e.b])
      .concat(rooms.filter(r => axis === 'x' ? r.z < c - 0.01 && r.z + r.d > c + 0.01 : r.x < c - 0.01 && r.x + r.w > c + 0.01)
        .map(r => axis === 'x' ? [r.x, r.x + r.w] : [r.z, r.z + r.d]))
      .sort((p, q) => p[0] - q[0]);
    let cur = lo;
    const gap = (a, b) => {
      if (b - a < 0.05) return;
      const key = `${axis}|${rnd(c)}|${rnd(a)}|${rnd(b)}`;
      pieces.set(key, { key, axis, c, a, b, auto: true, why: 'obvodová stena', rooms: [], perimeter: true });
    };
    cov.forEach(([a, b]) => { if (a > cur) gap(cur, a); cur = Math.max(cur, b); });
    gap(cur, hi);
  };
  perim('z', x0, zN, zS); perim('z', x1, zN, zS);
  perim('x', zN, x0, x1); perim('x', zS, x0, x1);
  return [...pieces.values()].map(p => ({ ...p, edited: p.key in overrides, keep: p.key in overrides ? !!overrides[p.key] : p.auto }));
}

/** Hlavná funkcia: z dát 2D vytvorí kompletný model kabeláže pre jednu budovu. */
export function buildModel(building, cablingIn = {}) {
  const S = { ...DEFAULT_SETTINGS, ...(cablingIn.settings || {}) };
  const overrides = cablingIn.overrides || {};
  const floorStep = S.ceilingH + S.slab;

  const floors = building.floors.map((f, i) => {
    const rooms = (f.rooms || []).map(r => ({ ...rectOf(r), name: r.name, color: r.color || '#94a3b8', id: r.id }));
    const devices = (f.devices || []).flatMap(d => {
      const dev = { ...rectOf(d), id: d.id, name: d.name, kind: classifyDevice(d), src: d };
      return isReaderDoor(d) ? [dev, readerOf(dev, (f.rooms || []).map(rectOf))] : [dev];
    });
    const walls = rooms.length ? buildWallPieces(rooms, (cablingIn.walls || {})[f.id] || {}) : [];
    // schodisko (pozdĺž X) – šírka v 3D aspoň 0,85 m od steny
    const blocks = devices.filter(d => d.kind === 'STAIRS' && d.w >= d.d).map(d => ({ z0: d.z, z1: d.z + Math.max(d.d, 0.91) }));
    return { id: f.id, name: f.name, index: i, code: String(i), elev: i * floorStep, rooms, devices, walls, trunkZ: findTrunkZ(rooms, blocks) };
  });

  // --- Schodiská a otvory v podlahe / podhľade
  const allRooms = floors.flatMap(f => f.rooms);
  floors.forEach((f, i) => {
    const next = floors[i + 1];
    f.stairs = f.devices.filter(d => d.kind === 'STAIRS').map(d => stairFrame(allRooms, d, next ? next.elev - f.elev : floorStep, S));
  });
  floors.forEach((f, i) => {
    const next = floors[i + 1], prev = floors[i - 1];
    f.ceilHoles = next ? f.stairs.map(sf => frameRect(sf, Math.max(0, sf.Uh - 0.45), sf.L, -0.03, sf.W + 0.03)) : [];
    f.floorHoles = prev ? prev.stairs.map(sf => holeRect(sf, sf.openOn(f.rooms))) : [];
  });

  // --- Racky: hlavný (MDF) a podlažné (IDF)
  let mdfInfo = null;
  floors.forEach(f => {
    const racks = f.devices.filter(d => d.kind === 'RACK');
    const inServer = racks.find(r => f.rooms.some(room => /server/i.test(room.name) && inside(center(r), room)));
    f.rack = inServer || racks[0] || null;
    f.otherRacks = racks.filter(r => r !== f.rack);
    if (f.rack && !mdfInfo) mdfInfo = { floor: f, rack: f.rack };
    if (f.rack && f.devices.some(d => d.kind === 'ROUTER') && (!mdfInfo || !mdfInfo.floor.devices.some(d => d.kind === 'ROUTER'))) mdfInfo = { floor: f, rack: f.rack };
  });
  floors.forEach(f => {
    if (f.rack) return;
    const ref = mdfInfo ? mdfInfo.rack : { x: 1, z: 1, w: 0.6, d: 1.0 };
    const room = f.rooms.find(r => inside(center(ref), r));
    f.rack = { x: ref.x, z: ref.z, w: ref.w, d: ref.d, id: 'navrh-rack-' + f.id, name: 'Server Rack (navrhnutý)', kind: 'RACK', proposed: true, roomName: room ? room.name : null };
  });
  floors.forEach(f => {
    f.rack.role = (mdfInfo && f === mdfInfo.floor) ? 'MDF' : 'IDF';
    f.rack.code = `R${f.code}`;
    const rc = center(f.rack);
    f.rack.room = f.rooms.find(r => inside(rc, r)) || null;
  });

  // --- Koncové zariadenia, skupiny miestností, obsah racku, porty, trasy
  const cables = [];
  const typeCounters = {};
  const racksIn = cablingIn.racks || {};
  floors.forEach(f => {
    f.groups = buildGroups(f.rooms, joined);
    const tables = f.devices.filter(d => d.kind === 'TABLE');
    const eps = f.devices.filter(d => NET_TYPES[d.kind]);
    eps.forEach(d => {
      const c = center(d);
      d.room = f.rooms.find(r => inside(c, r)) || null;
      d.onDesk = tables.some(t => overlap(t, d));
    });
    eps.sort((a, b) => (a.room ? f.rooms.indexOf(a.room) : 999) - (b.room ? f.rooms.indexOf(b.room) : 999) || a.z - b.z || a.x - b.x);
    f.endpoints = eps;

    // obsah racku: uložený (ručne upravený) alebo automatický
    const saved = racksIn[f.id];
    f.rack.items = saved && saved.items ? JSON.parse(JSON.stringify(saved.items)) : autoItems(f, f.rack.role === 'MDF');
    f.rack.manual = !!(saved && saved.items);
    const { res } = assignPorts(f, f.rack.items, overrides);
    f.switchCount = f.rack.items.filter(it => it.kind === 'sw').length;

    const rc = center(f.rack);
    eps.forEach((d, i) => {
      const t = NET_TYPES[d.kind];
      typeCounters[d.kind + f.code] = (typeCounters[d.kind + f.code] || 0) + 1;
      d.label = `${d.kind}${f.code}-${pad(typeCounters[d.kind + f.code], 2)}`;
      const c = center(d);
      const a = res.get(d);
      const pp = a ? f.rack.items.find(it => it.kind === 'pp' && it.pairSw === a.sw.id) : null;

      // Ukončenie kábla (zásuvka)
      let outlet;
      if (t.mount === 'ceiling') {
        outlet = { x: c.x, z: c.z, h: S.suspH, kind: 'strop', n: null };
      } else {
        const room = d.room || f.rooms.slice().sort((a, b) => Math.hypot(center(a).x - c.x, center(a).z - c.z) - Math.hypot(center(b).x - c.x, center(b).z - c.z))[0];
        const w = room ? nearestWall(c, room) : { x: c.x, z: c.z, n: { x: 0, z: 1 }, axis: 'x' };
        const h = d.kind === 'TV' ? 1.5 : d.kind === 'ACS' ? 1.1 : S.outletH;
        outlet = { x: w.x, z: w.z, h, kind: 'stena', n: w.n, axis: w.axis, room };
      }
      outlet.id = `Z${f.code}-${pad(i + 1, 3)}`;

      const key = `${f.id}:${d.id}`;
      const ov = overrides[key] || {};
      let mode = ov.mode || 'strop';
      const raw = computeRoute({ outlet, rack: f.rack, rc, f, S, mode, lane: i });
      let route = avoidHoles(raw, f, S);
      // trasa po strope by išla ponad otvor schodiska → kábel zo zásuvky v stene ide radšej v podlahe
      // (ak tam podlaha nie je prerušená); inak obíde otvor
      if (!ov.mode && route.length !== raw.length && outlet.kind === 'stena') {
        const fr = computeRoute({ outlet, rack: f.rack, rc, f, S, mode: 'podlaha', lane: i });
        if (avoidHoles(fr, f, S).length === fr.length) { mode = 'podlaha'; route = fr; }
      }
      const length = Math.ceil((polyLength(route) + S.slackOutlet + S.slackRack) * 2) / 2;

      cables.push({
        key, floor: f, device: d, type: d.kind, group: t.group, color: t.color, vlan: t.vlan, poe: !!t.poe,
        outlet, route, mode, length, cat: ov.cat || 'Cat6', ok: length <= S.maxLink && !!a,
        swId: a ? a.sw.id : null, swPort: a ? `Fa0/${a.port}` : '—', portNo: a ? a.port : null, how: a ? a.how : 'bez portu',
        sw: a ? a.sw.label : 'nepriradené', pp: pp ? pp.label : '—', ppPort: a ? pad(a.port, 2) : '—',
        patchLen: t.mount === 'ceiling' ? 1 : (d.onDesk ? 3 : 2)
      });
    });
  });

  // --- Páteř (optika) IDF -> MDF
  const backbone = [];
  if (mdfInfo) {
    const mf = mdfInfo.floor, mr = center(mf.rack);
    floors.filter(f => f !== mf).forEach(f => {
      const r = center(f.rack);
      const top = f.elev + 2.05, mtop = mf.elev + 2.05;
      const pts = clean([
        { x: r.x, y: top, z: r.z },
        { x: r.x, y: f.elev + S.trayH, z: r.z },
        { x: mr.x, y: f.elev + S.trayH, z: r.z },
        { x: mr.x, y: f.elev + S.trayH, z: mr.z },
        { x: mr.x, y: mtop, z: mr.z }
      ]);
      const length = Math.ceil(polyLength(pts) + 10);
      backbone.push({ key: 'bb:' + f.id, from: f, to: mf, route: pts, length, cat: 'OM3 optika (2 vlákna)', color: '#eab308', group: 'bb' });
    });
  }

  // --- Obsah rackov (42U)
  const idfIdx = (() => { let k = 0; const m = new Map(); floors.forEach(f => { if (f.rack.role === 'IDF') f.rack.items.filter(it => it.kind === 'sw').forEach(sw => m.set(f.id + sw.id, ++k)); }); return (f, it) => m.get(f.id + it.id) || 1; })();
  floors.forEach(f => {
    f.rack.units = f.rack.items.map(it => ({ u: it.u, size: sizeOf(it), kind: it.kind, label: it.label, model: modelInfo(it).label, id: it.id }));
    const used = new Set(); f.rack.units.forEach(un => { for (let k = 0; k < un.size; k++) used.add(un.u + k); });
    f.rack.freeU = 42 - used.size;
    f.rack.links = rackLinks(f, f.rack.items, mdfInfo ? mdfInfo.floor : null, idfIdx);
  });

  // --- Predlžovačky pri stoloch (3, 5 alebo 8 zásuviek)
  const powerStrips = [];
  floors.forEach(f => {
    f.devices.filter(d => d.kind === 'TABLE').forEach(t => {
      const n = f.endpoints.filter(e => NET_TYPES[e.kind].mount === 'desk' && overlap(t, e)).length;
      if (!n) return;
      const need = n * 1 + 1; // zariadenia + monitor/nabíjačka navyše
      const size = need <= 3 ? 3 : need <= 5 ? 5 : 8;
      powerStrips.push({ floor: f, x: t.x + t.w / 2, z: t.z + t.d / 2, size, table: t });
    });
  });

  return { settings: S, floors, cables, backbone, powerStrips, mdf: mdfInfo, bom: buildBom(floors, cables, backbone, powerStrips) };
}

export function computeRoute({ outlet, rack, rc, f, S, mode, lane }) {
  const off = ((lane % 9) - 4) * 0.03;            // rozostup káblov v žľabe
  const Tz = f.trunkZ + off;
  const rx = rc.x + ((lane % 5) - 2) * 0.04;
  const rz = rc.z;
  const top = 2.05;
  const o = { x: outlet.x, y: outlet.h, z: outlet.z };
  let pts;
  if (mode === 'podlaha') {
    const y = 0.02;
    pts = [o, { ...o, y }, { x: o.x, y, z: Tz }, { x: rx, y, z: Tz }, { x: rx, y, z: rz }, { x: rx, y: 0.1, z: rz }];
  } else if (mode === 'lista' && outlet.kind === 'stena' && outlet.room) {
    const room = outlet.room, y = S.trunkH, inset = 0.06;
    let corner;
    if (outlet.axis === 'x') {
      const cx = Math.abs(room.x - rx) < Math.abs(room.x + room.w - rx) ? room.x + inset : room.x + room.w - inset;
      corner = { x: cx, z: o.z };
    } else {
      const cz = Math.abs(room.z - Tz) < Math.abs(room.z + room.d - Tz) ? room.z + inset : room.z + room.d - inset;
      corner = { x: o.x, z: cz };
    }
    pts = [o, { ...o, y }, { x: corner.x, y, z: corner.z }, { x: corner.x, y: S.trayH, z: corner.z },
      { x: corner.x, y: S.trayH, z: Tz }, { x: rx, y: S.trayH, z: Tz }, { x: rx, y: S.trayH, z: rz }, { x: rx, y: top, z: rz }];
  } else {
    pts = [o, { ...o, y: S.trayH }, { x: o.x, y: S.trayH, z: Tz }, { x: rx, y: S.trayH, z: Tz }, { x: rx, y: S.trayH, z: rz }, { x: rx, y: top, z: rz }];
  }
  return clean(pts);
}

function buildBom(floors, cables, backbone, powerStrips) {
  const copper = cables.reduce((s, c) => s + c.length, 0);
  const fiber = backbone.reduce((s, c) => s + c.length, 0);
  const strips = { 3: 0, 5: 0, 8: 0 };
  powerStrips.forEach(p => strips[p.size]++);
  const rackItems = new Map();
  floors.forEach(f => f.rack.items.forEach(it => {
    if (it.kind === 'mgr') return;
    const k = modelInfo(it).label;
    rackItems.set(k, (rackItems.get(k) || 0) + 1);
  }));
  return [
    { item: 'Kábel Cat6 U/UTP (inštalačný)', qty: Math.round(copper), unit: 'm', note: `${Math.ceil(copper / 305)} × box 305 m` },
    { item: 'Optický kábel OM3, 2 vlákna (páteř)', qty: Math.round(fiber), unit: 'm', note: `${backbone.length} trasa(y)` },
    { item: 'Dátová zásuvka Cat6 (RJ45)', qty: cables.filter(c => c.outlet.kind === 'stena').length, unit: 'ks', note: 'stena' },
    { item: 'Stropný bod RJ45 (AP, kamery)', qty: cables.filter(c => c.outlet.kind === 'strop').length, unit: 'ks', note: '' },
    { item: 'Patch kábel v racku 0,5 m', qty: cables.length, unit: 'ks', note: 'PP → switch' },
    { item: 'Patch kábel ku zariadeniu 1–3 m', qty: cables.length, unit: 'ks', note: 'zásuvka → zariadenie' },
    { item: 'Rack 42U', qty: floors.length, unit: 'ks', note: floors.filter(f => f.rack.proposed).length ? 'z toho navrhnuté: ' + floors.filter(f => f.rack.proposed).length : '' },
    ...[...rackItems.entries()].map(([k, v]) => ({ item: k, qty: v, unit: 'ks', note: 'v racku' })),
    { item: 'Organizér káblov 1U', qty: floors.reduce((s, f) => s + f.rack.items.filter(it => it.kind === 'mgr').length, 0), unit: 'ks', note: 'v racku' },
    { item: 'Predlžovačka 3 zásuvky', qty: strips[3], unit: 'ks', note: '' },
    { item: 'Predlžovačka 5 zásuviek', qty: strips[5], unit: 'ks', note: '' },
    { item: 'Predlžovačka 8 zásuviek', qty: strips[8], unit: 'ks', note: '' }
  ];
}

export const LEGEND = [
  ['MDF', 'Hlavný rozvádzač (hlavný rack budovy, je v ňom router a core switch)'],
  ['IDF', 'Podlažný rozvádzač (rack na podlaží, spojený s MDF optikou)'],
  ['R0, R1', 'Rack na podlaží 0 (prízemie), 1 (1. NP) …'],
  ['SW1-2', 'Switch č. 2 na podlaží 1'],
  ['Fa0/5', 'FastEthernet port 5 na switchi (názov portu ako v Packet Traceri)'],
  ['Gi0/1', 'GigabitEthernet port 1 (uplink smerom k CORE)'],
  ['PP1-2:05', 'Patch panel č. 2 na podlaží 1, port 05'],
  ['Z1-012', 'Dátová zásuvka č. 012 na podlaží 1'],
  ['PC0-03', 'Tretie PC na podlaží 0 (podobne VOIP, AP, CAM, PRN, TV, NB, ACS)'],
  ['NB', 'Notebook v dokovacej stanici'],
  ['ACS', 'Prístupový systém (čítačka kariet BCU, turniket)'],
  ['ODF', 'Optický rozvádzač (panel, kde končí optika)'],
  ['CORE', 'Hlavný (core) switch v MDF'],
  ['FW', 'Firewall – chráni sieť pred internetom'],
  ['NVR', 'Záznamník pre IP kamery'],
  ['Uplink', 'Prepojenie switcha smerom vyššie (switch → CORE → router)'],
  ['PoE', 'Napájanie cez dátový kábel (telefóny, AP, kamery)'],
  ['VLAN', 'Virtuálna sieť: 10 dáta, 20 VoIP, 30 Wi-Fi, 40 kamery, 50 tlačiarne/TV, 60 prístup'],
  ['Cat6', 'Kategória metalického kábla, max. 90 m od zásuvky po patch panel'],
  ['U', 'Výška jednej pozície v racku (4,45 cm), rack má 42U']
];
