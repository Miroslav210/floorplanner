/**
 * Enterprise Network CAD - jednoduché SVG ikony blokov (pohľad zhora / piktogram)
 * Ikona sa vyberá podľa názvu alebo modelu bloku, ak nič nesedí, zostane emoji.
 */

const DEVICE_ICON_PATHS = {
  table: '<rect x="3" y="7" width="18" height="10" rx="1.5"/><path d="M3 12h18" opacity=".35"/>',
  meetingTable: '<rect x="4" y="8.5" width="16" height="7" rx="3.5"/><circle cx="8" cy="5" r="1.4"/><circle cx="12" cy="5" r="1.4"/><circle cx="16" cy="5" r="1.4"/><circle cx="8" cy="19" r="1.4"/><circle cx="12" cy="19" r="1.4"/><circle cx="16" cy="19" r="1.4"/>',
  door: '<path d="M3 20h18"/><path d="M5 20V5"/><path d="M5 5a15 15 0 0 1 15 15" stroke-dasharray="2 2"/>',
  doubleDoor: '<path d="M2 20h20"/><path d="M3 20v-9"/><path d="M21 20v-9"/><path d="M3 11a9 9 0 0 1 9 9" stroke-dasharray="2 2"/><path d="M21 11a9 9 0 0 0-9 9" stroke-dasharray="2 2"/>',
  stairs: '<rect x="4" y="3" width="16" height="18" rx="1"/><path d="M4 7h16M4 11h16M4 15h16"/><path d="M12 19V5m-2.5 2.5L12 5l2.5 2.5"/>',
  toilet: '<rect x="6" y="2.5" width="12" height="5" rx="1.2"/><path d="M7.5 7.5v2a4.5 6 0 0 0 9 0v-2"/><ellipse cx="12" cy="15" rx="5" ry="6.5"/>',
  urinal: '<path d="M5 3h14"/><path d="M7 3v9a5 7 0 0 0 10 0V3"/><ellipse cx="12" cy="11" rx="2.6" ry="3.6"/>',
  laptop: '<rect x="5" y="5" width="14" height="10" rx="1"/><path d="M2.5 18.5h19l-1.5-3.5h-16z"/>',
  pc: '<rect x="3" y="4" width="18" height="12" rx="1.2"/><path d="M12 16v4M8 20h8"/>',
  tv: '<rect x="2" y="5" width="20" height="12" rx="1.2"/><path d="M8 20h8M12 17v3"/>',
  camera: '<rect x="3" y="7" width="12" height="10" rx="2"/><path d="M15 10.5l6-3.5v10l-6-3.5z"/><circle cx="9" cy="12" r="2"/>',
  wifi: '<path d="M2.5 9a14 14 0 0 1 19 0"/><path d="M5.5 12.5a9.5 9.5 0 0 1 13 0"/><path d="M8.5 16a5 5 0 0 1 7 0"/><circle cx="12" cy="19" r="1.2" fill="currentColor"/>',
  phone: '<rect x="4" y="9" width="16" height="12" rx="2"/><path d="M5 9V6.5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2V9"/><path d="M8.5 13h1M11.5 13h1M14.5 13h1M8.5 16.5h1M11.5 16.5h1M14.5 16.5h1"/>',
  printer: '<path d="M7 9V3h10v6"/><rect x="3" y="9" width="18" height="8" rx="1.5"/><rect x="7" y="14" width="10" height="7"/>',
  rack: '<rect x="5" y="2.5" width="14" height="19" rx="1"/><path d="M5 8h14M5 13.5h14"/><circle cx="8" cy="5.3" r=".7" fill="currentColor"/><circle cx="8" cy="10.8" r=".7" fill="currentColor"/><circle cx="8" cy="16.3" r=".7" fill="currentColor"/><path d="M11 5.3h5M11 10.8h5M11 16.3h5"/>',
  router: '<rect x="2.5" y="13" width="19" height="7" rx="1.5"/><path d="M7 13l-2-7M17 13l2-7"/><circle cx="7" cy="16.5" r=".8" fill="currentColor"/><circle cx="10.5" cy="16.5" r=".8" fill="currentColor"/>',
  switch: '<rect x="2" y="8" width="20" height="8" rx="1.2"/><path d="M5 12h1.5M8.5 12h1.5M12 12h1.5M15.5 12h1.5"/>',
  cardReader: '<rect x="6" y="2.5" width="12" height="19" rx="2"/><rect x="9" y="6" width="6" height="4" rx=".6"/><path d="M9 14h6M9 17h6"/>',
  turnstile: '<circle cx="12" cy="12" r="2.2"/><path d="M12 9.8V3M10.1 13.1l-5.8 3.4M13.9 13.1l5.8 3.4"/>',
  reception: '<path d="M3 6h14v12H3"/><path d="M3 6v12"/><path d="M17 6h4v4"/><circle cx="10" cy="12" r="2"/>',
  ac: '<path d="M12 2v20M3.3 7l17.4 10M3.3 17L20.7 7"/><path d="M9.5 3.5L12 6l2.5-2.5M9.5 20.5L12 18l2.5 2.5"/>',
  cabinet: '<rect x="4" y="3" width="16" height="18" rx="1"/><path d="M12 3v18"/><path d="M10 11v2M14 11v2"/>',
  exit: '<path d="M14 3H5v18h9"/><path d="M10 12h11m-3.5-3.5L21 12l-3.5 3.5"/>',
  riser: '<rect x="6" y="3" width="12" height="18" rx="1"/><path d="M12 17V7m-3.5 3.5L12 7l3.5 3.5"/>',
  ups: '<rect x="4" y="3" width="16" height="18" rx="1.5"/><path d="M13 6.5l-3 5h4l-3 5"/>',
  glass: '<path d="M3 12h18"/><path d="M6 9l3 6M11 9l3 6M16 9l3 6" opacity=".55"/>',
  column: '<rect x="5" y="5" width="14" height="14"/><path d="M5 5l14 14M19 5L5 19"/>'
};

// Poradie je dôležité: špecifickejšie pravidlá ako prvé
const DEVICE_ICON_RULES = [
  [/sklen|z[aá]bradl|glass/, 'glass'],
  [/st[uú]pa[cč]k|riser/, 'riser'],
  [/\bups\b|rozv[aá]dza/, 'ups'],
  [/zasad|velkystol|ve[lľ]k[yý]\s*st[oô]l|konferen/, 'meetingTable'],
  [/dvoj\s*dvere|door2|double/, 'doubleDoor'],
  [/n[uú]dzov|exit|v[yý]chod/, 'exit'],
  [/dvere|door/, 'door'],
  [/schod|stairs/, 'stairs'],
  [/piso[aá]r|urinal/, 'urinal'],
  [/\bwc\b|toalet|toilet/, 'toilet'],
  [/recepc/, 'reception'],
  [/st[oô]l|stol|table|desk(?!top)/, 'table'],
  [/notebook|laptop/, 'laptop'],
  [/\bpc\b|desktop|po[cč][ií]ta[cč]|monitor/, 'pc'],
  [/\btv\b|projektor|televiz/, 'tv'],
  [/kamera|camera|ip-cam/, 'camera'],
  [/wi-?fi|\bap\b|access point|ap-\d/, 'wifi'],
  [/telef|phone|voip/, 'phone'],
  [/tla[cč]iare|printer/, 'printer'],
  [/rack|server/, 'rack'],
  [/router/, 'router'],
  [/switch|prep[ií]na[cč]/, 'switch'],
  [/[cč][ií]ta[cč]k|bcu|reader/, 'cardReader'],
  [/turniket|turnstile/, 'turnstile'],
  [/klimatiz|kl[ií]ma|\bac\b/, 'ac'],
  [/skri|cabinet|archiv/, 'cabinet'],
  [/st[lĺ]p|nosn[ií]k|column|stlp/, 'column']
];

function getDeviceIconKey(device) {
  const text = `${device.name || ''} ${device.model || ''}`.toLowerCase();
  for (const [re, key] of DEVICE_ICON_RULES) {
    if (re.test(text)) return key;
  }
  return null;
}

function getDeviceIconSvg(device, sizePx) {
  const key = getDeviceIconKey(device);
  if (!key) return null;
  return `<svg class="device-svg" width="${sizePx}" height="${sizePx}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${DEVICE_ICON_PATHS[key]}</svg>`;
}
