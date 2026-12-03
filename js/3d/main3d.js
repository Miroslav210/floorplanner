/**
 * Enterprise Network CAD – Strana 2: 3D kabeláž & rack
 * Načíta ten istý JSON ako 2D editor, navrhne kabeláž a zobrazí ju v 3D (Three.js).
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/OrbitControls.js';
import { PointerLockControls } from 'three/addons/PointerLockControls.js';
import { buildModel, NET_TYPES, CABLE_GROUPS, ROUTE_MODES, LEGEND } from './cabling.js';
import { CATALOG, UPLINK_KINDS, modelInfo, sizeOf, findFreeU, moveItem } from './rack.js';

// ---------- Stav ----------
const st = {
  data: null,            // celé JSON (buildings, …, cabling)
  model: null,           // vypočítaný model kabeláže
  floor: 0,              // index podlažia alebo 'all'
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
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = false;
vp.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, 1, 0.05, 500);
camera.position.set(20, 25, 30);

const orbit = new OrbitControls(camera, renderer.domElement);
orbit.enableDamping = true;
orbit.dampingFactor = 0.12;
orbit.maxPolarAngle = Math.PI * 0.495;
orbit.screenSpacePanning = true;

const walk = new PointerLockControls(camera, renderer.domElement);

const hemi = new THREE.HemisphereLight(0xffffff, 0x8899aa, 1.1);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffffff, 1.4);
sun.position.set(-20, 40, 15);
scene.add(sun);

let root = new THREE.Group();
scene.add(root);
const pickables = [];
const cableObjs = new Map();     // key -> { group, mat, cable }
const roomLabels = [];           // { el, pos }
const wallBoxes = [];            // steny pre kolízie pri chodení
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
    const res = await fetch('NEXUS_prizemie_1NP.json', { cache: 'no-store' });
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
  recompute();
  if (st.floor !== 'all' && st.floor >= st.model.floors.length) st.floor = 0;
  renderFloorTabs();
  rebuildAll(true);
}

function recompute() {
  st.model = buildModel(st.data.buildings[0], st.data.cabling);
}

// ---------- Stavba scény ----------
function visibleFloors() {
  return st.floor === 'all' ? st.model.floors : [st.model.floors[st.floor]];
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
  pickables.length = 0;
  cableObjs.clear();
  roomLabels.length = 0;
  wallBoxes.length = 0;
  labelLayer.innerHTML = '';
}

function rebuildAll(frame = false) {
  const P = palette();
  scene.background = new THREE.Color(P.bg);
  clearRoot();
  const S = st.model.settings;
  visibleFloors().forEach(f => buildFloor(f, P, S));
  buildBackbone(P);
  applyXray();
  applySelectionLook();
  renderRoomList();
  renderBottom();
  renderDetail();
  renderCableLegend();
  updateHud();
  if (frame) frameView(st.view === 'walk' ? 'orbit' : st.view, false);
}

function buildFloor(f, P, S) {
  const g = new THREE.Group();
  g.position.y = f.elev;
  g.userData.floor = f;
  root.add(g);
  const b = floorBounds(f);

  // Podlahová doska
  const slab = placeBox(g, b.x0 - 0.6, -0.12, b.z0 - 0.6, b.x1 - b.x0 + 1.2, 0.1, b.z1 - b.z0 + 1.2, P.slab);
  slab.userData.isSlab = true;

  // Miestnosti – farebná podlaha + popis
  f.rooms.forEach(r => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(r.w, r.d), new THREE.MeshStandardMaterial({ color: r.color, transparent: true, opacity: isDark() ? 0.32 : 0.22, roughness: 1, depthWrite: false }));
    m.rotation.x = -Math.PI / 2;
    m.position.set(r.x + r.w / 2, 0.005, r.z + r.d / 2);
    m.userData.room = { room: r, floor: f };
    g.add(m);
    pickables.push(m);
    const el = document.createElement('div');
    el.className = 'room-label';
    el.textContent = r.name;
    Object.assign(el.style, { position: 'absolute', transform: 'translate(-50%,-50%)', fontSize: '10.5px', fontWeight: '600', color: P.label, background: isDark() ? 'rgba(42,47,56,.72)' : 'rgba(255,255,255,.78)', padding: '1px 5px', borderRadius: '4px', whiteSpace: 'nowrap' });
    labelLayer.appendChild(el);
    roomLabels.push({ el, pos: new THREE.Vector3(r.x + r.w / 2, f.elev + 0.05, r.z + r.d / 2) });
  });

  // Steny s otvormi pre dvere
  buildWalls(g, f, P, S);

  // Zariadenia
  f.devices.forEach(d => buildDevice(g, f, d, P, S));
  buildRack(g, f, P);

  // Káblový žľab po chodbe
  const xs = f.endpoints.map(e => e.x + e.w / 2).concat([f.rack.x + f.rack.w / 2]);
  if (xs.length) {
    const tx0 = Math.min(...xs) - 0.3, tx1 = Math.max(...xs) + 0.3;
    const trayMat = { mat: { metalness: 0.1, roughness: 0.6 } };
    placeBox(g, tx0, S.trayH - 0.05, f.trunkZ - 0.17, tx1 - tx0, 0.01, 0.34, P.tray, trayMat);
    placeBox(g, tx0, S.trayH - 0.05, f.trunkZ - 0.17, tx1 - tx0, 0.07, 0.01, P.tray, trayMat);
    placeBox(g, tx0, S.trayH - 0.05, f.trunkZ + 0.16, tx1 - tx0, 0.07, 0.01, P.tray, trayMat);
  }

  // Káble
  st.model.cables.filter(c => c.floor === f).forEach(c => buildCable(g, c, P));

  // Predlžovačky
  st.model.powerStrips.filter(p => p.floor === f).forEach(p => {
    const len = p.size === 3 ? 0.25 : p.size === 5 ? 0.36 : 0.5;
    const s = placeBox(g, p.x - len / 2, 0.0, p.z - 0.03, len, 0.045, 0.06, '#f8fafc');
    s.userData.strip = p;
    placeBox(g, p.x + len / 2 - 0.03, 0.045, p.z - 0.015, 0.02, 0.006, 0.03, '#ef4444');
  });
}

const DOOR_BROWN = '#8b5a2b', DOOR_FRAME = '#5c3a1e';
function doorSpan(d, axis) {
  // normálna veľkosť: jednokrídlové 90 cm, dvojkrídlové aspoň 160 cm (stred podľa 2D)
  const dbl = d.kind === 'DOOR2';
  const len2d = axis === 'x' ? d.w : d.d;
  const len = dbl ? Math.max(1.6, len2d) : 0.9;
  const mid = axis === 'x' ? d.x + d.w / 2 : d.z + d.d / 2;
  return [mid - len / 2, mid + len / 2, dbl];
}

function buildWalls(g, f, P, S) {
  const doors = f.devices.filter(d => d.kind === 'DOOR' || d.kind === 'DOOR2');
  const T = 0.1, H = S.ceilingH, DH = 2.1;
  const mat = new THREE.MeshStandardMaterial({ color: P.wall, roughness: 0.95, transparent: true, opacity: 1 });
  const ghostMat = new THREE.MeshStandardMaterial({ color: '#ef4444', transparent: true, opacity: 0.18, depthWrite: false });
  const add = (x, z, w, d, y0, y1, piece, m = mat) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, y1 - y0, d), m);
    mesh.position.set(x + w / 2, y0 + (y1 - y0) / 2, z + d / 2);
    mesh.userData.wall = m === mat;
    mesh.userData.wallPiece = { piece, floor: f };
    g.add(mesh);
    if (st.editWalls) pickables.push(mesh);
    if (y0 === 0 && m === mat) wallBoxes.push({ f, x0: x, x1: x + w, z0: z, z1: z + d });
  };
  const box2 = (axis, c, a, b, y0, y1, piece, m) => axis === 'x' ? add(a, c - T / 2, b - a, T, y0, y1, piece, m) : add(c - T / 2, a, T, b - a, y0, y1, piece, m);

  f.walls.forEach(p => {
    if (!p.keep) {
      if (st.editWalls) box2(p.axis, p.c, p.a, p.b, 0, H, p, ghostMat);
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
    gaps.forEach(([ga, gb, dbl]) => {
      if (gb <= p.a || ga >= p.b) return;
      ga = Math.max(ga, p.a); gb = Math.min(gb, p.b);
      if (ga > cur) box2(p.axis, p.c, cur, ga, 0, H, p);
      box2(p.axis, p.c, ga, gb, DH, H, p);                 // nadpražie
      buildDoor(g, p.axis, p.c, ga, gb, dbl, DH);
      cur = Math.max(cur, gb);
    });
    if (cur < p.b) box2(p.axis, p.c, cur, p.b, 0, H, p);
  });
}

function buildDoor(g, axis, c, a, b, dbl, DH) {
  const frameM = new THREE.MeshStandardMaterial({ color: DOOR_FRAME, roughness: 0.7 });
  const leafM = new THREE.MeshStandardMaterial({ color: DOOR_BROWN, roughness: 0.6 });
  const handleM = new THREE.MeshStandardMaterial({ color: '#d1d5db', metalness: 0.6, roughness: 0.3 });
  const F = 0.05, T = 0.12;
  const at = (u, y, w, h, dep, m) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(axis === 'x' ? w : dep, h, axis === 'x' ? dep : w), m);
    if (axis === 'x') mesh.position.set(u, y, c); else mesh.position.set(c, y, u);
    g.add(mesh);
  };
  // zárubňa
  at(a + F / 2, DH / 2, F, DH, T, frameM);
  at(b - F / 2, DH / 2, F, DH, T, frameM);
  at((a + b) / 2, DH - F / 2, b - a, F, T, frameM);
  // krídla pootvorené o 70°
  const leaves = dbl ? [[a + F, (b - a) / 2 - F, 1], [b - F, (b - a) / 2 - F, -1]] : [[a + F, b - a - 2 * F, 1]];
  leaves.forEach(([hinge, w, dir]) => {
    const pivot = new THREE.Group();
    if (axis === 'x') pivot.position.set(hinge, 0, c); else pivot.position.set(c, 0, hinge);
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(w, DH - F - 0.01, 0.04), leafM);
    leaf.position.set(dir * w / 2, (DH - F) / 2, 0);
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.02, 0.07), handleM);
    handle.position.set(dir * (w - 0.1), 1.05, 0);
    pivot.add(leaf, handle);
    // otočenie: pre os x je krídlo pozdĺž X, pre os z ho najprv otočíme do Z
    const base = axis === 'x' ? 0 : -Math.PI / 2;
    pivot.rotation.y = base + dir * (-70 * Math.PI / 180);
    g.add(pivot);
  });
}

function buildDevice(g, f, d, P, S) {
  const t = NET_TYPES[d.kind];
  const color = t ? t.color : (['TABLE', 'CABINET', 'RECEPTION'].includes(d.kind) ? P.furniture : P.misc);
  const cx = d.x + d.w / 2, cz = d.z + d.d / 2;
  const deskY = 0.76;
  let mesh = null;
  const fit = (w, dd, maxW, maxD) => [Math.min(w, maxW), Math.min(dd, maxD)];
  switch (d.kind) {
    case 'TABLE': {
      mesh = placeBox(g, d.x, 0.72, d.z, d.w, 0.04, d.d, color);
      [[0.03, 0.03], [d.w - 0.07, 0.03], [0.03, d.d - 0.07], [d.w - 0.07, d.d - 0.07]].forEach(([lx, lz]) => placeBox(g, d.x + lx, 0, d.z + lz, 0.04, 0.72, 0.04, color));
      break;
    }
    case 'PC': {
      const y = d.onDesk ? deskY : 0;
      const [w, dd] = fit(d.w, d.d, 0.55, 0.25);
      mesh = placeBox(g, cx - w / 2, y + 0.08, cz - 0.03, w, 0.32, 0.04, '#0f172a');
      placeBox(g, cx - 0.04, y, cz - 0.04, 0.08, 0.08, 0.08, '#334155');
      placeBox(g, cx - w / 2 + 0.01, y + 0.09, cz - 0.035, w - 0.02, 0.3, 0.01, color, { mat: { emissive: color, emissiveIntensity: 0.25 } });
      break;
    }
    case 'NB': {
      const y = d.onDesk ? deskY : 0;
      mesh = placeBox(g, cx - 0.17, y, cz - 0.12, 0.34, 0.02, 0.24, '#334155');
      placeBox(g, cx - 0.17, y + 0.02, cz + 0.1, 0.34, 0.22, 0.015, color);
      break;
    }
    case 'VOIP': {
      const y = d.onDesk ? deskY : 0;
      mesh = placeBox(g, cx - 0.1, y, cz - 0.09, 0.2, 0.07, 0.18, color);
      break;
    }
    case 'PRN': {
      const [w, dd] = fit(d.w, d.d, 0.6, 0.55);
      mesh = d.onDesk ? placeBox(g, cx - w / 2, deskY, cz - dd / 2, w, 0.3, dd, color) : placeBox(g, cx - w / 2, 0, cz - dd / 2, w, 1.0, dd, color);
      break;
    }
    case 'TV': {
      const horiz = d.w >= d.d;
      const L = Math.min(horiz ? d.w : d.d, 1.8);
      mesh = horiz ? placeBox(g, cx - L / 2, 1.2, cz - 0.03, L, L * 0.56, 0.06, '#0f172a') : placeBox(g, cx - 0.03, 1.2, cz - L / 2, 0.06, L * 0.56, L, '#0f172a');
      const edge = horiz ? placeBox(g, cx - L / 2, 1.18, cz - 0.035, L, 0.025, 0.07, color) : placeBox(g, cx - 0.035, 1.18, cz - L / 2, 0.07, 0.025, L, color);
      edge.userData.device = { device: d, floor: f };
      pickables.push(edge);
      break;
    }
    case 'AP': {
      mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.04, 24), new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.6 }));
      mesh.position.set(cx, S.ceilingH - 0.04, cz);
      g.add(mesh);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.012, 6, 24), new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.6 }));
      ring.rotation.x = Math.PI / 2; ring.position.set(cx, S.ceilingH - 0.065, cz);
      g.add(ring);
      break;
    }
    case 'CAM': {
      mesh = placeBox(g, cx - 0.06, S.ceilingH - 0.2, cz - 0.06, 0.12, 0.12, 0.12, '#f1f5f9');
      const lens = new THREE.Mesh(new THREE.SphereGeometry(0.06, 16, 12), new THREE.MeshStandardMaterial({ color, roughness: 0.3 }));
      lens.position.set(cx, S.ceilingH - 0.22, cz);
      g.add(lens);
      break;
    }
    case 'ACS': {
      mesh = placeBox(g, cx - 0.05, 1.05, cz - 0.05, 0.1, 0.16, 0.1, color);
      if (/turniket/i.test(d.name)) placeBox(g, d.x, 0, d.z, Math.min(d.w, 1), 1.0, Math.min(d.d, 0.3), P.misc);
      break;
    }
    case 'STAIRS': {
      const alongX = d.w >= d.d;
      const n = 12, L = alongX ? d.w : d.d;
      for (let i = 0; i < n; i++) {
        const h = (i + 1) * (S.ceilingH / n);
        if (alongX) placeBox(g, d.x + i * L / n, 0, d.z, L / n, h, d.d, P.misc);
        else placeBox(g, d.x, 0, d.z + i * L / n, d.w, h, L / n, P.misc);
      }
      break;
    }
    case 'WC': mesh = placeBox(g, cx - 0.2, 0, cz - 0.25, 0.4, 0.42, 0.5, '#f8fafc'); break;
    case 'EXIT': mesh = placeBox(g, cx - 0.15, 2.3, cz - 0.03, 0.3, 0.15, 0.06, '#16a34a', { mat: { emissive: '#16a34a', emissiveIntensity: 0.6 } }); break;
    case 'AC': mesh = placeBox(g, d.x, 2.5, d.z, Math.min(d.w, 1), 0.3, Math.min(d.d, 0.25), '#f1f5f9'); break;
    case 'CABINET': mesh = placeBox(g, d.x, 0, d.z, d.w, 2.0, d.d, color); break;
    case 'RECEPTION': mesh = placeBox(g, d.x, 0, d.z, d.w, 1.1, d.d, color); break;
    case 'DOOR': case 'DOOR2': case 'RACK': case 'ROUTER': case 'SWITCH': break;
    default: mesh = placeBox(g, d.x, 0, d.z, d.w, 0.5, d.d, color);
  }
  if (mesh) { mesh.userData.device = { device: d, floor: f }; pickables.push(mesh); }
}

function buildRack(g, f, P) {
  const r = f.rack;
  const H = 2.05;
  const proposed = !!r.proposed;
  // predná strana racku = užšia strana, otočená do miestnosti
  const rc = { x: r.x + r.w / 2, z: r.z + r.d / 2 };
  const room = r.room;
  const toRoom = room ? { x: room.x + room.w / 2 - rc.x, z: room.z + room.d / 2 - rc.z } : { x: 0, z: 1 };
  let faceIdx, normal;
  if (r.w <= r.d) { normal = { x: 0, z: toRoom.z >= 0 ? 1 : -1 }; faceIdx = toRoom.z >= 0 ? 4 : 5; }
  else { normal = { x: toRoom.x >= 0 ? 1 : -1, z: 0 }; faceIdx = toRoom.x >= 0 ? 0 : 1; }
  r.front = normal;
  const side = new THREE.MeshStandardMaterial({ color: P.rack, roughness: 0.7, transparent: proposed, opacity: proposed ? 0.6 : 1 });
  const frontMat = new THREE.MeshStandardMaterial({ map: rackTexture(r), roughness: 0.6, emissive: '#ffffff', emissiveMap: rackTexture(r), emissiveIntensity: 0.25, transparent: proposed, opacity: proposed ? 0.85 : 1 });
  const mats = [side, side, side, side, side, side];
  mats[faceIdx] = frontMat;
  const body = new THREE.Mesh(new THREE.BoxGeometry(r.w, H, r.d), mats);
  body.position.set(rc.x, H / 2, rc.z);
  g.add(body);
  body.userData.rack = { floor: f };
  pickables.push(body);
  if (proposed) {
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(r.w, H, r.d)), new THREE.LineBasicMaterial({ color: '#f97316' }));
    edges.position.set(r.x + r.w / 2, H / 2, r.z + r.d / 2);
    g.add(edges);
  }
  // ďalšie racky (napr. laboratórne) – len zobraziť
  f.otherRacks.forEach(o => {
    const m = placeBox(g, o.x, 0, o.z, o.w, H, o.d, P.rack, { opacity: 0.8 });
    m.userData.device = { device: o, floor: f };
    pickables.push(m);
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

function buildCable(g, c, P) {
  const grp = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: c.color, roughness: 0.55, transparent: true, opacity: 1, emissive: c.color, emissiveIntensity: 0.15 });
  for (let i = 1; i < c.route.length; i++) {
    const s = segment(c.route[i - 1], c.route[i], 0.011, mat);
    s.userData.cable = c;
    grp.add(s);
    pickables.push(s);
  }
  // zásuvka
  const o = c.outlet;
  const omat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.6 });
  let ob;
  if (o.kind === 'stena') {
    const w = o.n.x !== 0 ? [0.025, 0.08, 0.08] : [0.08, 0.08, 0.025];
    ob = new THREE.Mesh(new THREE.BoxGeometry(...w), omat);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(w[0] * 1.02, 0.015, w[2] * 1.02), mat);
    strip.position.set(o.x, o.h + 0.03, o.z);
    grp.add(strip);
  } else {
    ob = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.025, 0.08), omat);
  }
  ob.position.set(o.x, o.h, o.z);
  ob.userData.cable = c;
  grp.add(ob);
  pickables.push(ob);
  // patch kábel zásuvka -> zariadenie
  const d = c.device;
  const dc = { x: d.x + d.w / 2, z: d.z + d.d / 2 };
  const devY = NET_TYPES[d.kind].mount === 'ceiling' ? o.h - 0.02 : (d.onDesk ? 0.78 : (d.kind === 'TV' ? 1.25 : d.kind === 'ACS' ? 1.1 : 0.1));
  const pts = NET_TYPES[d.kind].mount === 'ceiling'
    ? [new THREE.Vector3(o.x, o.h, o.z), new THREE.Vector3(dc.x, devY, dc.z)]
    : [new THREE.Vector3(o.x, o.h, o.z), new THREE.Vector3(o.x, 0.03, o.z), new THREE.Vector3(dc.x, 0.03, dc.z), new THREE.Vector3(dc.x, devY, dc.z)];
  const pl = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineDashedMaterial({ color: c.color, dashSize: 0.06, gapSize: 0.04, transparent: true }));
  pl.computeLineDistances();
  grp.add(pl);
  grp.visible = !st.hidden.has(c.group);
  g.add(grp);
  cableObjs.set(c.key, { group: grp, mat, cable: c, patch: pl });
}

function buildBackbone(P) {
  if (st.hidden.has('bb')) return;
  st.model.backbone.forEach(b => {
    const showFrom = st.floor === 'all' || st.floor === b.from.index;
    const showTo = st.floor === 'all' || st.floor === b.to.index;
    if (!showFrom && !showTo) return;
    const mat = new THREE.MeshStandardMaterial({ color: b.color, emissive: b.color, emissiveIntensity: 0.3, transparent: true, opacity: 1 });
    const grp = new THREE.Group();
    for (let i = 1; i < b.route.length; i++) {
      const s = segment(b.route[i - 1], b.route[i], 0.025, mat);
      s.userData.bb = b;
      grp.add(s);
      pickables.push(s);
    }
    root.add(grp);
    cableObjs.set(b.key, { group: grp, mat, cable: b });
  });
}

function applyXray() {
  const on = st.xray || st.view === 'rack';
  root.traverse(o => {
    if (o.userData.wall) {
      o.material.opacity = on ? 0.12 : 1;
      o.material.depthWrite = !on;
    }
  });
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
    o.mat.emissiveIntensity = (selKey && on) ? 0.7 : 0.15;
    const k = (selKey && on) ? 2.4 : 1;
    o.group.children.forEach(ch => { if (ch.geometry && ch.geometry.type === 'CylinderGeometry') ch.scale.set(k, 1, k); });
    if (o.patch) o.patch.material.opacity = on ? 1 : 0.1;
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
function setView(v) {
  if (v === 'walk') {
    if (st.floor === 'all') { st.floor = 0; renderFloorTabs(); rebuildAll(); }
    prevView = st.view === 'walk' ? prevView : st.view;
    st.view = 'walk';
    orbit.enabled = false;
    const f = st.model.floors[st.floor];
    const b = floorBounds(f);
    camera.position.set(b.x0 + 0.8, f.elev + 1.7, f.trunkZ);
    camera.lookAt(b.x1, f.elev + 1.6, f.trunkZ);
    $('walkHint').hidden = false;
    $('crosshair').hidden = false;
    labelLayer.style.display = 'none';
    fly = null;
  } else {
    if (walk.isLocked) walk.unlock();
    st.view = v;
    orbit.enabled = true;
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
  if (e.code === 'Escape' && st.view !== 'walk') {
    st.sel = null; applySelectionLook(); renderDetail(); renderBottom();
    frameView(st.view === 'rack' ? 'orbit' : st.view);
  }
});
window.addEventListener('keyup', e => { keys[e.code] = false; });
walk.addEventListener('unlock', () => { if (st.view === 'walk') $('walkHint').hidden = false; });
walk.addEventListener('lock', () => { $('walkHint').hidden = true; });

const clock = new THREE.Clock();
function updateWalk(dt) {
  if (!walk.isLocked) return;
  const speed = (keys.ShiftLeft || keys.ShiftRight ? 4.2 : 2.0) * dt;
  const f0 = st.model.floors[st.floor];
  const hit = (x, z) => wallBoxes.some(w => w.f === f0 && x > w.x0 - 0.22 && x < w.x1 + 0.22 && z > w.z0 - 0.22 && z < w.z1 + 0.22);
  const prev = camera.position.clone();
  if (keys.KeyW || keys.ArrowUp) walk.moveForward(speed);
  if (keys.KeyS || keys.ArrowDown) walk.moveForward(-speed);
  if (keys.KeyA || keys.ArrowLeft) walk.moveRight(-speed);
  if (keys.KeyD || keys.ArrowRight) walk.moveRight(speed);
  if (!keys.KeyN && hit(camera.position.x, camera.position.z) && !hit(prev.x, prev.z)) {
    // kĺzanie po stene: skúsime pohyb len v jednej osi
    const nx = camera.position.x, nz = camera.position.z;
    if (!hit(nx, prev.z)) camera.position.set(nx, camera.position.y, prev.z);
    else if (!hit(prev.x, nz)) camera.position.set(prev.x, camera.position.y, nz);
    else camera.position.copy(prev);
  }
  const f = st.model.floors[st.floor];
  const b = floorBounds(f);
  camera.position.x = Math.min(Math.max(camera.position.x, b.x0 - 1), b.x1 + 1);
  camera.position.z = Math.min(Math.max(camera.position.z, b.z0 - 1), b.z1 + 1);
  camera.position.y = f.elev + 1.7;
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
function renderFloorTabs() {
  const box = $('floorTabs');
  box.innerHTML = '';
  st.model.floors.forEach((f, i) => {
    const b = document.createElement('button');
    b.className = 'tab-btn' + (st.floor === i ? ' active' : '');
    b.textContent = f.name;
    b.onclick = () => { st.floor = i; st.sel = null; renderFloorTabs(); if (st.view === 'walk') setView('walk'); rebuildAll(true); };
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
  return `<div class="card"><h3>${st.floor === 'all' ? 'Celá budova' : esc(fs[0].name)}</h3>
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
  $('hud').textContent = `${fl} · ${names[st.view]}`;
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
  st.model.cables.forEach(c => rows.push([c.floor.name, c.device.label, NET_TYPES[c.type].label, c.device.room ? c.device.room.name : '', c.outlet.id, c.pp, c.ppPort, c.sw, c.swPort, c.vlan, c.mode, c.cat, c.length.toFixed(1).replace('.', ',')]));
  st.model.floors.forEach(f => f.rack.links.forEach(l => rows.push([f.name, l.from.label, 'Uplink (' + l.medium + ')', 'Rack ' + f.rack.code, '', l.to.label, l.toPort, l.from.label, l.fromPort, '', l.remote ? 'optika → ' + l.remote : 'v racku', l.remote ? 'OM3' : 'patch Cat6', ''])));
  st.model.backbone.forEach(b => rows.push([b.from.name, 'ODF' + b.from.code, 'Páteř optika', '', '', '', '', 'CORE', 'Gi1/1/' + b.from.code, '', 'stúpačka', b.cat, String(b.length)]));
  download('porty_packet_tracer.csv', '﻿' + rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\r\n'), 'text/csv');
};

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
  renderer.render(scene, camera);
}

function esc(s) { return String(s ?? '').replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch])); }

resize();
animate();
loadInitial();

// pre ladenie v konzole
window.__cad3d = { st, camera, orbit, setView, select, frameView };
