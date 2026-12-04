/**
 * Enterprise Network CAD - State Management
 * Page 1: 2D Primitive Block Floorplanner (1 px = 1 cm, 100 px = 1 m)
 */

const appState = {
  buildings: [],
  activeBuildingId: null,
  activeFloorId: null,

  isDrawingWalls: false,
  drawColor: '#334155',
  drawWidth: 8,

  showLabels: true,
  showDims: false,
  showGhostFloor: true,
  showWifiRange: false,

  canvasWidthMeter: 27.5,
  canvasHeightMeter: 15.6,

  selectedIds: []
};

const defaultData = {
  buildings: [
    {
      id: "b_1",
      name: "Budova A",
      floors: [
        {
          id: "f_1",
          name: "Prízemie",
          rooms: [
            { id: 101, name: "Serverovňa", icon: "🖥️", x: 1050, y: 500, w: 300, h: 250, color: "rgba(67, 56, 202, 0.35)", borderColor: "#6366f1" },
            { id: 102, name: "Testovací Lab", icon: "🧪", x: 1350, y: 500, w: 300, h: 250, color: "rgba(153, 27, 27, 0.35)", borderColor: "#ef4444" },
            { id: 103, name: "Dozorové centrum (NOC)", icon: "💻", x: 1800, y: 400, w: 400, h: 300, color: "rgba(51, 65, 85, 0.4)", borderColor: "#94a3b8" }
          ],
          devices: [
            { id: 201, name: "BCU Čítačka", model: "BCU-MCU", category: "security", icon: "🎴", x: 1310, y: 800, w: 30, h: 30, rotation: 0 },
            { id: 202, name: "Pracovný stôl", model: "Stol", category: "furniture", icon: "🪑", x: 1400, y: 800, w: 140, h: 70, rotation: 0 },
            { id: 203, name: "Dvere", model: "Door", category: "arch", icon: "🚪", x: 1250, y: 740, w: 90, h: 20, rotation: 0 }
          ],
          drawData: ""
        }
      ]
    }
  ]
};

function initAppState(jsonData = null) {
  if (jsonData && jsonData.buildings && jsonData.buildings.length > 0) {
    appState.buildings = jsonData.buildings;
    if (jsonData.canvasWidthMeter) appState.canvasWidthMeter = jsonData.canvasWidthMeter;
    if (jsonData.canvasHeightMeter) appState.canvasHeightMeter = jsonData.canvasHeightMeter;
  } else {
    appState.buildings = JSON.parse(JSON.stringify(defaultData.buildings));
  }

  appState.activeBuildingId = appState.buildings[0].id;
  appState.activeFloorId = appState.buildings[0].floors[0].id;
  appState.selectedIds = [];
}

function getActiveBuilding() {
  return appState.buildings.find(b => b.id === appState.activeBuildingId) || appState.buildings[0];
}

function getActiveFloor() {
  const b = getActiveBuilding();
  if (!b) return null;
  return b.floors.find(f => f.id === appState.activeFloorId) || b.floors[0];
}

function getGhostFloor() {
  const b = getActiveBuilding();
  if (!b || b.floors.length < 2) return null;
  const currentIndex = b.floors.findIndex(f => f.id === appState.activeFloorId);
  if (currentIndex > 0) {
    return b.floors[currentIndex - 1];
  }
  return null;
}

function addBuilding(name) {
  const newB = {
    id: "b_" + Date.now(),
    name: name.trim() || "Nová Budova",
    floors: [
      {
        id: "f_" + Date.now(),
        name: "Prízemie",
        rooms: [],
        devices: [],
        drawData: ""
      }
    ]
  };
  appState.buildings.push(newB);
  appState.activeBuildingId = newB.id;
  appState.activeFloorId = newB.floors[0].id;
  appState.selectedIds = [];
}

function addFloor(name) {
  const b = getActiveBuilding();
  if (!b) return;
  const newF = {
    id: "f_" + Date.now(),
    name: name.trim() || `${b.floors.length}. NP`,
    rooms: [],
    devices: [],
    drawData: ""
  };
  b.floors.push(newF);
  appState.activeFloorId = newF.id;
  appState.selectedIds = [];
}

function deleteActiveFloor() {
  const b = getActiveBuilding();
  if (!b || b.floors.length <= 1) return alert("Nemožno vymazať jediné podlažie!");
  b.floors = b.floors.filter(f => f.id !== appState.activeFloorId);
  appState.activeFloorId = b.floors[0].id;
  appState.selectedIds = [];
}

function deleteActiveBuilding() {
  if (appState.buildings.length <= 1) return alert("Nemožno vymazať jedinú budovu!");
  appState.buildings = appState.buildings.filter(b => b.id !== appState.activeBuildingId);
  appState.activeBuildingId = appState.buildings[0].id;
  appState.activeFloorId = appState.buildings[0].floors[0].id;
  appState.selectedIds = [];
}

function getNextId() {
  return Date.now() + Math.floor(Math.random() * 1000);
}