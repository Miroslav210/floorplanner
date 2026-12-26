/**
 * Enterprise Network CAD – Cenová ponuka: cenník.
 *
 * Každá položka:
 *  cena   – USD za jednotku bez dane
 *  stav   – 'zdroj' = cena prečítaná na stránke predajcu, 'odhad' = vlastný odhad
 *  druh   – nové / repasované / použité / …
 *  datum  – z ktorého dňa je cena; null = predajca ukázal staršiu kópiu stránky bez dátumu
 *  mnozstvo(b) – počet pre jednu pobočku, b = súhrn z pôdorysu (pozri zhrnPobocku v app.js)
 *
 * Keď sa zmení pôdorys, množstvá sa prepočítajú samé. Ceny sa menia ručne tu.
 */

// deň, keď boli ceny vyhľadané
export const DATUM_CIEN = '26. 12. 2026';

// daň z predaja (sales tax) podľa adresy pobočky, počíta sa len z tovaru
export const DAN = {
  A: { sadzba: 0.08875, kde: 'New York City', zdroj: 'Stripe', url: 'https://stripe.com/resources/more/new-york-sales-tax-rate' },
  B: { sadzba: 0.0825, kde: 'Austin', zdroj: 'Kintsugi', url: 'https://trykintsugi.com/sales-tax-guides/usa/texas/austin' }
};

export const SKUPINY = [
  { id: 'siet', nazov: 'Sieťové prvky' },
  { id: 'kabelaz', nazov: 'Kabeláž, racky a napájanie' },
  { id: 'servery', nazov: 'Servery a zálohovanie' },
  { id: 'koncove', nazov: 'Počítače, telefóny, tlačiarne, TV' },
  { id: 'bezpecnost', nazov: 'Kamery a prístup' },
  { id: 'praca', nazov: 'Práca', sluzba: true }
];

const baliky = (ks, po) => Math.ceil(ks / po);

export const POLOZKY = [
  // ---------- sieťové prvky ----------
  { id: 'router', skupina: 'siet', nazov: 'Router', model: 'Cisco ISR4331-SEC/K9', naco: 'Internet a VPN tunel medzi pobočkami', jednotka: 'ks',
    cena: 184.99, stav: 'zdroj', druh: 'repasované', zdroj: 'NetworkTigers', url: 'https://www.networktigers.com/products/isr4331-seck9-cisco-router', datum: DATUM_CIEN,
    pozn: 'Verzia SEC má licenciu na šifrovanie, bez nej router nevie IPsec VPN.', mnozstvo: b => b.router },
  { id: 'core', skupina: 'siet', nazov: 'Hlavný switch (CORE-A, DIST-B)', model: 'Cisco WS-C3650-24PS-S', naco: 'Spája access switche, servery a router', jednotka: 'ks',
    cena: 166.99, stav: 'zdroj', druh: 'repasované', zdroj: 'NetworkTigers', url: 'https://www.networktigers.com/products/ws-c3650-24ps-s-cisco-switch', datum: DATUM_CIEN, mnozstvo: b => b.core },
  { id: 'access', skupina: 'siet', nazov: 'Access switch, 24 portov PoE', model: 'Cisco WS-C3560-24PS-S', naco: 'PC, telefóny, AP, kamery a čítačky', jednotka: 'ks',
    cena: 85, stav: 'zdroj', druh: 'repasované', zdroj: 'DirectMacro', url: 'https://directmacro.com/cisco-ws-c3560-24ps-s.html', datum: DATUM_CIEN,
    pozn: 'Počet vychádza zo skutočného počtu káblov. V Packet Traceri stačí jeden na podlažie.', mnozstvo: b => b.access },
  { id: 'wlc', skupina: 'siet', nazov: 'Wi-Fi kontrolér', model: 'Cisco AIR-CT3504-K9', naco: 'Riadi všetky AP v pobočke', jednotka: 'ks',
    cena: 449.98, stav: 'zdroj', druh: 'stav neuvedený', zdroj: 'Newtown Spares', url: 'https://newtownspares.com/air-ct3504-k9', datum: DATUM_CIEN,
    pozn: 'Predajca nepíše, či je nový alebo repasovaný. Iný obchod ho má za 3 499,95 $.', mnozstvo: () => 1 },
  { id: 'ap', skupina: 'siet', nazov: 'Wi-Fi AP', model: 'Cisco AIR-CAP3702I-B-K9', naco: 'Wi-Fi pokrytie na strope', jednotka: 'ks',
    cena: 29.99, stav: 'zdroj', druh: 'použité', zdroj: 'Alta Technologies', url: 'https://altatechnologies.com/products/cisco-air-cap3702i-b-k9', datum: null,
    pozn: 'Predajca mal skladom len 12 ks, zvyšok by bolo treba dokúpiť inde.', mnozstvo: b => b.typ.AP || 0 },
  { id: 'aplic', skupina: 'siet', nazov: 'Licencia na AP', model: 'Cisco LIC-CT3504-1A', naco: 'Kontrolér ju potrebuje na každé AP', jednotka: 'ks',
    cena: 154.01, stav: 'zdroj', druh: 'nové', zdroj: 'Hummingbird Networks', url: 'https://www.hummingbirdnetworks.com/cisco-wireless-lan-controller-adder-license-lic-ct3504-1a/', datum: DATUM_CIEN, mnozstvo: b => b.typ.AP || 0 },
  { id: 'lte', skupina: 'siet', nazov: 'LTE router', model: 'Teltonika RUT241', naco: 'Záložný internet pri výpadku ISP', jednotka: 'ks',
    cena: 237, stav: 'zdroj', druh: 'nové', zdroj: 'Linovision', url: 'https://linovision.com/products/teltonika-rut241-industrial-4g-lte-cellular-wi-fi-router', datum: '25. 12. 2026',
    pozn: 'Pred nákupom overiť, či verzia podporuje pásma operátora v USA.', mnozstvo: b => b.lte },
  { id: 'labr', skupina: 'siet', nazov: 'Testovací router (lab)', model: 'Cisco ISR4331-SEC/K9', naco: 'Skúšanie zapojení mimo ostrej siete', jednotka: 'ks',
    cena: 184.99, stav: 'zdroj', druh: 'repasované', zdroj: 'NetworkTigers', url: 'https://www.networktigers.com/products/isr4331-seck9-cisco-router', datum: DATUM_CIEN,
    pozn: 'Predajca mal skladom 2 ks, na ostrú sieť aj lab spolu treba 4.', mnozstvo: b => b.labRouter },
  { id: 'labs', skupina: 'siet', nazov: 'Testovací switch (lab)', model: 'Cisco WS-C3560-24PS-S', naco: 'Skúšanie zapojení mimo ostrej siete', jednotka: 'ks',
    cena: 85, stav: 'zdroj', druh: 'repasované', zdroj: 'DirectMacro', url: 'https://directmacro.com/cisco-ws-c3560-24ps-s.html', datum: DATUM_CIEN, mnozstvo: b => b.typ.LAB || 0 },

  // ---------- kabeláž, racky, napájanie ----------
  { id: 'cat6', skupina: 'kabelaz', nazov: 'Kábel Cat6, box 305 m', model: 'Southwire 56918949, CMR, 23 AWG', naco: 'Rozvody od rackov k zásuvkám', jednotka: 'box',
    cena: 195, stav: 'zdroj', druh: 'nové', zdroj: 'The Home Depot', url: 'https://www.homedepot.com/p/202316391', datum: '21. 12. 2026',
    pozn: 'Dĺžka je z výpočtu v záložke Kabeláž, boxy sa rátajú pre každú pobočku zvlášť.', mnozstvo: b => baliky(b.metre, 305) },
  { id: 'zasuvka', skupina: 'kabelaz', nazov: 'Zásuvka RJ45 Cat6', model: 'Monoprice 7092, na povrch', naco: 'Stena, strop aj body pri dverách', jednotka: 'ks',
    cena: 5.99, stav: 'zdroj', druh: 'nové', zdroj: 'Zoro', url: 'https://zoro.com/monoprice-surface-mount-box-cat6-1p-white-7092/i/G4474267', datum: DATUM_CIEN, mnozstvo: b => b.kable },
  { id: 'panel', skupina: 'kabelaz', nazov: 'Patch panel, 24 portov Cat6', model: 'Monoprice 107253', naco: 'Ukončenie káblov v racku', jednotka: 'ks',
    cena: 40.94, stav: 'zdroj', druh: 'nové', zdroj: 'Newegg', url: 'https://www.newegg.com/black-monoprice-107253-patch-panels/p/0N6-01B8-00240', datum: null, mnozstvo: b => b.panel },
  { id: 'patch1', skupina: 'kabelaz', nazov: 'Patch kábel 0,3 m, balenie 10 ks', model: 'Cat6, 1 ft', naco: 'Patch panel → switch, stropný bod → AP a kamera', jednotka: 'bal.',
    cena: 38.83, stav: 'zdroj', druh: 'nové', zdroj: 'Staples', url: 'https://www.staples.com/1-ft-cat6-ethernet-cable-10-pack-etl-verified-blue-cat6-patch-cord-snagless-rj45-connectors-24-awg-utp/product_IM17FZ932', datum: DATUM_CIEN,
    mnozstvo: b => baliky(b.kable + b.strop, 10) },
  { id: 'patch10', skupina: 'kabelaz', nazov: 'Patch kábel 3 m, balenie 10 ks', model: 'Intellinet Cat6, 10 ft', naco: 'Zásuvka → zariadenie, prepojenia medzi rackmi', jednotka: 'bal.',
    cena: 47.99, stav: 'zdroj', druh: 'nové', zdroj: 'Staples', url: 'https://www.staples.com/intellinet-network-solutions-10ft-cat-6-ethernet-cable-23-awg-black-10-pack-ici745215/product_24653456', datum: DATUM_CIEN,
    mnozstvo: b => baliky(b.kable - b.strop + b.prepoje, 10) },
  { id: 'organizer', skupina: 'kabelaz', nazov: 'Organizér káblov 1U', model: 'StarTech CMDUCT1UX', naco: 'Poriadok medzi panelom a switchom', jednotka: 'ks',
    cena: 39.99, stav: 'zdroj', druh: 'nové', zdroj: 'Newegg', url: 'https://www.newegg.com/startech-cmduct1ux-cable-guide/p/N82E16899999096', datum: '21. 10. 2026', mnozstvo: b => b.organizer },
  { id: 'zlab', skupina: 'kabelaz', nazov: 'Káblové žľaby, lišty, príchytky', model: 'spojovací materiál', naco: 'Vedenie káblov chodbou a k zásuvkám', jednotka: 'podlažie',
    cena: 400, stav: 'odhad', druh: 'nové', pozn: 'Vlastný odhad, presná cena závisí od obhliadky.', mnozstvo: b => b.podlazia },
  { id: 'rack', skupina: 'kabelaz', nazov: 'Rack 42U s dverami', model: 'Tripp Lite SR42UB', naco: 'Serverovňa a IDF miestnosť', jednotka: 'ks',
    cena: 1619.99, stav: 'zdroj', druh: 'nové', zdroj: 'Newegg', url: 'https://www.newegg.com/tripp-lite-sr42ub-rack-enclosure/p/N82E16816228002', datum: '11. 12. 2026', mnozstvo: b => b.rack },
  { id: 'pdu', skupina: 'kabelaz', nazov: 'Rozvodný panel do racku (PDU)', model: 'Tripp Lite PDU1215, 120 V, 13 zásuviek', naco: 'Napájanie zariadení v racku', jednotka: 'ks',
    cena: 116.99, stav: 'zdroj', druh: 'nové', zdroj: 'Newegg', url: 'https://www.newegg.com/tripp-lite-pdu1215-100-120-127-v-rackmount-basic/p/N82E16812120344', datum: null, mnozstvo: b => b.rack },
  { id: 'ups15', skupina: 'kabelaz', nazov: 'UPS 1500 VA do racku', model: 'APC SMT1500RM2UC, 120 V', naco: 'Záloha napájania menších rackov', jednotka: 'ks',
    cena: 927.5, stav: 'zdroj', druh: 'nové', zdroj: 'Newegg', url: 'https://www.newegg.com/apc-smt1500rm2uc-nema-5-15r/p/N82E16842301691', datum: '25. 12. 2026', mnozstvo: b => b.upsMala },
  { id: 'ups30', skupina: 'kabelaz', nazov: 'UPS 3000 VA do racku', model: 'APC SMT3000RM2UC, 120 V', naco: 'Hlavné racky a rack s viac ako 4 PoE switchmi', jednotka: 'ks',
    cena: 1830.99, stav: 'zdroj', druh: 'nové', zdroj: 'Newegg', url: 'https://www.newegg.com/apc-smt3000rm2uc-6-x-nema-5-15r-2-x-nema-5-20r/p/N82E16842301695', datum: null,
    pozn: 'Rack ACCESS v Austine napája 8 PoE switchov, preto má väčšiu UPS než v záložke Kabeláž.', mnozstvo: b => b.upsVelka },

  // ---------- servery a zálohovanie ----------
  { id: 'server', skupina: 'servery', nazov: 'Server do racku', model: 'Dell PowerEdge R260, Xeon E-2436, 16 GB, 2 TB', naco: 'DHCP v každej pobočke, v New Yorku aj zálohy', jednotka: 'ks',
    cena: 4049, stav: 'zdroj', druh: 'nové', zdroj: 'Dell', url: 'https://www.dell.com/en-us/shop/ipovw/poweredge-r260', datum: '25. 12. 2026',
    pozn: 'SRV-A a SRV-BACKUP v New Yorku, SRV-B v Austine. Cena je bez operačného systému.', mnozstvo: b => (b.kod === 'A' ? 2 : 1) },
  { id: 'disk', skupina: 'servery', nazov: 'Disk 8 TB na zálohy', model: 'Seagate IronWolf ST8000VN004', naco: 'SRV-BACKUP, dva disky s rovnakým obsahom', jednotka: 'ks',
    cena: 324.99, stav: 'zdroj', druh: 'nové', zdroj: 'Newegg', url: 'https://www.newegg.com/seagate-ironwolf-st8000vn004-8tb/p/N82E16822184796', datum: '25. 12. 2026', mnozstvo: b => (b.kod === 'A' ? 2 : 0) },

  // ---------- koncové zariadenia ----------
  { id: 'pc', skupina: 'koncove', nazov: 'Počítač', model: 'Dell Pro Micro QCM1255, Ryzen 5, 16 GB, 256 GB, Win 11 Pro', naco: 'Pracovné miesta', jednotka: 'ks',
    cena: 1369, stav: 'zdroj', druh: 'nové', zdroj: 'Dell', url: 'https://www.dell.com/en-us/shop/desktop-computers/spd/dellpromicroqcm1255', datum: '24. 12. 2026',
    pozn: 'S 8 GB pamäte stojí 1 051 $.', mnozstvo: b => b.typ.PC || 0 },
  { id: 'monitor', skupina: 'koncove', nazov: 'Monitor 24"', model: 'Dell Pro E2425HM', naco: 'Jeden ku každému počítaču', jednotka: 'ks',
    cena: 173.49, stav: 'zdroj', druh: 'nové', zdroj: 'Staples', url: 'https://www.staples.com/dell-pro-e2425hm-24-led-monitor-dell-e2425hm/product_IM1SQ4127', datum: '25. 10. 2026', mnozstvo: b => b.typ.PC || 0 },
  { id: 'notebook', skupina: 'koncove', nazov: 'Notebook', model: 'Lenovo ThinkPad E16 Gen 3, 16 GB, 512 GB', naco: 'Testovací a sieťový lab', jednotka: 'ks',
    cena: 1099.99, stav: 'zdroj', druh: 'nové', zdroj: 'Staples', url: 'https://www.staples.com/lenovo-thinkpad-e16-gen-3-16-touch-laptop-intel-core-5-210h-16gb-ram-512gb-ssd-windows-11-pro-21tf001rus/product_24795108', datum: DATUM_CIEN, mnozstvo: b => b.typ.NB || 0 },
  { id: 'telefon', skupina: 'koncove', nazov: 'IP telefón', model: 'Cisco CP-7841-K9', naco: 'Pracovné miesta a recepcie', jednotka: 'ks',
    cena: 61.57, stav: 'zdroj', druh: 'repasované', zdroj: 'CablesAndKits', url: 'https://www.cablesandkits.com/networking/voip-phones/cp-7841-k9/pro-9857/', datum: DATUM_CIEN,
    pozn: 'Cena platí pri odbere 50 a viac kusov, preto objednať pre obe pobočky naraz.', mnozstvo: b => b.typ.VOIP || 0 },
  { id: 'tlaciaren', skupina: 'koncove', nazov: 'Tlačiareň so skenerom', model: 'HP LaserJet Pro MFP 4101fdn', naco: 'Spoločná tlač po sieti', jednotka: 'ks',
    cena: 659.99, stav: 'zdroj', druh: 'nové', zdroj: 'Staples', url: 'https://www.staples.com/hp-laserjet-pro-mfp-4101fdn-laser-printer-scan-copy-fax-mobile-print-secure-best-for-office-ethernet-only-2z618f/product_24532766', datum: DATUM_CIEN, mnozstvo: b => b.typ.PRN || 0 },
  { id: 'tv', skupina: 'koncove', nazov: 'TV 55" 4K', model: 'Samsung BE55HX-H', naco: 'Zasadačky a videosteny v NOC', jednotka: 'ks',
    cena: 999, stav: 'zdroj', druh: 'nové', zdroj: 'Staples', url: 'https://www.staples.com/samsung-behx-h-series-55-wall-mounted-business-tv-for-digital-signage-be5hx-h/product_24800573', datum: DATUM_CIEN, mnozstvo: b => b.typ.TV || 0 },

  // ---------- kamery a prístup ----------
  { id: 'kamera', skupina: 'bezpecnost', nazov: 'IP kamera PoE, 12 MP', model: 'Reolink P344', naco: 'Chodby a vstupy', jednotka: 'ks',
    cena: 149.99, stav: 'zdroj', druh: 'nové', zdroj: 'Best Buy', url: 'https://www.bestbuy.com/product/reolink-indoor-outdoor-add-on-or-stand-alone-wired-poe-4k-12mp-security-dome-ip-camera-smart-ai-search-color-night-vision-white/J3R84PK87V', datum: '10. 11. 2026', mnozstvo: b => b.typ.CAM || 0 },
  { id: 'nvr', skupina: 'bezpecnost', nazov: 'Záznamník kamier (NVR), 4 TB', model: 'Reolink RLN16-410', naco: 'Nahráva kamery priamo v pobočke', jednotka: 'ks',
    cena: 459.99, stav: 'zdroj', druh: 'nové', zdroj: 'Walmart', url: 'https://www.walmart.com/ip/Reolink-16-Channel-PoE-Wi-Fi-Video-Recorder-with-4TB-HDD-Supports-24-7-Local-Recording-NVR-RLN16-410/851119719', datum: DATUM_CIEN, mnozstvo: () => 1 },
  { id: 'citacka', skupina: 'bezpecnost', nazov: 'Čítačka kariet pri dverách', model: 'UniFi Access G2 Reader', naco: 'Dvere s čítačkou', jednotka: 'ks',
    cena: 139, stav: 'zdroj', druh: 'nové', zdroj: 'Ubiquiti', url: 'https://store.ui.com/us/en/category/door-access-readers/products/ua-g2', datum: DATUM_CIEN, mnozstvo: b => b.citacka },
  { id: 'hub', skupina: 'bezpecnost', nazov: 'Riadiaca jednotka dverí', model: 'UniFi Door Hub', naco: 'Ovláda zámok, jedna na dvere', jednotka: 'ks',
    cena: 199, stav: 'zdroj', druh: 'nové', zdroj: 'Ubiquiti', url: 'https://store.ui.com/us/en/category/door-access-readers/products/ua-g2', datum: DATUM_CIEN,
    pozn: 'S príplatkom na stránke 219 $.', mnozstvo: b => b.citacka },
  { id: 'konzola', skupina: 'bezpecnost', nazov: 'Konzola prístupového systému', model: 'UniFi konzola s aplikáciou Access', naco: 'Karty a práva na dvere', jednotka: 'ks',
    cena: 400, stav: 'odhad', druh: 'nové', pozn: 'Vlastný odhad, model treba vybrať.', mnozstvo: b => (b.citacka ? 1 : 0) },
  { id: 'zamok', skupina: 'bezpecnost', nazov: 'Elektrický zámok do dverí', model: '12 V otvárač', naco: 'Dvere s čítačkou', jednotka: 'ks',
    cena: 60, stav: 'odhad', druh: 'nové', pozn: 'Vlastný odhad, typ závisí od dverí.', mnozstvo: b => b.citacka },
  { id: 'turniket', skupina: 'bezpecnost', nazov: 'Turniket s čítačkou', model: 'ZKAccess TS2122', naco: 'Vstupná hala', jednotka: 'ks',
    cena: 4306.5, stav: 'zdroj', druh: 'nové', zdroj: 'Surveillance-Video', url: 'https://www.surveillance-video.com/security-ts2122.html', datum: DATUM_CIEN, mnozstvo: b => b.turniket },

  // ---------- práca ----------
  { id: 'pokladka', skupina: 'praca', nazov: 'Natiahnutie a zapojenie kábla', model: 'práca na jeden kábel', naco: 'Pokládka, zásuvka, patch panel, meranie', jednotka: 'kábel',
    cena: 120, stav: 'odhad', druh: 'služba', zdroj: 'Monoprice', url: 'https://www.monoprice.com/p/resources/cat6-cable-installation-costs-what-you-really-pay-for',
    pozn: 'Odhad. Zdroj uvádza 125 až 300 $ za kábel aj s materiálom, materiál je tu účtovaný zvlášť.', mnozstvo: b => b.kable },
  { id: 'technik', skupina: 'praca', nazov: 'Montáž a nastavenie zariadení', model: 'sieťový technik, hodina', naco: 'Racky, switche, router, Wi-Fi, servery', jednotka: 'h',
    cena: 100, stav: 'odhad', druh: 'služba', zdroj: 'Monoprice', url: 'https://www.monoprice.com/p/resources/cat6-cable-installation-costs-what-you-really-pay-for',
    pozn: 'Počet hodín je odhad. Zdroj uvádza 50 až 100 $ za hodinu.', mnozstvo: b => (b.kod === 'A' ? 50 : 40) },
  { id: 'dokumentacia', skupina: 'praca', nazov: 'Testovanie, odovzdanie, zaškolenie', model: 'sieťový technik, hodina', naco: 'Skúšobná prevádzka a dokumentácia', jednotka: 'h',
    cena: 100, stav: 'odhad', druh: 'služba', pozn: 'Počet hodín je odhad.', mnozstvo: () => 8 }
];

// mesačné platby, do jednorazovej sumy sa nerátajú
export const MESACNE = [
  { pobocka: 'A', nazov: 'Internet 1 Gb/s, New York', model: 'Verizon Business Fios', cena: 149, stav: 'zdroj', zdroj: 'Verizon', url: 'https://www.verizon.com/business/products/fios-internet/', datum: DATUM_CIEN, pozn: 'Zmluva na 2 roky. Pevná IP adresa pre VPN sa dopláca, jej cenu stránka neuvádza.' },
  { pobocka: 'B', nazov: 'Internet 1 Gb/s, Austin', model: 'AT&T Business Fiber', cena: 140, stav: 'zdroj', zdroj: 'AT&T', url: 'https://business.att.com/products/business-fiber-internet', datum: DATUM_CIEN, pozn: 'Akciová cena, akcia končí 6. 1. 2027. Cenu pevnej IP adresy stránka neuvádza.' },
  { pobocka: 'B', nazov: 'SIM pre záložný LTE internet', model: 'dátový paušál', cena: 50, stav: 'odhad', pozn: 'Vlastný odhad.' }
];

export const NIE_JE_V_CENE = [
  'nábytok, stoly a skrine',
  'firewall ASA (v návrhu zatiaľ nie je)',
  'operačný systém serverov a softvérové licencie okrem licencií na AP',
  'telefónna ústredňa a jej licencie',
  'cloudová záloha (rieši sa až na záver)',
  'doprava, stavebné úpravy a silnoprúd'
];
