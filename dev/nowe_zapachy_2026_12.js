#!/usr/bin/env node
// Zapachy dodane 2.12.2026 (Lp. 101 do 110, decyzja 122). Z dev/dane/nowe_2026_12.json buduje:
//   site/js/nowe-zapachy.js      zapachy w kształcie z API (buildCatalog_ z Code.gs), strona dokłada je do katalogu,
//                                dopóki arkusz sklepu ich nie ma
//   apps-script/Nowe_2026_12.gs  jednorazowa funkcja nowe_2026_12 dla arkusza sklepu (dopisuje brakujące wiersze)
// Użycie: node dev/nowe_zapachy_2026_12.js
'use strict';
const fs = require('fs');
const path = require('path');
const { ROOT, loadBackend, readSheetJson } = require('./wspolne');

const KOLUMNY = ['id', 'aktywny', 'marka', 'nazwa', 'rodzina', 'profil', 'nuty_glowy', 'nuty_serca', 'nuty_bazy', 'opis',
  'sezon', 'pora', 'trwalosc', 'projekcja', 'intensywnosc', 'cena_5', 'cena_10', 'cena_20', 'ml_dostepne', 'podobne',
  'zdjecie_url', 'kolejnosc', 'okazja', 'bestseller', 'klimat', 'renoma', 'nowosc', 'odbior', 'promocja', 'promocja_ml'];
const PORY_ROKU = ['wiosna', 'lato', 'jesień', 'zima'];
const dane = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'dev', 'dane', 'nowe_2026_12.json'), 'utf8'));

// ta sama reguła co dev/konwersja_arkusza.py (intensywnosc_z_projekcji)
const intensywnosc = (p) => (p <= 2.5 ? 1 : p <= 3.5 ? 2 : 3);

function sezon(tekst) {
  const t = tekst.toLowerCase();
  if (t.indexOf('cały rok') !== -1) return PORY_ROKU.join(', ');
  return PORY_ROKU.filter((p) => t.indexOf(p) !== -1).join(', ');
}

function pora(tekst) {
  const t = tekst.toLowerCase();
  const dzien = t.indexOf('dzień') !== -1, wieczor = t.indexOf('wieczór') !== -1;
  return dzien && wieczor ? 'uniwersalna' : wieczor ? 'wieczór' : 'dzień';
}

/** Wiersz zakładki Produkty arkusza sklepu (kolumny jak w Code.gs, wartości jak z getValues). */
function wiersz(z, i) {
  const unisex = /^unisex/.test(z.plec);
  const zdjecie = fs.existsSync(path.join(ROOT, 'site', 'img', 'produkty', z.id + '-800.webp')) ? '/img/produkty/' + z.id + '-800.webp' : '';
  const r = {
    id: z.id, aktywny: 'TAK', marka: z.marka, nazwa: z.nazwa, rodzina: z.rodzina, profil: unisex ? 'unisex' : z.plec,
    nuty_glowy: z.nuty_glowy, nuty_serca: z.nuty_serca, nuty_bazy: z.nuty_bazy, opis: z.opis,
    sezon: sezon(z.pora_roku), pora: pora(z.pora_dnia), trwalosc: z.trwalosc, projekcja: z.projekcja,
    intensywnosc: intensywnosc(z.projekcja), cena_5: '', cena_10: z.cena_10, cena_20: z.cena_20, ml_dostepne: '',
    podobne: z.podobne, zdjecie_url: zdjecie, kolejnosc: 101 + i, okazja: z.okazja, bestseller: '', klimat: z.klimat,
    renoma: z.renoma, nowosc: '', odbior: /bardziej męski/.test(z.plec) ? 'męski' : /bardziej damski/.test(z.plec) ? 'damski' : '',
    promocja: '', promocja_ml: ''
  };
  return KOLUMNY.map((k) => r[k]);
}

function zbuduj(d) {
  const be = loadBackend();
  const rows = d.zapachy.map(wiersz);
  // razem z kopią arkusza sklepu z repozytorium, żeby podobne wskazywały też obecne zapachy (buildCatalog_ zostawia
  // w podobnych tylko aktywne id z katalogu)
  const obecne = be.tableToObjects_(readSheetJson().Produkty);
  const obiekty = obecne.concat(be.tableToObjects_([KOLUMNY].concat(rows)));
  const nowe = d.zapachy.map((z) => z.id);
  const kat = be.buildCatalog_(obiekty, [], {}, be.CONFIG, new Date('2026-12-03T12:00:00Z'));
  kat.products = kat.products.filter((p) => nowe.indexOf(p.id) !== -1);
  if (kat.products.length !== rows.length) throw new Error('buildCatalog_ pominął zapach: ' + kat.products.length);
  // podobne wprost z danych: kopia arkusza w repozytorium jest z października i ma część zapachów jako nieaktywne
  // (np. p60 Bottled Absolu, który w sklepie jest), a strona i tak pomija id, których nie ma w katalogu
  d.zapachy.forEach((z, i) => { kat.products[i].podobne = z.podobne.split(',').map((x) => x.trim()).filter(Boolean); });

  const js = '/* NICCI: zapachy dodane 2.12.2026 (Lp. 101 do 110, decyzja 122). Generuje dev/nowe_zapachy_2026_12.js\n' +
    '   z dev/dane/nowe_2026_12.json; nie edytuj ręcznie. site/js/app.js dokłada je do katalogu, gdy arkusz sklepu\n' +
    '   ich nie ma; zapach o tym samym id w arkuszu ma pierwszeństwo (po uruchomieniu Nowe_2026_12.gs). */\n' +
    'window.NicciNowe = ' + JSON.stringify(JSON.parse(JSON.stringify(kat.products))) + ';\n';

  // dane w krótkich liniach: plik z jedną bardzo długą linią wkleja się z podglądu tylko w części (decyzja 77)
  const dataGs = JSON.stringify(rows.map((r) => Object.fromEntries(KOLUMNY.map((k, j) => [k, r[j]]))), null, 1);
  const gs = '/**\n' +
    ' * NICCI: zapachy dodane 2.12.2026 (Lp. 101 do 110, decyzja 122). Wygenerowane przez dev/nowe_zapachy_2026_12.js.\n' +
    ' *\n' +
    ' * Uruchom raz funkcję nowe_2026_12 z edytora Apps Script przed wznowieniem sprzedaży przez stronę. Nie wymaga\n' +
    ' * nowego Code.gs ani nowego wdrożenia: dopisuje na końcu zakładki Produkty wiersze zapachów, których tam jeszcze\n' +
    ' * nie ma (po id). Istniejących wierszy nie zmienia, więc Twoje wpisy zostają, a ponowne uruchomienie niczego nie\n' +
    ' * dubluje. Do tego czasu zapachy pokazuje strona (site/js/nowe-zapachy.js). Po uruchomieniu plik można usunąć.\n' +
    ' */\n' +
    'const NOWE_2026_12 = ' + dataGs + ';\n\n' +
    'function nowe_2026_12() {\n' +
    '  const sh = ss_().getSheetByName(SHEET.PRODUKTY);\n' +
    '  const H = headerMap_(sh);\n' +
    '  const szer = sh.getLastColumn();\n' +
    '  const n = sh.getLastRow() - 1;\n' +
    '  const ids = n > 0 ? sh.getRange(2, H.id, n, 1).getValues().map(function (r) { return str_(r[0]); }) : [];\n' +
    '  const dodane = [], byly = [], bezKolumny = {};\n' +
    '  NOWE_2026_12.forEach(function (z) {\n' +
    '    if (ids.indexOf(z.id) !== -1) { byly.push(z.id); return; }\n' +
    '    const wiersz = [];\n' +
    '    for (let c = 0; c < szer; c++) wiersz.push(\'\');\n' +
    '    Object.keys(z).forEach(function (k) {\n' +
    '      if (H[k]) wiersz[H[k] - 1] = z[k];\n' +
    '      else if (z[k] !== \'\') bezKolumny[k] = true;\n' +
    '    });\n' +
    '    sh.appendRow(wiersz);\n' +
    '    ids.push(z.id);\n' +
    '    dodane.push(z.id);\n' +
    '  });\n' +
    '  invalidateCatalog_();\n' +
    '  const tekst = \'Nowe zapachy: dopisane \' + dodane.length + \' z \' + NOWE_2026_12.length +\n' +
    '    (dodane.length ? \' (\' + dodane.join(\', \') + \')\' : \'\') +\n' +
    '    (byly.length ? \'; już w arkuszu: \' + byly.join(\', \') : \'\') +\n' +
    '    (Object.keys(bezKolumny).length ? \'; brak kolumn: \' + Object.keys(bezKolumny).join(\', \') : \'\') + \'.\';\n' +
    '  log_(\'INFO\', \'nowe_2026_12\', tekst);\n' +
    '  return tekst;\n' +
    '}\n';
  return { rows, kolumny: KOLUMNY, produkty: kat.products, js, gs };
}

module.exports = { zbuduj, dane, KOLUMNY, intensywnosc };

if (require.main === module) {
  const w = zbuduj(dane());
  fs.writeFileSync(path.join(ROOT, 'site', 'js', 'nowe-zapachy.js'), w.js);
  fs.writeFileSync(path.join(ROOT, 'apps-script', 'Nowe_2026_12.gs'), w.gs);
  console.log('nowe-zapachy.js:', w.produkty.length, 'zapachów,', w.js.length, 'B; zdjęcia:',
    w.produkty.filter((p) => p.zdjecie).map((p) => p.id).join(' ') || 'brak');
}
