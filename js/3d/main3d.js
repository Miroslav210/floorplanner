/**
 * Enterprise Network CAD – Strana 2: 3D kabeláž & rack
 * Načíta ten istý JSON ako 2D editor, navrhne kabeláž a zobrazí ju v 3D (Three.js).
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/OrbitControls.js';
import { PointerLockControls } from 'three/addons/PointerLockControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import * as MD from './models.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { buildModel, NET_TYPES, CABLE_GROUPS, ROUTE_MODES, LEGEND, frameRect, toUV } from './cabling.js';
import { CATALOG, UPLINK_KINDS, modelInfo, sizeOf, findFreeU, moveItem } from './rack.js';

// ---------- Stav ----------
const st = {
  data: null,            // celé JSON (buildings, …, cabling)
  model: null,           // vypočítaný model kabeláže
  floor: 0,              // index podlažia alebo 'all'
  bi: 0,                 // index aktuálnej (detailne kreslenej) budovy
  models: [],            // model kabeláže pre každú budovu
  view: 'orbit',
  sel: null,             // { type: 'cable'|'device'|'rack'|'room'|'bb', ref }
  hidden: new Set(),     // skryté skupiny káblov
  xray: false,
  editWalls: false,
  bottomTab: 'cables'
};

const $ = id => document.getElementById(id);
const vp = $('viewport3d');

// ---------- Three.js základ ----------
let quality = 'high';
try { quality = localStorage.getItem('fp3d-quality') || 'high'; } catch (e) {}
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.9;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false;   // scéna je statická → tiene sa prepočítajú len pri zmene
vp.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, 1, 0.05, 500);
camera.position.set(20, 25, 30);

const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(renderer), 0.04).texture;
scene.environmentIntensity = 0.6;

const orbit = new OrbitControls(camera, renderer.domElement);
orbit.enableDamping = true;
orbit.dampingFactor = 0.08;
orbit.rotateSpeed = 0.7;
orbit.zoomSpeed = 0.8;
orbit.maxPolarAngle = Math.PI * 0.495;
orbit.screenSpacePanning = true;

const walk = new PointerLockControls(camera, renderer.domElement);
walk.pointerSpeed = 0.7;

const hemi = new THREE.HemisphereLight(0xffffff, 0xb8c0cc, 0.55);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff6ea, 1.5);
sun.position.set(-8, 30, 10);
sun.shadow.mapSize.set(4096, 4096);
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.02;
scene.add(sun, sun.target);

// post-processing (tieňovanie v rohoch) – len vo vysokej kvalite
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const gtao = new GTAOPass(scene, camera, 800, 600);
gtao.updateGtaoMaterial({ radius: 0.6, distanceExponent: 1.5, thickness: 1.5, scale: 1.0, samples: 12 });
gtao.blendIntensity = 0.85;
composer.addPass(gtao);
composer.addPass(new OutputPass());

function applyQuality() {
  const hi = quality === 'high';
  renderer.setPixelRatio(hi ? Math.min(window.devicePixelRatio, 2) : 1);
  renderer.shadowMap.enabled = hi;
  sun.castShadow = hi;
  const b = $('qualityBtn');
  if (b) b.textContent = hi ? '⚙ Vysoká' : '⚙ Nízka';
  renderer.shadowMap.needsUpdate = true;
  resize();
}

let root = new THREE.Group();
scene.add(root);
const pickables = [];
const cableObjs = new Map();     // key -> { group, mat, cable }
const roomLabels = [];           // { el, pos }
const wallBoxes = [];            // steny a zábradlia pre kolízie pri chodení (aj výška y0–y1)
const floorGroups = [];          // skupiny podlaží aktuálnej budovy (index = podlažie)
let walkSurf = { floors: [], ramps: [] };   // plochy, po ktorých sa dá chodiť
const ceilings = [];             // podhľady (viditeľné pri chodení)
const labelLayer = document.createElement('div');
labelLayer.className = 'label-layer';
Object.assign(labelLayer.style, { position: 'absolute', inset: '0', pointerEvents: 'none', zIndex: 1, overflow: 'hidden' });
vp.appendChild(labelLayer);

function css(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }
function isDark() { return document.documentElement.dataset.theme === 'dark'; }
function palette() {
  const d = isDark();
  return {
    bg: css('--viewport-bg') || (d ? '#2a2f38' : '#eef1f6'),
    slab: d ? '#3a404b' : '#f8fafc',
    wall: d ? '#6b7584' : '#e2e6ec',
    wallEdge: d ? '#8a95a5' : '#b8c0cc',
    furniture: d ? '#7a7266' : '#d9d1c4',
    misc: d ? '#4b5563' : '#cbd5e1',
    rack: d ? '#111827' : '#1f2937',
    tray: d ? '#9ca3af' : '#94a3b8',
    label: d ? '#e2e8f0' : '#1e293b'
  };
}

// ---------- Pomocné geometrie ----------
function box(w, h, d, color, opts = {}) {
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0.05, transparent: !!opts.opacity, opacity: opts.opacity ?? 1, ...(opts.mat || {}) });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  return mesh;
}
function placeBox(parent, x, y, z, w, h, d, color, opts) {
  const b = box(w, h, d, color, opts);
  b.position.set(x + w / 2, y + h / 2, z + d / 2);
  parent.add(b);
  return b;
}

/** Valec medzi dvoma bodmi (úsek kábla) */
const UP = new THREE.Vector3(0, 1, 0);
function segment(a, b, radius, mat) {
  const va = new THREE.Vector3(a.x, a.y, a.z), vb = new THREE.Vector3(b.x, b.y, b.z);
  const len = va.distanceTo(vb);
  const geo = new THREE.CylinderGeometry(radius, radius, len + radius * 1.6, 6, 1);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.copy(va).add(vb).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(UP, vb.clone().sub(va).normalize());
  return mesh;
}

// ---------- Načítanie dát ----------
async function loadInitial() {
  try {
    const res = await fetch('NEXUS_navrh_budovy.json', { cache: 'no-store' });
    if (!res.ok) throw new Error(res.status);
    setData(await res.json());
  } catch (e) {
    setData({ buildings: [{ id: 'b_1', name: 'Budova A', floors: [{ id: 'f_1', name: 'Prízemie', rooms: [], devices: [] }] }] });
  }
}

function setData(data) {
  st.data = data;
  if (!st.data.cabling) st.data.cabling = { version: 1, overrides: {} };
  if (!st.data.cabling.overrides) st.data.cabling.overrides = {};
  st.sel = null;
  st.bi = 0;
  recompute();
  if (st.floor !== 'all' && st.floor >= st.model.floors.length) st.floor = 0;
  renderFloorTabs();
  rebuildAll(true);
}

function recompute() {
  st.models = st.data.buildings.map(b => buildModel(b, st.data.cabling));
  st.models.forEach((m, i) => { m.name = st.data.buildings[i].name || `Budova ${i + 1}`; });
  st.bi = Math.min(st.bi, st.models.length - 1);
  st.model = st.models[st.bi];
  computeSite();
}

// ---------- Pozemok: každá pobočka je na inej adrese (A Petržalka, B Ružinov) ----------
// Budovy nestoja vedľa seba – každá má vlastný pozemok s ulicou, prepína sa tlačidlom / teleportom.
const GROUND_Y = -0.12;   // terén je tesne pod podlahou prízemia
let site = { off: [{ x: 0, z: 0 }], boxes: [], doors: [] };
function buildingBox(m) {
  const bs = m.floors.map(floorBounds);
  return { x0: Math.min(...bs.map(b => b.x0)), x1: Math.max(...bs.map(b => b.x1)), z0: Math.min(...bs.map(b => b.z0)), z1: Math.max(...bs.map(b => b.z1)) };
}
function mainDoor(m, box) {
  const f = m.floors[0];
  const ds = f.devices.filter(d => d.kind === 'DOOR' || d.kind === 'DOOR2').map(d => {
    const cx = d.x + d.w / 2, cz = d.z + d.d / 2;
    const e = [{ dd: cz - box.z0, x: cx, z: box.z0, nx: 0, nz: -1 }, { dd: box.z1 - cz, x: cx, z: box.z1, nx: 0, nz: 1 }, { dd: cx - box.x0, x: box.x0, z: cz, nx: -1, nz: 0 }, { dd: box.x1 - cx, x: box.x1, z: cz, nx: 1, nz: 0 }].sort((a, b) => a.dd - b.dd)[0];
    return { ...e, score: e.dd - (d.kind === 'DOOR2' ? 0.3 : 0) };
  }).filter(e => e.dd < 0.4).sort((a, b) => a.score - b.score);
  return ds[0] || { x: (box.x0 + box.x1) / 2, z: box.z1, nx: 0, nz: 1 };
}
function computeSite() {
  const boxes = st.models.map(buildingBox);
  const off = boxes.map(() => ({ x: 0, z: 0 }));
  site = { off, boxes, doors: st.models.map((m, i) => mainDoor(m, boxes[i])) };
}
/** bod v súradniciach budovy i → svet (budova 0 má posun 0) */
const toWorld = (i, x, z) => ({ x: x + site.off[i].x, z: z + site.off[i].z });

// ---------- Schodisko (výpočet ramien a otvorov je v cabling.js) ----------
const stairsOf = f => f.stairs || [];
const inRect = (r, x, z) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;
/** Obdĺžnik s otvormi → THREE.Shape (y tvaru = sign * z) */
function rectShape(b, holes, sign) {
  const sh = new THREE.Shape();
  sh.moveTo(b.x0, sign * b.z0); sh.lineTo(b.x1, sign * b.z0); sh.lineTo(b.x1, sign * b.z1); sh.lineTo(b.x0, sign * b.z1); sh.closePath();
  holes.forEach(h => {
    const p = new THREE.Path();
    p.moveTo(h.x0, sign * h.z0); p.lineTo(h.x0, sign * h.z1); p.lineTo(h.x1, sign * h.z1); p.lineTo(h.x1, sign * h.z0); p.closePath();
    sh.holes.push(p);
  });
  return sh;
}

// ---------- Stavba scény ----------
function visibleFloors() {
  return st.floor === 'all' ? st.model.floors : [st.model.floors[st.floor]];
}
/** Pri chodení sa postavia všetky podlažia budovy (viditeľné sú len susedné), inak len vybrané. */
function builtFloors() {
  return st.view === 'walk' ? st.model.floors : visibleFloors();
}

function floorBounds(f) {
  const rs = f.rooms.length ? f.rooms : [{ x: 0, z: 0, w: 10, d: 10 }];
  const x0 = Math.min(...rs.map(r => r.x)), x1 = Math.max(...rs.map(r => r.x + r.w));
  const z0 = Math.min(...rs.map(r => r.z)), z1 = Math.max(...rs.map(r => r.z + r.d));
  return { x0, x1, z0, z1, cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, size: Math.max(x1 - x0, z1 - z0) };
}

function clearRoot() {
  scene.remove(root);
  root.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose?.(); });
  root = new THREE.Group();
  scene.add(root);
  pickables.length = 0; devGroups.clear();
  cableObjs.clear();
  roomLabels.length = 0;
  wallBoxes.length = 0;
  ceilings.length = 0;
  floorGroups.length = 0;
  walkSurf = { floors: [], ramps: [] };
  labelLayer.innerHTML = '';
}

function rebuildAll(frame = false) {
  const P = palette();
  scene.background = new THREE.Color(P.bg);
  clearRoot();
  MD.initMaterials(isDark());
  const fb = floorBounds(visibleFloors()[0]);
  const ext = fb.size * 0.75 + 4;
  sun.target.position.set(fb.cx, visibleFloors()[0].elev, fb.cz);
  sun.position.set(fb.cx - 8, visibleFloors()[0].elev + 30, fb.cz + 10);
  Object.assign(sun.shadow.camera, { left: -ext, right: ext, top: ext, bottom: -ext, near: 1, far: 80 });
  sun.shadow.camera.updateProjectionMatrix();
  const S = st.model.settings;
  builtFloors().forEach(f => buildFloor(f, P, S));
  buildBackbone(P);
  buildSite(P);
  // pri pohľade na vyššie podlažie: nižšie podlažia ako jednoduchý obal
  if (st.view !== 'walk' && st.floor !== 'all' && st.floor > 0) {
    const sh = buildShell(st.model, st.model.floors.slice(0, st.floor), P);
    root.add(sh);
  }
  updateFloorVis(true);
  applyXray();
  applySelectionLook();
  updateCeilings();
  renderRoomList();
  renderBottom();
  renderDetail();
  renderCableLegend();
  updateHud();
  if (frame && st.view !== 'walk') frameView(st.view, false);
  renderer.shadowMap.needsUpdate = true;
}

/** Pri chodení: vnútri budovy len aktuálne a susedné podlažie (výkon), zvonka celá budova. */
let lastVisKey = '';
function updateFloorVis(force = false) {
  let key = 'all';
  if (st.view === 'walk') {
    const bb = site.boxes[st.bi];
    const inside = bb && camera.position.x > bb.x0 && camera.position.x < bb.x1 && camera.position.z > bb.z0 && camera.position.z < bb.z1;
    key = inside ? 'f' + st.floor : 'out';
  }
  if (!force && key === lastVisKey) return;
  lastVisKey = key;
  floorGroups.forEach((g, i) => { if (g) g.visible = key === 'all' || key === 'out' || Math.abs(i - st.floor) <= 1; });
  renderer.shadowMap.needsUpdate = true;
}

// ---------- Okolie: tráva, chodníky, ostatné budovy ----------
function buildSite(P) {
  const sg = new THREE.Group();
  root.add(sg);
  const W = site.boxes[st.bi];
  const dr = site.doors[st.bi];
  // ulica pred hlavným vchodom: normála dverí určuje smer
  const OUT = 7, SW = 2.2, RW = 7;           // chodník k ulici, chodník pri ulici, šírka cesty
  const ext = { x0: W.x0 - 18, x1: W.x1 + 18, z0: W.z0 - 18, z1: W.z1 + 18 };
  if (dr.nz > 0) ext.z1 = W.z1 + OUT + SW + RW + 6; else if (dr.nz < 0) ext.z0 = W.z0 - OUT - SW - RW - 6;
  else if (dr.nx > 0) ext.x1 = W.x1 + OUT + SW + RW + 6; else ext.x0 = W.x0 - OUT - SW - RW - 6;
  site.ext = ext;
  // tráva
  const gt = MD.grassTexture().clone(); gt.needsUpdate = true;
  gt.repeat.set((ext.x1 - ext.x0) / 3, (ext.z1 - ext.z0) / 3);
  const grass = new THREE.Mesh(new THREE.PlaneGeometry(ext.x1 - ext.x0, ext.z1 - ext.z0), new THREE.MeshStandardMaterial({ map: gt, color: isDark() ? '#6c7a64' : '#ffffff', roughness: 1 }));
  grass.rotation.x = -Math.PI / 2;
  grass.position.set((ext.x0 + ext.x1) / 2, GROUND_Y - 0.01, (ext.z0 + ext.z1) / 2);
  grass.receiveShadow = true;
  sg.add(grass);
  const pm = new THREE.MeshStandardMaterial({ map: MD.pavingTexture(), color: isDark() ? '#8d8a85' : '#ffffff', roughness: 0.9 });
  const box = (x0, z0, x1, z1, mat, y = GROUND_Y - 0.02, h = 0.04, tex = true) => {
    const w = Math.abs(x1 - x0), d = Math.abs(z1 - z0);
    let m2 = mat;
    if (tex && mat.map) { const t = mat.map.clone(); t.needsUpdate = true; t.repeat.set(w / 1.2, d / 1.2); m2 = new THREE.MeshStandardMaterial({ map: t, color: mat.color, roughness: 0.9 }); }
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m2);
    m.position.set((Math.min(x0, x1) + Math.max(x0, x1)) / 2, y, (Math.min(z0, z1) + Math.max(z0, z1)) / 2);
    m.receiveShadow = true;
    sg.add(m);
    return m;
  };
  const pave = (x0, z0, x1, z1) => box(Math.min(x0, x1), Math.min(z0, z1), Math.max(x0, x1), Math.max(z0, z1), pm);
  const PW = 2.4;
  const p = { x: dr.x, z: dr.z };
  const e = { x: p.x + dr.nx * OUT, z: p.z + dr.nz * OUT };
  // chodník od vchodu k ulici + plocha pred vchodom
  pave(p.x - (dr.nx ? 0 : PW / 2), p.z - (dr.nz ? 0 : PW / 2), e.x + (dr.nx ? 0 : PW / 2), e.z + (dr.nz ? 0 : PW / 2));
  pave(p.x - 2.5, p.z - (dr.nz ? 0 : 2.5), p.x + 2.5, p.z + (dr.nz ? 2.5 * dr.nz : 2.5));
  // chodník pozdĺž ulice a cesta (asfalt) cez celý pozemok
  const asphalt = new THREE.MeshStandardMaterial({ color: isDark() ? '#2b2e33' : '#4b4f56', roughness: 0.95 });
  const lineM = new THREE.MeshStandardMaterial({ color: '#e5e7eb', roughness: 0.6 });
  const alongX = dr.nz !== 0, sgn = alongX ? Math.sign(dr.nz) : Math.sign(dr.nx);
  const c0 = alongX ? e.z : e.x;                    // začiatok chodníka pri ulici
  const sw0 = c0, sw1 = c0 + sgn * SW, r0 = sw1, r1 = sw1 + sgn * RW;
  const lo = alongX ? ext.x0 : ext.z0, hi = alongX ? ext.x1 : ext.z1;
  if (alongX) { pave(lo, sw0, hi, sw1); box(lo, Math.min(r0, r1), hi, Math.max(r0, r1), asphalt, GROUND_Y + 0.0, 0.04, false); }
  else { pave(sw0, lo, sw1, hi); box(Math.min(r0, r1), lo, Math.max(r0, r1), hi, asphalt, GROUND_Y + 0.0, 0.04, false); }
  // prerušovaná stredová čiara
  const mid = (r0 + r1) / 2;
  for (let t = lo + 1; t < hi - 3; t += 6) {
    if (alongX) box(t, mid - 0.07, t + 3, mid + 0.07, lineM, GROUND_Y + 0.025, 0.01, false);
    else box(mid - 0.07, t, mid + 0.07, t + 3, lineM, GROUND_Y + 0.025, 0.01, false);
  }
  // stromy pozdĺž ulice (medzi chodníkom a budovou, nie pred vchodom)
  const trunkM = new THREE.MeshStandardMaterial({ color: '#6b4a2b', roughness: 0.9 });
  const leafM = new THREE.MeshStandardMaterial({ color: isDark() ? '#3f6b3a' : '#5d9450', roughness: 0.9, flatShading: true });
  const pos = [];
  const doorT = alongX ? p.x : p.z, rowC = c0 - sgn * 2.2;
  for (let t = lo + 5; t < hi - 4; t += 8) if (Math.abs(t - doorT) > 4) pos.push(alongX ? [t, rowC] : [rowC, t]);
  // pár stromov za budovou
  const back = alongX ? (sgn > 0 ? W.z0 - 7 : W.z1 + 7) : (sgn > 0 ? W.x0 - 7 : W.x1 + 7);
  for (let t = (alongX ? W.x0 : W.z0) + 3; t < (alongX ? W.x1 : W.z1) - 2; t += 9) pos.push(alongX ? [t, back] : [back, t]);
  const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.12, 0.16, 2.4, 7), trunkM, pos.length);
  const crowns = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1.5, 1), leafM, pos.length);
  const o = new THREE.Object3D();
  pos.forEach(([x, z], k) => {
    o.position.set(x, GROUND_Y + 1.2, z); o.scale.set(1, 1, 1); o.updateMatrix(); trunks.setMatrixAt(k, o.matrix);
    o.position.set(x, GROUND_Y + 3.1, z); o.scale.set(1, 1.15, 1); o.updateMatrix(); crowns.setMatrixAt(k, o.matrix);
  });
  trunks.castShadow = crowns.castShadow = true;
  sg.add(trunks, crowns);
  // tabuľa s adresou pri chodníku
  const name = st.model.name || '';
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 160;
  const cx = cv.getContext('2d');
  cx.fillStyle = '#1e3a8a'; cx.fillRect(0, 0, 512, 160);
  cx.strokeStyle = '#fff'; cx.lineWidth = 6; cx.strokeRect(8, 8, 496, 144);
  cx.fillStyle = '#fff'; cx.textAlign = 'center';
  const parts = name.split(/\s+–\s+/);
  cx.font = 'bold 44px system-ui, sans-serif'; cx.fillText(parts[0] || name, 256, 66);
  cx.font = '34px system-ui, sans-serif'; cx.fillText(parts[1] || '', 256, 122);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const signG = new THREE.Group();
  const board = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.75, 0.06), [MD_plain('#1e3a8a'), MD_plain('#1e3a8a'), MD_plain('#1e3a8a'), MD_plain('#1e3a8a'), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 }), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 })]);
  board.position.y = 1.55; board.castShadow = true;
  const postM = MD_plain('#6b7280');
  [-1.05, 1.05].forEach(dx => { const pst = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.9, 8), postM); pst.position.set(dx, 0.95, 0); signG.add(pst); });
  signG.add(board);
  // vedľa chodníka k vchodu, čelom k ulici
  const side = 3.2;
  const sx = alongX ? p.x + side : c0 - sgn * 1.2, sz = alongX ? c0 - sgn * 1.2 : p.z + side;
  signG.position.set(sx, GROUND_Y, sz);
  signG.rotation.y = alongX ? (sgn > 0 ? 0 : Math.PI) : (sgn > 0 ? Math.PI / 2 : -Math.PI / 2);
  sg.add(signG);
}
function MD_plain(c) { return new THREE.MeshStandardMaterial({ color: c, roughness: 0.8 }); }

/** Jednoduchý obal budovy (fasáda s oknami, strecha) – pre budovu, v ktorej nie sme. */
function buildShell(m, floors, P, door = null) {
  const g = new THREE.Group();
  const S = m.settings;
  const roofM = new THREE.MeshStandardMaterial({ color: isDark() ? '#3d434e' : '#9aa1ab', roughness: 0.9 });
  floors.forEach((f, idx) => {
    const b = floorBounds(f);
    const w = b.x1 - b.x0, d = b.z1 - b.z0, h = S.ceilingH + S.slab;
    const side = n => { const t = MD.facadeTexture(isDark()).clone(); t.needsUpdate = true; t.repeat.set(Math.round(n / 3), 1); return new THREE.MeshStandardMaterial({ map: t, roughness: 0.85 }); };
    const mx = side(d), mz = side(w);
    const top = idx === floors.length - 1 ? roofM : mx;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), [mx, mx, top, roofM, mz, mz]);
    mesh.position.set(b.cx, f.elev - S.slab + h / 2, b.cz);
    mesh.castShadow = mesh.receiveShadow = true;
    g.add(mesh);
  });
  if (door && floors.length && floors[0].index === 0) {
    const dm = new THREE.Mesh(new THREE.BoxGeometry(door.nx ? 0.06 : 2.0, 2.2, door.nx ? 2.0 : 0.06), new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.3, metalness: 0.3 }));
    dm.position.set(door.x + door.nx * 0.02, 1.1, door.z + door.nz * 0.02);
    g.add(dm);
  }
  return g;
}

function mixColor(a, b, t) { return new THREE.Color(a).lerp(new THREE.Color(b), t).getStyle(); }

function buildFloor(f, P, S) {
  const g = new THREE.Group();
  g.position.y = f.elev;
  g.userData.floor = f;
  root.add(g);
  floorGroups[f.index] = g;
  const b = floorBounds(f);
  const Mt = MD.mats();
  const fl = st.model.floors;
  const flights = fl[f.index + 1] ? stairsOf(f) : [];                 // ramená z tohto podlažia hore
  const below = f.index > 0 ? stairsOf(fl[f.index - 1]) : [];        // ramená zdola → otvor v podlahe
  const holes = f.floorHoles || [];
  const ceilHoles = f.ceilHoles || [];

  // podlahová (stropná) doska s otvorom pre schodisko
  const slabM = new THREE.MeshStandardMaterial({ color: isDark() ? '#3d434e' : '#d4d8de', roughness: 0.9 });
  const sb = { x0: b.x0 - 0.25, x1: b.x1 + 0.25, z0: b.z0 - 0.25, z1: b.z1 + 0.25 };
  const slab = new THREE.Mesh(new THREE.ExtrudeGeometry(rectShape(sb, holes, -1), { depth: S.slab, bevelEnabled: false }), slabM);
  slab.rotation.x = -Math.PI / 2; slab.position.y = -S.slab;
  slab.receiveShadow = true; slab.castShadow = true;
  g.add(slab);
  walkSurf.floors.push({ elev: f.elev, b, holes });

  // chodba: vinyl po celom pôdoryse (miestnosti majú vlastnú podlahu navrchu)
  const ctex = MD.floorTexture('tiles', '').clone(); ctex.needsUpdate = true;
  ctex.repeat.set(1 / 0.5, 1 / 0.5);
  const corr = new THREE.Mesh(new THREE.ShapeGeometry(rectShape(b, holes, -1)), new THREE.MeshStandardMaterial({ map: ctex, color: isDark() ? '#7d8592' : '#d9dde3', roughness: 0.4 }));
  corr.rotation.x = -Math.PI / 2; corr.position.y = 0.001; corr.receiveShadow = true;
  g.add(corr);

  // podhľad + svietidlá po celom podlaží (viditeľné zdola, pri chodení), otvor nad schodiskom
  {
    const cg = new THREE.Group();
    const W = b.x1 - b.x0, D = b.z1 - b.z0;
    const ct = Mt.ceiling.map.clone(); ct.needsUpdate = true; ct.repeat.set(1 / 0.6, 1 / 0.6);
    const cm = new THREE.Mesh(new THREE.ShapeGeometry(rectShape(b, ceilHoles, 1)), new THREE.MeshStandardMaterial({ map: ct, roughness: 0.95, color: '#f7f7f5' }));
    cm.rotation.x = Math.PI / 2; cm.position.y = S.suspH;
    cg.add(cm);
    // lem otvoru v podhľade (do stropnej dosky)
    ceilHoles.forEach(h => {
      const lm = Mt.wall, t = 0.02, hh = S.ceilingH - S.suspH;
      [[h.x0, h.z0, h.x1 - h.x0, t], [h.x0, h.z1 - t, h.x1 - h.x0, t], [h.x0, h.z0, t, h.z1 - h.z0], [h.x1 - t, h.z0, t, h.z1 - h.z0]].forEach(([x, z, w, d]) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, hh, d), lm);
        m.position.set(x + w / 2, S.suspH + hh / 2, z + d / 2);
        cg.add(m);
      });
    });
    const nx = Math.max(1, Math.round(W / 2.4)), nz = Math.max(1, Math.round(D / 2.4));
    const lights = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.58, 0.58), Mt.lightPanel, nx * nz);
    const tmp = new THREE.Object3D();
    let k = 0;
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      const lx = b.x0 + (i + 0.5) * W / nx, lz = b.z0 + (j + 0.5) * D / nz;
      if (ceilHoles.some(h => lx > h.x0 - 0.35 && lx < h.x1 + 0.35 && lz > h.z0 - 0.35 && lz < h.z1 + 0.35)) continue;
      tmp.position.set(lx, S.suspH - 0.003, lz);
      tmp.rotation.set(Math.PI / 2, 0, 0); tmp.updateMatrix();
      lights.setMatrixAt(k++, tmp.matrix);
    }
    lights.count = k;
    cg.add(lights);
    // strecha nad najvyšším podlažím
    if (!fl[f.index + 1]) {
      const roof = new THREE.Mesh(new THREE.BoxGeometry(sb.x1 - sb.x0, S.slab, sb.z1 - sb.z0), slabM);
      roof.position.set(b.cx, S.ceilingH + S.slab / 2, b.cz);
      roof.castShadow = true;
      cg.add(roof);
    }
    g.add(cg);
    ceilings.push(cg);
  }

  // schodisko: rameno na ďalšie podlažie + zábradlie okolo otvoru zdola
  flights.forEach(sf => buildFlight(g, f, sf, fl[f.index + 1]));
  below.forEach(sf => buildHoleRail(g, f, sf, !flights.length));

  // Miestnosti – podlaha podľa typu + popis
  f.rooms.forEach(r => {
    const fk = MD.floorKind(r.name);
    const tint = mixColor(isDark() ? '#5b626e' : '#e4e7eb', r.color, isDark() ? 0.22 : 0.18);
    const tex = MD.floorTexture(fk.kind, fk.kind === 'carpet' ? tint : '').clone();
    tex.needsUpdate = true;
    tex.repeat.set(r.w / fk.size, r.d / fk.size);
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: fk.kind === 'tiles' ? 0.35 : fk.kind === 'raised' ? 0.5 : 0.95, color: fk.kind === 'carpet' ? '#ffffff' : (isDark() ? '#8a919c' : '#ffffff') });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(r.w, r.d), mat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(r.x + r.w / 2, 0.002, r.z + r.d / 2);
    m.receiveShadow = true;
    m.userData.room = { room: r, floor: f };
    g.add(m);
    pickables.push(m);
    const el = document.createElement('div');
    el.className = 'room-label';
    el.textContent = r.name;
    labelLayer.appendChild(el);
    roomLabels.push({ el, pos: new THREE.Vector3(r.x + r.w / 2, f.elev + 0.05, r.z + r.d / 2) });

  });

  // Steny s otvormi pre dvere
  buildWalls(g, f, P, S);

  // Zariadenia
  f.devices.forEach(d => buildDevice(g, f, d, P, S));
  buildRack(g, f, P);

  // Káblový rebríkový žľab po chodbe + závesy
  const xs = f.endpoints.map(e => e.x + e.w / 2).concat([f.rack.x + f.rack.w / 2]);
  if (xs.length) buildTray(g, Math.min(...xs) - 0.3, Math.max(...xs) + 0.3, f.trunkZ, S);

  // Káble
  st.model.cables.filter(c => c.floor === f).forEach(c => buildCable(g, c, P));

  // Predlžovačky
  st.model.powerStrips.filter(p => p.floor === f).forEach(p => {
    const t = p.table;
    const m = MD.powerStrip(p.size);
    const alongX = t.w >= t.d;
    m.position.set(p.x, 0, p.z);
    m.rotation.y = alongX ? 0 : Math.PI / 2;
    m.traverse(o => { o.userData.strip = p; });
    g.add(m);
    p.dev = p.dev || { id: 'strip-' + (t.id ?? (p.x + '_' + p.z)), name: `Predlžovačka ${p.size}×`, kind: 'STRIP' };
    registerRot(m, f, p.dev);
  });
}

/** Rameno schodiska z podlažia f na ďalšie (zábradlie tam, kde na podlaží nie je stena). */
const GUARD_V = 0.065;   // zábradlie okolo otvoru: 6,5 cm od hrany ramena (stojí na doske)
function buildFlight(g, f, sf, up) {
  const loc = sd => sf.flip ? 1 - sd : sd;
  const sides = sf.openOn(f.rooms).map(loc);
  const joinSides = up ? sf.openOn(up.rooms).map(loc) : [];
  const m = MD.openStairs(sf.L, sf.W, sf.H, sf.n, sides, { joinSides, joinV: GUARD_V });
  m.position.set(sf.px, 0, sf.pz);
  m.rotation.y = sf.rotY;
  m.traverse(o => { if (o.isMesh) o.userData.device = { device: sf.d, floor: f }; });
  g.add(m);
  walkSurf.ramps.push({ sf, elev: f.elev });
}

/** Zábradlie okolo otvoru v podlahe (nad ramenom z nižšieho podlažia) – na stranách bez steny. */
function buildHoleRail(g, f, sf, closeEnd) {
  const grp = new THREE.Group();
  grp.position.set(sf.px, 0, sf.pz);
  grp.rotation.y = sf.rotY;
  const len = sf.L - sf.Uh;
  const opts = { height: 1.0, rods: 4, postStep: 1.1 };
  const open = sf.openOn(f.rooms);
  open.forEach(sd => {
    const ls = sf.flip ? 1 - sd : sd;
    const r = MD.railRun(len, 0, opts);
    r.position.set(sf.Uh, 0, ls ? sf.W + GUARD_V : -GUARD_V);
    grp.add(r);
    const rr = frameRect(sf, sf.Uh, sf.L, sd ? sf.W + GUARD_V - 0.02 : -GUARD_V - 0.02, sd ? sf.W + GUARD_V + 0.02 : -GUARD_V + 0.02);
    wallBoxes.push({ f, ...rr, y0: f.elev, y1: f.elev + 1.05 });
  });
  if (closeEnd) {
    // na najvyššom podlaží (ďalšie rameno už nie je) uzavrieť aj začiatok otvoru
    const a = open.includes(0) ? -GUARD_V : -0.02, b = open.includes(1) ? sf.W + GUARD_V : sf.W + 0.02;
    const r = MD.railRun(b - a, 0, opts);
    r.rotation.y = -Math.PI / 2;
    // v lokálnom systéme skupiny ide zábradlie pozdĺž +Z od a po b (pri otočenej skupine sa strany prehodia)
    r.position.set(sf.Uh - 0.025, 0, sf.flip ? sf.W - b : a);
    grp.add(r);
    const rr = frameRect(sf, sf.Uh - 0.05, sf.Uh, a, b);
    wallBoxes.push({ f, ...rr, y0: f.elev, y1: f.elev + 1.05 });
  }
  grp.traverse(o => { if (o.isMesh) { o.castShadow = true; } });
  g.add(grp);
}

function buildTray(g, x0, x1, z, S) {
  const Mt = MD.mats();
  const L = x1 - x0, W = 0.3, y = S.trayH - 0.04;
  [-1, 1].forEach(side => {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(L, 0.06, 0.012), Mt.tray);
    rail.position.set(x0 + L / 2, y + 0.03, z + side * W / 2);
    rail.castShadow = true;
    g.add(rail);
  });
  const n = Math.floor(L / 0.3);
  const rungs = new THREE.InstancedMesh(new THREE.BoxGeometry(0.025, 0.01, W), Mt.tray, n);
  const tmp = new THREE.Object3D();
  for (let i = 0; i < n; i++) { tmp.position.set(x0 + 0.15 + i * 0.3, y + 0.005, z); tmp.updateMatrix(); rungs.setMatrixAt(i, tmp.matrix); }
  g.add(rungs);
  const hn = Math.floor(L / 1.5) + 1;
  const rods = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.005, 0.005, S.ceilingH - y, 6), Mt.rod, hn * 2);
  const bars = new THREE.InstancedMesh(new THREE.BoxGeometry(0.04, 0.02, W + 0.08), Mt.rod, hn);
  for (let i = 0; i < hn; i++) {
    const x = x0 + Math.min(L - 0.05, 0.05 + i * 1.5);
    [-1, 1].forEach((side, k) => { tmp.position.set(x, y + (S.ceilingH - y) / 2, z + side * (W / 2 + 0.03)); tmp.updateMatrix(); rods.setMatrixAt(i * 2 + k, tmp.matrix); });
    tmp.position.set(x, y - 0.012, z); tmp.updateMatrix(); bars.setMatrixAt(i, tmp.matrix);
  }
  g.add(rods, bars);
}

function updateCeilings() {
  const on = st.view === 'walk' && !st.xray;
  ceilings.forEach(c => { c.visible = on; });
}

const DOOR_BROWN = '#8b5a2b', DOOR_FRAME = '#5c3a1e';
function doorSpan(d, axis) {
  // normálna veľkosť: jednokrídlové 90 cm, dvojkrídlové aspoň 160 cm (stred podľa 2D)
  const dbl = d.kind === 'DOOR2';
  const len2d = axis === 'x' ? d.w : d.d;
  const len = dbl ? Math.max(1.6, len2d) : 0.9;
  const mid = axis === 'x' ? d.x + d.w / 2 : d.z + d.d / 2;
  return [mid - len / 2, mid + len / 2, dbl, d];
}

function buildWalls(g, f, P, S) {
  const doors = f.devices.filter(d => d.kind === 'DOOR' || d.kind === 'DOOR2' || d.kind === 'EXIT');   // núdzový východ = dvere v obvodovej stene
  const T = 0.1, H = S.ceilingH, DH = 2.1;
  const Mt = MD.mats();
  const wallMats = [Mt.wall, Mt.wall, Mt.wallCap, Mt.wall, Mt.wall, Mt.wall];
  const ghostMat = new THREE.MeshStandardMaterial({ color: '#ef4444', transparent: true, opacity: 0.18, depthWrite: false });
  const add = (x, z, w, d, y0, y1, piece, ghost = false) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, y1 - y0, d), ghost ? ghostMat : wallMats);
    mesh.position.set(x + w / 2, y0 + (y1 - y0) / 2, z + d / 2);
    mesh.castShadow = !ghost; mesh.receiveShadow = !ghost;
    mesh.userData.wall = !ghost;
    mesh.userData.wallPiece = { piece, floor: f };
    g.add(mesh);
    if (st.editWalls) pickables.push(mesh);
    if (!ghost && y0 === 0) {
      wallBoxes.push({ f, x0: x, x1: x + w, z0: z, z1: z + d, y0: f.elev, y1: f.elev + H });
      // sokel na oboch stranách
      const horiz = w > d;
      [-1, 1].forEach(sd => {
        const bb = new THREE.Mesh(new THREE.BoxGeometry(horiz ? w : 0.012, 0.08, horiz ? 0.012 : d), Mt.baseboard);
        bb.position.set(x + w / 2 + (horiz ? 0 : sd * (w / 2 + 0.006)), 0.04, z + d / 2 + (horiz ? sd * (d / 2 + 0.006) : 0));
        bb.userData.wall = true;
        g.add(bb);
      });
    }
  };
  const box2 = (axis, c, a, b, y0, y1, piece, ghost) => axis === 'x' ? add(a, c - T / 2, b - a, T, y0, y1, piece, ghost) : add(c - T / 2, a, T, b - a, y0, y1, piece, ghost);

  f.walls.forEach(p => {
    if (!p.keep) {
      if (st.editWalls) box2(p.axis, p.c, p.a, p.b, 0, H, p, true);
      return;
    }
    const gaps = [];
    doors.forEach(d => {
      const horiz = d.w >= d.d;
      if (p.axis === 'x' && horiz && Math.abs((d.z + d.d / 2) - p.c) < 0.25) gaps.push(doorSpan(d, 'x'));
      if (p.axis === 'z' && !horiz && Math.abs((d.x + d.w / 2) - p.c) < 0.25) gaps.push(doorSpan(d, 'z'));
    });
    gaps.sort((u, v) => u[0] - v[0]);
    let cur = p.a;
    gaps.forEach(([ga, gb, dbl, dd]) => {
      if (gb <= p.a || ga >= p.b) return;
      ga = Math.max(ga, p.a); gb = Math.min(gb, p.b);
      if (ga > cur) box2(p.axis, p.c, cur, ga, 0, H, p);
      box2(p.axis, p.c, ga, gb, DH, H, p);                 // nadpražie
      buildDoor(g, p.axis, p.c, ga, gb, dbl, DH, f, dd);
      cur = Math.max(cur, gb);
    });
    if (cur < p.b) box2(p.axis, p.c, cur, p.b, 0, H, p);
  });
}

function buildDoor(g, axis, c, a, b, dbl, DH, f, dd) {
  const frameM = MD.mats().doorFrame, leafM = MD.mats().woodDark, handleM = MD.mats().metal;
  const F = 0.05, T = 0.12;
  const at = (u, y, w, h, dep, m) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(axis === 'x' ? w : dep, h, axis === 'x' ? dep : w), m);
    if (axis === 'x') mesh.position.set(u, y, c); else mesh.position.set(c, y, u);
    mesh.castShadow = true;
    g.add(mesh);
  };
  // zárubňa
  at(a + F / 2, DH / 2, F, DH, T, frameM);
  at(b - F / 2, DH / 2, F, DH, T, frameM);
  at((a + b) / 2, DH - F / 2, b - a, F, T, frameM);
  // krídla pootvorené o 70° – v skupine, aby sa dal zmeniť smer otvárania
  const lg = new THREE.Group();
  const mid = (a + b) / 2;
  if (axis === 'x') lg.position.set(mid, 0, c); else lg.position.set(c, 0, mid);
  const leaves = dbl ? [[a + F, (b - a) / 2 - F, 1], [b - F, (b - a) / 2 - F, -1]] : [[a + F, b - a - 2 * F, 1]];
  leaves.forEach(([hinge, w, dir]) => {
    const pivot = new THREE.Group();
    if (axis === 'x') pivot.position.set(hinge - mid, 0, 0); else pivot.position.set(0, 0, hinge - mid);
    const leaf = new THREE.Mesh(new RoundedBoxGeometry(w, DH - F - 0.01, 0.04, 2, 0.008), leafM);
    leaf.castShadow = true;
    leaf.position.set(dir * w / 2, (DH - F) / 2, 0);
    const handle = new THREE.Mesh(new RoundedBoxGeometry(0.13, 0.02, 0.08, 2, 0.008), handleM);
    handle.position.set(dir * (w - 0.1), 1.05, 0);
    pivot.add(leaf, handle);
    // otočenie: pre os x je krídlo pozdĺž X, pre os z ho najprv otočíme do Z
    const base = axis === 'x' ? 0 : -Math.PI / 2;
    pivot.rotation.y = base + dir * (-70 * Math.PI / 180);
    lg.add(pivot);
  });
  g.add(lg);
  if (f && dd) {
    lg.userData.door = axis;
    registerRot(lg, f, dd);
  }
}

function roomAt(f, x, z) {
  return f.rooms.find(r => x >= r.x - 0.01 && x <= r.x + r.w + 0.01 && z >= r.z - 0.01 && z <= r.z + r.d + 0.01) || null;
}
/** Najbližšia (existujúca) stena: bod na jej povrchu a normála do miestnosti. */
function wallMount(f, x, z) {
  const r = roomAt(f, x, z) || f.rooms.slice().sort((p, q) => Math.hypot(p.x + p.w / 2 - x, p.z + p.d / 2 - z) - Math.hypot(q.x + q.w / 2 - x, q.z + q.d / 2 - z))[0];
  if (!r) return { x, z, nx: 0, nz: 1, dist: 9 };
  const c = [
    { dist: z - r.z, x, z: r.z + 0.05, nx: 0, nz: 1 },
    { dist: r.z + r.d - z, x, z: r.z + r.d - 0.05, nx: 0, nz: -1 },
    { dist: x - r.x, x: r.x + 0.05, z, nx: 1, nz: 0 },
    { dist: r.x + r.w - x, x: r.x + r.w - 0.05, z, nx: -1, nz: 0 }
  ].sort((p, q) => p.dist - q.dist);
  return c[0];
}
/**
 * Na ktorej strane stola sedí človek (smer od stola k stoličke) pre zariadenie v bode (px, pz).
 * 1. ak je za jednou hranou stena alebo iný stôl bližšie ako 55 cm (napr. dva stoly
 *    chrbtom k sebe), sedí sa na druhej strane,
 * 2. hlboký stôl so zariadeniami na oboch polovicach → každý sedí pri bližšej hrane,
 * 3. inak smerom do stredu miestnosti.
 */
function deskFacing(f, t, px = null, pz = null) {
  const alongX = t.w >= t.d;
  const tcx = t.x + t.w / 2, tcz = t.z + t.d / 2;
  const dirs = alongX ? [{ x: 0, z: -1 }, { x: 0, z: 1 }] : [{ x: -1, z: 0 }, { x: 1, z: 0 }];
  const edge = dir => alongX ? (dir.z < 0 ? t.z : t.z + t.d) : (dir.x < 0 ? t.x : t.x + t.w);
  const lo = alongX ? t.x : t.z, hi = alongX ? t.x + t.w : t.z + t.d;
  const tables = f.devices.filter(x => x.kind === 'TABLE' && x !== t);
  const r = roomAt(f, tcx, tcz);
  // voľné miesto za hranou stola (k stene alebo k susednému stolu)
  const clearance = dir => {
    const e = edge(dir);
    let c = !r ? 9 : alongX ? (dir.z < 0 ? e - r.z : r.z + r.d - e) : (dir.x < 0 ? e - r.x : r.x + r.w - e);
    tables.forEach(o => {
      const olo = alongX ? o.x : o.z, ohi = alongX ? o.x + o.w : o.z + o.d;
      if (Math.min(hi, ohi) - Math.max(lo, olo) < 0.2) return;
      const gap = alongX ? (dir.z < 0 ? e - (o.z + o.d) : o.z - e) : (dir.x < 0 ? e - (o.x + o.w) : o.x - e);
      if (gap > -0.05) c = Math.min(c, Math.max(0, gap));
    });
    return c;
  };
  const blocked = dirs.map(dd => clearance(dd) < 0.55);
  // 1. jedna strana je pri stene / pri inom stole → sedí sa na druhej
  if (blocked[0] !== blocked[1]) return blocked[0] ? dirs[1] : dirs[0];
  // 2. hlboký stôl obsadený z oboch strán → každý sedí pri bližšej hrane
  const depth = alongX ? t.d : t.w;
  if (px != null && depth >= 0.7) {
    const users = f.endpoints.filter(e => (e.kind === 'PC' || e.kind === 'NB') && overlap2(e, t));
    const offs = users.map(e => alongX ? e.z + e.d / 2 - tcz : e.x + e.w / 2 - tcx);
    if (offs.some(o => o < -0.05) && offs.some(o => o > 0.05)) {
      const off = alongX ? pz - tcz : px - tcx;
      if (Math.abs(off) > 0.02) return off < 0 ? dirs[0] : dirs[1];
    }
  }
  // 3. smerom do stredu miestnosti
  const rc = r ? (alongX ? r.z + r.d / 2 - tcz : r.x + r.w / 2 - tcx) : 1;
  return rc >= 0 ? dirs[1] : dirs[0];
}
const overlap2 = (a, b) => {
  const cx = a.x + a.w / 2, cz = a.z + a.d / 2;
  return cx >= b.x && cx <= b.x + b.w && cz >= b.z && cz <= b.z + b.d;
};
const yaw = (fx, fz) => Math.atan2(fx, fz);

function buildDevice(g, f, d, P, S) {
  const t = NET_TYPES[d.kind];
  const cx = d.x + d.w / 2, cz = d.z + d.d / 2;
  const deskY = 0.74;
  const tables = f.devices.filter(x => x.kind === 'TABLE');
  const table = tables.find(tb => cx >= tb.x && cx <= tb.x + tb.w && cz >= tb.z && cz <= tb.z + tb.d);
  const face = table ? deskFacing(f, table, cx, cz) : (() => { const wm = wallMount(f, cx, cz); return { x: wm.nx, z: wm.nz }; })();
  let obj = null;
  // všetky časti zariadenia idú do jednej skupiny, aby sa dala otáčať (ručné otočenie z JSON)
  const dg = new THREE.Group();
  const place = (m, x, y, z, ry = 0) => { m.position.set(x, y, z); m.rotation.y = ry; dg.add(m); return m; };
  switch (d.kind) {
    case 'TABLE': {
      const alongX = d.w >= d.d;
      obj = place(MD.desk(alongX ? d.w : d.d, alongX ? d.d : d.w), cx, 0, cz, alongX ? 0 : Math.PI / 2);
      break;
    }
    case 'PC': {
      const y = d.onDesk ? deskY : 0;
      obj = place(MD.monitor(), cx - face.x * 0.12, y, cz - face.z * 0.12, yaw(face.x, face.z));
      place(MD.keyboard(), cx + face.x * 0.15, y, cz + face.z * 0.15, yaw(face.x, face.z));
      if (table) {
        const sideX = face.z ? 0.35 : 0, sideZ = face.x ? 0.35 : 0;
        place(MD.pcTower(), cx + sideX - face.x * 0.1, 0, cz + sideZ - face.z * 0.1, yaw(face.x, face.z));
      }
      break;
    }
    case 'NB': obj = place(MD.laptop(), cx, d.onDesk ? deskY : 0, cz, yaw(face.x, face.z)); break;
    case 'VOIP': obj = place(MD.phone(), cx, d.onDesk ? deskY : 0, cz, yaw(face.x, face.z) + 0.3); break;
    case 'PRN': {
      const wm = wallMount(f, cx, cz);
      obj = place(MD.printer(), cx, d.onDesk ? deskY : 0, cz, yaw(wm.nx, wm.nz));
      break;
    }
    case 'TV': {
      const wm = wallMount(f, cx, cz);
      const L = Math.min(Math.max(d.w, d.d), 1.8);
      obj = place(MD.tv(L), wm.x + wm.nx * 0.06, 1.1, wm.z + wm.nz * 0.06, yaw(wm.nx, wm.nz));
      break;
    }
    case 'AP': obj = place(MD.apDisk(t.color), cx, S.suspH, cz); break;
    case 'CAM': {
      const wm = wallMount(f, cx, cz);
      if (wm.dist < 0.7) {
        // bullet kamera na stene, natočená do miestnosti
        const r = roomAt(f, cx, cz);
        const tx = r ? r.x + r.w / 2 - wm.x : wm.nx, tz = r ? r.z + r.d / 2 - wm.z : wm.nz;
        obj = place(MD.bulletCamera(t.color), wm.x, 2.45, wm.z, yaw(wm.nx, wm.nz));
        obj.rotation.y = yaw(wm.nx * 2 + Math.sign(tx) * (wm.nx ? 0 : 1), wm.nz * 2 + Math.sign(tz) * (wm.nz ? 0 : 1));
      } else obj = place(MD.domeCamera(t.color), cx, S.suspH, cz);
      break;
    }
    case 'ACS': {
      if (/turniket/i.test(d.name)) obj = place(MD.turnstile(Math.max(d.w, d.d)), cx, 0, cz, d.w >= d.d ? Math.PI / 2 : 0);
      else if (d.readerFor) obj = place(MD.cardReader(t.color), cx, 1.1, cz, yaw(d.nx, d.nz));   // pri dverách, vonkajšia strana
      else { const wm = wallMount(f, cx, cz); obj = place(MD.cardReader(t.color), wm.x, 1.1, wm.z, yaw(wm.nx, wm.nz)); }
      break;
    }
    case 'STAIRS': break;   // kreslí sa samostatne (buildFlight)
    case 'WC': { const wm = wallMount(f, cx, cz); obj = place(MD.toilet(), wm.x + wm.nx * 0.3, 0, wm.z + wm.nz * 0.3, yaw(wm.nx, wm.nz)); break; }
    case 'EXIT': { const wm = wallMount(f, cx, cz); obj = place(MD.exitSign(), wm.x, 2.25, wm.z, yaw(wm.nx, wm.nz)); break; }
    case 'AC': { const wm = wallMount(f, cx, cz); obj = place(MD.acUnit(Math.min(Math.max(d.w, d.d), 1.0)), wm.x, 2.45, wm.z, yaw(wm.nx, wm.nz)); break; }
    case 'CABINET': { const wm = wallMount(f, cx, cz); const alongX = d.w >= d.d; obj = place(MD.cabinet(alongX ? d.w : d.d, alongX ? d.d : d.w, 2.0), cx, 0, cz, yaw(wm.nx, wm.nz) + (alongX === !!wm.nx ? Math.PI / 2 : 0)); break; }
    case 'RECEPTION': { const alongX = d.w >= d.d; obj = place(MD.reception(alongX ? d.w : d.d, alongX ? d.d : d.w), cx, 0, cz, alongX ? 0 : Math.PI / 2); break; }
    case 'DOOR': case 'DOOR2': case 'RACK': case 'ROUTER': case 'SWITCH': break;
    default: obj = place(new THREE.Mesh(new RoundedBoxGeometry(d.w, 0.5, d.d, 2, 0.02), MD.mats().offWhite), cx, 0.25, cz);
  }
  if (!dg.children.length) return;
  // otočné miesto: stred zariadenia; ak je to jeden model (napr. TV na stene), tak jeho vlastná poloha
  const pv = dg.children.length === 1 ? dg.children[0].position.clone() : new THREE.Vector3(cx, 0, cz);
  pv.y = 0;
  dg.children.forEach(m => m.position.sub(pv));
  dg.position.copy(pv);
  g.add(dg);
  registerRot(dg, f, d);
}

/** Zaregistruje skupinu na ručné otáčanie a spraví ju klikateľnou. */
function registerRot(grp, f, d, sel = { device: { device: d, floor: f } }) {
  grp.userData.devKey = f.id + ':' + d.id;
  if (grp.userData.baseRot === undefined) grp.userData.baseRot = grp.rotation.y;
  devGroups.set(grp.userData.devKey, grp);
  applyRot(grp, devRot(f, d));
  grp.traverse(o => { if (o.isMesh) { Object.assign(o.userData, sel); o.castShadow = true; o.receiveShadow = true; pickables.push(o); } });
}
function applyRot(grp, v) {
  if (grp.userData.door) {
    // dvere: 4 stavy – smer otvárania (dnu/von) × strana pántov
    const k = Math.round(v / 90) % 4;
    grp.rotation.y = k >= 2 ? Math.PI : 0;
    grp.scale.set(1, 1, 1);
    if (k % 2) { if (grp.userData.door === 'x') grp.scale.x = -1; else grp.scale.z = -1; }
    return;
  }
  grp.rotation.y = grp.userData.baseRot + v * Math.PI / 180;
}

// ---------- Ručné otáčanie zariadení (uložené v cabling.rotations, v stupňoch) ----------
const devGroups = new Map();
function devRot(f, d) {
  const R = st.data && st.data.cabling && st.data.cabling.rotations;
  return (R && R[f.id + ':' + d.id]) || 0;
}
function rotateDevice(f, d, delta) {
  const R = st.data.cabling.rotations || (st.data.cabling.rotations = {});
  const k = f.id + ':' + d.id;
  let v = delta === null ? 0 : (((R[k] || 0) + delta) % 360 + 360) % 360;
  if (v) R[k] = v; else delete R[k];
  const dg = devGroups.get(k);
  if (dg) applyRot(dg, v);
  renderer.shadowMap.needsUpdate = true;
  const o = $('rotVal');
  if (o) o.textContent = v + '°';
}
function selDevice() {
  const s = st.sel;
  if (!s) return null;
  if (s.type === 'device') return { d: s.ref.device, f: s.ref.floor };
  if (s.type === 'rack' && s.ref.floor.rack) return { d: s.ref.floor.rack, f: s.ref.floor };
  if (s.type === 'cable' && s.ref.device) return { d: s.ref.device, f: s.ref.floor };
  return null;
}
function rotCard(f, d) {
  if (!devGroups.has(f.id + ':' + d.id)) return '';
  if (devGroups.get(f.id + ':' + d.id).userData.door) {
    const k = Math.round(devRot(f, d) / 90) % 4;
    return `<div class="card"><h3>🚪 Dvere</h3>
      <div class="rot-tools"><button class="secondary" data-rot="180" title="otvárať dnu / von">⇅ Smer otvárania</button>
      <button class="secondary" data-rot="${k % 2 ? -90 : 90}" title="pánty vľavo / vpravo">⇆ Strana pántov</button>
      <button class="secondary" data-rot="reset" title="pôvodné">↺</button></div>
      <p class="muted" style="margin-top:6px">Klávesy <b>Q</b> / <b>E</b> prepínajú polohy dverí. Uloží sa pri Exporte.</p></div>`;
  }
  return `<div class="card"><h3>↻ Otočenie v 3D</h3>
    <div class="rot-tools">
      <button class="secondary" data-rot="-90" title="o 90° doľava (Q)">⟲ 90°</button>
      <button class="secondary" data-rot="-15" title="o 15° doľava (Shift+Q)">⟲ 15°</button>
      <b id="rotVal">${devRot(f, d)}°</b>
      <button class="secondary" data-rot="15" title="o 15° doprava (Shift+E)">15° ⟳</button>
      <button class="secondary" data-rot="90" title="o 90° doprava (E)">90° ⟳</button>
      <button class="secondary" data-rot="reset" title="pôvodné natočenie">↺</button>
    </div>
    <p class="muted" style="margin-top:6px">Klávesy <b>Q</b> / <b>E</b> otočia vybrané zariadenie o 90°, so Shiftom o 15°. Uloží sa pri Exporte.</p></div>`;
}

function buildRack(g, f, P) {
  const r = f.rack;
  const H = 2.05;
  const proposed = !!r.proposed;
  const Mt = MD.mats();
  // predná strana racku = užšia strana, otočená do miestnosti
  const rc = { x: r.x + r.w / 2, z: r.z + r.d / 2 };
  const room = r.room;
  const toRoom = room ? { x: room.x + room.w / 2 - rc.x, z: room.z + room.d / 2 - rc.z } : { x: 0, z: 1 };
  let normal;
  if (r.w <= r.d) normal = { x: 0, z: toRoom.z >= 0 ? 1 : -1 };
  else normal = { x: toRoom.x >= 0 ? 1 : -1, z: 0 };
  r.front = normal;
  const W = Math.min(r.w, r.d), D = Math.max(r.w, r.d);
  const grp = new THREE.Group();
  const sideM = proposed ? new THREE.MeshStandardMaterial({ color: '#1f242b', roughness: 0.5, metalness: 0.3, transparent: true, opacity: 0.55 }) : Mt.rackSide;
  const body = new THREE.Mesh(new RoundedBoxGeometry(W, H, D, 2, 0.012), sideM);
  body.position.y = H / 2 + 0.05;
  grp.add(body);
  // vybavenie (textúra) hneď za dvierkami
  const eq = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.06, H - 0.1), new THREE.MeshStandardMaterial({ map: rackTexture(r), emissive: '#ffffff', emissiveMap: rackTexture(r), emissiveIntensity: 0.35, roughness: 0.6 }));
  eq.position.set(0, H / 2 + 0.05, D / 2 + 0.002);
  grp.add(eq);
  // perforované dvierka (pootvorené)
  const doorPivot = new THREE.Group();
  doorPivot.position.set(-W / 2 + 0.01, 0, D / 2 + 0.012);
  const door = new THREE.Mesh(new THREE.BoxGeometry(W - 0.02, H - 0.04, 0.008), Mt.rackDoor);
  door.position.set((W - 0.02) / 2, H / 2 + 0.05, 0);
  doorPivot.add(door);
  const handle = new THREE.Mesh(new RoundedBoxGeometry(0.02, 0.18, 0.025, 2, 0.008), Mt.metal);
  handle.position.set(W - 0.06, H / 2 + 0.1, 0.015);
  doorPivot.add(handle);
  doorPivot.rotation.y = -0.55;
  grp.add(doorPivot);
  // nožičky a priechodka na kabeláž hore
  [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sz]) => {
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.025, 0.05, 12), Mt.metalDark);
    foot.position.set(sx * (W / 2 - 0.05), 0.025, sz * (D / 2 - 0.05));
    grp.add(foot);
  });
  const brush = new THREE.Mesh(new THREE.BoxGeometry(W * 0.5, 0.01, 0.12), Mt.black);
  brush.position.set(0, H + 0.055, -D / 4);
  grp.add(brush);
  grp.position.set(rc.x, 0, rc.z);
  grp.rotation.y = Math.atan2(normal.x, normal.z);
  g.add(grp);
  registerRot(grp, f, r, { rack: { floor: f } });
  if (proposed) {
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(W + 0.02, H + 0.02, D + 0.02)), new THREE.LineBasicMaterial({ color: '#f97316' }));
    edges.position.set(0, H / 2 + 0.05, 0);
    grp.add(edges);
  }
  // ďalšie racky (napr. laboratórne) – len zobraziť
  f.otherRacks.forEach(o => {
    const m = new THREE.Mesh(new RoundedBoxGeometry(o.w, H, o.d, 2, 0.012), Mt.rackSide);
    m.position.set(o.x + o.w / 2, H / 2 + 0.05, o.z + o.d / 2);
    g.add(m);
    registerRot(m, f, o);
  });
}

function rackTexture(r) {
  if (r._tex) return r._tex;
  const U = 14, W = 256, pad = 10;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = 42 * U + pad * 2;
  const x = cv.getContext('2d');
  x.fillStyle = '#111827'; x.fillRect(0, 0, cv.width, cv.height);
  x.fillStyle = '#374151'; x.fillRect(4, 0, 8, cv.height); x.fillRect(W - 12, 0, 8, cv.height);
  const colors = Object.fromEntries(Object.entries(RACK_COLORS).map(([k, v]) => [k, v[0]]));
  r.units.forEach(it => {
    if (it.kind === 'free') return;
    const y = pad + (42 - (it.u + it.size - 1)) * U;
    const h = it.size * U - 2;
    x.fillStyle = colors[it.kind]; x.fillRect(16, y, W - 32, h);
    if (it.kind === 'pp' || it.kind === 'sw') {
      for (let p = 0; p < 24; p++) { x.fillStyle = it.kind === 'sw' ? '#22c55e' : '#4b5563'; x.fillRect(96 + p * 5.9, y + 3, 4, h - 6); }
    }
    x.fillStyle = (RACK_COLORS[it.kind] || RACK_COLORS.server)[1];
    x.font = 'bold 10px monospace';
    if (it.kind !== 'mgr') x.fillText(it.label, 20, y + h / 2 + 4);
  });
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  r._tex = t;
  return t;
}

/** Hladká trasa: rovné úseky so zaoblenými rohmi. */
function smoothPath(pts, radius = 0.08) {
  const V = p => new THREE.Vector3(p.x, p.y, p.z);
  const path = new THREE.CurvePath();
  let prev = V(pts[0]);
  for (let i = 1; i < pts.length - 1; i++) {
    const p = V(pts[i]), a = V(pts[i - 1]), n = V(pts[i + 1]);
    const r = Math.min(radius, p.distanceTo(a) / 2, p.distanceTo(n) / 2);
    const p0 = p.clone().add(a.clone().sub(p).normalize().multiplyScalar(r));
    const p1 = p.clone().add(n.clone().sub(p).normalize().multiplyScalar(r));
    if (prev.distanceTo(p0) > 1e-4) path.add(new THREE.LineCurve3(prev, p0));
    path.add(new THREE.QuadraticBezierCurve3(p0, p, p1));
    prev = p1;
  }
  path.add(new THREE.LineCurve3(prev, V(pts[pts.length - 1])));
  return path;
}
function tubeAlong(pts, radius, mat, radiusCorner = 0.08) {
  const path = smoothPath(pts, radiusCorner);
  const len = path.getLength();
  const step = quality === 'high' ? 0.06 : 0.2;
  const segs = Math.min(1500, Math.max(8, Math.ceil(len / step) + path.curves.length * 6));
  return new THREE.Mesh(new THREE.TubeGeometry(path, segs, radius, quality === 'high' ? 8 : 5, false), mat);
}

function buildCable(g, c, P) {
  const grp = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: c.color, roughness: 0.45, transparent: true, opacity: 1, emissive: c.color, emissiveIntensity: 0.12 });
  const tube = tubeAlong(c.route, 0.0075, mat);
  tube.castShadow = quality === 'high';
  tube.userData.cable = c;
  grp.add(tube);
  pickables.push(tube);
  // zásuvka / stropný bod
  const o = c.outlet;
  let ob;
  if (o.kind === 'stena') {
    ob = MD.wallOutlet(c.color);
    ob.position.set(o.x + o.n.x * 0.05, o.h, o.z + o.n.z * 0.05);
    ob.rotation.y = Math.atan2(o.n.x, o.n.z);
  } else {
    ob = new THREE.Mesh(new RoundedBoxGeometry(0.08, 0.02, 0.08, 2, 0.006), MD.mats().white);
    ob.position.set(o.x + 0.12, o.h - 0.01, o.z);
  }
  ob.traverse(m => { if (m.isMesh) { m.userData.cable = c; pickables.push(m); } });
  grp.add(ob);
  // patch kábel zásuvka -> zariadenie (mäkká krivka)
  const d = c.device;
  const dc = { x: d.x + d.w / 2, z: d.z + d.d / 2 };
  const ceilingMount = NET_TYPES[d.kind].mount === 'ceiling';
  let pl = null;
  if (!ceilingMount) {
    const devY = d.onDesk ? 0.76 : (d.kind === 'TV' ? 1.25 : d.kind === 'ACS' ? 1.1 : 0.1);
    const wx = o.x + o.n.x * 0.07, wz = o.z + o.n.z * 0.07;
    const pts = [
      new THREE.Vector3(wx, o.h, wz),
      new THREE.Vector3(wx + o.n.x * 0.06, Math.max(0.02, o.h - 0.2), wz + o.n.z * 0.06),
      new THREE.Vector3((wx + dc.x) / 2, 0.015, (wz + dc.z) / 2),
      new THREE.Vector3(dc.x, 0.03, dc.z),
      new THREE.Vector3(dc.x, devY, dc.z)
    ];
    if (d.kind === 'TV' || d.kind === 'ACS') pts.splice(1, 3);
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    pl = new THREE.Mesh(new THREE.TubeGeometry(curve, 40, 0.004, 5, false), mat);
    grp.add(pl);
  }
  grp.visible = !st.hidden.has(c.group);
  g.add(grp);
  cableObjs.set(c.key, { group: grp, mat, cable: c, patch: null });
}

function buildBackbone(P) {
  if (st.hidden.has('bb')) return;
  st.model.backbone.forEach(b => {
    const showFrom = st.view === 'walk' || st.floor === 'all' || st.floor === b.from.index;
    const showTo = st.view === 'walk' || st.floor === 'all' || st.floor === b.to.index;
    if (!showFrom && !showTo) return;
    const mat = new THREE.MeshStandardMaterial({ color: b.color, emissive: b.color, emissiveIntensity: 0.3, transparent: true, opacity: 1 });
    const grp = new THREE.Group();
    const tube = tubeAlong(b.route, 0.018, mat, 0.25);
    tube.userData.bb = b;
    grp.add(tube);
    pickables.push(tube);
    root.add(grp);
    cableObjs.set(b.key, { group: grp, mat, cable: b });
  });
}

function applyXray() {
  const on = st.xray || st.view === 'rack';
  const Mt = MD.mats();
  if (Mt) [Mt.wall, Mt.wallCap, Mt.baseboard].forEach(m => { m.transparent = on; m.opacity = on ? 0.12 : 1; m.depthWrite = !on; m.needsUpdate = true; });
  updateCeilings();
}

function applySelectionLook() {
  const selKey = st.sel && (st.sel.type === 'cable' || st.sel.type === 'bb') ? st.sel.ref.key : null;
  const selDev = st.sel && st.sel.type === 'device' ? st.sel.ref.device : null;
  const selRoom = st.sel && st.sel.type === 'room' ? st.sel.ref.room : null;
  const selSw = st.sel && st.sel.type === 'switch' ? st.sel.ref : null;
  cableObjs.forEach((o, key) => {
    let on = true;
    if (selKey) on = key === selKey;
    else if (selDev) on = o.cable.device === selDev;
    else if (selRoom) on = o.cable.device && o.cable.device.room === selRoom;
    else if (selSw) on = o.cable.floor === selSw.floor && o.cable.swId === selSw.id;
    o.mat.opacity = on ? 1 : 0.1;
    o.mat.emissiveIntensity = (selKey && on) ? 0.9 : 0.12;
    o.mat.depthWrite = on;
  });
}

// ---------- Kamera ----------
let fly = null;
function flyTo(pos, target, ms = 650) {
  if (ms === 0) { camera.position.copy(pos); orbit.target.copy(target); orbit.update(); return; }
  fly = { p0: camera.position.clone(), t0: orbit.target.clone(), p1: pos, t1: target, start: performance.now(), ms };
}

function frameView(view, animate = true) {
  camera.fov = view === 'rack' ? 68 : 50;
  camera.updateProjectionMatrix();
  labelLayer.style.display = view === 'rack' ? 'none' : '';
  const fs = visibleFloors();
  const f = fs[0];
  const b = floorBounds(f);
  const topY = fs[fs.length - 1].elev;
  const midY = st.floor === 'all' ? (f.elev + topY) / 2 : f.elev;
  const ms = animate ? 650 : 0;
  orbit.enableRotate = view !== 'top';
  if (view === 'top') {
    flyTo(new THREE.Vector3(b.cx, topY + b.size * 1.05, b.cz + 0.01), new THREE.Vector3(b.cx, topY, b.cz), ms);
  } else if (view === 'rack') {
    const fl = st.floor === 'all' ? st.model.floors[0] : f;
    const r = fl.rack;
    const rc = new THREE.Vector3(r.x + r.w / 2, fl.elev + 1.0, r.z + r.d / 2);
    const n = r.front || { x: 0, z: 1 };
    const pos = new THREE.Vector3(rc.x + n.x * (r.w <= r.d ? r.d : r.w) / 2 + n.x * 2.2, fl.elev + 1.35, rc.z + n.z * (r.w <= r.d ? r.d : r.w) / 2 + n.z * 2.2);
    const rm = r.room;
    if (rm) {
      // bočný posun k stredu miestnosti a kamera vždy vnútri miestnosti
      const cx = rm.x + rm.w / 2, cz = rm.z + rm.d / 2;
      if (n.z !== 0) pos.x += Math.sign(cx - rc.x || 1) * 0.8; else pos.z += Math.sign(cz - rc.z || 1) * 0.8;
      pos.x = Math.min(Math.max(pos.x, rm.x + 0.35), rm.x + rm.w - 0.35);
      pos.z = Math.min(Math.max(pos.z, rm.z + 0.35), rm.z + rm.d - 0.35);
    }
    flyTo(pos, rc, ms);
    st.sel = { type: 'rack', ref: { floor: fl } };
    applySelectionLook(); renderDetail();
  } else {
    flyTo(new THREE.Vector3(b.cx - b.size * 0.08, midY + b.size * 0.78 + (topY - f.elev) * 0.6, b.cz + b.size * 0.62), new THREE.Vector3(b.cx, midY, b.cz + 0.6), ms);
  }
}

function flyToBox(x, z, w, d, elev, y = 0.5) {
  const s = Math.max(w, d, 2.5);
  flyTo(new THREE.Vector3(x + w / 2 - s * 0.25, elev + s * 0.9 + 1.5, z + d / 2 + s * 1.0), new THREE.Vector3(x + w / 2, elev + y, z + d / 2));
}

// ---------- Chodenie ----------
const keys = {};
let prevView = 'orbit';
function setView(v, spawn = null) {
  if (v === 'walk') {
    if (st.floor === 'all') st.floor = 0;
    prevView = st.view === 'walk' ? prevView : st.view;
    st.view = 'walk';
    orbit.enabled = false;
    renderFloorTabs();
    rebuildAll();
    placeWalker(spawn || { floor: st.floor });
    $('walkHint').hidden = false;
    $('crosshair').hidden = false;
    labelLayer.style.display = 'none';
    fly = null;
    updateCeilings();
  } else {
    if (walk.isLocked) walk.unlock();
    const wasWalk = st.view === 'walk';
    st.view = v;
    orbit.enabled = true;
    if (wasWalk) rebuildAll();
    applyXray();
    $('walkHint').hidden = true;
    $('crosshair').hidden = true;
    frameView(v);
  }
  document.querySelectorAll('#viewTabs .tab-btn').forEach(bt => bt.classList.toggle('active', bt.dataset.view === st.view));
  updateHud();
}

window.addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
  keys[e.code] = true;
  if ((e.code === 'KeyQ' || e.code === 'KeyE') && selDevice()) {
    const x = selDevice();
    rotateDevice(x.f, x.d, (e.code === 'KeyQ' ? -1 : 1) * (e.shiftKey ? 15 : 90));
  }
  if (e.code === 'KeyR' && st.view === 'walk') { st.xray = !st.xray; $('xrayToggle').checked = st.xray; applyXray(); }
  if (e.code === 'Escape' && st.view !== 'walk') {
    st.sel = null; applySelectionLook(); renderDetail(); renderBottom();
    frameView(st.view === 'rack' ? 'orbit' : st.view);
  }
});
window.addEventListener('keyup', e => { keys[e.code] = false; });
walk.addEventListener('unlock', () => { if (st.view === 'walk') $('walkHint').hidden = false; });
walk.addEventListener('lock', () => { $('walkHint').hidden = true; });

const clock = new THREE.Clock();
const vel = new THREE.Vector2();   // plynulý pohyb (x = dopredu, y = do strany)
let bobT = 0;
const EYE = 1.68, STEP = 0.45, BODY = 0.18;
let feet = 0, feetSmooth = 0;      // výška chodidiel (lokálne v budove)

/** Výšky plôch pod bodom: terén, podlahy (okrem otvorov), stupne schodiska. */
function surfacesAt(x, z) {
  const hs = [GROUND_Y];
  walkSurf.floors.forEach(F => { if (inRect(F.b, x, z) && !F.holes.some(h => inRect(h, x, z))) hs.push(F.elev); });
  walkSurf.ramps.forEach(R => {
    const sf = R.sf, { u, v } = toUV(sf, x, z);
    // výška stupňa pod chodidlom (kamera stúpa plynulo – vyhladzuje sa v updateWalk)
    if (u >= 0 && u <= sf.L && v >= 0.02 && v <= sf.W - 0.02) hs.push(R.elev + Math.min(sf.H, (Math.floor(u / (sf.L / (sf.n - 1))) + 1) * sf.rise));
  });
  return hs;
}
function wallHit(x, z, y) {
  return wallBoxes.some(w => x > w.x0 - BODY && x < w.x1 + BODY && z > w.z0 - BODY && z < w.z1 + BODY && w.y1 > y + 0.12 && w.y0 < y + 1.8);
}
/** Kam sa dá stúpiť: vráti novú výšku chodidiel alebo null (stena, zábradlie, priveľký schod, hlava). */
function standAt(x, z, from, ignoreWalls = false) {
  const hs = surfacesAt(x, z);
  let best = -Infinity;
  hs.forEach(h => { if (h <= from + STEP && h > best) best = h; });
  if (best === -Infinity || best < from - STEP) return null;
  if (hs.some(h => h > best + STEP && h < best + 1.9)) return null;
  if (!ignoreWalls && wallHit(x, z, best)) return null;
  return best;
}
function floorIndexAt(y) {
  let k = 0;
  st.model.floors.forEach((f, i) => { if (f.elev <= y + 0.6) k = i; });
  return k;
}
function updateWalk(dt) {
  if (!walk.isLocked) vel.set(0, 0);
  else {
    const max = keys.ShiftLeft || keys.ShiftRight ? 4.0 : 1.9;
    const want = new THREE.Vector2(
      ((keys.KeyW || keys.ArrowUp) ? 1 : 0) - ((keys.KeyS || keys.ArrowDown) ? 1 : 0),
      ((keys.KeyD || keys.ArrowRight) ? 1 : 0) - ((keys.KeyA || keys.ArrowLeft) ? 1 : 0));
    if (want.lengthSq() > 0) want.normalize().multiplyScalar(max);
    vel.lerp(want, 1 - Math.exp(-dt * 9));
  }
  const prev = camera.position.clone();
  walk.moveForward(vel.x * dt);
  walk.moveRight(vel.y * dt);
  const nx = camera.position.x, nz = camera.position.z;
  if (nx !== prev.x || nz !== prev.z) {
    // kĺzanie po stene: celý krok, inak len v jednej osi
    let y = standAt(nx, nz, feet), px = nx, pz = nz;
    if (y === null) { y = standAt(nx, prev.z, feet); px = nx; pz = prev.z; }
    if (y === null) { y = standAt(prev.x, nz, feet); px = prev.x; pz = nz; }
    // ak človek už stojí v stene (napr. po teleporte), nech sa z nej vie vymaniť
    if (y === null && wallHit(prev.x, prev.z, feet)) { y = standAt(nx, nz, feet, true); px = nx; pz = nz; }
    if (y === null) { px = prev.x; pz = prev.z; y = feet; }
    camera.position.x = px; camera.position.z = pz;
    feet = y;
  }
  const e = site.ext, o = site.off[st.bi];
  if (e) {
    camera.position.x = Math.min(Math.max(camera.position.x, e.x0 + 2 - o.x), e.x1 - 2 - o.x);
    camera.position.z = Math.min(Math.max(camera.position.z, e.z0 + 2 - o.z), e.z1 - 2 - o.z);
  }
  feetSmooth += (feet - feetSmooth) * (1 - Math.exp(-dt * 12));
  const sp = vel.length();
  bobT += dt * sp * 4.2;
  camera.position.y = feetSmooth + EYE + Math.sin(bobT) * 0.018 * Math.min(1, sp / 1.9);
  // podlažie sa prepne samo
  const k = floorIndexAt(feet);
  if (k !== st.floor) {
    st.floor = k;
    st.sel = null;
    renderFloorTabs(); updateHud(); renderRoomList(); renderBottom(); renderDetail();
  }
  updateFloorVis();
  // prechod do inej budovy (podľa toho, ktorej je človek bližšie)
  checkBuildingSwitch();
}

function boxDist(b, x, z) {
  const dx = Math.max(b.x0 - x, 0, x - b.x1), dz = Math.max(b.z0 - z, 0, z - b.z1);
  return Math.hypot(dx, dz);
}
function checkBuildingSwitch() {
  return; // pobočky sú na rôznych adresách – chôdzou sa do druhej budovy nedá prejsť
  if (st.models.length < 2) return;
  const w = toWorld(st.bi, camera.position.x, camera.position.z);
  const dCur = boxDist(site.boxes[st.bi], camera.position.x, camera.position.z);
  let best = st.bi, bestD = dCur;
  st.models.forEach((m, i) => {
    if (i === st.bi) return;
    const d = boxDist(site.boxes[i], w.x - site.off[i].x, w.z - site.off[i].z);
    if (d + 3 < bestD) { best = i; bestD = d; }
  });
  if (best !== st.bi) switchBuilding(best, true);
}
/** Zmena detailne kreslenej budovy; pri chodení sa kamera posunie tak, aby zostala na tom istom mieste. */
function switchBuilding(i, keepWalker = false) {
  const o0 = site.off[st.bi], o1 = site.off[i];
  st.bi = i;
  st.model = st.models[i];
  st.sel = null;
  if (keepWalker) {
    camera.position.x += o0.x - o1.x; camera.position.z += o0.z - o1.z;
    st.floor = 0;
  } else if (st.floor !== 'all') st.floor = Math.min(st.floor, st.model.floors.length - 1);
  renderBuildingTabs(); renderFloorTabs();
  rebuildAll(!keepWalker);
}

/** Postaví chodca: na podlaží (pri schodisku), v hale pri vchode, alebo pred budovou. */
function placeWalker({ floor = 0, out = false } = {}) {
  const m = st.model, f = m.floors[floor];
  const dr = site.doors[st.bi];
  let x, z, lx, lz, y = f.elev;
  if (out) {
    x = dr.x + dr.nx * 9; z = dr.z + dr.nz * 9; lx = dr.x; lz = dr.z; y = GROUND_Y;
  } else if (floor === 0 || !stairsOf(m.floors[floor - 1]).length) {
    x = dr.x - dr.nx * 1.4; z = dr.z - dr.nz * 1.4; lx = x - dr.nx; lz = z - dr.nz;
  } else {
    // vedľa výstupu zo schodiska, pohľad späť na schody
    const sf = stairsOf(m.floors[floor - 1])[0];
    const r = frameRect(sf, sf.L + 0.9, sf.L + 0.9, sf.W / 2, sf.W / 2);
    const back = frameRect(sf, sf.L - 3, sf.L - 3, sf.W / 2, sf.W / 2);
    x = r.x0; z = r.z0; lx = back.x0; lz = back.z0;
    if (standAt(x, z, y) === null) { const r2 = frameRect(sf, sf.L + 0.5, sf.L + 0.5, sf.W + 0.4, sf.W + 0.4); x = r2.x0; z = r2.z0; }
  }
  feet = feetSmooth = y;
  st.floor = floor;
  camera.position.set(x, y + EYE, z);
  camera.lookAt(lx, y + EYE - (out ? 0 : 0.15), lz);
  updateFloorVis(true);
  renderFloorTabs(); updateHud();
}

// ---------- Výber myšou ----------
const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();
let downAt = null;
function pick(ev) {
  const r = renderer.domElement.getBoundingClientRect();
  ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const hits = ray.intersectObjects(pickables.filter(o => o.visible && o.parent && o.parent.visible), false);
  // káble a zariadenia majú prednosť pred podlahou miestnosti
  const pri = h => st.editWalls && h.object.userData.wallPiece ? -1 : h.object.userData.cable || h.object.userData.bb ? 0 : h.object.userData.device || h.object.userData.rack ? 1 : 2;
  hits.sort((a, b) => pri(a) - pri(b) || a.distance - b.distance);
  return hits[0] ? hits[0].object.userData : null;
}
renderer.domElement.addEventListener('pointerdown', e => { downAt = [e.clientX, e.clientY]; });
renderer.domElement.addEventListener('click', e => {
  if (st.view === 'walk') {
    if (!walk.isLocked) { walk.lock(); return; }
    // v režime chodenia vyberáme to, na čo mieri stred obrazovky
    const u = pick({ clientX: renderer.domElement.getBoundingClientRect().left + renderer.domElement.clientWidth / 2, clientY: renderer.domElement.getBoundingClientRect().top + renderer.domElement.clientHeight / 2 });
    if (u) select(u, false);
    return;
  }
  if (downAt && Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 5) return;
  const u = pick(e);
  if (u) select(u, false); else { st.sel = null; applySelectionLook(); renderDetail(); renderBottom(); }
});
renderer.domElement.addEventListener('dblclick', e => {
  if (st.view === 'walk') return;
  const u = pick(e);
  if (!u) return;
  select(u, true);
});

function select(u, focus) {
  if (st.editWalls && u.wallPiece) { toggleWall(u.wallPiece); return; }
  if (u.cable) st.sel = { type: 'cable', ref: u.cable };
  else if (u.bb) st.sel = { type: 'bb', ref: u.bb };
  else if (u.rack) st.sel = { type: 'rack', ref: u.rack };
  else if (u.device) st.sel = { type: 'device', ref: u.device };
  else if (u.room) st.sel = { type: 'room', ref: u.room };
  else return;
  applySelectionLook();
  renderDetail();
  renderBottom(true);
  if (focus) focusSel();
}

function focusSel() {
  const s = st.sel;
  if (!s) return;
  if (s.type === 'room') flyToBox(s.ref.room.x, s.ref.room.z, s.ref.room.w, s.ref.room.d, s.ref.floor.elev);
  else if (s.type === 'device') { const d = s.ref.device; flyToBox(d.x - 1, d.z - 1, d.w + 2, d.d + 2, s.ref.floor.elev, 0.8); }
  else if (s.type === 'rack') { const r = s.ref.floor.rack; flyToBox(r.x - 1.2, r.z - 1.2, r.w + 2.4, r.d + 2.4, s.ref.floor.elev, 1.0); }
  else if (s.type === 'cable') {
    const c = s.ref, xs = c.route.map(p => p.x), zs = c.route.map(p => p.z);
    const x0 = Math.min(...xs), z0 = Math.min(...zs);
    flyToBox(x0, z0, Math.max(...xs) - x0, Math.max(...zs) - z0, c.floor.elev, 1.4);
  }
}

// ---------- UI: podlažia ----------
function renderBuildingTabs() {
  const box = $('buildingTabs');
  if (!box) return;
  box.innerHTML = '';
  st.models.forEach((m, i) => {
    const b = document.createElement('button');
    b.className = 'tab-btn' + (st.bi === i ? ' active' : '');
    b.textContent = m.name;
    b.onclick = () => {
      if (i === st.bi) return;
      if (st.view === 'walk') { teleport(i, 0); return; }
      switchBuilding(i);
    };
    box.appendChild(b);
  });
}

function renderFloorTabs() {
  renderBuildingTabs();
  const box = $('floorTabs');
  box.innerHTML = '';
  st.model.floors.forEach((f, i) => {
    const b = document.createElement('button');
    b.className = 'tab-btn' + (st.floor === i ? ' active' : '');
    b.textContent = f.name;
    b.onclick = () => { st.floor = i; st.sel = null; if (st.view === 'walk') { setView('walk', { floor: i }); return; } renderFloorTabs(); rebuildAll(true); };
    box.appendChild(b);
  });
  const all = document.createElement('button');
  all.className = 'tab-btn' + (st.floor === 'all' ? ' active' : '');
  all.textContent = '🏢 Celá budova';
  all.onclick = () => { if (st.view === 'walk') setView('orbit'); st.floor = 'all'; st.sel = null; renderFloorTabs(); rebuildAll(true); };
  box.appendChild(all);
}

document.querySelectorAll('#viewTabs .tab-btn').forEach(b => b.onclick = () => setView(b.dataset.view));

// ---------- UI: zoznam miestností ----------
function renderRoomList() {
  const el = $('roomList');
  el.innerHTML = '';
  visibleFloors().forEach(f => {
    const t = document.createElement('div');
    t.className = 'side-title';
    t.textContent = `${f.name} – miestnosti`;
    el.appendChild(t);
    const rackRow = document.createElement('div');
    rackRow.className = 'room-row';
    rackRow.innerHTML = `<span class="room-swatch" style="background:#1f2937"></span><b>🗄️ Rack ${f.rack.code} (${f.rack.role})</b>`;
    rackRow.onclick = () => { st.sel = { type: 'rack', ref: { floor: f } }; applySelectionLook(); renderDetail(); focusSel(); };
    el.appendChild(rackRow);
    f.rooms.forEach(r => {
      const eps = f.endpoints.filter(e => e.room === r);
      const item = document.createElement('div');
      item.className = 'room-item';
      const row = document.createElement('div');
      row.className = 'room-row';
      row.innerHTML = `<span class="room-swatch" style="background:${r.color}"></span><span>${esc(r.name)}</span><span class="room-count">${eps.length || ''}</span>`;
      row.onclick = () => {
        item.classList.toggle('open');
        st.sel = { type: 'room', ref: { room: r, floor: f } };
        applySelectionLook(); renderDetail(); renderBottom(true); focusSel();
      };
      item.appendChild(row);
      const list = document.createElement('div');
      list.className = 'dev-list';
      eps.forEach(d => {
        const dr = document.createElement('div');
        dr.className = 'dev-row';
        dr.innerHTML = `<span class="dot" style="background:${NET_TYPES[d.kind].color}"></span><span class="lbl">${d.label}</span><span>${esc(d.name)}</span>`;
        dr.onclick = ev => { ev.stopPropagation(); st.sel = { type: 'device', ref: { device: d, floor: f } }; applySelectionLook(); renderDetail(); renderBottom(true); focusSel(); };
        list.appendChild(dr);
      });
      item.appendChild(list);
      el.appendChild(item);
    });
  });
}

// ---------- UI: detail vpravo ----------
function cableFor(dev) { return st.model.cables.find(c => c.device === dev); }

function renderDetail() {
  const el = $('detail');
  const s = st.sel;
  let html = '';
  if (s && (s.type === 'cable' || (s.type === 'device' && cableFor(s.ref.device)))) {
    const c = s.type === 'cable' ? s.ref : cableFor(s.ref.device);
    const d = c.device;
    html += `<div class="card"><h3><span class="dot" style="background:${c.color}"></span>${d.label} · ${esc(d.name)}</h3>
      <div class="kv">
        <span>Typ</span><span>${NET_TYPES[d.kind].label}${c.poe ? ' (PoE)' : ''}</span>
        <span>Miestnosť</span><span>${d.room ? esc(d.room.name) : '—'}</span>
        <span>Zásuvka</span><span>${c.outlet.id} (${c.outlet.kind === 'strop' ? 'strop' : 'stena, ' + Math.round(c.outlet.h * 100) + ' cm'})</span>
        <span>Patch panel</span><span>${c.pp}:${c.ppPort}</span>
        <span>Switch</span><span>${c.sw} ${c.swPort}</span>
        <span>VLAN</span><span>${c.vlan}</span>
        <span>Dĺžka</span><span class="${c.ok ? 'ok' : 'warn'}">${c.length.toFixed(1)} m ${c.ok ? '✓' : '⚠ nad 90 m'}</span>
        <span>Patch kábel</span><span>${c.patchLen} m</span>
      </div>
      <div class="chain">${d.label} ⇄ ${c.outlet.id} ⇄ ${c.pp}:${c.ppPort} ⇄ ${c.sw} ${c.swPort}</div>
      <label class="muted" style="display:block;margin-top:9px">Vedenie kábla
        <select id="routeSel">${Object.entries(ROUTE_MODES).map(([k, v]) => `<option value="${k}" ${c.mode === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
      </label>
      <label class="muted" style="display:block;margin-top:6px">Kategória
        <select id="catSel">${['Cat6', 'Cat6A', 'Cat5e'].map(k => `<option ${c.cat === k ? 'selected' : ''}>${k}</option>`).join('')}</select>
      </label>
      ${portSelects(c)}
    </div>`;
  } else if (s && s.type === 'bb') {
    const b = s.ref;
    html += `<div class="card"><h3><span class="dot" style="background:${b.color}"></span>Páteř ${b.from.rack.code} → ${b.to.rack.code}</h3>
      <div class="kv"><span>Kábel</span><span>${b.cat}</span><span>Z</span><span>ODF${b.from.code} (${b.from.name})</span><span>Do</span><span>ODF${b.to.code} → CORE</span><span>Dĺžka</span><span>${b.length} m</span></div>
      <p class="muted" style="margin-top:8px">Optika ide stúpačkou medzi podlažiami. Pri optike neplatí limit 90 m (OM3 zvládne 300 m pri 10 Gb/s).</p></div>`;
  } else if (s && s.type === 'device') {
    const d = s.ref.device;
    html += `<div class="card"><h3>${esc(d.name)}</h3><p class="muted">Toto nie je sieťové zariadenie, nekábluje sa.${d.kind === 'TABLE' ? ' Pri stole je predlžovačka, ak sú na ňom zariadenia.' : ''}</p></div>`;
  } else if (s && s.type === 'room') {
    const r = s.ref.room, f = s.ref.floor;
    const eps = f.endpoints.filter(e => e.room === r);
    const cs = st.model.cables.filter(c => c.device.room === r);
    html += `<div class="card"><h3><span class="room-swatch" style="background:${r.color}"></span>${esc(r.name)}</h3>
      <div class="kv"><span>Rozmer</span><span>${r.w.toFixed(1)} × ${r.d.toFixed(1)} m</span><span>Zariadenia</span><span>${eps.length}</span><span>Kábel spolu</span><span>${cs.reduce((a, c) => a + c.length, 0).toFixed(1)} m</span></div>
      <p class="muted" style="margin-top:8px">Dvojklik na miestnosť v 3D = priblíženie. Esc = späť.</p></div>`;
  }
  const sd = selDevice();
  if (sd) html += rotCard(sd.f, sd.d);
  // rack – vždy dole v paneli pre aktuálne podlažie, alebo vybraný
  const rf = s && (s.type === 'rack' || s.type === 'switch') ? s.ref.floor : s && s.type === 'cable' ? s.ref.floor : s && s.type === 'device' ? s.ref.floor : (st.floor === 'all' ? st.model.mdf?.floor : st.model.floors[st.floor]);
  if (rf) html += rackCard(rf);
  if (!s) html = summaryCard() + html;
  el.innerHTML = html;
  const rs = $('routeSel');
  if (rs) rs.onchange = () => setOverride(currentCable(), { mode: rs.value });
  const cs = $('catSel');
  if (cs) cs.onchange = () => setOverride(currentCable(), { cat: cs.value });
  const swS = $('swSel'), poS = $('portSel');
  if (swS) swS.onchange = () => setOverride(currentCable(), { sw: swS.value, port: null });
  if (poS) poS.onchange = () => setOverride(currentCable(), { sw: currentCable().swId, port: +poS.value });
  el.querySelectorAll('[data-rot]').forEach(b => b.onclick = () => {
    const x = selDevice();
    if (x) rotateDevice(x.f, x.d, b.dataset.rot === 'reset' ? null : +b.dataset.rot);
  });
  bindRackEditor();
}

function portSelects(c) {
  const f = c.floor;
  const sws = f.rack.items.filter(it => it.kind === 'sw');
  const sw = sws.find(x => x.id === c.swId);
  const usedBy = new Map(st.model.cables.filter(x => x.floor === f && x.swId === c.swId).map(x => [x.portNo, x.device.label]));
  const n = sw ? modelInfo(sw).ports : 0;
  let ports = '';
  for (let p = 1; p <= n; p++) ports += `<option value="${p}" ${p === c.portNo ? 'selected' : ''}>Fa0/${p}${usedBy.has(p) && p !== c.portNo ? ' – ' + usedBy.get(p) : ''}</option>`;
  return `<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:6px">
    <label class="muted">Switch<select id="swSel">${sws.map(x => `<option value="${x.id}" ${x.id === c.swId ? 'selected' : ''}>${esc(x.label)}</option>`).join('')}</select></label>
    <label class="muted">Port<select id="portSel">${ports}</select></label></div>
    <p class="muted" style="margin-top:4px">Priradenie: ${c.how}. Obsadený port sa nedá vybrať dvakrát, zariadenie z neho sa presunie na voľný.</p>`;
}

function currentCable() { const s = st.sel; return s.type === 'cable' ? s.ref : cableFor(s.ref.device); }

function toggleWall({ piece, floor }) {
  const W = st.data.cabling.walls || (st.data.cabling.walls = {});
  const ov = W[floor.id] || (W[floor.id] = {});
  const next = !piece.keep;
  if (next === piece.auto) delete ov[piece.key]; else ov[piece.key] = next;
  recompute();
  rebuildAll();
}

function setOverride(c, patch) {
  const ov = st.data.cabling.overrides;
  ov[c.key] = { ...(ov[c.key] || {}), ...patch };
  const devId = c.device.id, floorId = c.floor.id;
  recompute();
  const nc = st.model.cables.find(x => x.device.id === devId && x.floor.id === floorId);
  st.sel = { type: 'cable', ref: nc };
  rebuildAll();
}

function summaryCard() {
  const fs = visibleFloors();
  const cs = st.model.cables.filter(c => fs.includes(c.floor));
  const warn = cs.filter(c => !c.ok).length;
  const longest = cs.reduce((m, c) => Math.max(m, c.length), 0);
  const proposed = fs.filter(f => f.rack.proposed);
  return `<div class="card"><h3>${esc(st.model.name || '')} · ${st.floor === 'all' ? 'Celá budova' : esc(fs[0].name)}</h3>
    <div class="kv">
      <span>Káble</span><span>${cs.length} ks</span>
      <span>Spolu</span><span>${cs.reduce((a, c) => a + c.length, 0).toFixed(0)} m Cat6</span>
      <span>Najdlhší</span><span class="${longest > 90 ? 'warn' : 'ok'}">${longest.toFixed(1)} m</span>
      <span>Nad 90 m</span><span class="${warn ? 'warn' : 'ok'}">${warn}</span>
      <span>Switche</span><span>${fs.reduce((a, f) => a + f.switchCount, 0)}</span>
    </div>
    ${proposed.length ? `<p class="muted" style="margin-top:8px">🟠 Na podlaží ${proposed.map(f => esc(f.name)).join(', ')} nebol rack, navrhol som ho priamo nad hlavným rackom${proposed[0].rack.roomName ? ' (miestnosť ' + esc(proposed[0].rack.roomName) + ')' : ''}, aby páteř išla rovno stúpačkou.</p>` : ''}
    <p class="muted" style="margin-top:8px">Klik = detail · dvojklik = priblížiť · ľavé tlačidlo otáča, pravé posúva, koliesko zoom · Esc späť.</p></div>`;
}

const RACK_COLORS = { pp: ['#e5e7eb', '#111827'], mgr: ['#374151', '#9ca3af'], sw: ['#1e3a8a', '#fff'], odf: ['#ca8a04', '#111827'], core: ['#0f766e', '#fff'], router: ['#1d4ed8', '#fff'], fw: ['#b91c1c', '#fff'], server: ['#475569', '#fff'], nvr: ['#7c3aed', '#fff'], shelf: ['#9ca3af', '#111827'], pdu: ['#92400e', '#fff'], ups: ['#0b0f17', '#e5e7eb'], free: ['transparent', '#6b7280'] };

function rackCard(f) {
  const r = f.rack;
  const U = 11, W = 250, top = 8, left = 26, linkW = 44;
  const selId = st.sel && st.sel.type === 'switch' ? st.sel.ref.id : null;
  let svg = `<svg class="rack-svg" viewBox="0 0 ${W + left + linkW} ${42 * U + top * 2}" xmlns="http://www.w3.org/2000/svg" font-family="ui-monospace,Consolas,monospace">`;
  svg += `<rect x="${left - 4}" y="${top - 4}" width="${W + 8}" height="${42 * U + 8}" rx="3" fill="#1f2937"/>`;
  for (let u = 1; u <= 42; u++) {
    const y = top + (42 - u) * U;
    svg += `<text x="${left - 8}" y="${y + U - 2}" font-size="7" text-anchor="end" fill="${isDark() ? '#94a3b8' : '#64748b'}">${u}</text>`;
  }
  const yMid = un => top + (42 - (un.u + un.size - 1)) * U + (un.size * U - 1) / 2;
  r.units.forEach(it => {
    const y = top + (42 - (it.u + it.size - 1)) * U, h = it.size * U - 1;
    const [bg, fg] = RACK_COLORS[it.kind] || RACK_COLORS.server;
    svg += `<rect x="${left}" y="${y}" width="${W}" height="${h}" rx="1.5" fill="${bg}" ${it.id === selId ? 'stroke="#facc15" stroke-width="2"' : ''}/>`;
    if (it.kind === 'pp' || it.kind === 'sw') {
      const n = Math.min(48, it.model.includes('48') ? 48 : 24), pw = 150 / n;
      for (let p = 0; p < n; p++) svg += `<rect x="${left + 92 + p * pw}" y="${y + 2}" width="${pw * 0.72}" height="${h - 4}" fill="${it.kind === 'sw' ? '#22c55e' : '#6b7280'}" opacity=".85"/>`;
    }
    if (it.kind !== 'mgr') svg += `<text x="${left + 5}" y="${y + h / 2 + 3}" font-size="8.5" fill="${fg}" font-weight="700">${esc(it.label)}</text>`;
  });
  // uplinky v racku
  r.links.forEach((l, i) => {
    const a = r.units.find(un => un.id === l.from.id), b = r.units.find(un => un.id === l.to.id);
    if (!a || !b) return;
    const x0 = left + W + 4, xr = x0 + 8 + (i % 5) * 7;
    svg += `<path d="M${x0} ${yMid(a)} H${xr} V${yMid(b)} H${x0}" fill="none" stroke="#eab308" stroke-width="1.6"/>`;
    svg += `<circle cx="${x0}" cy="${yMid(a)}" r="1.8" fill="#eab308"/><circle cx="${x0}" cy="${yMid(b)}" r="1.8" fill="#eab308"/>`;
  });
  svg += '</svg>';

  const items = f.rack.items.slice().sort((p, q) => q.u - p.u);
  const others = f.rack.items;
  const portUse = id => st.model.cables.filter(c => c.floor === f && c.swId === id).length;
  const rows = items.map(it => {
    const cat = CATALOG[it.kind];
    const mi = modelInfo(it);
    const [bg] = RACK_COLORS[it.kind] || RACK_COLORS.server;
    let extra = '';
    if (it.kind === 'sw') {
      const gs = f.groups.filter(g => f.endpoints.some(e => e.room && e.room.group === g));
      const noRoom = f.endpoints.some(e => !e.room);
      const opts = gs.map(g => ({ key: g.key, name: g.name, n: f.endpoints.filter(e => e.room && e.room.group === g).length }));
      if (noRoom) opts.push({ key: 'g:none', name: 'Mimo miestností (chodba)', n: f.endpoints.filter(e => !e.room).length });
      const chosen = (it.rooms || []);
      extra += `<details class="ri-rooms"><summary>Miestnosti: ${chosen.length ? esc(opts.filter(o => chosen.includes(o.key)).map(o => o.name).join(', ')) : '<i>žiadne</i>'} · porty ${portUse(it.id)}/${mi.ports}</summary>
        ${opts.map(o => `<label><input type="checkbox" data-act="room" data-id="${it.id}" data-key="${o.key}" ${chosen.includes(o.key) ? 'checked' : ''}/> ${esc(o.name)} <span class="muted">(${o.n})</span></label>`).join('')}
      </details>`;
    }
    if (it.kind === 'pp') {
      extra += `<div class="ri-line">pre switch <select data-act="pair" data-id="${it.id}"><option value="">—</option>${others.filter(o => o.kind === 'sw').map(o => `<option value="${o.id}" ${it.pairSw === o.id ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select></div>`;
    }
    if (UPLINK_KINDS.includes(it.kind)) {
      const ul = it.uplink || {};
      extra += `<div class="ri-line">uplink <input data-act="ulport" data-id="${it.id}" value="${esc(ul.port || '')}" placeholder="port" size="6"/> →
        <select data-act="ulto" data-id="${it.id}"><option value="">—</option>${others.filter(o => o !== it && ['sw', 'core', 'router', 'fw', 'odf', 'server', 'nvr'].includes(o.kind)).map(o => `<option value="${o.id}" ${ul.to === o.id ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select>
        <input data-act="ultoport" data-id="${it.id}" value="${esc(ul.toPort || '')}" placeholder="port" size="6"/></div>`;
    }
    return `<div class="ri" data-id="${it.id}">
      <div class="ri-head"><span class="room-swatch" style="background:${bg === 'transparent' ? '#6b7280' : bg}"></span>
        <input class="ri-name" data-act="label" data-id="${it.id}" value="${esc(it.label)}"/>
        <span class="ri-u">U${it.u}${mi.size > 1 ? '–' + (it.u + mi.size - 1) : ''}</span>
        <button data-act="up" data-id="${it.id}" title="Posunúť hore">▲</button><button data-act="down" data-id="${it.id}" title="Posunúť dole">▼</button>
        ${it.kind === 'sw' ? `<button data-act="show" data-id="${it.id}" title="Zvýrazniť káble tohto switcha">👁</button>` : ''}
        <button data-act="del" data-id="${it.id}" title="Odstrániť" class="delete">✕</button></div>
      <div class="ri-line" style="display:block"><select data-act="model" style="width:100%" data-id="${it.id}">${Object.entries(cat ? cat.models : {}).map(([k, m]) => `<option value="${k}" ${it.model === k ? 'selected' : ''}>${m.label}</option>`).join('')}</select></div>
      ${extra}
    </div>`;
  }).join('');

  const links = r.links.map(l => `<div class="mono-s">${esc(l.from.label)} ${esc(l.fromPort)} → ${esc(l.to.label)} ${esc(l.toPort)}${l.remote ? ' → optika → ' + esc(l.remote) : ''}</div>`).join('');
  const unassigned = st.model.cables.filter(c => c.floor === f && !c.swId).length;
  const outside = st.model.cables.filter(c => c.floor === f && c.how === 'mimo priradenia').length;

  return `<div class="card rack-card" data-floor="${f.index}"><h3>🗄️ Rack ${r.code} · ${r.role} · ${esc(f.name)}${r.proposed ? ' <span style="color:#f97316">(navrhnutý)</span>' : ''}</h3>${svg}
    ${unassigned ? `<p class="warn" style="margin:6px 0">⚠ ${unassigned} zariadení nemá port, pridaj switch.</p>` : ''}
    ${outside ? `<p class="muted" style="margin:6px 0;color:var(--accent-orange)">${outside} zariadení je na switchi, ktorý nemá priradenú ich miestnosť.</p>` : ''}
    <div class="rack-tools">
      <select id="rackAddKind">${Object.entries(CATALOG).map(([k, c]) => `<option value="${k}">${c.name}</option>`).join('')}</select>
      <button id="rackAddBtn" class="primary">+ Pridať</button>
      ${r.manual ? '<button id="rackResetBtn" title="Zahodí ručné úpravy racku">↺ Automaticky</button>' : ''}
      <span class="muted">voľné ${r.freeU}U</span>
    </div>
    <div class="rack-items">${rows}</div>
    ${links ? `<div class="side-title" style="margin-top:10px">Prepojenia (uplinky)</div>${links}` : ''}
    <p class="muted" style="margin-top:6px">Port patch panelu = rovnaké číslo portu na switchi (PP1-2:05 → SW1-2 Fa0/5).</p></div>`;
}

function bindRackEditor() {
  const card = document.querySelector('.rack-card');
  if (!card) return;
  const fi = +card.dataset.floor;
  const edit = fn => {
    const f = st.model.floors[fi];
    const R = st.data.cabling.racks || (st.data.cabling.racks = {});
    if (!R[f.id]) R[f.id] = { items: JSON.parse(JSON.stringify(f.rack.items)) };
    const items = R[f.id].items;
    if (fn(items, f) === false) return;
    recompute();
    const nf = st.model.floors[fi];
    if (!st.sel || st.sel.type === 'rack' || st.sel.type === 'switch') st.sel = st.sel && st.sel.type === 'switch' ? { type: 'switch', ref: { floor: nf, id: st.sel.ref.id } } : { type: 'rack', ref: { floor: nf } };
    const keepScroll = $('detail').scrollTop;
    rebuildAll();
    $('detail').scrollTop = keepScroll;
  };
  const byId = (items, id) => items.find(x => x.id === id);
  card.querySelectorAll('[data-act]').forEach(el => {
    const act = el.dataset.act, id = el.dataset.id;
    const ev = el.tagName === 'BUTTON' ? 'click' : 'change';
    el.addEventListener(ev, () => {
      if (act === 'show') {
        const f = st.model.floors[fi];
        st.sel = { type: 'switch', ref: { floor: f, id } };
        applySelectionLook(); renderDetail(); renderBottom(true);
        return;
      }
      edit((items, f) => {
        const it = byId(items, id);
        if (!it) return false;
        if (act === 'label') it.label = el.value.trim() || it.label;
        else if (act === 'model') { it.model = el.value; const s = sizeOf(it); if (findFreeU(items, s, it) === null) return false; const clash = items.some(x => x !== it && x.u < it.u + s && x.u + sizeOf(x) > it.u); if (clash) it.u = findFreeU(items, s, it); }
        else if (act === 'up') moveItem(items, id, 1);
        else if (act === 'down') moveItem(items, id, -1);
        else if (act === 'del') {
          items.splice(items.indexOf(it), 1);
          items.forEach(x => { if (x.pairSw === id) x.pairSw = ''; if (x.uplink && x.uplink.to === id) x.uplink.to = ''; });
        }
        else if (act === 'room') {
          it.rooms = it.rooms || [];
          if (el.checked) {
            items.forEach(x => { if (x.kind === 'sw' && x !== it && x.rooms) x.rooms = x.rooms.filter(k => k !== el.dataset.key); });
            it.rooms.push(el.dataset.key);
          } else it.rooms = it.rooms.filter(k => k !== el.dataset.key);
        }
        else if (act === 'pair') { items.forEach(x => { if (x.kind === 'pp' && x.pairSw === el.value) x.pairSw = ''; }); it.pairSw = el.value; }
        else if (act === 'ulport') it.uplink = { ...(it.uplink || {}), port: el.value.trim() };
        else if (act === 'ulto') it.uplink = { ...(it.uplink || {}), to: el.value };
        else if (act === 'ultoport') it.uplink = { ...(it.uplink || {}), toPort: el.value.trim() };
      });
    });
  });
  const add = $('rackAddBtn');
  if (add) add.onclick = () => edit((items, f) => {
    const kind = $('rackAddKind').value;
    const model = Object.keys(CATALOG[kind].models)[0];
    const n = items.filter(x => x.kind === kind).length + 1;
    const uid = kind + Date.now().toString(36);
    const it = { id: uid, kind, model, label: kind === 'sw' ? `SW${f.code}-${n}` : kind === 'pp' ? `PP${f.code}-${n}` : `${CATALOG[kind].name.split(' ')[0]} ${n}` };
    const u = findFreeU(items, kind === 'sw' ? 2 : sizeOf(it)) ?? findFreeU(items, sizeOf(it));
    if (u === null) { alert('V racku už nie je voľné miesto.'); return false; }
    it.u = u;
    if (kind === 'sw') {
      it.rooms = [];
      const core = items.find(x => x.kind === 'core');
      it.uplink = core ? { port: 'Gi0/1', to: core.id, toPort: '' } : { port: 'Gi0/1', to: (items.find(x => x.kind === 'odf') || {}).id || '', toPort: '' };
      items.push(it);
      // k switchu rovno patch panel nad neho
      const pu = items.some(x => x.u === u + 1) ? findFreeU(items, 1) : u + 1;
      if (pu !== null) items.push({ id: 'pp' + Date.now().toString(36), kind: 'pp', model: 'PP24', label: `PP${f.code}-${items.filter(x => x.kind === 'pp').length + 1}`, pairSw: uid, u: pu });
      return;
    }
    items.push(it);
  });
  const reset = $('rackResetBtn');
  if (reset) reset.onclick = () => {
    const f = st.model.floors[fi];
    delete st.data.cabling.racks[f.id];
    Object.keys(st.data.cabling.overrides).forEach(k => { if (k.startsWith(f.id + ':')) { delete st.data.cabling.overrides[k].sw; delete st.data.cabling.overrides[k].port; } });
    recompute();
    st.sel = { type: 'rack', ref: { floor: st.model.floors[fi] } };
    rebuildAll();
  };
}

// ---------- UI: tabuľka dole ----------
function renderBottom(scrollToSel = false) {
  const body = $('bottomBody');
  const fs = visibleFloors();
  const cs = st.model.cables.filter(c => fs.includes(c.floor));
  $('bottomSum').innerHTML = `${cs.length} káblov · ${cs.reduce((a, c) => a + c.length, 0).toFixed(0)} m · ${cs.filter(c => !c.ok).length ? `<span class="warn">${cs.filter(c => !c.ok).length} nad 90 m</span>` : '<span class="ok">všetky do 90 m</span>'}`;
  document.querySelectorAll('.bottom-tabs .tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === st.bottomTab));
  if (st.bottomTab === 'bom') {
    body.innerHTML = `<table class="grid"><thead><tr><th>Položka</th><th>Množstvo</th><th>Jednotka</th><th>Poznámka</th></tr></thead><tbody>${st.model.bom.map(b => `<tr><td>${b.item}</td><td class="num">${b.qty}</td><td>${b.unit}</td><td>${b.note}</td></tr>`).join('')}</tbody></table>`;
    return;
  }
  const s = st.sel;
  const isSel = c => s && ((s.type === 'cable' && s.ref.key === c.key) || (s.type === 'device' && s.ref.device === c.device));
  const inRoom = c => s && ((s.type === 'room' && c.device.room === s.ref.room) || (s.type === 'switch' && c.floor === s.ref.floor && c.swId === s.ref.id));
  body.innerHTML = `<table class="grid"><thead><tr><th>Zariadenie</th><th>Typ</th><th>Miestnosť</th><th>Zásuvka</th><th>Patch panel</th><th>Switch port</th><th>VLAN</th><th>Vedenie</th><th>Kábel</th><th>Dĺžka</th><th></th></tr></thead><tbody>${cs.map(c => `
    <tr data-key="${c.key}" class="${isSel(c) || inRoom(c) ? 'sel' : ''}">
      <td class="mono"><span class="dot" style="display:inline-block;background:${c.color};margin-right:5px"></span>${c.device.label}</td>
      <td>${NET_TYPES[c.type].label}</td><td>${c.device.room ? esc(c.device.room.name) : '—'}</td>
      <td class="mono">${c.outlet.id}</td><td class="mono">${c.pp}:${c.ppPort}</td><td class="mono">${c.sw} ${c.swPort}</td>
      <td class="num">${c.vlan}</td><td>${c.mode}</td><td>${c.cat}</td><td class="num">${c.length.toFixed(1)} m</td><td>${c.ok ? '<span class="ok">✓</span>' : '<span class="warn">⚠</span>'}</td>
    </tr>`).join('')}</tbody></table>`;
  body.querySelectorAll('tbody tr').forEach(tr => tr.onclick = () => {
    const c = st.model.cables.find(x => x.key === tr.dataset.key);
    st.sel = { type: 'cable', ref: c };
    applySelectionLook(); renderDetail(); renderBottom(); focusSel();
  });
  if (scrollToSel) body.querySelector('tr.sel')?.scrollIntoView({ block: 'nearest' });
}
document.querySelectorAll('.bottom-tabs .tab-btn').forEach(b => b.onclick = () => { st.bottomTab = b.dataset.tab; renderBottom(); });
$('toggleBottomBtn').onclick = () => {
  const p = $('bottomPanel');
  p.classList.toggle('collapsed');
  $('toggleBottomBtn').textContent = p.classList.contains('collapsed') ? '▴ Zobraziť' : '▾ Skryť';
  resize();
};

// ---------- Legenda káblov v scéne ----------
function renderCableLegend() {
  const el = $('cableLegend');
  el.innerHTML = CABLE_GROUPS.map(g => `<div data-g="${g.id}" class="${st.hidden.has(g.id) ? 'off' : ''}" title="Klik = skryť/zobraziť"><i style="background:${g.color}"></i>${g.label}</div>`).join('');
  el.querySelectorAll('div').forEach(d => d.onclick = () => {
    const g = d.dataset.g;
    st.hidden.has(g) ? st.hidden.delete(g) : st.hidden.add(g);
    rebuildAll();
  });
}

function renderLegendDialog() {
  $('legendBody').innerHTML = `<div class="legend-colors">${CABLE_GROUPS.map(g => `<div><i style="background:${g.color}"></i>${g.label}</div>`).join('')}</div>
    <table>${LEGEND.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join('')}</table>`;
}
$('legendBtn').onclick = () => { renderLegendDialog(); $('legendDlg').showModal(); };
$('legendClose').onclick = () => $('legendDlg').close();

// ---------- HUD ----------
function updateHud() {
  const names = { orbit: 'Prehľad', top: 'Zhora', rack: 'Rack', walk: 'Chodenie' };
  const fl = st.floor === 'all' ? 'Celá budova' : st.model.floors[st.floor].name;
  $('hud').textContent = `${st.model.name || ''} · ${fl} · ${names[st.view]}`;
}

// ---------- Import / export ----------
$('importJsonBtn').onclick = () => $('importJsonInput').click();
$('importJsonInput').onchange = e => {
  const file = e.target.files[0];
  if (!file) return;
  const rd = new FileReader();
  rd.onload = () => { try { setData(JSON.parse(rd.result)); } catch (err) { alert('Neplatný JSON súbor.'); } };
  rd.readAsText(file);
  e.target.value = '';
};
function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
$('exportJsonBtn').onclick = () => {
  const out = { ...st.data, cabling: { ...st.data.cabling, version: 1, settings: st.model.settings } };
  download('projekt_s_kabelazou.json', JSON.stringify(out, null, 2), 'application/json');
};
$('exportCsvBtn').onclick = () => {
  const rows = [['Podlazie', 'Zariadenie', 'Typ', 'Miestnost', 'Zasuvka', 'Patch panel', 'Port PP', 'Switch', 'Port switcha', 'VLAN', 'Vedenie', 'Kabel', 'Dlzka (m)']];
  st.models.forEach(M => {
  const bn = st.models.length > 1 ? M.name + ' – ' : '';
  M.cables.forEach(c => rows.push([bn + c.floor.name, c.device.label, NET_TYPES[c.type].label, c.device.room ? c.device.room.name : '', c.outlet.id, c.pp, c.ppPort, c.sw, c.swPort, c.vlan, c.mode, c.cat, c.length.toFixed(1).replace('.', ',')]));
  M.floors.forEach(f => f.rack.links.forEach(l => rows.push([bn + f.name, l.from.label, 'Uplink (' + l.medium + ')', 'Rack ' + f.rack.code, '', l.to.label, l.toPort, l.from.label, l.fromPort, '', l.remote ? 'optika → ' + l.remote : 'v racku', l.remote ? 'OM3' : 'patch Cat6', ''])));
  M.backbone.forEach(b => rows.push([bn + b.from.name, 'ODF' + b.from.code, 'Páteř optika', '', '', '', '', 'CORE', 'Gi1/1/' + b.from.code, '', 'stúpačka', b.cat, String(b.length)]));
  });
  download('porty_packet_tracer.csv', '﻿' + rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\r\n'), 'text/csv');
};

// ---------- Teleport (rýchla prehliadka) ----------
function teleport(bi, floor) {
  if (bi !== st.bi) {
    st.bi = bi; st.model = st.models[bi]; st.sel = null;
  }
  const out = floor === 'out';
  st.floor = out ? 0 : floor;
  setView('walk', { floor: st.floor, out });
}
function renderTeleportMenu() {
  const el = $('tpMenu');
  el.innerHTML = st.models.map((m, i) => `<div class="tp-group"><div class="tp-title">${esc(m.name)}</div>
    <button data-b="${i}" data-f="out">🌳 Pred vchodom</button>
    ${m.floors.map((f, k) => `<button data-b="${i}" data-f="${k}">${k === 0 ? '🚪' : '🪜'} ${esc(f.name)}</button>`).join('')}</div>`).join('');
  el.querySelectorAll('button').forEach(b => b.onclick = () => {
    el.hidden = true;
    teleport(+b.dataset.b, b.dataset.f === 'out' ? 'out' : +b.dataset.f);
  });
}
$('tpBtn').onclick = e => { e.stopPropagation(); renderTeleportMenu(); $('tpMenu').hidden = !$('tpMenu').hidden; };
document.addEventListener('click', e => { if (!e.target.closest('.tp-wrap')) $('tpMenu').hidden = true; });

// ---------- Téma ----------
const themeBtn = $('themeToggleBtn');
function syncThemeBtn() { themeBtn.textContent = isDark() ? '☀️' : '🌙'; }
themeBtn.onclick = () => {
  const next = isDark() ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem('fp-theme', next); } catch (e) {}
  syncThemeBtn();
  rebuildAll();
};
syncThemeBtn();

$('xrayToggle').onchange = e => { st.xray = e.target.checked; applyXray(); };
$('editWallsBtn').onclick = () => {
  st.editWalls = !st.editWalls;
  $('editWallsBtn').classList.toggle('primary', st.editWalls);
  $('editWallsBtn').classList.toggle('secondary', !st.editWalls);
  $('editWallsBtn').textContent = st.editWalls ? '✓ Hotovo' : '🧱 Steny';
  rebuildAll();
};

// ---------- Slučka ----------
function resize() {
  const w = vp.clientWidth, h = vp.clientHeight;
  renderer.setSize(w, h);
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.setSize(w, h);
  camera.aspect = w / Math.max(h, 1);
  camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(vp);

const tmp = new THREE.Vector3();
function updateLabels() {
  if (st.view === 'walk') return;
  const w = vp.clientWidth, h = vp.clientHeight;
  const dist = camera.position.distanceTo(orbit.target);
  roomLabels.forEach(l => {
    tmp.copy(l.pos).project(camera);
    const vis = tmp.z < 1 && Math.abs(tmp.x) < 1.1 && Math.abs(tmp.y) < 1.1 && dist < 60;
    l.el.style.display = vis ? '' : 'none';
    if (vis) l.el.style.left = ((tmp.x + 1) / 2 * w) + 'px', l.el.style.top = ((1 - tmp.y) / 2 * h) + 'px';
  });
}

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  if (fly) {
    const k = Math.min((performance.now() - fly.start) / fly.ms, 1);
    const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
    camera.position.lerpVectors(fly.p0, fly.p1, e);
    orbit.target.lerpVectors(fly.t0, fly.t1, e);
    if (k >= 1) fly = null;
  }
  if (st.view === 'walk') updateWalk(dt);
  else orbit.update();
  updateLabels();
  if (quality === 'high') composer.render(); else renderer.render(scene, camera);
}

function esc(s) { return String(s ?? '').replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch])); }

$('qualityBtn').onclick = () => {
  quality = quality === 'high' ? 'low' : 'high';
  try { localStorage.setItem('fp3d-quality', quality); } catch (e) {}
  applyQuality();
  rebuildAll();
};
applyQuality();
animate();
loadInitial();

// pre ladenie v konzole
window.__cad3d = { st, camera, orbit, setView, select, frameView, rebuildAll, teleport, keys, walk, get feet() { return feet; }, site: () => site, standAt, sim: (sec, dt = 1 / 60) => { for (let t = 0; t < sec; t += dt) updateWalk(dt); } };
