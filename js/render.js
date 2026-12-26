/**
 * Enterprise Network CAD - Primitive Block Render Engine
 * Page 1: 2D Floorplanner
 */

function toTransparentRoomColor(colorStr, alpha = 0.22) {
  if (!colorStr) return `rgba(67, 56, 202, ${alpha})`;

  const rgbMatch = colorStr.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
  if (rgbMatch) {
    return `rgba(${rgbMatch[1]}, ${rgbMatch[2]}, ${rgbMatch[3]}, ${alpha})`;
  }

  const hexMatch = colorStr.replace('#', '');
  if (hexMatch.length === 6) {
    const r = parseInt(hexMatch.substring(0, 2), 16);
    const g = parseInt(hexMatch.substring(2, 4), 16);
    const b = parseInt(hexMatch.substring(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  return colorStr;
}

// Prevedie farbu na [r,g,b]
function parseRoomRgb(colorStr) {
  if (!colorStr) return [67, 56, 202];
  const m = colorStr.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
  if (m) return [+m[1], +m[2], +m[3]];
  const h = colorStr.replace('#', '');
  if (h.length === 6) return [parseInt(h.substr(0, 2), 16), parseInt(h.substr(2, 2), 16), parseInt(h.substr(4, 2), 16)];
  return [67, 56, 202];
}

// Biele / takmer biele miestnosti by na svetlom plátne zanikli -> neutrálna sivá
function isLightRoomColor(colorStr) {
  const [r, g, b] = parseRoomRgb(colorStr);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.85;
}

function roomBaseRgb(colorStr) {
  return isLightRoomColor(colorStr) ? [100, 116, 139] : parseRoomRgb(colorStr);
}

function themeNumber(name, fallback) {
  const v = parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name));
  return isNaN(v) ? fallback : v;
}

// Dvere s čítačkou: jeden prvok (dvere) + malá ikonka čítačky na vonkajšej strane
function isReaderDoor(d) {
  const text = `${d.name || ''} ${d.model || ''}`.toLowerCase();
  return d.model === 'Door-BCU' || d.model === 'Door2-BCU' || (/dvere|door/.test(text) && /[cč][ií]ta[cč]k|bcu/.test(text));
}

function isGlassWall(d) {
  return d.category === 'glass' || /sklen|z[aá]bradl/i.test(d.name || '');
}

// Strana, kde je čítačka (vonkajšia strana dverí): top / bottom / left / right
function readerSideOf(d) {
  const horizontal = (d.w || 40) >= (d.h || 40);
  const sides = horizontal ? ['bottom', 'top'] : ['right', 'left'];
  return sides.includes(d.readerSide) ? d.readerSide : sides[0];
}

// Po presune/otočení: čítačka ide na stranu mimo miestnosti (do chodby), ak sa to dá jednoznačne určiť
function autoReaderSide(floor, d) {
  if (!floor || !isReaderDoor(d) || d.readerManual) return; // stranu zvolenú ručne nemeníme
  const w = d.w || 40, h = d.h || 40, cx = d.x + w / 2, cy = d.y + h / 2, o = 30;
  const inRoom = (x, y) => (floor.rooms || []).some(r => x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h);
  const [a, b] = w >= h ? [['top', cx, cy - o], ['bottom', cx, cy + o]] : [['left', cx - o, cy], ['right', cx + o, cy]];
  const ia = inRoom(a[1], a[2]), ib = inRoom(b[1], b[2]);
  if (ia !== ib) d.readerSide = ia ? b[0] : a[0];
}

function createReaderBadge(d) {
  const side = readerSideOf(d);
  const badge = document.createElement('div');
  badge.className = `door-reader-badge side-${side}`;
  badge.title = 'Čítačka kariet (BCU) – vonkajšia strana';
  badge.innerHTML = (typeof getDeviceIconSvg === 'function' && getDeviceIconSvg({ name: 'BCU čítačka' }, 11)) || '🎴';
  return badge;
}

function renderAll() {
  renderTabs();
  renderCanvasElements();
  renderWallCanvas();
  renderBom();
  updateFooterAndSize();
}

// Panel „Vybraný prvok“ v ľavom paneli: premenovanie vybraného prvku / miestnosti
function findSelectedItem() {
  const floor = getActiveFloor();
  if (!floor || appState.selectedIds.length !== 1) return null;
  const id = appState.selectedIds[0];
  const d = (floor.devices || []).find(x => x.id === id);
  if (d) return { item: d, type: 'device' };
  const r = (floor.rooms || []).find(x => x.id === id);
  if (r) return { item: r, type: 'room' };
  return null;
}

function renderSelectionPanel() {
  const empty = document.getElementById('selEmpty');
  const editor = document.getElementById('selEditor');
  const input = document.getElementById('selNameInput');
  const info = document.getElementById('selInfo');
  const flipBtn = document.getElementById('flipReaderBtn');
  if (!empty || !editor || !input) return;

  const sel = findSelectedItem();
  if (!sel) {
    editor.style.display = 'none';
    empty.style.display = '';
    empty.innerText = appState.selectedIds.length > 1
      ? `Vybraných ${appState.selectedIds.length} prvkov. Na premenovanie vyber jeden.`
      : 'Klikni na prvok alebo miestnosť. Dvojklik = premenovať.';
    return;
  }
  empty.style.display = 'none';
  editor.style.display = 'flex';
  if (document.activeElement !== input || input.dataset.id !== String(sel.item.id)) {
    input.value = sel.item.name || '';
  }
  input.dataset.id = String(sel.item.id);
  const it = sel.item;
  if (info) {
    info.innerText = sel.type === 'room'
      ? `Miestnosť · ${(it.w / 100).toFixed(2)} × ${(it.h / 100).toFixed(2)} m`
      : `Prvok · ${((it.w || 40) / 100).toFixed(2)} × ${((it.h || 40) / 100).toFixed(2)} m · ${(it.x / 100).toFixed(1)} m, ${(it.y / 100).toFixed(1)} m`;
  }
  if (flipBtn) flipBtn.style.display = sel.type === 'device' && isReaderDoor(it) ? '' : 'none';
}

function renderTabs() {
  const bContainer = document.getElementById('buildingTabsContainer');
  const fContainer = document.getElementById('floorTabsContainer');

  if (bContainer) {
    bContainer.innerHTML = '';
    appState.buildings.forEach(b => {
      const btn = document.createElement('button');
      btn.className = `tab-btn ${b.id === appState.activeBuildingId ? 'active' : ''}`;
      btn.innerText = b.name;
      btn.onclick = () => {
        appState.activeBuildingId = b.id;
        appState.activeFloorId = b.floors[0].id;
        appState.selectedIds = [];
        renderAll();
      };
      bContainer.appendChild(btn);
    });
  }

  if (fContainer) {
    fContainer.innerHTML = '';
    const activeB = getActiveBuilding();
    if (activeB) {
      activeB.floors.forEach(f => {
        const btn = document.createElement('button');
        btn.className = `tab-btn ${f.id === appState.activeFloorId ? 'active' : ''}`;
        btn.innerText = f.name;
        btn.onclick = () => {
          appState.activeFloorId = f.id;
          appState.selectedIds = [];
          renderAll();
        };
        fContainer.appendChild(btn);
      });
    }
  }
}

function renderCanvasElements() {
  const canvas = document.getElementById('canvas');
  if (!canvas) return;

  const elements = canvas.querySelectorAll('.room-element, .device-element, .ghost-element, .wifi-range');
  elements.forEach(el => el.remove());

  const floor = getActiveFloor();
  if (!floor) return;

  // 1. Podlažie pod (nekliknuteľný podklad: miestnosti aj prvky)
  if (appState.showGhostFloor) {
    const ghostF = getGhostFloor();
    if (ghostF) {
      (ghostF.rooms || []).forEach(r => {
        const [gr, gg, gb] = roomBaseRgb(r.color);
        const gEl = document.createElement('div');
        gEl.className = 'room-element ghost-element ghost-room';
        gEl.style.left = r.x + 'px';
        gEl.style.top = r.y + 'px';
        gEl.style.width = r.w + 'px';
        gEl.style.height = r.h + 'px';
        gEl.style.backgroundColor = `rgba(${gr}, ${gg}, ${gb}, ${themeNumber('--ghost-room-alpha', 0.07)})`;
        gEl.style.borderColor = `rgba(${gr}, ${gg}, ${gb}, 0.7)`;
        const label = document.createElement('div');
        label.className = 'ghost-label';
        label.innerText = `↓ ${r.name}`;
        gEl.appendChild(label);
        canvas.appendChild(gEl);
      });
      (ghostF.devices || []).forEach(d => {
        const dw = d.w || 40;
        const dh = d.h || 40;
        const gEl = document.createElement('div');
        gEl.className = 'ghost-element ghost-device';
        gEl.style.left = d.x + 'px';
        gEl.style.top = d.y + 'px';
        gEl.style.width = dw + 'px';
        gEl.style.height = dh + 'px';
        gEl.title = `${d.name} (podlažie pod)`;
        const size = Math.max(10, Math.min(20, Math.round(Math.min(dw, dh) * 0.6)));
        const svg = typeof getDeviceIconSvg === 'function' ? getDeviceIconSvg(d, size) : null;
        gEl.innerHTML = svg || `<span style="font-size:${size - 2}px;opacity:.7">${d.icon || '📦'}</span>`;
        canvas.appendChild(gEl);
      });
    }
  }

  // 2. Rooms
  floor.rooms = floor.rooms || [];
  floor.rooms.forEach(r => {
    const isSelected = appState.selectedIds.includes(r.id);
    const isGrouped = Boolean(r.groupId);

    const roomEl = document.createElement('div');
    roomEl.className = `room-element ${isSelected ? 'selected' : ''} ${isGrouped ? 'grouped' : ''}`;
    roomEl.dataset.id = r.id;
    roomEl.dataset.type = 'room';
    roomEl.style.left = r.x + 'px';
    roomEl.style.top = r.y + 'px';
    roomEl.style.width = r.w + 'px';
    roomEl.style.height = r.h + 'px';
    const [cr, cg, cb] = roomBaseRgb(r.color);
    if (isLightRoomColor(r.color)) {
      // Biela miestnosť: v svetlom režime naozaj biela (plátno je jemne sivé), v tmavom svetlosivý nádych
      roomEl.classList.add('room-white');
    } else {
      roomEl.style.backgroundColor = `rgba(${cr}, ${cg}, ${cb}, ${themeNumber('--room-fill-alpha', 0.16)})`;
    }
    if (r.borderColor) roomEl.style.borderColor = r.borderColor;
    else if (!isLightRoomColor(r.color)) roomEl.style.borderColor = `rgba(${cr}, ${cg}, ${cb}, ${themeNumber('--room-border-alpha', 0.75)})`;

    const headerBadge = document.createElement('div');
    headerBadge.className = 'room-header-badge';

    const titleDiv = document.createElement('div');
    titleDiv.className = 'room-title';
    titleDiv.innerHTML = `<span>${r.icon || '🏢'}</span> ${r.name}${isGrouped ? ' 🔗' : ''}`;

    const dimDiv = document.createElement('div');
    dimDiv.className = 'room-dimensions';
    dimDiv.innerText = `${(r.w / 100).toFixed(2)}m × ${(r.h / 100).toFixed(2)}m`;

    headerBadge.appendChild(titleDiv);
    headerBadge.appendChild(dimDiv);
    roomEl.appendChild(headerBadge);

    const resizeHandle = document.createElement('div');
    resizeHandle.className = 'room-resize-handle';
    resizeHandle.dataset.id = r.id;
    resizeHandle.title = 'Potiahni pre zmenu veľkosti miestnosti (krok 50 cm)';
    roomEl.appendChild(resizeHandle);

    canvas.appendChild(roomEl);
  });

  renderWifiRanges(canvas, floor);

  // 3. Primitive Blocks (Zariadenia, dvere, nábytok ako jednoduché bloky)
  floor.devices = floor.devices || [];
  floor.devices.forEach(d => {
    const dw = d.w || 40;
    const dh = d.h || 40;
    const catClass = d.category ? `cat-${d.category}` : 'cat-endpoint';

    const devEl = document.createElement('div');
    devEl.className = `device-element ${catClass} ${appState.selectedIds.includes(d.id) ? 'selected' : ''}`;
    devEl.dataset.id = d.id;
    devEl.dataset.type = 'device';
    devEl.style.left = d.x + 'px';
    devEl.style.top = d.y + 'px';
    devEl.style.width = dw + 'px';
    devEl.style.height = dh + 'px';
    devEl.title = `${d.name} (${dw}×${dh} cm)`;

    const inner = document.createElement('div');
    inner.className = 'device-inner';

    const glass = isGlassWall(d);
    if (glass) devEl.classList.add('cat-glass');
    const iconSize = Math.max(10, Math.min(24, Math.round(Math.min(dw, dh) * 0.7)));
    const svg = glass ? null : (typeof getDeviceIconSvg === 'function' ? getDeviceIconSvg(d, iconSize) : null);
    if (glass) {
      // sklenená stena: bez ikony, len tenký priesvitný pás
    } else if (svg) {
      inner.innerHTML = svg;
    } else {
      const icon = document.createElement('span');
      icon.className = 'device-icon';
      icon.innerText = d.icon || '📦';
      inner.appendChild(icon);
    }

    devEl.appendChild(inner);
    if (isReaderDoor(d)) {
      // oranžový pruh aj ikona dverí sa otáčajú podľa strany s čítačkou
      devEl.classList.add('reader-door', `reader-${readerSideOf(d)}`);
      devEl.appendChild(createReaderBadge(d));
    }

    const devResize = document.createElement('div');
    devResize.className = 'device-resize-handle';
    devResize.dataset.id = d.id;
    devResize.title = 'Potiahni pre zmenu veľkosti bloku (krok 10 cm)';
    devEl.appendChild(devResize);

    if (appState.showLabels) {
      const labelBadge = document.createElement('div');
      labelBadge.className = 'device-badge-label';
      labelBadge.innerText = d.name;
      devEl.appendChild(labelBadge);
    }

    if (appState.showDims) {
      const dimsBadge = document.createElement('div');
      dimsBadge.className = 'device-badge-dims';
      dimsBadge.innerText = `${(dw / 100).toFixed(2)}m×${(dh / 100).toFixed(2)}m`;
      devEl.appendChild(dimsBadge);
    }

    canvas.appendChild(devEl);
  });
}

// Dosah Wi-Fi AP: kruh ≈ 5 m (500 px) okolo stredu každého AP na aktuálnom podlaží
const WIFI_RANGE_PX = 500;
function renderWifiRanges(canvas, floor) {
  if (!appState.showWifiRange) return;
  (floor.devices || []).forEach(d => {
    if (typeof getDeviceIconKey !== 'function' || getDeviceIconKey(d) !== 'wifi') return;
    const cx = d.x + (d.w || 40) / 2;
    const cy = d.y + (d.h || 40) / 2;
    const el = document.createElement('div');
    el.className = 'wifi-range';
    el.style.left = (cx - WIFI_RANGE_PX) + 'px';
    el.style.top = (cy - WIFI_RANGE_PX) + 'px';
    el.style.width = el.style.height = (2 * WIFI_RANGE_PX) + 'px';
    canvas.appendChild(el);
  });
}

function renderWallCanvas() {
  const drawCanvas = document.getElementById('draw-layer');
  if (!drawCanvas) return;
  const ctx = drawCanvas.getContext('2d');
  ctx.clearRect(0, 0, drawCanvas.width, drawCanvas.height);

  const floor = getActiveFloor();
  if (floor && floor.drawData) {
    const img = new Image();
    img.onload = () => {
      ctx.drawImage(img, 0, 0);
    };
    img.src = floor.drawData;
  }
}

function renderBom() {
  const bomList = document.getElementById('bomList');
  if (!bomList) return;

  const floor = getActiveFloor();
  if (!floor) return;

  const counts = {};
  (floor.devices || []).forEach(d => {
    const label = d.name || 'Blok';
    counts[label] = (counts[label] || 0) + 1;
  });

  let html = '';
  for (const [name, count] of Object.entries(counts)) {
    html += `
      <div class="bom-row">
        <span>${name}:</span>
        <span class="count">${count}x</span>
      </div>
    `;
  }

  if (Object.keys(counts).length === 0) {
    html = '<div style="color:var(--text-muted);font-size:10px;">Žiadne bloky na podlaží</div>';
  }

  bomList.innerHTML = html;
}

function updateFooterAndSize() {
  const floor = getActiveFloor();

  const rCount = document.getElementById('roomCount');
  const dCount = document.getElementById('devCount');
  const sCount = document.getElementById('selectedCount');
  const sizeDisplay = document.getElementById('canvasSizeDisplay');

  if (rCount && floor) rCount.innerText = `Miestnosti: ${floor.rooms ? floor.rooms.length : 0}`;
  if (dCount && floor) dCount.innerText = `Bloky: ${floor.devices ? floor.devices.length : 0}`;
  if (sCount) sCount.innerText = `Vybrané: ${appState.selectedIds.length}`;
  if (sizeDisplay) sizeDisplay.innerText = `Plocha: ${appState.canvasWidthMeter}m × ${appState.canvasHeightMeter}m`;
  renderSelectionPanel();
}
