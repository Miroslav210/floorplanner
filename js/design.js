/**
 * Enterprise Network CAD – spoločný návrh pre 2D a Kabeláž.
 * Základ je NEXUS_navrh_budovy.json z webu. Zmeny a importy sa pamätajú v prehliadači (localStorage),
 * takže prechod medzi stránkami ani obnovenie stránky nič nestratí.
 */
const FPDesign = (() => {
  const URL_JSON = 'NEXUS_navrh_budovy.json';
  const KEY = 'fp-design';

  const hash = s => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(36); };
  const valid = d => !!(d && Array.isArray(d.buildings) && d.buildings.length && d.buildings.every(b => Array.isArray(b.floors) && b.floors.length));

  function readSaved() {
    try {
      const s = JSON.parse(localStorage.getItem(KEY) || 'null');
      return s && valid(s.data) ? s : null;
    } catch (e) { return null; }
  }

  async function fetchWeb() {
    try {
      const res = await fetch(URL_JSON, { cache: 'no-store' });
      if (!res.ok) return null;
      const text = await res.text();
      const data = JSON.parse(text);
      return valid(data) ? { data, hash: hash(text) } : null;
    } catch (e) { return null; }
  }

  let webHash = null;

  /** Vráti { data, saved, name, newer }; data = null, keď sa nedá načítať nič. */
  async function load() {
    const saved = readSaved();
    const web = await fetchWeb();
    webHash = web && web.hash;
    if (saved) return { data: saved.data, saved: true, name: saved.name, newer: !!(web && saved.base && saved.base !== web.hash) };
    return { data: web && web.data, saved: false, name: URL_JSON, newer: false };
  }

  /** edited = ručné zmeny z 2D, ktoré ešte nie sú v exportovanom súbore. */
  function save(data, { name, edited }) {
    const prev = readSaved();
    const base = edited && prev ? prev.base : webHash;
    try {
      localStorage.setItem(KEY, JSON.stringify({ data, name: name || (prev && prev.name) || URL_JSON, edited, base }));
      return true;
    } catch (e) { return false; }
  }

  function markExported() {
    const s = readSaved();
    if (!s) return;
    s.edited = false;
    try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) {}
  }

  /** Pred prepísaním neexportovaných zmien sa opýta. */
  function confirmReplace() {
    const s = readSaved();
    return !s || !s.edited || confirm('V 2D máš zmeny, ktoré si ešte neexportoval. Naozaj ich prepísať?');
  }

  function clear() { try { localStorage.removeItem(KEY); } catch (e) {} }

  const describe = r => !r.saved ? 'z webu' : `uložený v prehliadači (${r.name})${r.newer ? ' · na webe je iná verzia' : ''}`;

  return { load, save, clear, valid, confirmReplace, markExported, describe };
})();
window.FPDesign = FPDesign;

// Po návrate tlačidlom Späť načítať aktuálny návrh, nie zapamätanú stránku
window.addEventListener('pageshow', e => { if (e.persisted) location.reload(); });
