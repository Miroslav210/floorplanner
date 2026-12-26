# Floorplanner – maturitný projekt

2D CAD pôdorys (floorplanner) a návrh siete.

Živá verzia: https://miroslav210.github.io/floorplanner/

## Úpravy
Stačí upraviť súbory a pushnúť do vetvy `main`, GitHub Pages stránku o minútu aktualizuje.

- `index.html` – 1. 2D pôdorys (`js/state.js`, `js/render.js`, `js/main.js`, `js/icons.js`, `js/picker.js`)
- `js/design.js` – spoločný návrh pre 2D a Kabeláž (z webu, zmeny sa pamätajú v prehliadači)
- `kabelaz.html` – 2. Kabeláž (`js/kabelaz/`)
- `3d.html` – 3. 3D model, chodenie, schody, pobočky A (New York) a B (Austin, Texas) (`js/3d/`, knižnica Three.js v `lib/three`)
- `css/` – štýly
- `NEXUS_navrh_budovy.json` – aktuálny návrh pobočiek A (New York) a B (Austin, Texas) (načítavajú ho všetky tri stránky)

## Poznámka
Stránka sa nasadzuje cez GitHub Pages z vetvy `main` (priečinok root).
