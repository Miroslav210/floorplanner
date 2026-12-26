/**
 * Enterprise Network CAD – podstránka Cenová ponuka.
 * Množstvá sa počítajú z rovnakého pôdorysu ako Kabeláž, ceny sú v ceny.js.
 */
import { buildModel } from '../kabelaz/model.js';
import { SKUPINY, POLOZKY, MESACNE, DAN, DATUM_CIEN, NIE_JE_V_CENE } from './ceny.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const nrm = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const usd = (v, des = 0) => v.toLocaleString('sk-SK', { minimumFractionDigits: des, maximumFractionDigits: des }) + ' $';
const cislo = v => v.toLocaleString('sk-SK');

const st = { zdroj: '', pobocky: [], riadky: [], hladat: '', skupina: 'all', pobocka: 'all', stav: 'all', zoradit: 'skupiny', dan: false };

// ---------- množstvá z pôdorysu ----------
async function nacitajNavrh() {
  try {
    const ulozene = localStorage.getItem('fp-kab-json');
    if (ulozene) {
      const data = JSON.parse(ulozene);
      return { data, zdroj: `${localStorage.getItem('fp-kab-json-name') || 'importovaný JSON'} (importovaný v Kabeláži)` };
    }
  } catch (e) { /* poškodený import – použije sa návrh z webu */ }
  const res = await fetch('NEXUS_navrh_budovy.json', { cache: 'no-store' });
  if (!res.ok) throw new Error(`návrh sa nenačítal (${res.status})`);
  return { data: await res.json(), zdroj: 'NEXUS_navrh_budovy.json' };
}

function nastaveniaKabelaze() {
  try { return JSON.parse(localStorage.getItem('fp-kab-settings') || '{}'); } catch (e) { return {}; }
}

function zhrnPobocku(b, model) {
  const kable = model.cables.filter(c => c.building === b);
  const prvky = b.racks.flatMap(r => r.items);
  const zariadenia = b.floors.flatMap(f => f.devices);
  const pocet = druh => prvky.filter(p => p.kind === druh).length;
  const typ = {};
  kable.forEach(c => { typ[c.type] = (typ[c.type] || 0) + 1; });
  const turniket = zariadenia.filter(d => d.kind === 'ACS' && /turniket/.test(nrm(d.name))).length;
  // väčšia UPS: hlavné racky a racky s viac ako 4 PoE switchmi
  const upsVelka = b.racks.filter(r => r.role === 'CORE' || r.role === 'DIST' || r.items.filter(p => p.kind === 'sw').length > 4).length;
  const lte = prvky.filter(p => /^LTE/.test(p.label)).length;
  const access = pocet('sw');
  return {
    kod: b.code, nazov: b.name, podlazia: b.floors.length, typ, kable: kable.length,
    metre: kable.reduce((s, c) => s + c.length, 0),
    strop: kable.filter(c => c.outlet.kind === 'strop').length,
    router: pocet('router'), core: pocet('core'), access, panel: pocet('pp'), organizer: pocet('mgr'), lte,
    rack: b.racks.length, upsVelka, upsMala: b.racks.length - upsVelka,
    turniket, citacka: (typ.ACS || 0) - turniket,
    labRouter: zariadenia.filter(d => d.kind === 'LABR').length,
    // access switche, router, WLC, NVR, servery, LTE
    prepoje: access + 3 + (b.code === 'A' ? 2 : 1) + lte
  };
}

function pripravRiadky(model) {
  st.pobocky = model.buildings.map(b => zhrnPobocku(b, model));
  st.riadky = POLOZKY.map(p => {
    const ks = {};
    st.pobocky.forEach(b => { ks[b.kod] = p.mnozstvo(b); });
    const sk = SKUPINY.find(s => s.id === p.skupina);
    return { ...p, ks, sk, text: nrm([p.nazov, p.model, p.naco, p.druh, p.zdroj, p.pozn, sk.nazov, p.stav].join(' ')) };
  });
}

// ---------- výpočty ----------
const kody = () => (st.pobocka === 'all' ? st.pobocky.map(b => b.kod) : [st.pobocka]);
const pocetKs = r => kody().reduce((s, k) => s + (r.ks[k] || 0), 0);
const sDanou = (r, kod) => (st.dan && !r.sk.sluzba && DAN[kod] ? 1 + DAN[kod].sadzba : 1);
const sumaV = (r, kod) => r.cena * (r.ks[kod] || 0) * sDanou(r, kod);
const suma = r => kody().reduce((s, k) => s + sumaV(r, k), 0);
const spolu = riadky => riadky.reduce((s, r) => s + suma(r), 0);
const mestoZ = b => b.nazov.replace(/^budova\s+\w+\s*[–-]\s*/i, '').replace(/\s*\(.*\)$/, '');

function viditelne() {
  const slova = nrm(st.hladat).split(/\s+/).filter(Boolean);
  return st.riadky.filter(r => pocetKs(r) > 0
    && (st.skupina === 'all' || r.skupina === st.skupina)
    && (st.stav === 'all' || r.stav === st.stav)
    && slova.every(s => r.text.includes(s)));
}

// ---------- vykreslenie ----------
function kresliSuhrn() {
  const vsetko = st.riadky.filter(r => pocetKs(r) > 0);
  const celkom = spolu(vsetko);
  const odhady = spolu(vsetko.filter(r => r.stav === 'odhad'));
  const mesacne = MESACNE.filter(m => kody().includes(m.pobocka)).reduce((s, m) => s + m.cena, 0);
  const vybrana = st.pobocky.find(b => b.kod === st.pobocka);
  $('sumaPopis').textContent = `${vybrana ? mestoZ(vybrana) : 'Obe pobočky'}, jednorazovo ${st.dan ? 's daňou' : 'bez dane'}`;
  $('sumaCelkom').textContent = usd(celkom);
  $('sumaDetail').textContent = `Z toho ${usd(odhady)} je odhad. K tomu ${usd(mesacne)} mesačne za internet.`;

  const skupiny = SKUPINY.map(s => ({ ...s, suma: spolu(vsetko.filter(r => r.skupina === s.id)) }));
  const max = Math.max(1, ...skupiny.map(s => s.suma));
  $('skupiny').innerHTML = skupiny.map(s => `
    <button type="button" class="skupina${st.skupina === s.id ? ' active' : ''}" data-skupina="${s.id}" aria-pressed="${st.skupina === s.id}">
      <span class="sk-nazov">${esc(s.nazov)}</span>
      <span class="sk-suma">${usd(s.suma)}</span>
      <span class="sk-pas"><i style="width:${(s.suma / max * 100).toFixed(1)}%"></i></span>
    </button>`).join('');
}

function zdrojHtml(r) {
  const odkaz = r.url ? `<a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.zdroj)}</a>` : '';
  if (r.stav === 'odhad') return `<span class="stav odhad">Odhad</span>${odkaz ? `<small>podľa ${odkaz}</small>` : ''}`;
  return `${odkaz}<small>${r.datum ? esc(r.datum) : 'dátum ceny neznámy'}</small>`;
}

function riadokHtml(r) {
  const ks = st.pobocky.map(b => `<td class="num ks" data-l="${esc(mestoZ(b))}">${cislo(r.ks[b.kod] || 0)}</td>`).join('');
  return `<tr>
    <td class="pol"><b>${esc(r.nazov)}</b><span>${esc(r.model)}</span><small>${esc(r.naco)}${r.pozn ? `. ${esc(r.pozn)}` : ''}</small></td>
    <td class="druh" data-l="Stav">${esc(r.druh)}</td>
    ${ks}
    <td class="num" data-l="Cena za ${esc(r.jednotka)}">${usd(r.cena, 2)}<small>za ${esc(r.jednotka)}</small></td>
    <td class="num sum" data-l="Spolu">${usd(suma(r), 2)}</td>
    <td class="zdroj" data-l="Zdroj ceny"><div>${zdrojHtml(r)}</div></td>
  </tr>`;
}

function kresliTabulku() {
  const riadky = viditelne();
  const stlpce = 5 + st.pobocky.length;
  $('hlavicka').innerHTML = `<tr><th>Položka</th><th>Stav</th>${st.pobocky.map(b => `<th class="num">${esc(mestoZ(b))}</th>`).join('')}<th class="num">Cena</th><th class="num">Spolu</th><th>Zdroj ceny</th></tr>`;
  let html = '';
  if (st.zoradit === 'cena') {
    html = [...riadky].sort((a, b) => suma(b) - suma(a)).map(riadokHtml).join('');
  } else {
    SKUPINY.forEach(s => {
      const v = riadky.filter(r => r.skupina === s.id);
      if (!v.length) return;
      html += `<tr class="nadpis"><th colspan="${stlpce}" scope="rowgroup"><span>${esc(s.nazov)}</span><b>${usd(spolu(v))}</b></th></tr>${v.map(riadokHtml).join('')}`;
    });
  }
  $('telo').innerHTML = html || `<tr><td class="prazdne" colspan="${stlpce}">Nič sa nenašlo. Skús iné slovo alebo zruš filtre.</td></tr>`;
  const filtrovane = st.hladat.trim() || st.skupina !== 'all' || st.stav !== 'all';
  $('vysledok').textContent = `${filtrovane ? 'Vybrané položky' : 'Položky'}: ${riadky.length}, spolu ${usd(spolu(riadky))}`;
  $('zrusit').hidden = !filtrovane;
  document.querySelector('.ponuka-tab').dataset.pobocka = st.pobocka;
}

function kresliMesacne() {
  $('mesacne').innerHTML = MESACNE.filter(m => kody().includes(m.pobocka)).map(m => `
    <li><div><b>${esc(m.nazov)}</b><span>${esc(m.model)}. ${esc(m.pozn)}</span></div>
    <div class="m-cena"><b>${usd(m.cena)}</b>${zdrojHtml(m)}</div></li>`).join('');
}

function kresli() {
  document.querySelectorAll('#pobockaTabs button').forEach(b => { b.classList.toggle('active', b.dataset.pobocka === st.pobocka); b.setAttribute('aria-pressed', b.dataset.pobocka === st.pobocka); });
  kresliSuhrn(); kresliTabulku(); kresliMesacne();
}

// ---------- export ----------
function exportCsv() {
  const hl = ['Skupina', 'Položka', 'Model', 'Stav', ...st.pobocky.map(mestoZ), 'Jednotka', 'Cena USD', `Spolu USD ${st.dan ? 's daňou' : 'bez dane'}`, 'Cena je', 'Zdroj', 'Dátum ceny', 'Odkaz'];
  const des = v => v.toFixed(2).replace('.', ',');
  const riadky = viditelne().map(r => [r.sk.nazov, r.nazov, r.model, r.druh, ...st.pobocky.map(b => r.ks[b.kod]), r.jednotka, des(r.cena), des(suma(r)), r.stav === 'odhad' ? 'odhad' : 'zo zdroja', r.zdroj || '', r.stav === 'odhad' ? '' : (r.datum || 'neznámy'), r.url || '']);
  const csv = '\ufeff' + [hl, ...riadky].map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = 'NEXUS_cenova_ponuka.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function nastavUi() {
  $('pobockaTabs').innerHTML = `<button type="button" class="tab-btn" data-pobocka="all">Obe</button>${st.pobocky.map(b => `<button type="button" class="tab-btn" data-pobocka="${esc(b.kod)}">${esc(mestoZ(b))}</button>`).join('')}`;
  $('pobockaTabs').onclick = e => { const b = e.target.closest('button'); if (b) { st.pobocka = b.dataset.pobocka; kresli(); } };
  $('skupiny').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    st.skupina = st.skupina === b.dataset.skupina ? 'all' : b.dataset.skupina;
    kresli();
    document.querySelector(`[data-skupina="${b.dataset.skupina}"]`).focus();
  };
  $('hladat').oninput = e => { st.hladat = e.target.value; kresliTabulku(); };
  $('stavFilter').onchange = e => { st.stav = e.target.value; kresliTabulku(); };
  $('zoradit').onchange = e => { st.zoradit = e.target.value; kresliTabulku(); };
  $('dan').onchange = e => { st.dan = e.target.checked; kresli(); };
  $('zrusit').onclick = () => { st.hladat = ''; st.skupina = 'all'; st.stav = 'all'; $('hladat').value = ''; $('stavFilter').value = 'all'; kresli(); $('hladat').focus(); };
  $('csvBtn').onclick = exportCsv;
  $('tlacBtn').onclick = () => window.print();
}

function nastavTemu() {
  const btn = $('themeToggleBtn');
  const popis = () => { btn.textContent = document.documentElement.dataset.theme === 'dark' ? '☀️' : '🌙'; };
  popis();
  btn.onclick = () => {
    const dalsia = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = dalsia;
    try { localStorage.setItem('fp-theme', dalsia); } catch (e) { /* bez úložiska platí len do obnovenia */ }
    popis();
  };
}

(async function init() {
  nastavTemu();
  try {
    const { data, zdroj } = await nacitajNavrh();
    st.zdroj = zdroj;
    pripravRiadky(buildModel(data, nastaveniaKabelaze()));
  } catch (e) {
    $('sumaPopis').textContent = 'Návrh budov sa nepodarilo načítať';
    $('sumaDetail').textContent = e.message;
    return;
  }
  $('zdrojNavrhu').textContent = st.zdroj;
  $('datumCien').textContent = DATUM_CIEN;
  $('danPopis').innerHTML = st.pobocky.filter(b => DAN[b.kod]).map(b => { const d = DAN[b.kod]; return `${esc(d.kde)} ${(d.sadzba * 100).toLocaleString('sk-SK', { maximumFractionDigits: 3 })} % (<a href="${esc(d.url)}" target="_blank" rel="noopener">${esc(d.zdroj)}</a>)`; }).join(', ');
  $('nieJe').innerHTML = NIE_JE_V_CENE.map(t => `<li>${esc(t)}</li>`).join('');
  nastavUi();
  kresli();
})();
