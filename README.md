# Floorplanner – maturitný projekt

2D CAD pôdorys (floorplanner) a návrh siete.

Živá verzia: https://miroslav210.github.io/floorplanner/

## Úpravy
Stačí upraviť súbory a pushnúť do vetvy `main`, GitHub Pages stránku o minútu aktualizuje.

- `index.html` – 1. 2D pôdorys (`js/state.js`, `js/render.js`, `js/main.js`, `js/icons.js`, `js/picker.js`)
- `kabelaz.html` – 2. Kabeláž (`js/kabelaz/`)
- `3d.html` – 3. 3D model, chodenie, schody, areál s budovami A a B (`js/3d/`, knižnica Three.js v `lib/three`)
- `css/` – štýly
- `NEXUS_navrh_budovy.json` – aktuálny návrh budov A a B (načítava ho Kabeláž aj 3D, v 2D cez Import JSON)

## Poznámka
Stránka sa nasadzuje cez GitHub Pages z vetvy `main` (priečinok root).
