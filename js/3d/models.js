/**
 * Enterprise Network CAD – procedurálne 3D modely (bez externých súborov).
 * Všetky rozmery v metroch, model stojí na y = 0 a je vycentrovaný v x/z,
 * predná strana smeruje do +z (ak nie je uvedené inak).
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

// ---------- Materiály ----------
let M = null;
let darkMode = false;
export function initMaterials(dark) {
  darkMode = dark;
  const std = (color, rough = 0.8, metal = 0, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...extra });
  M = {
    wall: std(dark ? '#646c79' : '#e4e7eb', 0.95),
    wallCap: std(dark ? '#2b3039' : '#4b5563', 0.9),
    baseboard: std(dark ? '#4a515d' : '#d5d9df', 0.7),
    wood: std('#c9a57a', 0.55, 0, { map: woodTexture() }),
    woodDark: std('#8b5a2b', 0.5, 0, { map: woodTexture(true) }),
    doorFrame: std('#5c3a1e', 0.6),
    metal: std('#a3acb7', 0.35, 0.7),
    metalDark: std('#4b5563', 0.4, 0.6),
    black: std('#1d2126', 0.45),
    blackMatte: std('#2a2f36', 0.85),
    white: std('#f4f5f7', 0.45),
    offWhite: std('#e6e8eb', 0.6),
    fabric: std('#3b4656', 0.95),
    screen: std('#0b1324', 0.2, 0, { emissive: '#1e3a8a', emissiveIntensity: 0.35, emissiveMap: screenTexture() }),
    screenOff: std('#0d1117', 0.15, 0.1),
    glassDark: std('#111827', 0.05, 0.4, { transparent: true, opacity: 0.85 }),
    ledGreen: std('#22c55e', 0.4, 0, { emissive: '#22c55e', emissiveIntensity: 1.2 }),
    ledBlue: std('#60a5fa', 0.4, 0, { emissive: '#60a5fa', emissiveIntensity: 1.2 }),
    ledRed: std('#ef4444', 0.4, 0, { emissive: '#ef4444', emissiveIntensity: 1.0 }),
    exit: std('#16a34a', 0.5, 0, { emissive: '#16a34a', emissiveIntensity: 0.8, emissiveMap: exitTexture(), map: exitTexture() }),
    ceramic: std('#fbfbfb', 0.15, 0.05),
    tray: std('#b6bec8', 0.35, 0.75),
    rod: std('#8b949e', 0.4, 0.7),
    ceiling: std('#f7f7f5', 0.95, 0, { map: ceilingTexture(), side: THREE.FrontSide }),
    lightPanel: std('#ffffff', 0.5, 0, { emissive: '#fff9ec', emissiveIntensity: 0.9 }),
    rackSide: std(dark ? '#15191f' : '#1f242b', 0.55, 0.3),
    rackDoor: std('#1b1f25', 0.5, 0.4, { alphaMap: perforatedTexture(), transparent: true, side: THREE.DoubleSide, alphaTest: 0.4 }),
    stairs: std(dark ? '#7b8290' : '#d4d7dc', 0.8),
    rail: std('#9aa3ad', 0.3, 0.8),
    steel: std('#1c1f24', 0.55, 0.45),
    oak: std('#d2ae7e', 0.5, 0, { map: woodTexture() }),
    inox: std('#c9cfd6', 0.25, 0.85)
  };
  return M;
}
export function mats() { return M; }

// ---------- Procedurálne textúry ----------
const texCache = {};
function canvasTex(key, w, h, draw, repeat = true) {
  if (texCache[key]) return texCache[key];
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  draw(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  texCache[key] = t;
  return t;
}
function rnd(seed) { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647; }

function woodTexture(dark = false) {
  return canvasTex('wood' + dark, 512, 128, (x, w, h) => {
    x.fillStyle = dark ? '#7a4a22' : '#d7b48a'; x.fillRect(0, 0, w, h);
    const r = rnd(dark ? 7 : 3);
    for (let i = 0; i < 70; i++) {
      x.strokeStyle = dark ? `rgba(40,20,5,${0.08 + r() * 0.12})` : `rgba(120,80,40,${0.05 + r() * 0.1})`;
      x.lineWidth = 0.5 + r() * 1.5;
      const y = r() * h;
      x.beginPath(); x.moveTo(0, y);
      for (let k = 0; k <= 8; k++) x.lineTo(k * w / 8, y + Math.sin(k + r() * 2) * 3);
      x.stroke();
    }
  });
}
function screenTexture() {
  return canvasTex('screen', 256, 160, (x, w, h) => {
    const g = x.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, '#1e3a8a'); g.addColorStop(1, '#0f766e');
    x.fillStyle = g; x.fillRect(0, 0, w, h);
    x.fillStyle = 'rgba(255,255,255,.85)'; x.fillRect(0, 0, w, 10);
    x.fillStyle = 'rgba(255,255,255,.25)';
    for (let i = 0; i < 5; i++) x.fillRect(16, 26 + i * 24, 90 + (i * 37) % 80, 12);
    x.fillStyle = 'rgba(255,255,255,.18)'; x.fillRect(150, 26, 90, 110);
  }, false);
}
function exitTexture() {
  return canvasTex('exit', 256, 128, (x, w, h) => {
    x.fillStyle = '#15803d'; x.fillRect(0, 0, w, h);
    x.fillStyle = '#ffffff';
    x.font = 'bold 44px sans-serif'; x.fillText('EXIT', 110, 80);
    x.beginPath(); x.arc(50, 34, 10, 0, 7); x.fill();
    x.fillRect(42, 46, 14, 34); x.fillRect(30, 80, 12, 30); x.fillRect(56, 80, 12, 30);
  }, false);
}
function ceilingTexture() {
  return canvasTex('ceil', 256, 256, (x, w, h) => {
    x.fillStyle = '#f5f5f3'; x.fillRect(0, 0, w, h);
    const r = rnd(11);
    for (let i = 0; i < 900; i++) { x.fillStyle = `rgba(0,0,0,${r() * 0.05})`; x.fillRect(r() * w, r() * h, 1.5, 1.5); }
    x.strokeStyle = '#c9ccd1'; x.lineWidth = 6; x.strokeRect(0, 0, w, h);
  });
}
function perforatedTexture() {
  return canvasTex('perf', 128, 128, (x, w, h) => {
    x.fillStyle = '#ffffff'; x.fillRect(0, 0, w, h);
    x.fillStyle = '#000000';
    for (let i = 0; i < 16; i++) for (let j = 0; j < 16; j++) { x.beginPath(); x.arc(i * 8 + 4 + (j % 2) * 4, j * 8 + 4, 2.6, 0, 7); x.fill(); }
  });
}
/** Podlaha podľa typu miestnosti; vracia textúru (repeat nastaví volajúci). */
export function floorTexture(kind, tint) {
  return canvasTex('floor-' + kind + tint, 256, 256, (x, w, h) => {
    const r = rnd(kind.length * 31 + 5);
    if (kind === 'tiles' || kind === 'raised') {
      x.fillStyle = kind === 'raised' ? '#c9ced6' : '#e9ecef'; x.fillRect(0, 0, w, h);
      for (let i = 0; i < 600; i++) { x.fillStyle = `rgba(0,0,0,${r() * 0.035})`; x.fillRect(r() * w, r() * h, 2, 2); }
      x.strokeStyle = kind === 'raised' ? '#9aa1ab' : '#bfc5cc'; x.lineWidth = 4; x.strokeRect(0, 0, w, h);
    } else if (kind === 'concrete') {
      x.fillStyle = '#c4c7cb'; x.fillRect(0, 0, w, h);
      for (let i = 0; i < 2500; i++) { const v = r(); x.fillStyle = `rgba(${v > .5 ? 255 : 0},${v > .5 ? 255 : 0},${v > .5 ? 255 : 0},${r() * 0.06})`; x.fillRect(r() * w, r() * h, 2, 2); }
    } else {
      // koberec tónovaný farbou miestnosti
      x.fillStyle = tint; x.fillRect(0, 0, w, h);
      for (let i = 0; i < 6000; i++) { const v = r(); x.fillStyle = `rgba(${v > .5 ? 255 : 0},${v > .5 ? 255 : 0},${v > .5 ? 255 : 0},${r() * 0.07})`; x.fillRect(r() * w, r() * h, 1.5, 1.5); }
    }
  });
}
export function floorKind(name) {
  const n = String(name || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  if (/server/.test(n)) return { kind: 'raised', size: 0.6 };
  if (/wc|kuchyn|sprch|toalet/.test(n)) return { kind: 'tiles', size: 0.3 };
  if (/sklad|archiv|technick/.test(n)) return { kind: 'concrete', size: 2 };
  return { kind: 'carpet', size: 1.5 };
}

// ---------- Pomocníci ----------
function rbox(w, h, d, mat, r = 0.01, seg = 2) {
  const m = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4)), mat);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}
function bx(w, h, d, mat) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}
function cyl(rt, rb, h, mat, seg = 20) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}
function at(m, x, y, z) { m.position.set(x, y, z); return m; }

// ---------- Nábytok ----------
export function desk(w, d) {
  const g = new THREE.Group();
  const H = 0.74;
  g.add(at(rbox(w, 0.028, d, M.wood, 0.008), 0, H - 0.014, 0));
  const legX = w / 2 - 0.06;
  [-legX, legX].forEach(x => {
    g.add(at(bx(0.05, H - 0.03, 0.05, M.metalDark), x, (H - 0.03) / 2, 0));
    g.add(at(rbox(0.06, 0.03, d - 0.08, M.metalDark, 0.01), x, 0.015, 0));
    g.add(at(bx(0.05, 0.03, d - 0.12, M.metalDark), x, H - 0.045, 0));
  });
  g.add(at(bx(w - 0.16, 0.04, 0.03, M.metalDark), 0, H - 0.06, -d / 2 + 0.08));
  return g;
}

export function chair(color) {
  const g = new THREE.Group();
  const seatMat = color ? new THREE.MeshStandardMaterial({ color, roughness: 0.95 }) : M.fabric;
  for (let i = 0; i < 5; i++) {
    const a = i / 5 * Math.PI * 2;
    const leg = bx(0.28, 0.03, 0.04, M.black);
    leg.position.set(Math.cos(a) * 0.14, 0.07, Math.sin(a) * 0.14);
    leg.rotation.y = -a;
    g.add(leg);
    g.add(at(cyl(0.025, 0.025, 0.03, M.black, 10), Math.cos(a) * 0.28, 0.025, Math.sin(a) * 0.28));
  }
  g.add(at(cyl(0.025, 0.025, 0.36, M.metal, 12), 0, 0.26, 0));
  g.add(at(rbox(0.48, 0.07, 0.46, seatMat, 0.03, 3), 0, 0.47, 0));
  const back = rbox(0.42, 0.42, 0.05, seatMat, 0.025, 3);
  back.position.set(0, 0.84, -0.22); back.rotation.x = -0.12;
  g.add(back);
  g.add(at(bx(0.04, 0.3, 0.03, M.black), 0, 0.6, -0.22));
  [-0.25, 0.25].forEach(x => {
    g.add(at(bx(0.03, 0.18, 0.03, M.black), x, 0.58, -0.02));
    g.add(at(rbox(0.06, 0.025, 0.24, M.black, 0.01), x, 0.68, 0));
  });
  return g;
}

export function cabinet(w, d, h) {
  const g = new THREE.Group();
  g.add(at(rbox(w, h, d, M.offWhite, 0.01), 0, h / 2, 0));
  const doors = Math.max(1, Math.round(w / 0.5));
  for (let i = 1; i < doors; i++) g.add(at(bx(0.006, h - 0.04, 0.005, M.metalDark), -w / 2 + i * w / doors, h / 2, d / 2 + 0.002));
  for (let i = 0; i < doors; i++) g.add(at(rbox(0.015, 0.16, 0.025, M.metal, 0.006), -w / 2 + (i + 0.5) * w / doors + (i % 2 ? -0.08 : 0.08) * 0, h * 0.55, d / 2 + 0.015));
  return g;
}

export function reception(w, d) {
  const g = new THREE.Group();
  g.add(at(rbox(w, 1.08, d, M.offWhite, 0.02), 0, 0.54, 0));
  g.add(at(rbox(w + 0.06, 0.03, d + 0.1, M.wood, 0.01), 0, 1.1, 0));
  g.add(at(rbox(w * 0.9, 0.03, d * 0.7, M.wood, 0.01), 0, 0.74, -d * 0.1));
  return g;
}

export function toilet() {
  const g = new THREE.Group();
  const pts = [[0, 0], [0.16, 0], [0.18, 0.2], [0.2, 0.38], [0.19, 0.4], [0, 0.4]].map(([a, b]) => new THREE.Vector2(a, b));
  const bowl = new THREE.Mesh(new THREE.LatheGeometry(pts, 24), M.ceramic);
  bowl.scale.set(1, 1, 1.3); bowl.castShadow = true;
  g.add(at(bowl, 0, 0, 0.05));
  g.add(at(rbox(0.4, 0.04, 0.48, M.white, 0.02), 0, 0.42, 0.05));
  g.add(at(rbox(0.38, 0.4, 0.16, M.ceramic, 0.03), 0, 0.62, -0.22));
  return g;
}

export function stairs(w, d, alongX, height) {
  const g = new THREE.Group();
  const L = alongX ? w : d, W = alongX ? d : w;
  const n = Math.max(10, Math.round(height / 0.17));
  const run = L / n, rise = height / n;
  for (let i = 0; i < n; i++) {
    const s = bx(alongX ? run : W - 0.1, rise * (i + 1), alongX ? W - 0.1 : run, M.stairs);
    const p = -L / 2 + run * (i + 0.5);
    s.position.set(alongX ? p : 0, rise * (i + 1) / 2, alongX ? 0 : p);
    g.add(s);
  }
  // zábradlie
  const railLen = Math.hypot(L, height);
  const ang = Math.atan2(height, L);
  [-1, 1].forEach(side => {
    const r = cyl(0.02, 0.02, railLen, M.rail, 10);
    r.rotation.z = alongX ? -(Math.PI / 2 - ang) : 0;
    if (!alongX) r.rotation.x = Math.PI / 2 - ang;
    const off = side * (W / 2 - 0.05);
    r.position.set(alongX ? 0 : off, height / 2 + 0.95, alongX ? off : 0);
    g.add(r);
    for (let k = 0; k <= 4; k++) {
      const t = k / 4, p = -L / 2 + L * t;
      const post = cyl(0.015, 0.015, 0.95, M.rail, 8);
      post.position.set(alongX ? p : off, height * t + 0.475, alongX ? off : p);
      g.add(post);
    }
  });
  return g;
}

/**
 * Zábradlie pozdĺž +X od 0 po len, základná čiara stúpa o rise (schody) alebo je vodorovná (otvor v strope).
 * Čierne oceľové stĺpiky, nerezové tyče rovnobežné so základnou čiarou, drevené madlo.
 * postDrop = o koľko stĺpik siaha pod základnú čiaru (pri schodoch až na schodnicu).
 */
export function railRun(len, rise = 0, { height = 0.95, rods = 5, postDrop = 0, postStep = 1.0 } = {}) {
  const g = new THREE.Group();
  const ang = Math.atan2(rise, len), L = Math.hypot(len, rise);
  const along = (m, y) => { m.rotation.z = ang; m.position.set(len / 2, rise / 2 + y, 0); g.add(m); return m; };
  const np = Math.max(2, Math.ceil(len / postStep) + 1);
  for (let i = 0; i < np; i++) {
    const x = 0.04 + (len - 0.08) * i / (np - 1);
    const y0 = x * rise / len - postDrop, y1 = x * rise / len + height;
    g.add(at(bx(0.035, y1 - y0, 0.035, M.steel), x, (y0 + y1) / 2, 0));
  }
  for (let k = 1; k <= rods; k++) {
    const r = cyl(0.006, 0.006, L, M.inox, 8);
    r.rotation.z = ang - Math.PI / 2;
    r.position.set(len / 2, rise / 2 + k * (height - 0.12) / (rods + 0.6), 0);
    g.add(r);
  }
  // drevené madlo (zaoblené), kúsok presahuje
  along(rbox(L + 0.1, 0.045, 0.065, M.oak, 0.018), height + 0.022);
  return g;
}

/**
 * Otvorené priame schodisko: oceľové schodnice po bokoch, drevené stupne, pod ním nič.
 * Lokálne: stúpa pozdĺž +X (0..L), šírka pozdĺž +Z (0..W), výška 0..H, n výšok stupňa.
 * railSides: ktoré strany majú zábradlie (0 = z=0, 1 = z=W).
 */
export function openStairs(L, W, H, n, railSides = [1]) {
  const g = new THREE.Group();
  const rise = H / n, run = L / (n - 1);
  const slope = rise / run;
  const T = 0.012;
  // schodnice: plech nad čiarou nosov stupňov
  const top0 = rise + 0.05, depth = 0.3;
  const sh = new THREE.Shape();
  const u0 = Math.max(0.02, (depth - top0) / slope);
  sh.moveTo(0, 0); sh.lineTo(u0, 0); sh.lineTo(L, Math.max(H - (depth - 0.05), 0.05)); sh.lineTo(L, H + 0.05); sh.lineTo(0, top0); sh.closePath();
  const sg = new THREE.ExtrudeGeometry(sh, { depth: T, bevelEnabled: false });
  [0, W - T].forEach(z => {
    const m = new THREE.Mesh(sg, M.steel);
    m.position.z = z;
    g.add(m);
    // pätka
    g.add(at(bx(0.16, 0.01, 0.07, M.steel), 0.06, 0.005, z + T / 2));
  });
  // stupne (drevo) s malým nosom
  for (let i = 1; i < n; i++) {
    const a = (i - 1) * run - (i > 1 ? 0.03 : 0), b = i * run - 0.004;
    const s = bx(b - a, 0.04, W - 2 * T - 0.006, M.oak);
    s.position.set((a + b) / 2, i * rise - 0.02, W / 2);
    g.add(s);
    // úchytky stupňa na schodnici (L profil)
    [T + 0.012, W - T - 0.012].forEach(z => g.add(at(bx(b - a - 0.06, 0.035, 0.018, M.steel), (a + b) / 2, i * rise - 0.058, z)));
  }
  // zábradlie: stĺpiky na vonkajšej strane schodnice
  railSides.forEach(side => {
    const r = railRun(L, H, { postDrop: 0.22, postStep: 1.0 });
    r.position.set(0, rise, side ? W + 0.022 : -0.022);
    g.add(r);
  });
  g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}

/** Fasáda s oknami (pre budovu, ktorá sa nekreslí detailne). */
export function facadeTexture(dark) {
  return canvasTex('facade' + dark, 256, 256, (x, w, h) => {
    x.fillStyle = dark ? '#5b636f' : '#e9ecef'; x.fillRect(0, 0, w, h);
    x.fillStyle = dark ? '#1f2a37' : '#7f97ad';
    x.fillRect(w * 0.12, h * 0.25, w * 0.76, h * 0.5);
    x.fillStyle = dark ? '#334155' : '#a9bccd';
    x.fillRect(w * 0.12, h * 0.25, w * 0.76, h * 0.08);
    x.fillStyle = dark ? '#4b5563' : '#cfd5dc';
    x.fillRect(0, h * 0.9, w, h * 0.1);
  });
}
export function grassTexture() {
  return canvasTex('grass', 256, 256, (x, w, h) => {
    x.fillStyle = '#6f9a4f'; x.fillRect(0, 0, w, h);
    const r = rnd(11);
    for (let i = 0; i < 2600; i++) {
      x.fillStyle = `rgba(${40 + r() * 60},${90 + r() * 70},${30 + r() * 30},${0.25 + r() * 0.3})`;
      x.fillRect(r() * w, r() * h, 1 + r() * 2, 1 + r() * 3);
    }
  });
}
export function pavingTexture() {
  return canvasTex('paving', 256, 256, (x, w, h) => {
    x.fillStyle = '#b9b4ab'; x.fillRect(0, 0, w, h);
    x.strokeStyle = 'rgba(90,85,78,.45)'; x.lineWidth = 2;
    for (let i = 0; i <= 4; i++) { x.beginPath(); x.moveTo(0, i * h / 4); x.lineTo(w, i * h / 4); x.stroke(); }
    for (let j = 0; j < 4; j++) for (let i = 0; i <= 2; i++) {
      const off = j % 2 ? w / 4 : 0;
      x.beginPath(); x.moveTo(off + i * w / 2, j * h / 4); x.lineTo(off + i * w / 2, (j + 1) * h / 4); x.stroke();
    }
  });
}

// ---------- IT zariadenia ----------
export function monitor() {
  const g = new THREE.Group();
  g.add(at(rbox(0.2, 0.012, 0.16, M.black, 0.005), 0, 0.006, 0));
  g.add(at(rbox(0.04, 0.3, 0.025, M.black, 0.008), 0, 0.16, -0.03));
  g.add(at(rbox(0.56, 0.34, 0.03, M.black, 0.008), 0, 0.33, 0));
  const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.53, 0.31), M.screen);
  g.add(at(scr, 0, 0.335, 0.0155));
  return g;
}
export function keyboard() {
  const g = new THREE.Group();
  g.add(at(rbox(0.44, 0.02, 0.14, M.blackMatte, 0.006), 0, 0.01, 0));
  g.add(at(rbox(0.06, 0.025, 0.1, M.blackMatte, 0.012), 0.3, 0.0125, 0));
  return g;
}
export function pcTower() {
  const g = new THREE.Group();
  g.add(at(rbox(0.2, 0.44, 0.44, M.black, 0.012), 0, 0.22, 0));
  g.add(at(bx(0.008, 0.008, 0.002, M.ledBlue), 0.05, 0.4, 0.221));
  g.add(at(bx(0.15, 0.3, 0.002, M.blackMatte), 0, 0.2, 0.221));
  return g;
}
export function laptop() {
  const g = new THREE.Group();
  g.add(at(rbox(0.34, 0.018, 0.24, M.metalDark, 0.008), 0, 0.009, 0));
  const lid = new THREE.Group();
  lid.add(at(rbox(0.34, 0.23, 0.008, M.metalDark, 0.004), 0, 0.115, 0));
  lid.add(at(new THREE.Mesh(new THREE.PlaneGeometry(0.31, 0.2), M.screen), 0, 0.118, 0.0045));
  lid.position.set(0, 0.018, -0.115);
  lid.rotation.x = -0.28;
  g.add(lid);
  return g;
}
export function phone() {
  const g = new THREE.Group();
  const body = rbox(0.2, 0.06, 0.2, M.black, 0.015);
  body.rotation.x = 0.25; body.position.set(0, 0.04, 0);
  g.add(body);
  g.add(at(rbox(0.05, 0.035, 0.2, M.blackMatte, 0.015), -0.08, 0.085, 0));
  const disp = new THREE.Mesh(new THREE.PlaneGeometry(0.09, 0.05), M.screen);
  disp.rotation.x = -Math.PI / 2 + 0.25; disp.position.set(0.035, 0.074, -0.04);
  g.add(disp);
  return g;
}
export function printer() {
  const g = new THREE.Group();
  g.add(at(rbox(0.55, 0.62, 0.52, M.offWhite, 0.02), 0, 0.31, 0));
  g.add(at(rbox(0.55, 0.08, 0.5, M.white, 0.015), 0, 0.66, -0.01));
  g.add(at(bx(0.4, 0.015, 0.2, M.blackMatte), 0, 0.48, 0.26));
  g.add(at(rbox(0.2, 0.05, 0.08, M.black, 0.01), 0.15, 0.71, 0.22));
  [0.08, 0.2].forEach(y => g.add(at(bx(0.5, 0.004, 0.004, M.metalDark), 0, y, 0.262)));
  // podstavec / skrinka
  g.add(at(rbox(0.58, 0.04, 0.55, M.metalDark, 0.01), 0, 0.02, 0));
  return g;
}
export function tv(len) {
  const g = new THREE.Group();
  const h = len * 0.5625;
  g.add(at(rbox(len, h, 0.04, M.black, 0.008), 0, h / 2, 0));
  g.add(at(new THREE.Mesh(new THREE.PlaneGeometry(len - 0.03, h - 0.03), M.screen), 0, h / 2, 0.0205));
  g.add(at(bx(0.3, 0.2, 0.04, M.metalDark), 0, h / 2, -0.04));
  return g;
}
export function apDisk(ledColor) {
  const g = new THREE.Group();
  const pts = [[0, 0], [0.11, 0], [0.12, 0.006], [0.125, 0.022], [0.12, 0.035], [0, 0.035]].map(([a, b]) => new THREE.Vector2(a, b));
  const body = new THREE.Mesh(new THREE.LatheGeometry(pts, 40), M.white);
  body.castShadow = true;
  g.add(body);
  const led = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.004, 8, 32), new THREE.MeshStandardMaterial({ color: ledColor, emissive: ledColor, emissiveIntensity: 1.5 }));
  led.rotation.x = Math.PI / 2; led.position.y = 0.001;
  g.add(led);
  // AP visí pod stropom: otočíme hore nohami (spodok = y 0 smeruje dole)
  g.rotation.x = Math.PI;
  const wrap = new THREE.Group(); wrap.add(g);
  return wrap;
}
export function domeCamera(color) {
  const g = new THREE.Group();
  g.add(at(cyl(0.075, 0.08, 0.035, M.white, 32), 0, -0.0175, 0));
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.06, 32, 16, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), M.glassDark);
  dome.position.y = -0.035;
  g.add(dome);
  g.add(at(new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.004, 6, 32), new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.6 })), 0, -0.035, 0).rotateX(Math.PI / 2));
  return g; // y = 0 je strop
}
/** Bullet kamera na stene: zadná strana na z = 0, pozerá do +z a mierne dole. */
export function bulletCamera(color) {
  const g = new THREE.Group();
  g.add(at(cyl(0.05, 0.05, 0.015, M.white, 24), 0, 0, 0.0075).rotateX(Math.PI / 2));
  const arm = cyl(0.015, 0.015, 0.12, M.white, 12);
  arm.rotation.x = Math.PI / 2; arm.position.set(0, 0, 0.07);
  g.add(arm);
  const head = new THREE.Group();
  const body = cyl(0.045, 0.045, 0.2, M.white, 24); body.rotation.x = Math.PI / 2;
  head.add(body);
  head.add(at(rbox(0.11, 0.015, 0.22, M.offWhite, 0.006), 0, 0.05, 0.02));
  const lens = cyl(0.03, 0.03, 0.01, M.glassDark, 20); lens.rotation.x = Math.PI / 2; lens.position.z = 0.101;
  head.add(lens);
  head.add(at(new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.004, 6, 20), new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.6 })), 0, 0, 0.1));
  head.position.set(0, -0.02, 0.2);
  head.rotation.x = 0.35;
  g.add(head);
  return g;
}
export function cardReader(color) {
  const g = new THREE.Group();
  g.add(at(rbox(0.09, 0.15, 0.025, M.black, 0.01), 0, 0, 0.0125));
  g.add(at(bx(0.05, 0.05, 0.002, M.blackMatte), 0, 0.02, 0.026));
  g.add(at(bx(0.012, 0.012, 0.003, new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.2 })), 0, -0.045, 0.026));
  return g;
}
export function turnstile(w) {
  const g = new THREE.Group();
  g.add(at(rbox(0.3, 1.0, Math.max(0.6, Math.min(w, 1.0)), M.metal, 0.03), 0, 0.5, 0));
  for (let i = 0; i < 3; i++) {
    const arm = cyl(0.018, 0.018, 0.5, M.rail, 10);
    const a = i / 3 * Math.PI * 2;
    const p = new THREE.Group();
    arm.rotation.z = Math.PI / 2; arm.position.x = 0.25;
    p.add(arm);
    p.rotation.set(0, 0, 0);
    p.rotation.x = a;
    p.position.set(0.15, 0.9, 0);
    p.rotation.order = 'YXZ';
    p.rotation.z = -0.6;
    g.add(p);
  }
  return g;
}
export function acUnit(len) {
  const g = new THREE.Group();
  g.add(at(rbox(len, 0.28, 0.2, M.white, 0.05, 3), 0, 0, 0.1));
  g.add(at(bx(len * 0.85, 0.02, 0.005, M.metalDark), 0, -0.1, 0.2));
  g.add(at(bx(0.01, 0.01, 0.003, M.ledGreen), len / 2 - 0.08, 0.05, 0.2));
  return g;
}
export function exitSign() {
  const g = new THREE.Group();
  g.add(at(rbox(0.34, 0.16, 0.04, M.white, 0.01), 0, 0, 0.02));
  g.add(at(new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.13), M.exit), 0, 0, 0.041));
  return g;
}
export function powerStrip(size) {
  const g = new THREE.Group();
  const len = size === 3 ? 0.27 : size === 5 ? 0.38 : 0.55;
  g.add(at(rbox(len, 0.04, 0.06, M.white, 0.01), 0, 0.02, 0));
  for (let i = 0; i < size; i++) g.add(at(cyl(0.017, 0.017, 0.004, M.offWhite, 14), -len / 2 + 0.05 + i * ((len - 0.08) / Math.max(1, size - 1)) * (size > 1 ? 1 : 0), 0.041, 0));
  g.add(at(rbox(0.025, 0.015, 0.03, M.ledRed, 0.005), len / 2 - 0.02, 0.045, 0));
  return g;
}
export function wallOutlet(color) {
  const g = new THREE.Group();
  g.add(at(rbox(0.085, 0.085, 0.018, M.white, 0.006), 0, 0, 0.009));
  g.add(at(bx(0.022, 0.018, 0.003, M.black), 0, 0.005, 0.019));
  g.add(at(bx(0.04, 0.006, 0.002, new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.4 })), 0, -0.027, 0.0185));
  return g;
}
