/**
 * Enterprise Network CAD – Kabeláž (2D): automatický návrh z JSON 2D editora.
 * Jednotky: súradnice v cm (1 px = 1 cm ako v 2D), dĺžky káblov v metroch.
 *
 * Princíp:
 *  - každé koncové zariadenie (PC, telefón, AP, kamera …) má vlastný kábel Cat6
 *    zo zásuvky (stena / strop) po káblovom žľabe na chodbe až do racku,
 *  - z vyšších podlaží ide kábel cez stúpačku (aj s vodorovným prechodom, ak je stúpačka posunutá),
 *  - v racku: patch panel port N = switch port Fa0/N (1:1),
 *  - medzi rackmi: uplinky (patch káble),
 *  - pobočky A (New York) a B (Austin, Texas) sú na rôznych adresách: každá má vlastné pripojenie
 *    od ISP a routre 4331 ich spájajú site-to-site IPsec VPN tunelom cez internet (nie kábel).
 */

export const DEFAULTS = {
  floorH: 3.3,        // výška podlažia (strop 3,0 m + doska 0,3 m)
  trayH: 2.85,        // káblový žľab nad podhľadom
  suspH: 2.7,         // podhľad (AP, kamery)
  outletH: 0.3,       // zásuvka nad podlahou
  rackTop: 2.0,       // vstup do racku zhora
  slackOutlet: 0.5,   // rezerva pri zásuvke
  slackRack: 3.0,     // servisná slučka v racku
  maxLink: 90,        // limit Cat6 (permanent link)
  portsPerSwitch: 24,
  reservePorts: 2,    // voľné porty na switchi ako rezerva
  pcViaPhone: false   // PC zapojené cez IP telefón (1 kábel na stôl)
};

// Typy koncových zariadení: farba = účel (zhodné s legendou)
export const TYPES = {
  PC:   { label: 'PC',                group: 'data',  vlan: 10, mount: 'wall' },
  NB:   { label: 'Notebook (dock)',   group: 'data',  vlan: 10, mount: 'wall' },
  VOIP: { label: 'VoIP telefón',      group: 'voip',  vlan: 20, mount: 'wall', poe: true },
  AP:   { label: 'Wi-Fi AP',          group: 'wifi',  vlan: 30, mount: 'ceiling', poe: true },
  CAM:  { label: 'IP kamera',         group: 'cam',   vlan: 40, mount: 'ceiling', poe: true },
  PRN:  { label: 'Tlačiareň',         group: 'other', vlan: 50, mount: 'wall' },
  TV:   { label: 'TV / videostena',   group: 'other', vlan: 50, mount: 'wall' },
  ACS:  { label: 'Čítačka / turniket', group: 'acs',  vlan: 60, mount: 'point', poe: true },
  LAB:  { label: 'Lab (test. switch)', group: 'lab',  vlan: 99, mount: 'wall' }
};

export const GROUPS = {
  data:  { label: 'Dáta (PC, notebook)',  color: '#2563eb' },
  voip:  { label: 'VoIP telefóny',        color: '#16a34a' },
  wifi:  { label: 'Wi-Fi AP',             color: '#ea580c' },
  cam:   { label: 'Kamery',               color: '#dc2626' },
  other: { label: 'Tlačiarne, TV',        color: '#9333ea' },
  acs:   { label: 'Prístup (čítačky)',    color: '#0d9488' },
  lab:   { label: 'Lab',                  color: '#64748b' },
  wan:   { label: 'Prípojka ISP (internet, VPN tunel)', color: '#eab308' }
};

// Farby pre režim „podľa switcha“
export const SW_COLORS = ['#2563eb', '#16a34a', '#ea580c', '#9333ea', '#dc2626', '#0d9488', '#ca8a04', '#db2777', '#4f46e5', '#65a30d'];

export const VLANS = [
  [10, 'DATA', 'PC, notebooky'], [20, 'VOICE', 'IP telefóny'], [30, 'WIFI', 'Wi-Fi AP'],
  [40, 'CAM', 'IP kamery'], [50, 'PRINT', 'tlačiarne, TV'], [60, 'ACCESS', 'čítačky, turnikety'],
  [99, 'LAB', 'testovací lab']
];

const nrm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const pad = (n, l) => String(n).padStart(l, '0');
const r1 = v => Math.round(v * 10) / 10;

export function classify(name) {
  const n = nrm(name);
  if (/\brack\b/.test(n)) return 'RACK';
  if (/stupack/.test(n)) return 'RISER';
  if (/pripojka|optika/.test(n)) return 'ISP_IN';
  if (/switch/.test(n)) return /test|lab/.test(n) ? 'LAB' : 'SWITCH';
  if (/router/.test(n)) return /test|lab/.test(n) ? 'LABR' : 'ROUTER';
  if (/notebook/.test(n)) return 'NB';
  if (/\bpc\b/.test(n)) return 'PC';
  if (/voip|telefon/.test(n)) return 'VOIP';
  if (/wi-?fi|\bap\b/.test(n)) return 'AP';
  if (/kamer/.test(n)) return 'CAM';
  if (/tlaciar/.test(n)) return 'PRN';
  if (/\btv\b|projektor|videostena/.test(n)) return 'TV';
  if (/bcu|citack|turniket/.test(n)) return 'ACS';
  return 'OTHER';
}

const center = o => ({ x: o.x + (o.w || 40) / 2, y: o.y + (o.h || 40) / 2 });
const inside = (p, r) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;

/** Vodorovná línia (chodba), cez ktorú prechádza najmenej miestností – tam ide hlavný žľab. */
function findTrunkY(rooms) {
  if (!rooms.length) return 0;
  const y0 = Math.min(...rooms.map(r => r.y)), y1 = Math.max(...rooms.map(r => r.y + r.h));
  const mid = (y0 + y1) / 2;
  let best = mid, bestScore = Infinity;
  for (let y = y0 + 50; y <= y1 - 50; y += 5) {
    let covered = 0;
    rooms.forEach(r => { if (y > r.y + 2 && y < r.y + r.h - 2) covered += r.w; });
    const score = covered * 10 + Math.abs(y - mid) * 0.1;
    if (score < bestScore) { bestScore = score; best = y; }
  }
  // stred voľného pásu (chodby)
  let a = best, b = best;
  const free = y => !rooms.some(r => y > r.y + 2 && y < r.y + r.h - 2);
  while (a - 5 > y0 && free(a - 5)) a -= 5;
  while (b + 5 < y1 && free(b + 5)) b += 5;
  return Math.round((a + b) / 2);
}

/** Najbližší bod na stene miestnosti (zásuvka). */
function wallPoint(p, room) {
  const c = [
    { d: p.y - room.y, x: p.x, y: room.y },
    { d: room.y + room.h - p.y, x: p.x, y: room.y + room.h },
    { d: p.x - room.x, x: room.x, y: p.y },
    { d: room.x + room.w - p.x, x: room.x + room.w, y: p.y }
  ].sort((a, b) => a.d - b.d)[0];
  return { x: Math.round(c.x), y: Math.round(c.y) };
}

const plen = pts => pts.reduce((s, p, i) => i ? s + Math.abs(p.x - pts[i - 1].x) + Math.abs(p.y - pts[i - 1].y) : 0, 0) / 100;
const cleanPts = pts => pts.filter((p, i) => i === 0 || Math.abs(p.x - pts[i - 1].x) + Math.abs(p.y - pts[i - 1].y) > 0.5);

function rackRole(name) {
  const n = nrm(name);
  if (/core/.test(n)) return 'CORE';
  if (/access/.test(n)) return 'ACCESS';
  if (/idf|distrib/.test(n)) return 'DIST';
  if (/router/.test(n)) return 'ROUTER';
  return 'ACCESS';
}

/** Hlavná funkcia: z JSON 2D vytvorí model kabeláže pre všetky budovy. */
export function buildModel(data, settings = {}) {
  const S = { ...DEFAULTS, ...settings };
  const buildings = (data.buildings || []).map((b, bi) => {
    const code = (b.name.match(/budova\s+(\w+)/i) || [])[1] || String.fromCharCode(65 + bi);
    const floors = b.floors.map((f, i) => {
      const rooms = (f.rooms || []).map(r => ({ ...r }));
      const devices = (f.devices || []).map(d => ({ ...d, kind: classify(d.name), c: center(d) }));
      devices.forEach(d => { d.room = rooms.find(r => inside(d.c, r)) || null; });
      return { id: f.id, name: f.name, index: i, code: `${code}${i}`, rooms, devices, drawData: f.drawData, trunkY: findTrunkY(rooms) };
    });
    return { id: b.id, name: b.name, code, floors };
  });

  const racks = [];
  const cables = [];
  const links = [];   // prepojenia medzi aktívnymi prvkami (uplinky, optika, ISP)
  const issues = [];

  buildings.forEach(b => {
    // --- racky budovy
    b.racks = [];
    b.floors.forEach(f => f.devices.filter(d => d.kind === 'RACK').forEach(d => {
      const rk = { id: `${b.code}-${d.id}`, building: b, floor: f, dev: d, name: d.name, role: rackRole(d.name), items: [], c: d.c };
      b.racks.push(rk); racks.push(rk);
    }));
    const access = b.racks.filter(r => r.role === 'ACCESS');
    const rackFor = f => access.find(r => nrm(r.name).includes(nrm(f.name))) || access[0] || b.racks[0] || null;

    // --- koncové zariadenia a ich porty
    b.floors.forEach(f => {
      let eps = f.devices.filter(d => TYPES[d.kind]);
      f.rack = rackFor(f);
      if (!f.rack) { if (eps.length) issues.push(`${b.name} ${f.name}: chýba rack – káble sa nedajú navrhnúť.`); return; }
      // poradie: podľa VLAN (súvislé rozsahy portov pre Packet Tracer), potom miestnosť a poloha
      const vlanOrder = k => TYPES[k].vlan;
      const roomIdx = d => d.room ? f.rooms.indexOf(d.room) : 999;
      eps.sort((a, b2) => vlanOrder(a.kind) - vlanOrder(b2.kind) || roomIdx(a) - roomIdx(b2) || a.c.y - b2.c.y || a.c.x - b2.c.x);
      f.endpoints = eps;
    });

    // --- obsah rackov + porty
    const swCount = {};
    b.racks.forEach(rk => {
      const floorsHere = b.floors.filter(f => f.rack === rk && f.endpoints && f.endpoints.length);
      const items = rk.items;
      if (rk.role === 'CORE') {
        items.push({ kind: 'router', label: `R-${b.code}1`, model: 'Cisco ISR 4331 (internet + VPN brána)', ports: ['Gi0/0/0', 'Gi0/0/1', 'Gi0/0/2'] });
        items.push({ kind: 'mgr', label: 'Organizér' });
        items.push({ kind: 'core', label: `CORE-${b.code}`, model: 'Cisco 3650-24PS', ports: 24 });
        items.push({ kind: 'mgr', label: 'Organizér' });
        items.push({ kind: 'server', label: `SRV-${b.code}`, model: 'Server – DHCP pobočky' });
        items.push({ kind: 'server', label: 'SRV-BACKUP', model: 'Server – zálohy dát a konfigurácií' });
        items.push({ kind: 'nvr', label: `NVR-${b.code}`, model: 'NVR – záznamník kamier' });
        items.push({ kind: 'wlc', label: `WLC-${b.code}`, model: 'Cisco WLC 3504 – Wi-Fi kontrolér' });
      } else if (rk.role === 'DIST') {
        items.push({ kind: 'core', label: `DIST-${b.code}`, model: 'Cisco 3650-24PS', ports: 24 });
        items.push({ kind: 'mgr', label: 'Organizér' });
        items.push({ kind: 'server', label: `SRV-${b.code}`, model: 'Server – DHCP pobočky' });
        items.push({ kind: 'nvr', label: `NVR-${b.code}`, model: 'NVR – záznamník kamier' });
        items.push({ kind: 'wlc', label: `WLC-${b.code}`, model: 'Cisco WLC 3504 – Wi-Fi kontrolér' });
      } else if (rk.role === 'ROUTER') {
        items.push({ kind: 'modem', label: `ONT-${b.code}`, model: 'Prípojka ISP (ONT / modem poskytovateľa)' });
        items.push({ kind: 'router', label: `R-${b.code}1`, model: 'Cisco ISR 4331 (internet + VPN brána)', ports: ['Gi0/0/0', 'Gi0/0/1', 'Gi0/0/2'] });
        items.push({ kind: 'modem', label: `LTE-${b.code}`, model: 'LTE modem – záložné pripojenie' });
      }
      floorsHere.forEach(f => {
        const per = S.portsPerSwitch - S.reservePorts;
        // PC za telefónom: kábel má len telefón, PC je pripojené do telefónu
        const cabled = f.endpoints.filter(d => !(S.pcViaPhone && d.kind === 'PC' && d.viaPhone));
        const n = Math.max(1, Math.ceil(cabled.length / per));
        const sws = [];
        for (let k = 1; k <= n; k++) {
          // v Packet Traceri je na podlažie jeden switch (ACC-A-0) a zastupuje všetky skutočné (ACC-A-0-1, -2 …)
          const pt = `ACC-${b.code}-${f.index}`;
          const sw = { kind: 'sw', label: `${pt}-${k}`, pt, ptMain: k === 1, model: 'Cisco 3560-24PS (PoE)', ports: S.portsPerSwitch, floor: f, portMap: {}, idx: swCount[b.code] = (swCount[b.code] || 0) + 1 };
          const pp = { kind: 'pp', label: `PP-${f.code}-${k}`, model: 'Patch panel 24× Cat6', ports: 24, sw, portMap: sw.portMap };
          items.push(pp, { kind: 'mgr', label: 'Organizér' }, sw);
          sws.push(sw);
        }
        // rovnomerné rozdelenie (každý switch rovnako zaťažený, rezerva na každom)
        const perSw = Math.ceil(cabled.length / n);
        cabled.forEach((d, i) => {
          const sw = sws[Math.floor(i / perSw)];
          const port = (i % perSw) + 1;
          sw.portMap[port] = d;
          d.sw = sw; d.port = port;
        });
        f.switches = sws;
      });
      // napájanie dole
      items.push({ kind: 'pdu', label: 'PDU', model: 'Rozvodný panel 230 V' });
      items.push({ kind: 'ups', label: 'UPS', model: rk.role === 'CORE' || rk.role === 'DIST' ? 'UPS 3000 VA' : 'UPS 1500 VA', size: 2 });
      // U pozície: zhora, napájanie odspodu
      let u = 42;
      items.filter(it => it.kind !== 'ups' && it.kind !== 'pdu').forEach(it => { it.size = it.size || 1; it.u = u; u -= it.size; });
      const ups = items.find(it => it.kind === 'ups'); ups.u = 1; // U1–U2
      const pdu = items.find(it => it.kind === 'pdu'); pdu.size = 1; pdu.u = 3;
      rk.usedU = items.reduce((s, it) => s + (it.size || 1), 0);
      if (u < 3) issues.push(`${rk.name}: obsah sa nezmestí do 42U.`);
    });

    // --- trasy káblov
    b.floors.forEach(f => {
      if (!f.rack || !f.endpoints) return;
      const rackFloor = f.rack.floor;
      const chain = riserChain(b, f, rackFloor);
      f.endpoints.forEach((d, i) => {
        const t = TYPES[d.kind];
        let outlet;
        if (t.mount === 'ceiling' || t.mount === 'point' || !d.room) outlet = { ...d.c, kind: t.mount === 'ceiling' ? 'strop' : 'bod' };
        else outlet = { ...wallPoint(d.c, d.room), kind: 'stena' };
        outlet.h = t.mount === 'ceiling' ? S.suspH : d.kind === 'TV' ? 1.6 : d.kind === 'ACS' ? 1.1 : S.outletH;
        outlet.id = `Z-${f.code}-${pad(i + 1, 3)}`;
        const segs = routeSegments({ b, f, rackFloor, outlet, rack: f.rack, chain });
        const horiz = segs.reduce((s, sg) => s + plen(sg.pts), 0);
        const vert = (S.trayH - outlet.h) + (f.index - rackFloor.index) * S.floorH + (S.trayH - S.rackTop);
        const length = Math.ceil((horiz + vert + S.slackOutlet + S.slackRack) * 2) / 2;
        const cable = {
          id: outlet.id, building: b, floor: f, device: d, type: d.kind, group: t.group, vlan: t.vlan, poe: !!t.poe,
          label: `${d.kind}-${f.code}-${pad(f.endpoints.filter((e, j) => j <= i && e.kind === d.kind).length, 2)}`,
          room: d.room ? d.room.name : 'chodba', outlet, segs, horiz: r1(horiz), vert: r1(vert), length,
          ok: length <= S.maxLink, rack: f.rack, sw: d.sw, port: d.port,
          swPort: d.sw ? `Fa0/${d.port}` : '—', pp: d.sw ? `PP-${f.code}-${d.sw.label.split('-').pop()}` : '—', ppPort: d.sw ? pad(d.port, 2) : '—'
        };
        d.cable = cable;
        cables.push(cable);
      });
    });
  });

  // --- uplinky a optika
  buildings.forEach(b => {
    const core = b.racks.flatMap(r => r.items).find(it => it.kind === 'core');
    if (!core) return;
    // Porty core switcha sú v poradí ako v zozname pre Packet Tracer: (router), prvý switch
    // každého podlažia, servery, NVR, WLC; ďalšie skutočné switche idú až za ne.
    let next = 1;
    const coreRack = b.racks.find(r => r.items.includes(core));
    const all = b.racks.flatMap(r => r.items);
    const rtr = all.find(it => it.kind === 'router');
    const routerRack = b.racks.find(r => r.role === 'ROUTER');
    const patch = r => r === coreRack ? 'patch Cat6 0,5 m' : 'patch Cat6 2 m (vedľajší rack)';
    const toCore = (it, ap, extra) => links.push({ a: it.label, ap, b: core.label, bp: `Gi1/0/${next++}`, building: b, ...extra });
    if (rtr) {
      links.push({ a: rtr.label, ap: 'Gi0/0/0 (WAN)', b: `ISP ${b.code} (internet)`, bp: '—', medium: routerRack ? 'prípojka od poskytovateľa (ONT v racku)' : 'prípojka od poskytovateľa', building: b, pt: 'priamy kábel do ISP', note: 'hlavné pripojenie, cez neho ide VPN tunel' });
      const lan = { medium: patch(b.racks.find(r => r.items.includes(rtr))), pt: 'priamy kábel', note: 'LAN pobočky' };
      if (routerRack) links.push({ a: rtr.label, ap: 'Gi0/0/1 (LAN)', b: core.label, bp: 'Gi1/0/24', building: b, ...lan });
      else toCore(rtr, 'Gi0/0/1 (LAN)', lan);
    }
    const access = b.racks.filter(r => r.role === 'ACCESS').flatMap(r => r.items.filter(it => it.kind === 'sw').map(sw => ({ sw, r })))
      .sort((x, y) => x.sw.floor.index - y.sw.floor.index);
    const uplink = ({ sw, r }) => toCore(sw, 'Gi0/1', { medium: patch(r), pt: sw.ptMain ? `${sw.pt}, krížený kábel` : `nekresliť, zastupuje ho ${sw.pt}`, note: 'uplink (trunk)' });
    access.filter(x => x.sw.ptMain).forEach(uplink);
    all.filter(it => it.kind === 'server').forEach(it => toCore(it, 'Fa0', { medium: patch(coreRack), pt: 'priamy kábel', note: it.model.replace(/^Server – /, '') }));
    all.filter(it => it.kind === 'nvr').forEach(it => toCore(it, 'Fa0', { medium: patch(coreRack), pt: 'priamy kábel', note: 'záznam kamier' }));
    all.filter(it => it.kind === 'wlc').forEach(it => toCore(it, 'Gi1', { medium: patch(coreRack), pt: 'priamy kábel', note: 'riadi Wi-Fi AP pobočky' }));
    access.filter(x => !x.sw.ptMain).forEach(uplink);
    const lte = all.find(it => it.kind === 'modem' && /^LTE/.test(it.label));
    if (rtr && lte) links.push({ a: rtr.label, ap: 'Gi0/0/2 (WAN 2)', b: lte.label, bp: '—', medium: 'patch Cat6 0,5 m (modem v racku)', building: b, pt: 'nie je v zozname', note: 'záložné pripojenie – pri výpadku ISP ide VPN cez LTE' });
  });
  // pobočky na rôznych adresách: prípojka ISP v každej budove + VPN tunel medzi routrami
  const wans = [];
  const routerOf = b => { const rr = b.racks.find(r => r.role === 'ROUTER') || b.racks.find(r => r.role === 'CORE'); const it = rr && rr.items.find(x => x.kind === 'router'); return rr && it ? { rack: rr, router: it } : null; };
  buildings.forEach(b => {
    const ro = routerOf(b); if (!ro) return;
    const fl = ro.rack.floor, inp = fl.devices.find(d => d.kind === 'ISP_IN');
    if (!inp) return;
    const q = ro.rack.c;
    const pts = cleanPts([inp.c, { x: inp.c.x, y: q.y }, { x: q.x, y: q.y }]);
    wans.push({ id: `wan-${b.code}`, building: b, floor: fl, pts, router: ro.router.label, length: Math.ceil(plen(pts) + 2 * (S.trayH - S.rackTop) + 3) });
  });
  const coreB = buildings.find(b => b.racks.some(r => r.role === 'CORE'));
  const vpns = [];
  if (coreB) buildings.filter(b => b !== coreB).forEach(b => {
    const ra = routerOf(coreB), rb = routerOf(b);
    if (!ra || !rb) return;
    vpns.push({ from: ra.router.label, to: rb.router.label, a: coreB, b });
    links.push({ a: ra.router.label, ap: 'Gi0/0/0 (WAN)', b: rb.router.label, bp: 'Gi0/0/0 (WAN)', medium: 'IPsec VPN tunel cez internet (nie kábel)', building: coreB, both: true, pt: 'bez kábla', note: `site-to-site ${coreB.name} ↔ ${b.name}, len pre zamestnancov` });
  });

  // --- súhrn
  const bom = [
    ['Kábel Cat6 U/UTP (inštalačný)', `${Math.round(cables.reduce((s, c) => s + c.length, 0))} m`, `${Math.ceil(cables.reduce((s, c) => s + c.length, 0) / 305)} × box 305 m`],
    ['Pripojenie na internet (ISP)', `${buildings.filter(b => routerOf(b)).length} lokality`, 'každá pobočka vlastné, VPN tunel medzi nimi'],
    ['Router Cisco ISR 4331 (VPN brána)', `${racks.flatMap(r => r.items).filter(it => it.kind === 'router').length} ks`, ''],
    ['LTE modem (záložné pripojenie)', `${racks.flatMap(r => r.items).filter(it => it.kind === 'modem' && /^LTE/.test(it.label)).length} ks`, ''],
    ['Zásuvka RJ45 Cat6 (stena)', `${cables.filter(c => c.outlet.kind === 'stena').length} ks`, ''],
    ['Stropný bod RJ45 (AP, kamery)', `${cables.filter(c => c.outlet.kind === 'strop').length} ks`, ''],
    ['Bod RJ45 pri dverách / turnikete', `${cables.filter(c => c.outlet.kind === 'bod').length} ks`, ''],
    ['Switch Cisco 3560-24PS (PoE)', `${racks.flatMap(r => r.items).filter(it => it.kind === 'sw').length} ks`, 'access'],
    ['Server (DHCP, zálohy)', `${racks.flatMap(r => r.items).filter(it => it.kind === 'server').length} ks`, ''],
    ['NVR (záznam kamier)', `${racks.flatMap(r => r.items).filter(it => it.kind === 'nvr').length} ks`, ''],
    ['Wi-Fi kontrolér Cisco WLC 3504', `${racks.flatMap(r => r.items).filter(it => it.kind === 'wlc').length} ks`, ''],
    ['Patch panel 24× Cat6', `${racks.flatMap(r => r.items).filter(it => it.kind === 'pp').length} ks`, ''],
    ['Patch kábel 0,5 m (PP → switch)', `${cables.length} ks`, ''],
    ['Patch kábel 2–3 m (zásuvka → zariadenie)', `${cables.filter(c => c.outlet.kind !== 'strop').length} ks`, '']
  ];

  return { settings: S, buildings, racks, cables, links, wans, vpns, issues, bom };
}

/**
 * Pozície stúpačky pre kábel z podlažia f do racku na podlaží rackFloor.
 * Na každom podlaží hľadá blok „Stúpačka <názov podlažia f>“ (aj „(prechod)“);
 * ak na podlaží chýba, použije polohu z najbližšieho nižšieho podlažia.
 */
function riserChain(b, f, rackFloor) {
  const chain = {};
  if (f.index <= rackFloor.index) return chain;
  const want = nrm(f.name);
  const find = fl => fl.devices.find(d => d.kind === 'RISER' && nrm(d.name).includes(want));
  for (let i = rackFloor.index; i <= f.index; i++) {
    const fl = b.floors[i];
    const d = find(fl);
    chain[i] = d ? { x: d.c.x, y: d.c.y, dev: d } : (chain[i - 1] ? { x: chain[i - 1].x, y: chain[i - 1].y, dev: chain[i - 1].dev } : { x: rackFloor.rack.c.x, y: rackFloor.rack.c.y });
  }
  return chain;
}

/** Úseky trasy kábla (po podlažiach), každý s bodmi v cm. */
function routeSegments({ b, f, rackFloor, outlet, rack, chain }) {
  const segs = [];
  const T = f.trunkY;
  const toRack = P => {
    const Y = rack.c.y + 70;   // pod rackmi, pri čelnej strane
    return [P, { x: P.x, y: Y }, { x: rack.c.x, y: Y }, rack.c];
  };
  if (f === rackFloor) {
    segs.push({ floor: f, kind: 'horiz', pts: cleanPts([outlet, { x: outlet.x, y: T }, { x: rack.c.x, y: T }, rack.c]) });
    return segs;
  }
  for (let i = f.index; i >= rackFloor.index; i--) {
    const fl = b.floors[i];
    const here = chain[i];
    let pts = i === f.index ? [outlet, { x: outlet.x, y: T }, { x: here.x, y: T }, { x: here.x, y: here.y }] : [{ x: here.x, y: here.y }];
    let kind = i === f.index ? 'horiz' : 'pass';
    if (i > rackFloor.index) {
      const nxt = chain[i - 1];
      if (Math.abs(nxt.x - here.x) + Math.abs(nxt.y - here.y) > 1) {
        // posunutá stúpačka: vodorovný prechod v žľabe na tomto podlaží
        pts = pts.concat([{ x: nxt.x, y: here.y }, { x: nxt.x, y: nxt.y }]);
        if (kind === 'pass') kind = 'shift';
      }
    } else {
      pts = toRack(pts[pts.length - 1]);
      kind = 'riser';
    }
    segs.push({ floor: fl, kind, pts: cleanPts(pts), from: f, riser: here });
  }
  return segs;
}
