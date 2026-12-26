/**
 * Enterprise Network CAD - Main Controller
 * Page 1: 2D Primitive Block Floorplanner
 * Mierka: 100 px = 1 m (Miestnosti krok 50 px = 50 cm, Bloky krok 10 px = 10 cm)
 */

const ROOM_SNAP = 50;   // 50 cm
const DEVICE_SNAP = 10; // 10 cm

let dragStartMouseX = 0;
let dragStartMouseY = 0;
let dragInitialPositions = [];
let isDraggingSelection = false;

let resizedRoom = null;
let resizedDevice = null;

let isSelectingBox = false;
let selBoxStartX = 0;
let selBoxStartY = 0;

let isWallDrawing = false;
let wallLastX = 0;
let wallLastY = 0;

document.addEventListener('DOMContentLoaded', () => {
  // Svetlý / tmavý režim
  const themeBtn = document.getElementById('themeToggleBtn');
  const applyThemeLabel = () => {
    if (!themeBtn) return;
    const dark = document.documentElement.dataset.theme === 'dark';
    themeBtn.innerText = dark ? '☀️ Svetlý režim' : '🌙 Tmavý režim';
  };
  if (themeBtn) {
    applyThemeLabel();
    themeBtn.onclick = () => {
      const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      document.documentElement.dataset.theme = next;
      try { localStorage.setItem('fp-theme', next); } catch (e) {}
      applyThemeLabel();
      renderAll();
    };
  }
  setupHeaderEvents();
  setupCanvasEvents();
  setupSidebarEvents();
  setupKeyboardShortcuts();
  setupRenameEvents();
  loadDesign();
  setupAutosave();
});

// Návrh: uložený v prehliadači, inak aktuálny z webu (js/design.js)
let savedSnapshot = null; // naposledy uložený stav; null = ešte sa načítava

function designPayload() {
  return {
    version: "2D-Rooms-Devices-v1",
    canvasWidthMeter: appState.canvasWidthMeter,
    canvasHeightMeter: appState.canvasHeightMeter,
    buildings: appState.buildings
  };
}

function showDesign(json) {
  initAppState(json);
  applyCanvasDimensions(appState.canvasWidthMeter, appState.canvasHeightMeter);
  renderAll();
  savedSnapshot = JSON.stringify(designPayload());
}

function showDesignSource(text) {
  const el = document.getElementById('designSource');
  if (el) el.innerText = 'Návrh: ' + text;
}

async function loadDesign() {
  savedSnapshot = null;
  const res = await FPDesign.load();
  showDesign(res.data);
  showDesignSource(res.data ? FPDesign.describe(res) : 'ukážka (návrh z webu sa nenačítal)');
}

function autosave() {
  if (savedSnapshot === null) return;
  const now = JSON.stringify(designPayload());
  if (now === savedSnapshot) return;
  savedSnapshot = now;
  const ok = FPDesign.save(designPayload(), { edited: true });
  showDesignSource(ok ? 'zmeny uložené v prehliadači' : '⚠ zmeny sa nedajú uložiť v prehliadači, použi Export JSON');
}

function setupAutosave() {
  setInterval(autosave, 1500);
  window.addEventListener('pagehide', autosave);
}

// Premenovanie: dvojklik na prvok/miestnosť alebo pole „Názov“ v ľavom paneli
function setupRenameEvents() {
  const input = document.getElementById('selNameInput');
  const canvas = document.getElementById('canvas');
  const sidebar = document.getElementById('mainSidebar');

  if (input) {
    input.addEventListener('input', () => {
      const sel = findSelectedItem();
      if (!sel || String(sel.item.id) !== input.dataset.id) return;
      sel.item.name = input.value;
      renderCanvasElements();
      renderBom();
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === 'Escape') {
        const sel = findSelectedItem();
        if (sel && !sel.item.name.trim()) sel.item.name = sel.type === 'room' ? 'Miestnosť' : 'Blok';
        input.blur();
        renderAll();
      }
    });
    input.addEventListener('blur', () => {
      const sel = findSelectedItem();
      if (sel && !String(sel.item.name || '').trim()) {
        sel.item.name = sel.type === 'room' ? 'Miestnosť' : 'Blok';
        renderAll();
      }
    });
  }

  if (canvas) {
    // Prvky sa pri každom kliknutí prekreslia, takže natívny „dblclick“ sa nespustí.
    // Dvojklik preto rozpoznávame sami: dve kliknutia na ten istý prvok do 400 ms.
    let lastClickId = null;
    let lastClickTime = 0;
    canvas.addEventListener('mousedown', (e) => {
      if (appState.isDrawingWalls || e.shiftKey) return;
      if (e.target.closest('.room-resize-handle, .device-resize-handle')) return;
      const target = e.target.closest('.device-element, .room-element:not(.ghost-element)');
      const id = target ? parseInt(target.dataset.id, 10) : null;
      const now = Date.now();
      const isDouble = id !== null && id === lastClickId && now - lastClickTime < 400;
      lastClickId = id;
      lastClickTime = now;
      if (!isDouble) return;
      lastClickId = null;
      setTimeout(() => {
        appState.selectedIds = [id];
        if (sidebar) sidebar.classList.remove('collapsed');
        renderCanvasElements();
        updateFooterAndSize();
        if (input) { input.focus(); input.select(); }
      }, 0);
    }, true);
  }

  const flipBtn = document.getElementById('flipReaderBtn');
  if (flipBtn) {
    flipBtn.onclick = () => {
      const sel = findSelectedItem();
      if (!sel || !isReaderDoor(sel.item)) return;
      const opposite = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' };
      sel.item.readerSide = opposite[readerSideOf(sel.item)];
      sel.item.readerManual = true;
      renderCanvasElements();
    };
  }
}

function applyCanvasDimensions(widthM, heightM) {
  const wPx = Math.round(widthM * 100);
  const hPx = Math.round(heightM * 100);

  const canvas = document.getElementById('canvas');
  const drawCanvas = document.getElementById('draw-layer');
  const wInput = document.getElementById('canvasWidthMeter');
  const hInput = document.getElementById('canvasHeightMeter');

  if (wInput) wInput.value = widthM;
  if (hInput) hInput.value = heightM;

  if (canvas) {
    canvas.style.width = wPx + 'px';
    canvas.style.height = hPx + 'px';
  }

  if (drawCanvas) {
    drawCanvas.width = wPx;
    drawCanvas.height = hPx;
    renderWallCanvas();
  }

  updateFooterAndSize();
}

function setupHeaderEvents() {
  const toggleSidebarBtn = document.getElementById('toggleSidebarBtn');
  const sidebar = document.getElementById('mainSidebar');
  if (toggleSidebarBtn && sidebar) {
    toggleSidebarBtn.onclick = () => sidebar.classList.toggle('collapsed');
  }

  const addBuildingBtn = document.getElementById('addBuildingBtn');
  if (addBuildingBtn) {
    addBuildingBtn.onclick = () => {
      const input = document.getElementById('newBuildingInput');
      addBuilding(input ? input.value : '');
      if (input) input.value = '';
      renderAll();
    };
  }

  const deleteBuildingBtn = document.getElementById('deleteBuildingBtn');
  if (deleteBuildingBtn) {
    deleteBuildingBtn.onclick = () => {
      deleteActiveBuilding();
      renderAll();
    };
  }

  const addFloorBtn = document.getElementById('addCustomFloorBtn');
  if (addFloorBtn) {
    addFloorBtn.onclick = () => {
      const input = document.getElementById('newFloorInput');
      addFloor(input ? input.value : '');
      if (input) input.value = '';
      renderAll();
    };
  }

  const deleteFloorBtn = document.getElementById('deleteFloorBtn');
  if (deleteFloorBtn) {
    deleteFloorBtn.onclick = () => {
      deleteActiveFloor();
      renderAll();
    };
  }

  const exportJsonBtn = document.getElementById('exportJsonBtn');
  if (exportJsonBtn) {
    exportJsonBtn.onclick = () => {
      autosave();
      const payload = designPayload();
      const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(payload, null, 2));
      const downloadAnchor = document.createElement('a');
      downloadAnchor.setAttribute("href", dataStr);
      downloadAnchor.setAttribute("download", `CAD_2D_Podorys_${Date.now()}.json`);
      document.body.appendChild(downloadAnchor);
      downloadAnchor.click();
      downloadAnchor.remove();
      FPDesign.markExported();
    };
  }

  const loadWebBtn = document.getElementById('loadWebBtn');
  if (loadWebBtn) {
    loadWebBtn.onclick = () => {
      autosave();
      if (!FPDesign.confirmReplace()) return;
      FPDesign.clear();
      loadDesign();
    };
  }

  const importJsonBtn = document.getElementById('importJsonBtn');
  const importJsonInput = document.getElementById('importJsonInput');
  if (importJsonBtn && importJsonInput) {
    importJsonBtn.onclick = () => importJsonInput.click();
    importJsonInput.onchange = (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (event) => {
        try {
          const json = JSON.parse(event.target.result);
          if (!FPDesign.valid(json)) throw new Error('chýbajú budovy');
          autosave();
          if (!FPDesign.confirmReplace()) return;
          showDesign(json);
          const ok = FPDesign.save(designPayload(), { name: file.name, edited: false });
          showDesignSource(ok ? `uložený v prehliadači (${file.name})` : `${file.name} (nedá sa uložiť v prehliadači)`);
        } catch (err) {
          alert("Chybný JSON súbor!");
        }
      };
      reader.readAsText(file);
      importJsonInput.value = '';
    };
  }

  const exportImgBtn = document.getElementById('exportImgBtn');
  if (exportImgBtn) {
    exportImgBtn.onclick = () => {
      const canvasEl = document.getElementById('canvas');
      if (!canvasEl || typeof html2canvas === 'undefined') return;
      html2canvas(canvasEl, { backgroundColor: getComputedStyle(document.documentElement).getPropertyValue('--canvas-bg').trim() || '#ffffff' }).then(renderedCanvas => {
        const link = document.createElement('a');
        link.download = `CAD_2D_Podorys_${Date.now()}.png`;
        link.href = renderedCanvas.toDataURL('image/png');
        link.click();
      });
    };
  }

  const toggleDrawBtn = document.getElementById('toggleDrawBtn');
  const drawCanvas = document.getElementById('draw-layer');
  if (toggleDrawBtn && drawCanvas) {
    toggleDrawBtn.onclick = () => {
      appState.isDrawingWalls = !appState.isDrawingWalls;
      toggleDrawBtn.className = appState.isDrawingWalls ? 'accent-green' : 'secondary';
      toggleDrawBtn.innerText = appState.isDrawingWalls ? '✏️ Kreslenie ZAPNUTÉ' : '✏️ Zapnúť Kreslenie';
      drawCanvas.style.pointerEvents = appState.isDrawingWalls ? 'auto' : 'none';
    };
  }

  const clearCanvasBtn = document.getElementById('clearCanvasBtn');
  if (clearCanvasBtn) {
    clearCanvasBtn.onclick = () => {
      const floor = getActiveFloor();
      if (floor) {
        floor.drawData = "";
        renderWallCanvas();
      }
    };
  }

  const showLabelsToggle = document.getElementById('showLabelsToggle');
  if (showLabelsToggle) {
    showLabelsToggle.onchange = (e) => {
      appState.showLabels = e.target.checked;
      renderCanvasElements();
    };
  }

  const showDimsToggle = document.getElementById('showDimsToggle');
  if (showDimsToggle) {
    showDimsToggle.onchange = (e) => {
      appState.showDims = e.target.checked;
      renderCanvasElements();
    };
  }

  const wifiRangeToggle = document.getElementById('wifiRangeToggle');
  if (wifiRangeToggle) {
    wifiRangeToggle.onchange = (e) => {
      appState.showWifiRange = e.target.checked;
      renderCanvasElements();
    };
  }

  const ghostFloorToggle = document.getElementById('ghostFloorToggle');
  if (ghostFloorToggle) {
    ghostFloorToggle.onchange = (e) => {
      appState.showGhostFloor = e.target.checked;
      renderCanvasElements();
    };
  }

  const wInput = document.getElementById('canvasWidthMeter');
  const hInput = document.getElementById('canvasHeightMeter');
  if (wInput) {
    wInput.onchange = () => {
      appState.canvasWidthMeter = Math.min(100, Math.max(5, parseFloat(wInput.value) || 27.5));
      applyCanvasDimensions(appState.canvasWidthMeter, appState.canvasHeightMeter);
    };
  }
  if (hInput) {
    hInput.onchange = () => {
      appState.canvasHeightMeter = Math.min(100, Math.max(5, parseFloat(hInput.value) || 15.6));
      applyCanvasDimensions(appState.canvasWidthMeter, appState.canvasHeightMeter);
    };
  }
}

const snapTo = (v, step) => Math.round(v / step) * step;
let dragAnchorId = null; // prvok, za ktorý sa ťahá

function dragDelta(rawDx, rawDy) {
  const hasRoom = dragInitialPositions.some(p => p.type === 'room');
  const anchor = dragInitialPositions.find(p => p.id === dragAnchorId) || dragInitialPositions[0];
  // miestnosti sa posúvajú po 50 cm, samotné prvky po 10 cm; výsledok je vždy na mriežke 10 cm
  const step = (start, raw) => {
    if (raw === 0) return 0;
    return hasRoom ? snapTo(start, DEVICE_SNAP) - start + snapTo(raw, ROOM_SNAP) : snapTo(start + raw, DEVICE_SNAP) - start;
  };
  // nikto z výberu nevyjde mimo plochy
  const minX = Math.min(...dragInitialPositions.map(p => p.x)), minY = Math.min(...dragInitialPositions.map(p => p.y));
  return { dx: Math.max(-minX, step(anchor.x, rawDx)), dy: Math.max(-minY, step(anchor.y, rawDy)) };
}

function setupCanvasEvents() {
  const canvas = document.getElementById('canvas');
  const drawCanvas = document.getElementById('draw-layer');
  const selectionBox = document.getElementById('selection-box');
  if (!canvas || !drawCanvas) return;

  const ctx = drawCanvas.getContext('2d');

  canvas.addEventListener('mousemove', (e) => {
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    const cursorPos = document.getElementById('cursorPos');
    if (cursorPos) {
      cursorPos.innerText = `Súradnice: ${(x / 100).toFixed(2)}m, ${(y / 100).toFixed(2)}m`;
    }

    if (isWallDrawing && appState.isDrawingWalls) {
      const colorInput = document.getElementById('drawColor');
      const widthSelect = document.getElementById('drawWidth');
      ctx.strokeStyle = colorInput ? colorInput.value : '#334155';
      ctx.lineWidth = widthSelect ? parseInt(widthSelect.value, 10) : 8;
      ctx.lineCap = 'round';

      ctx.beginPath();
      ctx.moveTo(wallLastX, wallLastY);
      ctx.lineTo(x, y);
      ctx.stroke();

      wallLastX = x;
      wallLastY = y;
      return;
    }

    if (resizedRoom) {
      resizedRoom.w = Math.max(ROOM_SNAP, Math.round((x - resizedRoom.x) / ROOM_SNAP) * ROOM_SNAP);
      resizedRoom.h = Math.max(ROOM_SNAP, Math.round((y - resizedRoom.y) / ROOM_SNAP) * ROOM_SNAP);
      renderCanvasElements();
      return;
    }

    if (resizedDevice) {
      // na mriežku sa prichytáva pravý a dolný okraj
      resizedDevice.w = Math.max(20, snapTo(x, DEVICE_SNAP) - resizedDevice.x);
      resizedDevice.h = Math.max(20, snapTo(y, DEVICE_SNAP) - resizedDevice.y);
      renderCanvasElements();
      return;
    }

    if (isSelectingBox && selectionBox) {
      selectionBox.style.left = Math.min(selBoxStartX, x) + 'px';
      selectionBox.style.top = Math.min(selBoxStartY, y) + 'px';
      selectionBox.style.width = Math.abs(x - selBoxStartX) + 'px';
      selectionBox.style.height = Math.abs(y - selBoxStartY) + 'px';
      return;
    }

    if (isDraggingSelection && dragInitialPositions.length > 0) {
      const floor = getActiveFloor();
      const rawDx = x - dragStartMouseX;
      const rawDy = y - dragStartMouseY;

      // Celý výber sa posúva o rovnaký kus, aby sa prvky neposunuli voči sebe ani voči miestnosti.
      // Prvok, za ktorý ťaháš, sadne presne na mriežku 10 cm (aj keď na nej predtým nebol).
      const { dx, dy } = dragDelta(rawDx, rawDy);

      dragInitialPositions.forEach(item => {
        if (item.type === 'room') {
          const room = floor.rooms.find(r => r.id === item.id);
          if (room) {
            room.x = Math.max(0, item.x + dx);
            room.y = Math.max(0, item.y + dy);
          }
        } else if (item.type === 'device') {
          const dev = floor.devices.find(d => d.id === item.id);
          if (dev) {
            dev.x = Math.max(0, item.x + dx);
            dev.y = Math.max(0, item.y + dy);
          }
        }
      });

      renderCanvasElements();
    }
  });

  canvas.addEventListener('mousedown', (e) => {
    const rect = canvas.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const clickY = e.clientY - rect.top;

    if (appState.isDrawingWalls) {
      isWallDrawing = true;
      wallLastX = clickX;
      wallLastY = clickY;
      return;
    }

    const floor = getActiveFloor();
    if (!floor) return;

    const roomResize = e.target.closest('.room-resize-handle');
    if (roomResize) {
      const id = parseInt(roomResize.dataset.id, 10);
      const room = floor.rooms.find(r => r.id === id);
      if (room) {
        appState.selectedIds = [id];
        resizedRoom = room;
        updateFooterAndSize();
        renderCanvasElements();
      }
      return;
    }

    const devResize = e.target.closest('.device-resize-handle');
    if (devResize) {
      const id = parseInt(devResize.dataset.id, 10);
      const dev = floor.devices.find(d => d.id === id);
      if (dev) {
        appState.selectedIds = [id];
        resizedDevice = dev;
        updateFooterAndSize();
        renderCanvasElements();
      }
      return;
    }

    const target = e.target.closest('.room-element, .device-element');
    if (target) {
      const id = parseInt(target.dataset.id, 10);
      const type = target.dataset.type;

      let idsToSelect = [id];
      if (type === 'room') {
        const clickedRoom = floor.rooms.find(r => r.id === id);
        if (clickedRoom && clickedRoom.groupId) {
          idsToSelect = floor.rooms
            .filter(r => r.groupId === clickedRoom.groupId)
            .map(r => r.id);
        }
      }

      if (e.shiftKey) {
        const allIncluded = idsToSelect.every(sid => appState.selectedIds.includes(sid));
        if (allIncluded) {
          appState.selectedIds = appState.selectedIds.filter(sid => !idsToSelect.includes(sid));
        } else {
          appState.selectedIds = Array.from(new Set([...appState.selectedIds, ...idsToSelect]));
        }
      } else if (!appState.selectedIds.includes(id)) {
        appState.selectedIds = idsToSelect;
      }

      isDraggingSelection = true;
      dragAnchorId = id;
      dragStartMouseX = clickX;
      dragStartMouseY = clickY;
      dragInitialPositions = [];

      appState.selectedIds.forEach(selId => {
        const r = floor.rooms.find(item => item.id === selId);
        if (r) dragInitialPositions.push({ id: r.id, type: 'room', x: r.x, y: r.y });
        const d = floor.devices.find(item => item.id === selId);
        if (d) dragInitialPositions.push({ id: d.id, type: 'device', x: d.x, y: d.y });
      });

      updateFooterAndSize();
      renderCanvasElements();
    } else {
      if (!e.shiftKey) {
        appState.selectedIds = [];
      }
      isSelectingBox = true;
      selBoxStartX = clickX;
      selBoxStartY = clickY;
      if (selectionBox) {
        selectionBox.style.left = clickX + 'px';
        selectionBox.style.top = clickY + 'px';
        selectionBox.style.width = '0px';
        selectionBox.style.height = '0px';
        selectionBox.style.display = 'block';
      }
      updateFooterAndSize();
      renderCanvasElements();
    }
  });

  window.addEventListener('mouseup', (e) => {
    if (isWallDrawing) {
      isWallDrawing = false;
      const floor = getActiveFloor();
      if (floor) floor.drawData = drawCanvas.toDataURL();
    }

    if (isSelectingBox && selectionBox) {
      const rect = canvas.getBoundingClientRect();
      const endX = e.clientX - rect.left;
      const endY = e.clientY - rect.top;

      const boxLeft = Math.min(selBoxStartX, endX);
      const boxRight = Math.max(selBoxStartX, endX);
      const boxTop = Math.min(selBoxStartY, endY);
      const boxBottom = Math.max(selBoxStartY, endY);

      if (boxRight - boxLeft > 5 || boxBottom - boxTop > 5) {
        const floor = getActiveFloor();
        if (floor) {
          const newlySelected = new Set(appState.selectedIds);
          (floor.rooms || []).forEach(r => {
            if (r.x < boxRight && r.x + r.w > boxLeft && r.y < boxBottom && r.y + r.h > boxTop) {
              newlySelected.add(r.id);
            }
          });
          (floor.devices || []).forEach(d => {
            const dw = d.w || 40;
            const dh = d.h || 40;
            if (d.x < boxRight && d.x + dw > boxLeft && d.y < boxBottom && d.y + dh > boxTop) {
              newlySelected.add(d.id);
            }
          });
          appState.selectedIds = Array.from(newlySelected);
        }
      }

      selectionBox.style.display = 'none';
      isSelectingBox = false;
      updateFooterAndSize();
      renderCanvasElements();
    }

    if (isDraggingSelection || resizedDevice) {
      const floor = getActiveFloor();
      const moved = new Set(dragInitialPositions.filter(it => it.type === 'device').map(it => {
        const d = floor && floor.devices.find(v => v.id === it.id);
        return d && (d.x !== it.x || d.y !== it.y) ? d : null;
      }).filter(Boolean));
      if (resizedDevice) moved.add(resizedDevice);
      moved.forEach(d => autoReaderSide(floor, d));
      renderCanvasElements();
    }
    isDraggingSelection = false;
    dragInitialPositions = [];
    resizedRoom = null;
    resizedDevice = null;
  });
}

function setupSidebarEvents() {
  const roomColors = [
    { color: "rgba(67, 56, 202, 0.22)", border: "#6366f1" },
    { color: "rgba(14, 116, 144, 0.22)", border: "#06b6d4" },
    { color: "rgba(22, 101, 52, 0.22)", border: "#22c55e" },
    { color: "rgba(126, 34, 206, 0.22)", border: "#a855f7" },
    { color: "rgba(120, 53, 15, 0.22)", border: "#d97706" }
  ];

  const addRoomBtn = document.getElementById('addRoomBtn');
  if (addRoomBtn) {
    addRoomBtn.onclick = () => {
      const nameInput = document.getElementById('roomName');
      const floor = getActiveFloor();
      if (!floor) return;

      const colorInput = document.getElementById('roomColorInput');
      const palette = roomColors[(floor.rooms || []).length % roomColors.length];
      const pickedColor = colorInput && colorInput.value ? colorInput.value : null;
      floor.rooms = floor.rooms || [];
      floor.rooms.push({
        id: getNextId(),
        name: (nameInput && nameInput.value.trim()) ? nameInput.value.trim() : 'Nová miestnosť',
        icon: "🏢",
        x: 300,
        y: 300,
        w: 300,
        h: 250,
        // Farba z výberu vedľa názvu; okraj sa dopočíta z farby pri vykreslení
        color: pickedColor || palette.color
      });
      renderAll();
    };
  }

  // Zmeniť farbu vybraných miestností na farbu z výberu
  const changeRoomColorBtn = document.getElementById('changeRoomColorBtn');
  if (changeRoomColorBtn) {
    changeRoomColorBtn.onclick = () => {
      const colorInput = document.getElementById('roomColorInput');
      const floor = getActiveFloor();
      if (!floor || !colorInput) return;

      const selectedRooms = (floor.rooms || []).filter(r => appState.selectedIds.includes(r.id));
      if (selectedRooms.length === 0) {
        alert('Najprv klikni na miestnosť, ktorej chceš zmeniť farbu.');
        return;
      }
      selectedRooms.forEach(r => {
        r.color = colorInput.value;
        delete r.borderColor;
      });
      renderAll();
    };
  }

  const addDeviceBtn = document.getElementById('addDeviceBtn');
  if (addDeviceBtn) {
    addDeviceBtn.onclick = () => {
      const typeSelect = document.getElementById('deviceType');
      const floor = getActiveFloor();
      if (!floor || !typeSelect) return;

      const val = typeSelect.value.split('|');
      const icon = val[0] || '';   // emoji sa už nepoužíva, ikonka sa kreslí podľa názvu/modelu (js/icons.js)
      const baseName = val[1] || 'Blok';
      const model = val[2] || '';
      const rawW = parseInt(val[3], 10) || 60;
      const rawH = parseInt(val[4], 10) || 60;
      const category = val[5] || 'endpoint';

      const w = Math.max(20, Math.round(rawW / DEVICE_SNAP) * DEVICE_SNAP);
      const h = Math.max(20, Math.round(rawH / DEVICE_SNAP) * DEVICE_SNAP);

      floor.devices = floor.devices || [];
      floor.devices.push({
        id: getNextId(),
        icon: icon,
        name: baseName,
        model: model,
        category: category,
        x: 400,
        y: 400,
        w: w,
        h: h,
        rotation: 0
      });

      renderAll();
    };
  }

  const groupRoomsBtn = document.getElementById('groupRoomsBtn');
  if (groupRoomsBtn) {
    groupRoomsBtn.onclick = () => {
      const floor = getActiveFloor();
      if (!floor) return;

      const selectedRooms = (floor.rooms || []).filter(r => appState.selectedIds.includes(r.id));
      if (selectedRooms.length < 2) {
        alert("Vyber aspoň 2 miestnosti (pomocou Shift + klik alebo potiahnutím výberového rámika).");
        return;
      }

      const groupId = "grp_" + Date.now();
      const masterRoom = selectedRooms[0];
      selectedRooms.forEach(r => {
        r.groupId = groupId;
        r.color = masterRoom.color;
        r.borderColor = masterRoom.borderColor;
      });

      renderCanvasElements();
    };
  }

  const ungroupRoomsBtn = document.getElementById('ungroupRoomsBtn');
  if (ungroupRoomsBtn) {
    ungroupRoomsBtn.onclick = () => {
      const floor = getActiveFloor();
      if (!floor) return;

      (floor.rooms || []).forEach(r => {
        if (appState.selectedIds.includes(r.id)) {
          delete r.groupId;
        }
      });

      renderCanvasElements();
    };
  }

  const duplicateBtn = document.getElementById('duplicateBtn');
  if (duplicateBtn) duplicateBtn.onclick = duplicateSelected;

  const rotateBtn = document.getElementById('rotateBtn');
  if (rotateBtn) rotateBtn.onclick = rotateSelected;

  const deleteSelectedBtn = document.getElementById('deleteSelectedBtn');
  if (deleteSelectedBtn) deleteSelectedBtn.onclick = deleteSelected;
}

function deleteSelected() {
  const floor = getActiveFloor();
  if (!floor || appState.selectedIds.length === 0) return;

  floor.rooms = (floor.rooms || []).filter(r => !appState.selectedIds.includes(r.id));
  floor.devices = (floor.devices || []).filter(d => !appState.selectedIds.includes(d.id));

  appState.selectedIds = [];
  renderAll();
}

function rotateSelected() {
  const floor = getActiveFloor();
  if (!floor || appState.selectedIds.length === 0) return;

  appState.selectedIds.forEach(id => {
    const dev = floor.devices.find(d => d.id === id);
    if (dev) {
      const oldW = dev.w || 40;
      const oldH = dev.h || 40;
      const centerX = dev.x + oldW / 2;
      const centerY = dev.y + oldH / 2;

      const oldSide = isReaderDoor(dev) ? readerSideOf(dev) : null; // ešte pred výmenou rozmerov

      dev.w = oldH;
      dev.h = oldW;
      // striedavo nadol a nahor, aby sa prvok po otočení tam a späť vrátil na to isté miesto
      const round = (dev.rotation || 0) % 180 === 0 ? Math.floor : Math.ceil;
      dev.x = Math.max(0, round((centerX - dev.w / 2) / DEVICE_SNAP) * DEVICE_SNAP);
      dev.y = Math.max(0, round((centerY - dev.h / 2) / DEVICE_SNAP) * DEVICE_SNAP);
      dev.rotation = ((dev.rotation || 0) + 90) % 360;
      if (oldSide) {
        // otočenie o 90° v smere hodín: čítačka ide s dverami
        const next = { top: 'right', right: 'bottom', bottom: 'left', left: 'top' };
        dev.readerSide = next[oldSide];
        dev.readerManual = true;
      }
    }
  });
  renderCanvasElements();
}

function duplicateSelected() {
  const floor = getActiveFloor();
  if (!floor || appState.selectedIds.length === 0) return;

  const newSelected = [];
  appState.selectedIds.forEach(id => {
    const dev = floor.devices.find(d => d.id === id);
    if (dev) {
      const newDev = { ...dev, id: getNextId(), x: dev.x + 30, y: dev.y + 30 };
      floor.devices.push(newDev);
      newSelected.push(newDev.id);
      return;
    }

    const room = floor.rooms.find(r => r.id === id);
    if (room) {
      const newRoom = { ...room, id: getNextId(), x: room.x + 50, y: room.y + 50 };
      delete newRoom.groupId;
      floor.rooms.push(newRoom);
      newSelected.push(newRoom.id);
    }
  });

  appState.selectedIds = newSelected;
  renderAll();
}

function setupKeyboardShortcuts() {
  window.addEventListener('keydown', (e) => {
    // pri písaní do poľa skratky nefungujú; po kliknutí na zaškrtávacie políčko áno
    if (e.target.tagName === 'SELECT' || (e.target.tagName === 'INPUT' && e.target.type !== 'checkbox')) return;

    if (e.key === 'Delete') {
      deleteSelected();
    } else if (e.key === 'r' || e.key === 'R') {
      rotateSelected();
    } else if ((e.ctrlKey || e.metaKey) && (e.key === 'd' || e.key === 'D')) {
      e.preventDefault();
      duplicateSelected();
    }
  });
}
