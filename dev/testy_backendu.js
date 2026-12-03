#!/usr/bin/env node
// Testy czystych funkcji apps-script/Code.gs i zgodności z site/nicci-api.js. Uruchom: node dev/testy_backendu.js
'use strict';
const assert = require('assert/strict');
const { loadBackend, loadFrontApi, readSheetJson, devConfig, withPlaceholderStock } = require('./wspolne');

const be = loadBackend();
const sheet = readSheetJson();
const cfg = devConfig(be.CONFIG);
const productRows = be.tableToObjects_(withPlaceholderStock(sheet.Produkty, 100));
const setRows = be.tableToObjects_(sheet.Zestawy);
const NOW = new Date('2026-09-23T16:40:00Z'); // 18:40 w Warszawie

// Obiekty z piaskownicy vm mają własne prototypy, więc porównujemy ich kopie JSON.
const deq = (a, b, m) => assert.deepEqual(JSON.parse(JSON.stringify(a)), b, m);

let passed = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

function validBody(over) {
  return Object.assign({
    customer: { name: 'Anna Nowak', email: 'Anna@Example.com', phone: '+48 600 100 200', instagram: '@anna.n' },
    delivery: { method: 'paczkomat', paczkomat: 'waw12m' },
    payment: 'blik',
    consents: { regulamin: true, prywatnosc: true },
    note: '',
    website: '',
    items: [{ type: 'decant', id: 'p01', ml: 10, qty: 1 }]
  }, over || {});
}

// ---------- katalog ----------
test('katalog: tylko aktywne, ceny w groszach, warianty bez ceny ukryte', () => {
  const c = be.buildCatalog_(productRows, setRows, {}, cfg, NOW);
  assert.equal(c.products.length, 94); // październik 2026: 64 + 30 nowych (Lp. 56 i 72 do 100)
  const p01 = c.products.find((p) => p.id === 'p01');
  deq(p01.variants.map((v) => [v.ml, v.price]), [[5, 11000], [10, 19000], [20, 36000]]);
  const p21 = c.products.find((p) => p.id === 'p21');
  deq(p21.variants.map((v) => v.ml), [10, 20]);
  assert.ok(!c.products.some((p) => p.id === 'p57'), 'pozycja bez nazwy nie trafia do katalogu');
  const p43 = c.products.find((p) => p.id === 'p43');
  assert.equal(p43.bestseller, true, 'bestseller z kolumny bestseller');
  deq(p43.klimat, ['slodki', 'orientalny']);
  assert.equal(p43.renoma, 3);
  assert.equal(c.products.find((p) => p.id === 'p86').profil, 'damski');
  deq(c.shipping, { paczkomat: 1499, kurier: 1999 });
  assert.equal(c.freeShippingFrom, 20000);
});

test('katalog: produkt ze stanem, ale bez żadnej ceny znika z listy i z podobnych', () => {
  const rows = productRows.map((r) => (r.id === 'p02' ? Object.assign({}, r, { cena_5: '', cena_10: '', cena_20: '' }) : r));
  const c = be.buildCatalog_(rows, setRows, {}, cfg, NOW);
  assert.ok(!c.products.some((p) => p.id === 'p02'), 'p02 ma stan, a nie ma cen');
  assert.ok(!c.products.some((p) => p.podobne.indexOf('p02') !== -1), 'podobne nie wskazują na produkt bez cen');
  const p34 = c.products.find((p) => p.id === 'p34');
  assert.ok(p34 && p34.variants.length === 0, 'wyprzedany (0 ml) bez cen zostaje jako wyprzedany');
});

test('katalog: rezerwacja obniża dostępność, niski stan ustawia malo i zostalo', () => {
  const c = be.buildCatalog_(productRows, setRows, { p01: 78 }, cfg, NOW);
  const p01 = c.products.find((p) => p.id === 'p01');
  assert.equal(p01.malo, true);
  assert.equal(p01.zostalo, 22);
  deq(p01.variants.map((v) => v.available), [true, true, true]);
  const c2 = be.buildCatalog_(productRows, setRows, { p01: 88 }, cfg, NOW);
  const q = c2.products.find((p) => p.id === 'p01');
  deq(q.variants.map((v) => v.available), [true, true, false]);
  const c3 = be.buildCatalog_(productRows, setRows, { p01: 97 }, cfg, NOW);
  const r = c3.products.find((p) => p.id === 'p01');
  assert.equal(r.malo, false, 'poniżej najmniejszego wariantu to wyprzedane, nie niski stan');
  assert.ok(r.variants.every((v) => !v.available));
});

test('katalog: wyprzedane mają malo=false i brak dostępnych wariantów', () => {
  const c = be.buildCatalog_(productRows, setRows, { p01: 100 }, cfg, NOW);
  const p01 = c.products.find((p) => p.id === 'p01');
  assert.equal(p01.variants.length, 3, 'ceny zostają, znika tylko dostępność');
  assert.ok(p01.variants.every((v) => !v.available));
  assert.equal(p01.malo, false);
  assert.equal(p01.zostalo, null);
  const p34 = c.products.find((p) => p.id === 'p34');
  assert.equal(p34.variants.length, 0);
  assert.equal(p34.malo, false);
});

test('zestawy: oszczędność tylko gdy są ceny wszystkich składników, brakujący składnik nazwany', () => {
  const c = be.buildCatalog_(productRows, setRows, {}, cfg, NOW);
  const lv = c.sets.find((s) => s.id === 'z01');
  assert.equal(lv.price, 55000);
  assert.equal(lv.cenaOsobno, 63000);
  assert.equal(lv.available, true);
  // Sweet & Spicy: Lost Cherry (niedostępny, bez cen) zastąpiony Wet Cherry Liquor, zestaw dostępny (właściciel, październik 2026)
  const sweet = c.sets.find((s) => s.id === 'z04');
  assert.equal(sweet.available, true);
  deq(sweet.sklad.map((x) => x.id), ['p08', 'p24', 'p29', 'p98', 'p43']);
  // zestaw z niedostępnym składnikiem: nazwany składnik i brak oszczędności
  const bezCen = c.sets.find((s) => s.id === 'z07');
  assert.equal(bezCen.available, false);
  const winter = c.sets.find((s) => s.id === 'z07');
  deq(winter.sklad.filter((x) => !x.available).map((x) => x.nazwa), ['Bottled Absolu']);
  assert.ok(!c.sets.some((s) => s.id === 'z02'), 'zestaw nieaktywny ukryty');
});

test('rezerwacje: liczą się tylko NOWE przed terminem', () => {
  const rows = [
    { status: 'NOWE', rezerwacja_do: new Date(NOW.getTime() + 3600e3), ml_json: '{"p01":15,"p02":5}' },
    { status: 'NOWE', rezerwacja_do: new Date(NOW.getTime() - 1), ml_json: '{"p01":100}' },
    { status: 'OPŁACONE', rezerwacja_do: new Date(NOW.getTime() + 3600e3), ml_json: '{"p01":100}' },
    { status: 'nowe', rezerwacja_do: new Date(NOW.getTime() + 3600e3).toISOString(), ml_json: '{"p01":5}' }
  ];
  deq(be.reservedMl_(rows, NOW), { p01: 20, p02: 5 });
});

// ---------- walidacja ----------
test('walidacja: poprawne zamówienie przechodzi i jest znormalizowane', () => {
  const v = be.validateOrder_(validBody(), cfg);
  assert.equal(v.ok, true);
  assert.equal(v.data.customer.email, 'anna@example.com');
  assert.equal(v.data.customer.instagram, 'anna.n');
  assert.equal(v.data.delivery.paczkomat, 'WAW12M');
});

test('walidacja: zwraca listę pól jak w tabeli z architektury', () => {
  const v = be.validateOrder_({
    customer: { name: 'Al', email: 'zly@', phone: '600 100', instagram: 'z spacją' },
    delivery: { method: 'kurier', street: '', postcode: '00000', city: '' },
    payment: 'karta', consents: { regulamin: true }, note: 'x'.repeat(301),
    items: [{ type: 'decant', id: 'p01', ml: 7, qty: 1 }]
  }, cfg);
  assert.equal(v.ok, false);
  deq(v.fields.sort(), ['city', 'email', 'instagram', 'items', 'name', 'note', 'payment', 'phone',
    'postcode', 'prywatnosc', 'street'].sort());
});

test('walidacja: paczkomat 4-12 znaków, ilość 1-5, typ pozycji', () => {
  deq(be.validateOrder_(validBody({ delivery: { method: 'paczkomat', paczkomat: 'AB' } }), cfg).fields, ['paczkomat']);
  deq(be.validateOrder_(validBody({ items: [{ type: 'decant', id: 'p01', ml: 5, qty: 6 }] }), cfg).fields, ['items']);
  deq(be.validateOrder_(validBody({ items: [{ type: 'hack', id: 'p01', qty: 1 }] }), cfg).fields, ['items']);
  deq(be.validateOrder_(validBody({ items: [] }), cfg).fields, ['items']);
});

test('walidacja: te same pozycje są łączone z limitem 5', () => {
  const v = be.validateOrder_(validBody({ items: [
    { type: 'decant', id: 'p01', ml: 10, qty: 4 }, { type: 'decant', id: 'p01', ml: 10, qty: 3 }] }), cfg);
  deq(v.data.items, [{ type: 'decant', id: 'p01', ml: 10, qty: 5 }]);
});

// ---------- wycena ----------
test('wycena: ceny z arkusza, dostawa, darmowa od progu', () => {
  const r = be.priceOrder_([{ type: 'decant', id: 'p01', ml: 10, qty: 1 }], 'paczkomat', productRows, setRows, {}, cfg);
  assert.equal(r.ok, true);
  assert.equal(r.subtotal, 19000);
  assert.equal(r.shipping, 1499);
  assert.equal(r.total, 20499);
  const r2 = be.priceOrder_([{ type: 'decant', id: 'p01', ml: 20, qty: 1 }], 'kurier', productRows, setRows, {}, cfg);
  assert.equal(r2.shipping, 0);
  assert.equal(r2.total, 36000);
});

test('wycena: zestaw zużywa ml składników', () => {
  const r = be.priceOrder_([{ type: 'set', id: 'z01', qty: 2 }], 'paczkomat', productRows, setRows, {}, cfg);
  assert.equal(r.ok, true);
  assert.equal(r.subtotal, 110000);
  deq(r.need, { p01: 10, p02: 10, p03: 10, p04: 10, p05: 10 });
});

test('wycena: nieznana pozycja albo wariant bez ceny to invalid_item', () => {
  assert.equal(be.priceOrder_([{ type: 'decant', id: 'p999', ml: 5, qty: 1 }], 'paczkomat', productRows, setRows, {}, cfg).error, 'invalid_item');
  assert.equal(be.priceOrder_([{ type: 'decant', id: 'p21', ml: 5, qty: 1 }], 'paczkomat', productRows, setRows, {}, cfg).error, 'invalid_item');
  assert.equal(be.priceOrder_([{ type: 'set', id: 'z02', qty: 1 }], 'paczkomat', productRows, setRows, {}, cfg).error, 'invalid_item');
});

test('wycena: brak stanu zwraca shortages z dostępnymi podobnymi', () => {
  const r = be.priceOrder_([{ type: 'decant', id: 'p01', ml: 20, qty: 1 }], 'paczkomat', productRows, setRows, { p01: 90, p46: 100 }, cfg);
  assert.equal(r.error, 'out_of_stock');
  assert.equal(r.shortages[0].id, 'p01');
  assert.equal(r.shortages[0].zostalo, 10);
  assert.ok(!r.shortages[0].podobne.some((x) => x.id === 'p46'), 'podobny bez stanu nie jest proponowany');
  assert.ok(r.shortages[0].podobne.some((x) => x.id === 'p45'));
});

test('wycena: brak kosztu dostawy w CONFIG to server_error z opisem dla logu', () => {
  const r = be.priceOrder_([{ type: 'decant', id: 'p01', ml: 10, qty: 1 }], 'paczkomat', productRows, setRows, {}, be.CONFIG);
  assert.equal(r.error, 'server_error');
  assert.match(r.internal, /SHIPPING\.paczkomat/);
});

// ---------- numery, daty, bezpieczeństwo ----------
test('numer zamówienia: NF0101, potem kolejny', () => {
  assert.equal(be.nextOrderNumber_([], cfg), 'NF0101');
  assert.equal(be.nextOrderNumber_([{ numer: 'NF0105' }, { numer: 'NF0102' }, { numer: 'X1' }], cfg), 'NF0106');
});

test('termin po polsku w strefie Europe/Warsaw', () => {
  assert.equal(be.terminTxt_(new Date('2026-09-24T16:40:00Z'), 'Europe/Warsaw'), 'czwartku 24 września, 18:40');
  assert.equal(be.terminTxt_(new Date('2026-01-04T23:05:00Z'), 'Europe/Warsaw'), 'poniedziałku 5 stycznia, 00:05');
});

test('komórki: tekst klienta nie może stać się formułą', () => {
  assert.equal(be.safeCell_('=HYPERLINK("x")'), '\'=HYPERLINK("x")');
  assert.equal(be.safeCell_('+48 600 100 200'), "'+48 600 100 200");
  assert.equal(be.safeCell_('Anna'), 'Anna');
  assert.equal(be.safeCell_(12), 12);
});

test('maile: dane klienta są escapowane, treść bez myślników', () => {
  const v = be.validateOrder_(validBody({ customer: { name: '<script>alert(1)</script> Kowal', email: 'a@b.pl', phone: '600100200' } }), cfg);
  const p = be.priceOrder_(v.data.items, 'paczkomat', productRows, setRows, {}, cfg);
  const order = { numer: 'NF0101', until: new Date('2026-09-24T16:40:00Z'), customer: v.data.customer,
    delivery: v.data.delivery, payment: 'blik', note: '', lines: p.lines, subtotal: p.subtotal, shipping: p.shipping, total: p.total };
  const c = Object.assign({}, cfg, { BLIK_PHONE: '600 000 000', RECIPIENT: 'Nicci', BANK_ACCOUNT: '12345678901234567890123456', SELLER_INFO: 'dane' });
  Object.keys(be.TEMPLATES).forEach((k) => {
    const bon = { kod: 'NF-ABCD-EFGH', kwota: 50, prog: 199, wazny_do: new Date('2026-12-22T12:00:00Z') };
    const t = k === 'klientWyslane' ? be.TEMPLATES[k](order, c, 'ABC123', 'InPost')
      : /Bon$/.test(k) ? be.TEMPLATES[k](order, c, bon) : be.TEMPLATES[k](order, c, []);
    assert.ok(!/<script>/.test(t.html), k + ': surowy HTML klienta w mailu');
    assert.ok(!/[–—]/.test(t.text + t.subject), k + ': półpauza albo pauza w treści');
  });
  const nowe = be.TEMPLATES.klientNowe(order, c);
  assert.match(nowe.text, /Tytuł: NF0101/);
  assert.match(nowe.text, /12 3456 7890 1234 5678 9012 3456/);
});

test('wysyłka: przewoźnik z kolumny, paczkomat zawsze InPost, link śledzenia w mailu', () => {
  const c = Object.assign({}, cfg, { SELLER_INFO: 'dane' });
  assert.equal(be.carrierFor_({ dostawa: 'paczkomat', przewoznik: '' }, c), 'InPost');
  assert.equal(be.carrierFor_({ dostawa: 'kurier', przewoznik: 'dpd' }, c), 'DPD', 'wielkość liter bez znaczenia');
  assert.equal(be.carrierFor_({ dostawa: 'kurier', przewoznik: '' }, c), '', 'kurier bez przewoźnika: mail czeka');
  assert.equal(be.carrierFor_({ dostawa: 'kurier', przewoznik: 'Poczta' }, c), '', 'spoza listy: mail czeka');
  const order = { numer: 'NF0101', customer: { name: 'Anna Kowal', email: 'a@b.pl' }, delivery: { method: 'kurier' }, lines: [], total: 0 };
  const dpd = be.TEMPLATES.klientWyslane(order, c, 'AB 12/3', 'DPD');
  assert.match(dpd.text, /wiezie ją DPD/);
  assert.match(dpd.text, /tracktrace\.dpd\.com\.pl\/parcelDetails\?typ=1&p1=AB%2012%2F3/, 'numer zakodowany w adresie');
  const dhl = be.TEMPLATES.klientWyslane(order, c, '123', 'DHL');
  assert.match(dhl.text, /dhl\.com\/pl-pl\/home\/sledzenie\.html\?tracking-id=123/);
  const none = be.TEMPLATES.klientWyslane(order, c, '123', '');
  assert.ok(!/Śledzenie:/.test(none.text), 'bez przewoźnika nie ma zmyślonego linku');
});

test('odpowiedź zamówienia: pola, których używa strona potwierdzenia', () => {
  const v = be.validateOrder_(validBody(), cfg);
  const p = be.priceOrder_(v.data.items, 'paczkomat', productRows, setRows, {}, cfg);
  const res = be.orderResponse_({ numer: 'NF0101', until: new Date('2026-09-24T16:40:00Z'), customer: v.data.customer,
    delivery: v.data.delivery, payment: 'blik', lines: p.lines, subtotal: p.subtotal, shipping: p.shipping, total: p.total }, cfg);
  ['ok', 'numer', 'kwota', 'kwotaTxt', 'terminTxt', 'tytul', 'dane', 'pozycje', 'igHandle', 'igMessage'].forEach((k) =>
    assert.ok(k in res, 'brak pola ' + k));
  assert.match(res.igMessage, /^ZAMOWIENIE NF0101\n/);
});

// ---------- bony ----------
test('bony: kod nieznany, wykorzystany, zwolniony po wygaśnięciu, po terminie, poniżej progu, poprawny', () => {
  const bony = [
    { _row: 2, kod: 'NF-AAAA-BBBB', kwota: '', prog: '', wazny_do: new Date('2026-12-22T12:00:00Z'), wykorzystany_w: '' },
    { _row: 3, kod: 'NF-USED-0001', kwota: 50, prog: 199, wazny_do: '', wykorzystany_w: 'NF0101' },
    { _row: 4, kod: 'NF-FREE-0002', kwota: 50, prog: 199, wazny_do: '', wykorzystany_w: 'NF0102' },
    { _row: 5, kod: 'NF-OLD0-0003', kwota: 50, prog: 199, wazny_do: new Date('2026-09-22T10:00:00Z'), wykorzystany_w: '' },
    { _row: 6, kod: 'NF-HAND-0004', kwota: 30, prog: 100, wazny_do: '', wykorzystany_w: 'w sklepie' }
  ];
  const orders = [
    { numer: 'NF0101', status: 'OPŁACONE', rezerwacja_do: new Date('2026-09-22T10:00:00Z') },
    { numer: 'NF0102', status: 'NOWE', rezerwacja_do: new Date('2026-09-23T10:00:00Z') }
  ];
  const chk = (code, sub) => JSON.parse(JSON.stringify(be.checkVoucher_(code, bony, orders, sub, NOW, cfg)));
  assert.equal(chk('NF-XXXX-YYYY', 30000).reason, 'nieznany');
  assert.equal(chk('', 30000).reason, 'nieznany');
  assert.equal(chk('NF-USED-0001', 30000).reason, 'wykorzystany', 'opłacone zamówienie trzyma bon');
  deq(chk('NF-FREE-0002', 30000), { ok: true, kod: 'NF-FREE-0002', rabat: 5000, row: 4 });
  assert.equal(chk('NF-OLD0-0003', 30000).reason, 'wygasl', 'ważny do 22.09, dziś 23.09');
  assert.equal(chk('NF-HAND-0004', 30000).reason, 'wykorzystany', 'wpis ręczny w wykorzystany_w');
  deq(chk('NF-AAAA-BBBB', 19800), { ok: false, reason: 'prog', prog: 19900, brakuje: 100 });
  deq(chk('NF-AAAA-BBBB', 19900), { ok: true, kod: 'NF-AAAA-BBBB', rabat: 5000, row: 2 }, 'puste kwota i prog biorą CONFIG.BON');
  assert.equal(be.normVoucher_(' nf-aaaa bbbb '), 'NF-AAAABBBB');
  assert.match(be.voucherCode_(), /^NF-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/);
  // walidacja formularza: kod z małych liter i spacji się normalizuje, dziwne znaki to błąd pola
  assert.equal(be.validateOrder_(validBody({ voucher: ' nf-aaaa-bbbb ' }), cfg).data.voucher, 'NF-AAAA-BBBB');
  deq(be.validateOrder_(validBody({ voucher: 'NF<script>' }), cfg).fields, ['voucher']);
  assert.equal(be.validateOrder_(validBody(), cfg).data.voucher, '');
});

test('bony: dni robocze bez weekendów i świąt w Polsce (z Wigilią od 2025)', () => {
  const h27 = Array.from(be.polishHolidays_(2027));
  ['2027-01-06', '2027-03-29', '2027-05-03', '2027-05-27', '2027-12-24', '2027-12-26'].forEach((d) => assert.ok(h27.includes(d), d));
  assert.ok(!Array.from(be.polishHolidays_(2024)).includes('2024-12-24'), 'Wigilia wolna dopiero od 2025');
  // piątek 18.12.2026: 21, 22, 23, potem 24 do 27 wolne, 28, 29, 30, 31
  assert.equal(be.workdayDeadline_(new Date('2026-12-18T09:00:00Z'), 7, 'Europe/Warsaw'), '2026-12-31');
  // czwartek przed Wielkanocą 2026: poniedziałek wielkanocny 6.04 się nie liczy
  assert.equal(be.workdayDeadline_(new Date('2026-04-02T12:00:00Z'), 7, 'Europe/Warsaw'), '2026-04-14');
  // wpłata 22.09 o 0:30 w Warszawie (w UTC jeszcze 21.09) liczy się od 22.09
  assert.equal(be.workdayDeadline_(new Date('2026-09-21T22:30:00Z'), 1, 'Europe/Warsaw'), '2026-09-23');
});

test('bony: za opóźnienie dopiero dzień po terminie, raz, tylko przy statusie OPŁACONE', () => {
  const rec = { status: 'OPŁACONE', oplacone: new Date('2026-12-18T09:00:00Z'), bon_za_opoznienie: '' };
  assert.equal(be.dueVoucher_(rec, new Date('2026-12-31T21:30:00Z'), cfg), false, '31.12, 22:30 w Warszawie: jeszcze w terminie');
  assert.equal(be.dueVoucher_(rec, new Date('2026-12-31T23:30:00Z'), cfg), true, '1.01, 0:30 w Warszawie: po terminie');
  assert.equal(be.dueVoucher_(Object.assign({}, rec, { bon_za_opoznienie: 'NF-AAAA-BBBB' }), new Date('2027-01-05T12:00:00Z'), cfg), false);
  assert.equal(be.dueVoucher_(Object.assign({}, rec, { status: 'WYSŁANE' }), new Date('2027-01-05T12:00:00Z'), cfg), false);
  assert.equal(be.dueVoucher_(Object.assign({}, rec, { oplacone: '' }), new Date('2027-01-05T12:00:00Z'), cfg), false);
});

test('bony: rabat w mailu, w odpowiedzi dla strony i po odczycie wiersza z arkusza', () => {
  const v = be.validateOrder_(validBody({ items: [{ type: 'decant', id: 'p01', ml: 20, qty: 1 }] }), cfg);
  const p = be.priceOrder_(v.data.items, 'paczkomat', productRows, setRows, {}, cfg);
  const order = { numer: 'NF0103', until: new Date('2026-09-24T16:40:00Z'), customer: v.data.customer, delivery: v.data.delivery,
    payment: 'blik', note: '', lines: p.lines, subtotal: p.subtotal, shipping: p.shipping, bon: 'NF-AAAA-BBBB', rabat: 5000,
    total: p.total - 5000 };
  const c = Object.assign({}, cfg, { BLIK_PHONE: '600 000 000', RECIPIENT: 'Nicci', BANK_ACCOUNT: '12345678901234567890123456', SELLER_INFO: 'dane' });
  const mail = be.TEMPLATES.klientNowe(order, c).text;
  assert.match(mail, /Bon NF-AAAA-BBBB: -50,00 zł/);
  assert.match(mail, /Razem: 310,00 zł/, '360 zł, dostawa gratis od 200 zł, minus bon 50 zł');
  const res = be.orderResponse_(order, cfg);
  assert.equal(res.rabat, 5000);
  assert.equal(res.kwota, 31000);
  const back = be.orderFromRecord_({ numer: 'NF0103', kwota: 310, koszt_dostawy: 0, rabat: 50, bon: 'NF-AAAA-BBBB' });
  assert.equal(back.subtotal, 36000);
  assert.equal(back.total, 31000);
  const cat = be.buildCatalog_(productRows, setRows, {}, cfg, NOW);
  deq(cat.bon, { kwota: 5000, prog: 19900 });
});

test('diagnostyka: wykrywa puste CONFIG i brak stanów w imporcie', () => {
  const d = be.diagnoza_(be.tableToObjects_(sheet.Produkty), setRows, be.CONFIG);
  const msgs = d.map((x) => x[1]).join('\n');
  assert.match(msgs, /CONFIG\.OWNER_EMAIL nie jest uzupełnione/);
  assert.match(msgs, /92 aktywnych zapachów bez ml_dostepne: sprzedaż bez limitu/);
  assert.ok(!d.some((x) => x[0] === 'ERROR' && /ml_dostepne/.test(x[1])), 'pusty stan to nie błąd');
});

test('stan: puste ml_dostepne = sprzedaż bez limitu i bez etykiety, 0 = wyprzedane, bez ceny = ukryty', () => {
  const raw = be.tableToObjects_(sheet.Produkty); // bez stanu zastępczego, jak w arkuszu właściciela
  const c = be.buildCatalog_(raw, setRows, { p01: 5000 }, cfg, NOW);
  const p01 = c.products.find((p) => p.id === 'p01');
  deq(p01.variants.map((v) => v.available), [true, true, true], 'rezerwacje nie zmniejszają nieliczonego stanu');
  assert.equal(p01.malo, false);
  assert.equal(p01.zostalo, null);
  const p34 = c.products.find((p) => p.id === 'p34');
  assert.ok(p34 && p34.variants.length === 0, 'p34 ma 0 ml: wyprzedany');
  const bezCeny = raw.map((r) => (r.id === 'p02' ? Object.assign({}, r, { cena_5: '', cena_10: '', cena_20: '' }) : r));
  assert.ok(!be.buildCatalog_(bezCeny, setRows, {}, cfg, NOW).products.some((p) => p.id === 'p02'), 'bez ceny i bez stanu: ukryty');
  const v = be.validateOrder_(validBody({ items: [{ type: 'decant', id: 'p01', ml: 20, qty: 5 }] }), cfg);
  assert.equal(be.priceOrder_(v.data.items, 'paczkomat', raw, setRows, {}, cfg).ok, true, '100 ml z nieliczonego stanu przechodzi');
  const z = be.buildCatalog_(raw, setRows, {}, cfg, NOW).sets;
  assert.ok(z.every((x) => x.sklad.every((k) => k.id === 'p34' || k.id === 'p60' || k.available)), 'składniki bez stanu są dostępne');
});

test('stan: płatność i anulowanie nie wpisują liczby do pustej komórki ml_dostepne', () => {
  const grid = [['id', 'ml_dostepne'], ['p01', ''], ['p02', 40]];
  const sheetFake = {
    getLastRow: () => grid.length, getLastColumn: () => 2,
    getRange: (r, c, nr, nc) => ({
      getValues: () => grid.slice(r - 1, r - 1 + (nr || 1)).map((row) => row.slice(c - 1, c - 1 + (nc || 1))),
      setValues: (vals) => vals.forEach((row, i) => row.forEach((v, j) => { grid[r - 1 + i][c - 1 + j] = v; }))
    })
  };
  be.SpreadsheetApp = { getActiveSpreadsheet: () => ({ getSheetByName: () => sheetFake }) };
  be.CacheService = { getScriptCache: () => ({ remove: () => {} }) };
  const braki = be.adjustStock_({ p01: 10, p02: 50 }, -1);
  assert.equal(grid[1][1], '', 'nieliczony zapach zostaje pusty');
  assert.equal(grid[2][1], -10);
  deq(braki, ['p02 (-10 ml)']);
  be.adjustStock_({ p01: 10, p02: 50 }, +1);
  assert.equal(grid[1][1], '');
  assert.equal(grid[2][1], 40);
});

// ---------- zgodność z nicci-api.js (bez zmian w module) ----------
test('nicci-api.js: katalog, filtry, grupowanie, quiz i koszyk działają na danych z backendu', async () => {
  const catalog = be.buildCatalog_(productRows, setRows, {}, cfg, NOW);
  const body = JSON.stringify({ ok: true, data: catalog });
  const { Nicci } = loadFrontApi(async () => ({ json: async () => JSON.parse(body) }));
  const cat = await Nicci.fetchCatalog();
  assert.equal(cat.products.length, 94);

  const drzewne = Nicci.filterProducts(cat.products, { rodzina: ['drzewna'], tylkoDostepne: true });
  assert.ok(drzewne.length > 0 && drzewne.every((p) => p.rodzina === 'drzewna'));
  assert.ok(Nicci.filterProducts(cat.products, { szukaj: 'bergamotka' }).length > 0, 'szukanie po nutach');
  assert.ok(!Nicci.filterProducts(cat.products, { tylkoDostepne: true }).some((p) => p.id === 'p34'));
  const zima = Nicci.filterProducts(cat.products, { sezon: 'zima' });
  assert.ok(zima.length > 0 && zima.every((p) => p.sezon.includes('zima')));
  const grupy = Nicci.groupProducts(cat.products, 'rodzina');
  assert.ok(grupy.length >= 8 && grupy.every((g) => g.items.length > 0));

  const rec = Nicci.quiz.recommend(cat, { profil: 'meski', klimat: ['drzewny'], pora: 'wieczór', sezon: 'chlodno', intensywnosc: 3 });
  assert.equal(rec.top.length, 3);
  assert.ok(rec.top.every((p) => ['drzewna', 'skórzana', 'szyprowa'].includes(p.rodzina)), 'dopasowanie rodziny działa');
  const slodki = Nicci.quiz.recommend(cat, { profil: 'unisex', klimat: ['slodki'], pora: 'wieczór', sezon: 'chlodno', intensywnosc: 3 });
  assert.equal(slodki.set && slodki.set.id, 'z04', 'Sweet & Spicy jest dostępny i ma rodzinę gourmand');

  Nicci.cart.addDecant('p01', 10);
  Nicci.cart.addDecant('p01', 10);
  Nicci.cart.addSet('z01');
  const sum = Nicci.cart.summary(cat, 'paczkomat');
  assert.equal(sum.subtotal, 19000 * 2 + 55000);
  assert.equal(sum.shipping, 0);
  assert.equal(Nicci.cart.count(), 3);
});

// ---------- sprzedaż wstrzymana (zakładka Sklep) ----------
test('sprzedaż: katalog ma sprzedaz true tylko przy jawnym TAK, domyślnie wstrzymana', () => {
  assert.equal(be.buildCatalog_(productRows, setRows, {}, Object.assign({}, cfg, { SPRZEDAZ: true }), NOW).sprzedaz, true);
  assert.equal(be.buildCatalog_(productRows, setRows, {}, Object.assign({}, cfg, { SPRZEDAZ: false }), NOW).sprzedaz, false);
  assert.equal(be.buildCatalog_(productRows, setRows, {}, be.CONFIG, NOW).sprzedaz, false, 'CONFIG bez SPRZEDAZ: wstrzymana');
});

test('sprzedaż: atrapa backendu odrzuca zamówienie przy NICCI_SPRZEDAZ=NIE, bez zapisu', () => {
  const os = require('os'), fs = require('fs'), path = require('path');
  const plik = path.join(os.tmpdir(), 'nicci-sprzedaz-' + process.pid + '.json');
  const prev = { s: process.env.NICCI_SPRZEDAZ, z: process.env.NICCI_ZAMOWIENIA };
  try {
    process.env.NICCI_ZAMOWIENIA = plik;
    process.env.NICCI_SPRZEDAZ = 'NIE';
    delete require.cache[require.resolve('./atrapa_backendu')];
    const zamknieta = require('./atrapa_backendu').createBackend();
    assert.equal(zamknieta.catalog(NOW).data.sprzedaz, false);
    deq(zamknieta.createOrder(validBody(), NOW), { ok: false, error: 'sprzedaz_wstrzymana' });
    assert.ok(!fs.existsSync(plik), 'nic nie zapisano');
    process.env.NICCI_SPRZEDAZ = 'TAK';
    const otwarta = require('./atrapa_backendu').createBackend();
    assert.equal(otwarta.catalog(NOW).data.sprzedaz, true);
  } finally {
    if (prev.s === undefined) delete process.env.NICCI_SPRZEDAZ; else process.env.NICCI_SPRZEDAZ = prev.s;
    if (prev.z === undefined) delete process.env.NICCI_ZAMOWIENIA; else process.env.NICCI_ZAMOWIENIA = prev.z;
    try { fs.unlinkSync(plik); } catch (e) { /* nie powstał */ }
  }
});

// ---------- quiz: site/js/dobor.js (październik 2026) ----------
function loadDobor() {
  const ctx = { window: {}, localStorage: { setItem() {} }, console };
  require('vm').createContext(ctx);
  require('vm').runInContext(require('fs').readFileSync(require('path').join(__dirname, '..', 'site', 'js', 'dobor.js'), 'utf8'), ctx);
  return ctx.window.NicciDobor;
}

test('quiz: profil filtruje, klimat główny wygrywa z dodatkowym, trójka bez dwóch wersji jednej linii', () => {
  const D = loadDobor();
  const cat = JSON.parse(JSON.stringify(be.buildCatalog_(productRows, setRows, {}, cfg, NOW)));
  const ona = D.recommend(cat, { profil: 'damski', klimat: ['kwiatowy'], pora: 'wieczór', sezon: 'chlodno', intensywnosc: 3 });
  assert.equal(ona.top.length, 3);
  assert.ok(ona.top.every((p) => p.profil !== 'męski'), 'dla niej bez zapachów męskich');
  assert.equal(D.klimaty(ona.top[0])[0], 'kwiatowy', 'pierwszy wynik ma kwiatowy jako klimat główny');
  const on = D.recommend(cat, { profil: 'meski', klimat: ['aromatyczny'], pora: 'wieczór', sezon: 'chlodno', intensywnosc: 3 });
  assert.ok(on.top.every((p) => p.profil !== 'damski'), 'dla niego bez zapachów damskich');
  assert.ok(on.top.filter((p) => /sauvage/i.test(p.nazwa)).length <= 1, 'najwyżej jeden Sauvage');
  assert.ok(on.top.every((p) => D.klimaty(p).includes('aromatyczny')));
  // dwa klimaty: w trójce jest przedstawiciel każdego
  const dwa = D.recommend(cat, { profil: 'unisex', klimat: ['cytrusowy', 'orientalny'], pora: 'uniwersalna', sezon: 'caly', intensywnosc: 2 });
  ['cytrusowy', 'orientalny'].forEach((k) => assert.ok(dwa.top.some((p) => D.klimaty(p).includes(k)), 'brak klimatu ' + k));
  // stara odpowiedź „swiezy” liczy się jak cytrusowy
  const stary = D.recommend(cat, { profil: 'unisex', klimat: ['swiezy'], pora: 'dzień', sezon: 'cieplo', intensywnosc: 2 });
  assert.ok(stary.top.every((p) => D.klimaty(p).includes('cytrusowy')));
});

test('quiz: bestseller przy podobnym dopasowaniu wyżej; zestaw tylko pasujący', () => {
  const D = loadDobor();
  const cat = JSON.parse(JSON.stringify(be.buildCatalog_(productRows, setRows, {}, cfg, NOW)));
  const r = D.recommend(cat, { profil: 'meski', klimat: ['cytrusowy'], pora: 'dzień', sezon: 'cieplo', intensywnosc: 2 });
  assert.ok(r.top[0].bestseller, 'pierwszy wynik to bestseller');
  assert.ok(r.set && r.set.sklad.filter((x) => D.klimaty(cat.products.find((p) => p.id === x.id) || {}).includes('cytrusowy')).length >= 3);
  const bez = D.recommend(cat, { profil: 'damski', klimat: ['orientalny', 'kwiatowy'], pora: 'wieczór', sezon: 'chlodno', intensywnosc: 3 });
  assert.equal(bez.set, null, 'żaden dostępny zestaw nie jest orientalno-kwiatowy');
  assert.equal(bez.partial, false);
});

test('quiz: „Dla niej” bez zapachów odbieranych jako męskie, „Dla niego” bez damskich; damskie wyżej', () => {
  const D = loadDobor();
  const cat = JSON.parse(JSON.stringify(be.buildCatalog_(productRows, setRows, {}, cfg, NOW)));
  assert.equal(cat.products.find((p) => p.id === 'p05').odbior, 'męski', 'Ombre Nomade odbierany jako męski');
  assert.equal(cat.products.find((p) => p.id === 'p86').odbior, '', 'odbior tylko przy unisex');
  let sprawdzone = 0;
  ['damski', 'meski'].forEach((profil) => {
    ['cytrusowy', 'aromatyczny', 'drzewny', 'slodki', 'orientalny', 'kwiatowy'].forEach((k) => {
      ['dzień', 'wieczór', 'uniwersalna'].forEach((pora) => {
        ['cieplo', 'chlodno', 'caly'].forEach((sezon) => {
          [1, 2, 3].forEach((intensywnosc) => {
            const r = D.recommend(cat, { profil, klimat: [k], pora, sezon, intensywnosc });
            const przeciwny = profil === 'damski' ? 'meski' : 'damski';
            assert.ok(r.top.every((p) => D.lean(p) !== przeciwny), profil + ' ' + k + ' ' + pora + ' ' + sezon + ' ' + intensywnosc + ': ' + r.top.map((p) => p.nazwa));
            sprawdzone++;
          });
        });
      });
    });
  });
  assert.equal(sprawdzone, 324);
  // przypadek z rozmowy z właścicielem: „Dla niej” bez Ombre Nomade i Ombré Leather
  const ona = D.recommend(cat, { profil: 'damski', klimat: ['orientalny', 'drzewny'], pora: 'wieczór', sezon: 'chlodno', intensywnosc: 3 });
  assert.ok(!ona.top.some((p) => p.id === 'p05' || p.id === 'p32'), ona.top.map((p) => p.nazwa).join(', '));
  assert.ok(ona.top.some((p) => p.profil === 'damski'), 'co najmniej jeden zapach damski');
  // katalog z arkusza sprzed aktualizacji (bez pola odbior): quiz bierze odbiór domyślny
  const stary = JSON.parse(JSON.stringify(cat));
  stary.products.forEach((p) => { delete p.odbior; });
  const onaStary = D.recommend(stary, { profil: 'damski', klimat: ['orientalny', 'drzewny'], pora: 'wieczór', sezon: 'chlodno', intensywnosc: 3 });
  deq(onaStary.top.map((p) => p.id), JSON.parse(JSON.stringify(ona.top.map((p) => p.id))), 'ten sam wynik bez pola odbior');
});

// ---------- jednorazowa aktualizacja arkusza właściciela (apps-script/Aktualizacja_2026_10.gs) ----------
/** Atrapa arkusza Google: siatka wartości z getRange/getValues/setValues/appendRow jak w Apps Script. */
function fakeSpreadsheet(tables) {
  const sheets = {};
  const makeSheet = (grid) => {
    const width = () => Math.max(0, ...grid.map((r) => r.length));
    const cell = (r, c) => (grid[r] && grid[r][c] !== undefined ? grid[r][c] : '');
    const put = (r, c, v) => { while (grid.length <= r) grid.push([]); while (grid[r].length < c) grid[r].push(''); grid[r][c] = v; };
    return {
      grid,
      getLastRow: () => grid.length,
      getLastColumn: width,
      getDataRange: () => ({ getValues: () => grid.map((row) => Array.from({ length: width() }, (_, j) => (row[j] !== undefined ? row[j] : ''))) }),
      getRange: (r, c, nr, nc) => ({
        getValue: () => cell(r - 1, c - 1),
        getValues: () => Array.from({ length: nr || 1 }, (_, i) => Array.from({ length: nc || 1 }, (_, j) => cell(r - 1 + i, c - 1 + j))),
        setValues: (vals) => vals.forEach((row, i) => row.forEach((v, j) => put(r - 1 + i, c - 1 + j, v))),
        setValue(v) { put(r - 1, c - 1, v); return this; },
        setNumberFormat() { return this; },
        setFontWeight: () => {}
      }),
      appendRow: (row) => { grid.push(row.slice()); },
      insertRowAfter: (r) => { grid.splice(r, 0, []); },
      setFrozenRows: () => {}
    };
  };
  Object.keys(tables).forEach((k) => { sheets[k] = makeSheet(tables[k].map((r) => r.slice())); });
  return {
    sheets,
    getSheetByName: (n) => sheets[n] || null,
    insertSheet: (n) => (sheets[n] = makeSheet([]))
  };
}

test('aktualizacja arkusza 2026-10: z importu wrześniowego i po poprzedniej aktualizacji wychodzi ten sam arkusz', () => {
  const fs = require('fs');
  const path = require('path');
  const vm = require('vm');
  const { execSync } = require('child_process');
  const code = fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'Code.gs'), 'utf8') + '\n' +
    fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'Aktualizacja_2026_10.gs'), 'utf8') + '\n' +
    fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'Korekta_2026_11.gs'), 'utf8');
  const git = (rev) => JSON.parse(execSync('git show ' + rev + ':dev/dane/arkusz.json', { cwd: path.join(__dirname, '..') }).toString());
  const oczekiwane = JSON.parse(JSON.stringify(be.tableToObjects_(sheet.Produkty)));

  // dce7735: arkusz właściciela z importu (wrzesień, 71 pozycji); 4f18f5e: po poprzedniej wersji aktualizacji (100)
  ['dce7735', '4f18f5e'].forEach((rev) => {
    const ctx = { console, Intl, Date, JSON, Math, Logger: { log() {} }, CacheService: { getScriptCache: () => ({ remove() {} }) } };
    vm.createContext(ctx);
    vm.runInContext(code + '\n;this.SHEET = SHEET;', ctx, { filename: 'Aktualizacja_2026_10.gs' });
    const przed = git(rev);
    const head = przed.Produkty[0];
    const c = (n) => head.indexOf(n);
    const wiersz = (id) => przed.Produkty.find((r) => r[0] === id);
    wiersz('p03')[c('cena_10')] = 999;                 // zmiana właściciela: zostaje
    wiersz('p42')[c('podobne')] = 'p01, p02';          // ręczna lista podobnych: zostaje
    wiersz('p21')[c('ml_dostepne')] = 35;              // stan prowadzony przez właściciela: zostaje
    if (c('klimat') !== -1) wiersz('p05')[c('klimat')] = 'drzewny'; // własny klimat (po poprzedniej aktualizacji)
    const ss = fakeSpreadsheet({ [ctx.SHEET.PRODUKTY]: przed.Produkty, [ctx.SHEET.ZESTAWY]: przed.Zestawy, [ctx.SHEET.LOG]: [['czas', 'poziom', 'zdarzenie', 'szczegoly']] });
    ctx.SpreadsheetApp = { getActiveSpreadsheet: () => ss };

    const opis = vm.runInContext('aktualizacja_2026_10()', ctx);
    assert.match(opis, rev === 'dce7735' ? /Produkty: dopisane 29, uzupełnione puste wiersze 1/ : /Produkty: dopisane 0, uzupełnione puste wiersze 0/, rev);
    assert.match(opis, /zostawione Twoje wpisy: [^.]*p03\.cena_10/, rev);
    assert.match(opis, /p42\.podobne/, rev);
    assert.doesNotMatch(opis, /ml_dostepne/, rev);
    // listopad 2026: po tej aktualizacji właściciel uruchamia korekta_2026_11 (weryfikacja nut i opisów, decyzja 86)
    assert.match(vm.runInContext('korekta_2026_11()', ctx), /zmienione komórki 85 w 26 zapachach\.$/, rev);

    const byId = Object.fromEntries(JSON.parse(JSON.stringify(be.tableToObjects_(ss.sheets[ctx.SHEET.PRODUKTY].grid))).map((p) => [p.id, p]));
    assert.equal(Object.keys(byId).length, 100, rev);
    const wlasne = { p03: ['cena_10'], p42: ['podobne'], p21: ['ml_dostepne'], p05: c('klimat') !== -1 ? ['klimat'] : [] };
    // kolumny, które ta aktualizacja obejmuje (późniejsze, np. promocja z 23.10, wpisują osobne funkcje)
    const objete = vm.runInContext('AKTUALIZACJA_2026_10.Produkty.kolumny', ctx);
    oczekiwane.forEach((e) => {
      Object.keys(e).forEach((k) => { if (objete.indexOf(k) !== -1 && (wlasne[e.id] || []).indexOf(k) === -1) assert.deepEqual(byId[e.id][k], e[k], rev + ' ' + e.id + '.' + k); });
    });
    assert.equal(byId.p03.cena_10, 999);
    assert.equal(byId.p42.podobne, 'p01, p02');
    assert.equal(byId.p21.ml_dostepne, 35);
    const z04 = ss.sheets[ctx.SHEET.ZESTAWY].grid.find((r) => r[0] === 'z04').join('|');
    assert.ok(/p98:5/.test(z04) && !/p34:/.test(z04), rev + ' Sweet & Spicy z Wet Cherry Liquor');

    // drugie uruchomienie niczego nie zmienia
    const drugi = vm.runInContext('aktualizacja_2026_10()', ctx);
    assert.match(drugi, /Produkty: dopisane 0, uzupełnione puste wiersze 0, zmienione komórki 0/, rev);
    assert.match(drugi, /Zestawy: dopisane 0, uzupełnione puste wiersze 0, zmienione komórki 0/, rev);

    // katalog z zaktualizowanego arkusza: bestsellery, nowości i odbiór na miejscu
    const cat = be.buildCatalog_(be.tableToObjects_(withPlaceholderStock(ss.sheets[ctx.SHEET.PRODUKTY].grid, 100)), be.tableToObjects_(ss.sheets[ctx.SHEET.ZESTAWY].grid), {}, cfg, NOW);
    assert.equal(cat.products.length, 94, rev);
    assert.equal(cat.products.filter((p) => p.bestseller).length, 12, rev);
    deq(cat.products.filter((p) => p.nowosc).map((p) => p.id).sort(), ['p54', 'p81', 'p94'], rev);
    assert.equal(cat.products.find((p) => p.id === 'p32').odbior, 'męski', rev);
    assert.ok(cat.sets.find((z) => z.id === 'z04').available, rev + ' Sweet & Spicy dostępny');
  });
});

test('zdjęcia: lista w app.js zgadza się z plikami (AVIF i WebP, 400/600/800), puste zdjecie z arkusza dostaje plik ze strony', () => {
  const fs = require('fs'), path = require('path');
  const site = path.join(__dirname, '..', 'site');
  const src = fs.readFileSync(path.join(site, 'js', 'app.js'), 'utf8');
  const lista = src.match(/var ZDJECIA = '([^']*)'/)[1].split(' ').map((n) => 'p' + n);
  const pliki = fs.readdirSync(path.join(site, 'img', 'produkty')).filter((f) => /^p\d+-800\.webp$/.test(f)).map((f) => f.split('-')[0]);
  deq(lista.slice().sort(), pliki.slice().sort());
  // każdy rozmiar z srcset w card.js, w AVIF i WebP
  lista.forEach((id) => [400, 600, 800].forEach((w) => ['webp', 'avif'].forEach((ext) =>
    assert.ok(fs.existsSync(path.join(site, 'img', 'produkty', id + '-' + w + '.' + ext)), id + '-' + w + '.' + ext))));
  // pliki /img/... wskazane w index.html (hero, sekcja 2) i kadry rodzin z strona-glowna.js istnieją w obu formatach
  const html = fs.readFileSync(path.join(site, 'index.html'), 'utf8');
  const wskazane = [...new Set(html.match(/\/img\/[\w/.-]+\.(webp|avif)/g))];
  wskazane.forEach((u) => assert.ok(fs.existsSync(path.join(site, u)), u));
  assert.ok(wskazane.some((u) => /hero-m-2100\.avif$/.test(u)) && wskazane.some((u) => /odlewanie-1200\.avif$/.test(u)), 'AVIF w index.html');
  ['ambrowa', 'aromatyczna', 'cytrusowa', 'drzewna', 'gourmand', 'kwiatowa', 'orientalna', 'skorzana', 'slodka', 'swieza'].forEach((r) =>
    ['45-640', '45-1280', '43-800', '43-1200'].forEach((v) => ['webp', 'avif'].forEach((ext) =>
      assert.ok(fs.existsSync(path.join(site, 'img', 'rodziny', r + '-' + v + '.' + ext)), r + '-' + v + '.' + ext))));
  // każdy aktywny zapach z arkusza ma plik, więc pusta komórka zdjecie_url nie zostawia kadru zastępczego
  const cat = be.buildCatalog_(productRows, setRows, {}, cfg, NOW);
  const bez = cat.products.filter((p) => lista.indexOf(p.id) === -1).map((p) => p.id);
  deq(bez, []);
  // ta sama funkcja co w przeglądarce: uzupełnia tylko puste pole
  const withPhotos = new Function('ZDJECIA', 'return ' + src.match(/function withPhotos\(data\) \{[\s\S]*?\n  \}/)[0])(lista.map((id) => id.slice(1)));
  const d = withPhotos({ products: [{ id: 'p83', zdjecie: '' }, { id: 'p98' }, { id: 'p44', zdjecie: '/img/inne.webp' }, { id: 'p999', zdjecie: '' }] });
  deq(d.products.map((p) => p.zdjecie), ['/img/produkty/p83-800.webp', '/img/produkty/p98-800.webp', '/img/inne.webp', '']);
});

// ---------- promocja (decyzja 83) ----------
function wierszPromo(nadpisz) {
  const r = Object.assign({}, productRows.find((x) => x.id === 'p29'), { promocja: '', promocja_ml: '' }, nadpisz);
  return r;
}
const cenyPromo = (r) => { const p = be.productFromRow_(r); return [p.ceny, p.cenyPrzed, p.promocja]; };

test('promocja: 10% na 10 i 20 ml, 5 ml bez zmian, cena w dół do pełnych złotych', () => {
  const rows = productRows.map((r) => (['p05', 'p29'].indexOf(r.id) !== -1 ? Object.assign({}, r, { promocja: 10, promocja_ml: '10, 20' }) : r));
  const cat = be.buildCatalog_(rows, setRows, {}, cfg, NOW);
  const p05 = cat.products.find((p) => p.id === 'p05'), p29 = cat.products.find((p) => p.id === 'p29');
  deq(p05.variants.map((v) => [v.ml, v.price, v.wasPrice || null]), [[5, 15000, null], [10, 20700, 23000], [20, 36000, 40000]]);
  deq(p29.variants.map((v) => [v.ml, v.price, v.wasPrice || null]), [[10, 7200, 8000], [20, 13000, 14500]]); // 130,50 → 130
  assert.equal(p05.promocja, 10);
  assert.equal(cat.products.find((p) => p.id === 'p01').promocja, 0);
  // wycena zamówienia bierze cenę promocyjną, 5 ml zwykłą
  const r = be.priceOrder_([{ type: 'decant', id: 'p29', ml: 20, qty: 2 }, { type: 'decant', id: 'p05', ml: 5, qty: 1 }], 'paczkomat', rows, setRows, {}, cfg);
  assert.equal(r.ok, true);
  deq(r.lines.map((l) => [l.id, l.cena, l.suma]), [['p29', 13000, 26000], ['p05', 15000, 15000]]);
});

test('promocja: zapisy z arkusza (10%, 0,1, „10 20”, ułamek 10,2, puste pojemności, błędne wartości)', () => {
  deq(cenyPromo(wierszPromo({ promocja: '10%', promocja_ml: '20' })), [{ 5: null, 10: 8000, 20: 13000 }, { 20: 14500 }, 10]);
  deq(cenyPromo(wierszPromo({ promocja: 0.1, promocja_ml: '10 20' }))[2], 10);          // „10%” w formacie procentowym
  deq(cenyPromo(wierszPromo({ promocja: 10, promocja_ml: 10.2 })), [{ 5: null, 10: 8000, 20: 14500 }, {}, null]); // arkusz zamienił „10,20”
  deq(cenyPromo(wierszPromo({ promocja: 10, promocja_ml: '' }))[1], { 10: 8000, 20: 14500 }); // puste = wszystkie z ceną
  deq(cenyPromo(wierszPromo({ promocja: 'dużo', promocja_ml: '10' })), [{ 5: null, 10: 8000, 20: 14500 }, {}, null]);
  deq(cenyPromo(wierszPromo({ promocja: 95 }))[2], null);                                  // powyżej 90% nie działa
  const w = be.diagnoza_([wierszPromo({ promocja: 'dużo' }), Object.assign(wierszPromo({ promocja: 10, promocja_ml: 10.2 }), { id: 'p30' }),
    Object.assign(wierszPromo({ promocja: 10, promocja_ml: '15' }), { id: 'p31' }), Object.assign(wierszPromo({ promocja: 10, promocja_ml: '5' }), { id: 'p32' })], setRows, be.CONFIG)
    .filter((x) => /promocja/.test(x[1])).map((x) => x[1]);
  assert.ok(w.some((m) => /promocja „dużo” to nie procent/.test(m)), w.join(' | '));
  assert.ok(w.some((m) => /zamienił na ułamek/.test(m)), w.join(' | '));
  assert.ok(w.some((m) => /promocja_ml „15” spoza pojemności/.test(m)), w.join(' | '));
  assert.ok(w.some((m) => /żadna pojemność z promocja_ml nie ma ceny/.test(m)), w.join(' | ')); // p29 nie ma 5 ml
});


// ---------- weryfikacja nut i opisów (listopad 2026, decyzja 86) ----------
const weryf = (() => {
  const fs = require('fs'), path = require('path');
  const plik = (...p) => path.join(__dirname, '..', ...p);
  const dane = JSON.parse(fs.readFileSync(plik('dev', 'dane', 'weryfikacja_2026_11.json'), 'utf8'));
  const head = sheet.Produkty[0];
  // arkusz sprzed weryfikacji: wiersze z wartościami „przed” (taki stoi dziś u właściciela)
  const przedArkusz = () => {
    const ark = JSON.parse(JSON.stringify(sheet));
    const byId = Object.fromEntries(ark.Produkty.slice(1).map((r) => [r[0], r]));
    dane.zapachy.forEach((z) => Object.keys(z.przed || {}).forEach((k) => { byId[z.id][head.indexOf(k)] = z.przed[k]; }));
    return ark;
  };
  return { fs, plik, dane, head, przedArkusz };
})();

test('weryfikacja 2026-11: pliki strony i Apps Script są aktualne, dane repozytorium już poprawione, bez jabłka w Bottled Elixir', () => {
  const gen = require('./weryfikacja_katalogu');
  assert.ok(weryf.dane.zapachy.every((z) => z.przed && Object.keys(z.po).every((k) => k in z.przed)), 'każde „po” ma „przed”');
  const w = gen.zbuduj(JSON.parse(JSON.stringify(weryf.dane)), JSON.parse(JSON.stringify(sheet)));
  assert.equal(w.uzupelnione, 0);
  assert.equal(w.wRepo, 0, 'arkusz.json ma już wszystkie poprawki (uruchom node dev/weryfikacja_katalogu.js)');
  assert.equal(weryf.fs.readFileSync(weryf.plik('site', 'js', 'korekty-katalogu.js'), 'utf8'), w.korektyJs, 'korekty-katalogu.js aktualny');
  assert.equal(weryf.fs.readFileSync(weryf.plik('apps-script', 'Korekta_2026_11.gs'), 'utf8'), w.gs, 'Korekta_2026_11.gs aktualny');
  // z arkusza sprzed weryfikacji wychodzi ten sam wynik i te same poprawki w danych
  const ark = weryf.przedArkusz();
  const w2 = gen.zbuduj(JSON.parse(JSON.stringify(weryf.dane)), ark);
  assert.equal(w2.korektyJs, w.korektyJs);
  assert.equal(w2.wRepo, weryf.dane.zapachy.reduce((n, z) => n + Object.keys(z.po).length, 0));
  deq(ark.Produkty, JSON.parse(JSON.stringify(sheet.Produkty)));
  // intensywność do quizu idzie za projekcją
  weryf.dane.zapachy.filter((z) => 'projekcja' in z.po).forEach((z) => assert.equal(z.po.intensywnosc, gen.intensywnosc(z.po.projekcja), z.id));
  // treść: bez półpauz i myślników, nuty z opisu Bottled Elixir są w jego piramidzie
  assert.doesNotMatch(JSON.stringify(weryf.dane), /[–—]/);
  const p59 = be.productFromRow_(productRows.find((r) => r.id === 'p59'));
  assert.doesNotMatch(JSON.stringify([p59.opis, p59.nuty]), /jabł/i);
  deq(p59.nuty, { glowy: ['Kadzidło', 'kardamon'], serca: ['Wetyweria', 'paczula'], bazy: ['Drzewo cedrowe', 'labdanum'] });
});

test('weryfikacja 2026-11: korekta_2026_11 zmienia tylko stary tekst, zostawia wpisy właściciela, drugi raz niczego nie zmienia', () => {
  const vm = require('vm');
  const code = weryf.fs.readFileSync(weryf.plik('apps-script', 'Code.gs'), 'utf8') + '\n' +
    weryf.fs.readFileSync(weryf.plik('apps-script', 'Korekta_2026_11.gs'), 'utf8');
  const usuniete = [];
  const ctx = { console, Intl, Date, JSON, Math, Logger: { log() {} }, CacheService: { getScriptCache: () => ({ remove: (k) => usuniete.push(k) }) } };
  vm.createContext(ctx);
  vm.runInContext(code + '\n;this.SHEET = SHEET;', ctx, { filename: 'Korekta_2026_11.gs' });
  const ark = weryf.przedArkusz();
  const c = (n) => weryf.head.indexOf(n);
  const wiersz = (id) => ark.Produkty.find((r) => r[0] === id);
  wiersz('p59')[c('nuty_glowy')] = 'Kadzidło, kardamon, szafran'; // właściciel poprawił po swojemu: zostaje
  wiersz('p76')[c('trwalosc')] = 4.5;                               // ta sama wartość co przed, liczba z arkusza
  ark.Produkty = ark.Produkty.filter((r) => r[0] !== 'p97');        // wiersza nie ma w arkuszu
  const ss = fakeSpreadsheet({ [ctx.SHEET.PRODUKTY]: ark.Produkty, [ctx.SHEET.LOG]: [['czas', 'poziom', 'zdarzenie', 'szczegoly']] });
  ctx.SpreadsheetApp = { getActiveSpreadsheet: () => ss };

  const wszystkie = weryf.dane.zapachy.reduce((n, z) => n + Object.keys(z.po).length, 0);
  const p97 = Object.keys(weryf.dane.zapachy.find((z) => z.id === 'p97').po).length;
  const opis = vm.runInContext('korekta_2026_11()', ctx);
  assert.match(opis, new RegExp('zmienione komórki ' + (wszystkie - p97 - 1) + ' w 26 zapachach; zostawione Twoje wpisy: p59\\.nuty_glowy; nie ma w arkuszu: p97\\.$'), opis);
  assert.ok(usuniete.length > 0, 'katalog odświeżony (invalidateCatalog_)');
  assert.ok(ss.sheets[ctx.SHEET.LOG].grid.some((r) => r[2] === 'korekta_2026_11'), 'wpis w zakładce Log');
  const po = Object.fromEntries(JSON.parse(JSON.stringify(be.tableToObjects_(ss.sheets[ctx.SHEET.PRODUKTY].grid))).map((p) => [p.id, p]));
  const oczek = Object.fromEntries(productRows.map((r) => [r.id, r]));
  weryf.dane.zapachy.filter((z) => z.id !== 'p97').forEach((z) => Object.keys(z.po).forEach((k) => {
    if (z.id === 'p59' && k === 'nuty_glowy') assert.equal(po.p59.nuty_glowy, 'Kadzidło, kardamon, szafran');
    else assert.equal(String(po[z.id][k]), String(oczek[z.id][k]), z.id + '.' + k);
  }));
  const drugi = vm.runInContext('korekta_2026_11()', ctx);
  assert.match(drugi, new RegExp('zmienione komórki 0 w 26 zapachach, już poprawne ' + (wszystkie - p97 - 1) + '; zostawione Twoje wpisy: p59\\.nuty_glowy'), drugi);
});

test('weryfikacja 2026-11: strona podmienia pola tylko przy starym tekście z arkusza i sama wygasa po aktualizacji', () => {
  const src = weryf.fs.readFileSync(weryf.plik('site', 'js', 'app.js'), 'utf8');
  const fnvSrc = src.match(/function fnv\(s\) \{[\s\S]*?\n  \}/)[0];
  const korSrc = src.match(/function withKorekty\(data\) \{[\s\S]*?\n  \}/)[0];
  const window = {};
  new Function('window', weryf.fs.readFileSync(weryf.plik('site', 'js', 'korekty-katalogu.js'), 'utf8'))(window);
  const withKorekty = new Function('window', fnvSrc + '\nreturn ' + korSrc)(window);
  const pola = (c) => JSON.parse(JSON.stringify(c.products.map((p) => [p.id, p.opis, p.nuty, p.trwalosc, p.projekcja, p.intensywnosc])));
  const katalog = (ark) => be.buildCatalog_(be.tableToObjects_(withPlaceholderStock(ark.Produkty, 100)), setRows, {}, cfg, NOW);
  const teraz = katalog(sheet);
  // arkusz właściciela przed korektą (stary Code.gs też podaje te pola): strona pokazuje poprawione
  const stary = JSON.parse(JSON.stringify(katalog(weryf.przedArkusz())));
  assert.notDeepEqual(pola(stary), pola(teraz));
  deq(pola(withKorekty(stary)), pola(teraz));
  // po korekcie w arkuszu nic się nie zmienia
  const nowy = JSON.parse(JSON.stringify(teraz));
  deq(pola(withKorekty(nowy)), pola(teraz));
  // własny opis właściciela w jednym zapachu: ten zapach zostaje w całości taki jak w arkuszu, reszta poprawiona
  const wlasny = JSON.parse(JSON.stringify(katalog(weryf.przedArkusz())));
  const p59 = wlasny.products.find((p) => p.id === 'p59');
  p59.opis = 'Własny opis właściciela.';
  const nuty59 = JSON.parse(JSON.stringify(p59.nuty));
  withKorekty(wlasny);
  assert.equal(p59.opis, 'Własny opis właściciela.');
  deq(p59.nuty, nuty59);
  deq(pola(wlasny).filter((x) => x[0] !== 'p59'), pola(teraz).filter((x) => x[0] !== 'p59'));
  // bez pliku poprawek i bez katalogu nic się nie psuje
  assert.equal(new Function('window', fnvSrc + '\nreturn ' + korSrc)({})(null), null);
  // plik ładuje się przed app.js na każdej stronie, która ładuje app.js
  weryf.fs.readdirSync(weryf.plik('site')).filter((f) => f.endsWith('.html')).forEach((f) => {
    const html = weryf.fs.readFileSync(weryf.plik('site', f), 'utf8');
    const a = html.indexOf('/js/app.js'), k = html.indexOf('/js/korekty-katalogu.js');
    if (a !== -1) assert.ok(k !== -1 && k < a, f + ': korekty-katalogu.js przed app.js');
  });
});

// ---------- zestaw NICCI ESSENTIALS (decyzja 87) ----------
test('zestaw Essentials: 7 zapachów po 1 ml za 99 zł, funkcja dla arkusza dopisuje go raz na początku Zestawów', () => {
  const fs = require('fs'), path = require('path'), vm = require('vm');
  const c = be.buildCatalog_(productRows, setRows, {}, cfg, NOW);
  const ess = c.sets.find((s) => s.id === 'essentials');
  assert.ok(ess && ess.available, 'zestaw dostępny');
  assert.equal(ess.price, 9900);
  deq(ess.sklad.map((x) => [x.id, x.ml]), [['p11', 1], ['p01', 1], ['p08', 1], ['p44', 1], ['p29', 1], ['p87', 1], ['p25', 1]]);
  assert.equal(ess.cenaOsobno, null, 'odlewki 1 ml nie mają osobnej ceny, więc bez „oszczędzasz”');
  assert.equal(c.sets[0].id, 'essentials', 'pierwszy w kolejności z arkusza');
  assert.doesNotMatch(JSON.stringify(sheet.Zestawy), /[–—]/);
  // wycena: zestaw zużywa po 1 ml każdego składnika
  const r = be.priceOrder_([{ type: 'set', id: 'essentials', qty: 2 }], 'paczkomat', productRows, setRows, {}, cfg);
  assert.equal(r.ok, true);
  assert.equal(r.lines[0].suma, 19800);
  // funkcja dla arkusza właściciela (stary Code.gs: ss_, headerMap_, str_, log_, invalidateCatalog_)
  const code = fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'Code.gs'), 'utf8') + '\n' +
    fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'Zestaw_Essentials_2026_11.gs'), 'utf8');
  const ctx = { console, Intl, Date, JSON, Math, Logger: { log() {} }, CacheService: { getScriptCache: () => ({ remove() {} }) } };
  vm.createContext(ctx);
  vm.runInContext(code + '\n;this.SHEET = SHEET;', ctx, { filename: 'Zestaw_Essentials_2026_11.gs' });
  const bez = sheet.Zestawy.filter((row) => row[0] !== 'essentials');
  const ss = fakeSpreadsheet({ [ctx.SHEET.ZESTAWY]: bez, [ctx.SHEET.LOG]: [['czas', 'poziom', 'zdarzenie', 'szczegoly']] });
  ctx.SpreadsheetApp = { getActiveSpreadsheet: () => ss };
  assert.match(vm.runInContext('zestaw_essentials_2026_11()', ctx), /^Dopisany zestaw NICCI ESSENTIALS/);
  deq(JSON.parse(JSON.stringify(be.tableToObjects_(ss.sheets[ctx.SHEET.ZESTAWY].grid))).map((z) => { delete z._row; return z; }),
    JSON.parse(JSON.stringify(be.tableToObjects_(sheet.Zestawy))).map((z) => { delete z._row; return z; }));
  assert.match(vm.runInContext('zestaw_essentials_2026_11()', ctx), /już jest/);
  assert.equal(ss.sheets[ctx.SHEET.ZESTAWY].grid.length, sheet.Zestawy.length, 'drugie uruchomienie niczego nie dopisuje');
});

test('newsletter: kod NICCI daje zestaw Essentials za 1 zł przy zakupie za co najmniej 250 zł, jednorazowo', () => {
  const N = cfg.NEWSLETTER;
  assert.equal(N.MIN_ZAKUP, 250);
  const bon = { kod: 'NICCI-ABC234', kwota: '', prog: '', wazny_do: '', powod: N.TAG, email: 'anna@example.com', wykorzystany_w: '', _row: 2 };
  const lines = (items) => be.priceOrder_(items, 'paczkomat', productRows, setRows, {}, cfg).lines;
  const suma = (items) => lines(items).reduce((s, l) => s + l.suma, 0);
  const ess = { type: 'set', id: 'essentials', qty: 1 };
  const z20 = { type: 'decant', id: 'p01', ml: 20, qty: 1 };   // 360 zł: wystarcza
  const z10 = { type: 'decant', id: 'p01', ml: 10, qty: 1 };   // 190 zł: za mało
  assert.ok(suma([z20]) >= 25000 && suma([z10]) < 25000, 'dane testu: odlewka 20 ml p01 ponad progiem, 10 ml poniżej');
  const ok = be.checkVoucher_('NICCI-ABC234', [bon], [], 0, NOW, cfg, lines([ess, z20]));
  assert.equal(ok.ok, true);
  assert.equal(ok.rabat, 9900 - 100, 'zestaw za 1 zł');
  deq(be.checkVoucher_('NICCI-ABC234', [bon], [], 0, NOW, cfg, lines([ess, z10])),
    { ok: false, reason: 'essentials_prog', prog: 25000, brakuje: 25000 - suma([z10]) });
  assert.equal(be.checkVoucher_('NICCI-ABC234', [bon], [], 0, NOW, cfg, lines([ess, z10, z10])).ok, true, 'dwie odlewki 10 ml razem ponad progiem');
  deq(be.checkVoucher_('NICCI-ABC234', [bon], [], 0, NOW, cfg, lines([z20])), { ok: false, reason: 'essentials' });
  assert.equal(be.checkVoucher_('NICCI-ABC234', [bon], [], 0, NOW, cfg, lines([{ type: 'set', id: 'essentials', qty: 3 }])).reason,
    'essentials_prog', 'zestawy Essentials nie liczą się do progu');
  const dwa = be.checkVoucher_('NICCI-ABC234', [bon], [], 0, NOW, cfg, lines([{ type: 'set', id: 'essentials', qty: 2 }, z20]));
  assert.equal(dwa.rabat, 9800, 'rabat na jeden zestaw, nie na każdy');
  const uzyty = Object.assign({}, bon, { wykorzystany_w: 'NF-0101' });
  const zam = [{ numer: 'NF-0101', status: 'OPŁACONE', rezerwacja_do: '' }];
  assert.equal(be.checkVoucher_('NICCI-ABC234', [uzyty], zam, 0, NOW, cfg, lines([ess, z20])).reason, 'wykorzystany');
  assert.match(be.newsletterCode_(), /^NICCI-[A-HJ-NP-Z2-9]{6}$/);
  // wspólny kod (decyzja 109): bez wiersza w Bony, ta sama reguła, raz na adres e-mail
  assert.equal(N.KOD_WSPOLNY, 'NICCI-L3G3ND');
  const w = be.checkVoucher_('NICCI-L3G3ND', [], [], 0, NOW, cfg, lines([ess, z20]), 'anna@example.com');
  assert.equal(w.ok, true); assert.equal(w.rabat, 9800); assert.equal(w.row, null);
  assert.equal(be.checkVoucher_('NICCI-L3G3ND', [], [], 0, NOW, cfg, lines([ess, z10]), 'anna@example.com').reason, 'essentials_prog');
  const jej = [{ numer: 'NF-0102', status: 'OPŁACONE', rezerwacja_do: '', bon: 'NICCI-L3G3ND', email: 'Anna@Example.com' }];
  assert.equal(be.checkVoucher_('NICCI-L3G3ND', [], jej, 0, NOW, cfg, lines([ess, z20]), 'anna@example.com').reason, 'wykorzystany', 'drugi raz ten sam adres');
  assert.equal(be.checkVoucher_('NICCI-L3G3ND', [], jej, 0, NOW, cfg, lines([ess, z20]), 'ola@example.com').ok, true, 'inny adres może');
  const anul = [Object.assign({}, jej[0], { status: 'ANULOWANE' })];
  assert.equal(be.checkVoucher_('NICCI-L3G3ND', [], anul, 0, NOW, cfg, lines([ess, z20]), 'anna@example.com').ok, true, 'anulowane zamówienie oddaje kod');
});

test('newsletter: zapis daje wspólny kod (bez wiersza w Bony) i tworzy kontakt w GHL (upsert, potem tag); bez wspólnego kodu osobny kod na adres', () => {
  const fs = require('fs'), path = require('path'), vm = require('vm');
  const code = fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'Code.gs'), 'utf8');
  const props = { GHL_TOKEN: 'test-token', GHL_LOCATION_ID: 'loc1' };
  const calls = [];
  const resp = (code, body) => ({ getResponseCode: () => code, getContentText: () => JSON.stringify(body) });
  const cacheStore = {};
  const ctx = {
    console, Intl, Date, JSON, Math, Logger: { log() {} },
    CacheService: { getScriptCache: () => ({ get: (k) => cacheStore[k] || null, put: (k, v) => { cacheStore[k] = v; }, remove: (k) => { delete cacheStore[k]; } }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    Utilities: { DigestAlgorithm: { SHA_256: 'sha256' }, computeDigest: (a, t) => Array.from(require('crypto').createHash('sha256').update(t).digest()), base64EncodeWebSafe: (b) => Buffer.from(b).toString('base64url'),
      formatDate: (d, tz, pat) => {
        const o = {}; new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })
          .formatToParts(d).forEach((x) => { o[x.type] = x.value; });
        return { u: String(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(o.weekday) + 1), d: o.day, M: o.month, yyyy: o.year, 'HH:mm': o.hour + ':' + o.minute }[pat];
      } },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] || null, setProperty: (k, v) => { props[k] = v; }, deleteProperty: (k) => { delete props[k]; } }) },
    UrlFetchApp: { fetch: (url, opt) => {
      calls.push({ url, method: opt.method, headers: opt.headers, body: opt.payload ? JSON.parse(opt.payload) : null });
      if (/customFields/.test(url)) return resp(200, { customFields: [{ id: 'cf9', fieldKey: 'contact.kod_essentials', name: 'Kod Essentials' }] });
      if (/contacts\/upsert/.test(url)) return resp(201, { new: true, contact: { id: 'k77' } });
      if (/contacts\/k77\/tags/.test(url)) return resp(201, { tags: ['newsletter-essentials'] });
      return resp(404, {});
    } }
  };
  vm.createContext(ctx);
  vm.runInContext(code + '\n;this.SHEET = SHEET; this.HEADERS = HEADERS;', ctx, { filename: 'Code.gs' });
  const ss = fakeSpreadsheet({ [ctx.SHEET.BONY]: [ctx.HEADERS.Bony.slice()], [ctx.SHEET.LOG]: [['czas', 'poziom', 'zdarzenie', 'szczegoly']] });
  ctx.SpreadsheetApp = { getActiveSpreadsheet: () => ss, flush() {} };
  ctx.body = { action: 'newsletter', imie: 'Anna', email: ' Anna@Example.com ', zgoda: true, zrodlo: 'popup-essentials', strona: '/' };

  deq(vm.runInContext('subscribe_(body)', ctx), { ok: true }, 'odpowiedź bez kodu');
  const nl = be.tableToObjects_(ss.sheets[ctx.SHEET.NEWSLETTER].grid);
  assert.equal(nl.length, 1);
  assert.equal(nl[0].email, 'anna@example.com');
  assert.match(String(nl[0].zgoda), /^TAK, \d\d\.\d\d\.\d{4}/);
  assert.equal(nl[0].ghl, 'przekazany do GHL');
  const kod = nl[0].kod;
  assert.equal(kod, 'NICCI-L3G3ND', 'wspólny kod');
  assert.equal(be.tableToObjects_(ss.sheets[ctx.SHEET.BONY].grid).length, 0, 'wspólny kod bez wiersza w Bony');
  // kolejność i treść zapytań do GHL
  assert.deepEqual(calls.map((c) => c.method + ' ' + c.url.replace('https://services.leadconnectorhq.com', '')),
    ['get /locations/loc1/customFields?model=contact', 'post /contacts/upsert', 'post /contacts/k77/tags']);
  assert.equal(calls[1].headers.Authorization, 'Bearer test-token'); assert.equal(calls[1].headers.Version, '2021-07-28');
  deq(calls[1].body, { locationId: 'loc1', email: 'anna@example.com', firstName: 'Anna', source: 'niccifragrance.pl, popup newslettera', customFields: [{ id: 'cf9', key: 'kod_essentials', fieldValue: kod }] });
  assert.equal(calls[1].body.tags, undefined, 'upsert bez tagów: w GHL zastąpiłyby dotychczasowe');
  deq(calls[2].body, { tags: ['newsletter-essentials'] });
  assert.equal(props.GHL_POLE_KOD_ID, 'cf9', 'id pola zapamiętane');

  // bez wspólnego kodu: osobny kod na adres, wiersz w Bony; ponowny zapis po minucie zostawia ten sam kod
  vm.runInContext("CONFIG.NEWSLETTER.KOD_WSPOLNY = ''", ctx);
  ctx.body2 = { action: 'newsletter', imie: 'Ola', email: 'ola@example.com', zgoda: true };
  vm.runInContext('subscribe_(body2)', ctx);
  const kod2 = be.tableToObjects_(ss.sheets[ctx.SHEET.NEWSLETTER].grid)[1].kod;
  assert.match(kod2, /^NICCI-[A-HJ-NP-Z2-9]{6}$/);
  const bon = be.tableToObjects_(ss.sheets[ctx.SHEET.BONY].grid)[0];
  assert.equal(bon.kod, kod2); assert.equal(bon.powod, 'newsletter-essentials'); assert.ok(bon.wazny_do instanceof ctx.Date || bon.wazny_do);
  Object.keys(cacheStore).filter((k) => /^nl_[^h]/.test(k)).forEach((k) => delete cacheStore[k]);
  vm.runInContext('subscribe_(body2)', ctx);
  const nl2 = be.tableToObjects_(ss.sheets[ctx.SHEET.NEWSLETTER].grid);
  assert.equal(nl2.length, 3); assert.equal(nl2[2].kod, kod2);
  assert.equal(be.tableToObjects_(ss.sheets[ctx.SHEET.BONY].grid).length, 1, 'jeden kod na adres');
  vm.runInContext("CONFIG.NEWSLETTER.KOD_WSPOLNY = 'NICCI-L3G3ND'", ctx);
  // walidacja i ukryte pole
  ctx.zle = { imie: 'Anna', email: 'zly-adres', zgoda: true };
  deq(vm.runInContext('subscribe_(zle)', ctx), { ok: false, error: 'validation' });
  ctx.bez = { imie: 'Anna', email: 'b@example.com', zgoda: false };
  deq(vm.runInContext('subscribe_(bez)', ctx), { ok: false, error: 'validation' }, 'bez zgody nie zapisujemy');
  // bez konfiguracji GHL: zapis zostaje, status „czeka na GHL”
  delete props.GHL_TOKEN;
  ctx.inny = { imie: 'Ewa', email: 'ewa@example.com', zgoda: true };
  vm.runInContext('subscribe_(inny)', ctx);
  const ostatni = be.tableToObjects_(ss.sheets[ctx.SHEET.NEWSLETTER].grid).pop();
  assert.equal(ostatni.ghl, 'czeka na GHL');
});

test('ceny 2026-11 (druga podwyżka): do 200 zł +5% w górę do pełnych 10 zł, NICCI ESSENTIALS bez zmian, tylko raz, bez cofania', () => {
  const fs = require('fs'), path = require('path'), vm = require('vm');
  const code = fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'Code.gs'), 'utf8') + '\n' +
    fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'Ceny_2026_11.gs'), 'utf8');
  const props = {};
  const ctx = { console, Intl, Date, JSON, Math, Logger: { log() {} }, CacheService: { getScriptCache: () => ({ remove() {} }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] || null, setProperty: (k, v) => { props[k] = v; } }) } };
  vm.createContext(ctx);
  vm.runInContext(code + '\n;this.SHEET = SHEET;', ctx, { filename: 'Ceny_2026_11.gs' });
  const ss = fakeSpreadsheet({ [ctx.SHEET.PRODUKTY]: sheet.Produkty, [ctx.SHEET.ZESTAWY]: sheet.Zestawy, [ctx.SHEET.LOG]: [['czas', 'poziom', 'zdarzenie', 'szczegoly']] });
  ctx.SpreadsheetApp = { getActiveSpreadsheet: () => ss };
  [[50, 60], [60, 70], [70, 80], [90, 100], [100, 110], [145, 160], [150, 160], [160, 170], [190, 200], [200, 210], [210, 210], [290, 290]]
    .forEach(([a, b]) => assert.equal(vm.runInContext('cena2026_11_(' + a + ')', ctx), b, String(a)));
  assert.equal(vm.runInContext('typeof ceny_2026_11_cofnij + typeof ceny_2026_11_druga_cofnij + typeof ceny_2026_11', ctx), 'undefinedundefinedundefined', 'bez cofania i bez pierwszej funkcji');

  const P = ss.sheets[ctx.SHEET.PRODUKTY].grid, Z = ss.sheets[ctx.SHEET.ZESTAWY].grid;
  const przedP = JSON.parse(JSON.stringify(P)), przedZ = JSON.parse(JSON.stringify(Z));
  const num = (v) => (String(v).trim() === '' ? null : Number(String(v).replace(',', '.')));
  assert.match(vm.runInContext('ceny_2026_11_druga()', ctx), /^Ceny do 200 zł \+5%, w górę do pełnych 10 zł: zmienione \d+, powyżej 200 zł bez zmian \d+ \(NICCI ESSENTIALS bez zmian\)\. Nowe ceny podstawowe od \d\d\.\d\d\.\d{4}/);
  const hp = P[0], hz = Z[0], zc = hz.indexOf('cena');
  P.slice(1).forEach((r, i) => hp.forEach((col, j) => {
    const st = num(przedP[i + 1][j]);
    if (['cena_5', 'cena_10', 'cena_20'].includes(col) && st && st <= 200) assert.equal(r[j], Math.ceil(st * 1.05 / 10 - 1e-9) * 10, r[0] + ' ' + col);
    else assert.deepEqual(r[j], przedP[i + 1][j], r[0] + ' ' + col + ': powyżej 200 zł, puste i inne kolumny bez zmian');
  }));
  Z.slice(1).forEach((r, i) => {
    const st = num(przedZ[i + 1][zc]);
    if (r[0] === 'essentials') assert.equal(num(r[zc]), 99, 'Essentials zostaje 99 zł');
    else if (st && st <= 200) assert.equal(r[zc], Math.ceil(st * 1.05 / 10 - 1e-9) * 10, r[0]);
    else assert.deepEqual(r[zc], przedZ[i + 1][zc], r[0]);
  });
  assert.ok(props.CENY_2026_11_DRUGA, 'znacznik zapisany');
  assert.equal(Object.keys(ss.sheets).length, 3, 'bez zakładki z kopią starych cen');
  const po = JSON.parse(JSON.stringify(P));
  assert.match(vm.runInContext('ceny_2026_11_druga()', ctx), /^Ta podwyżka była już zrobiona/);
  deq(P, po, 'drugie uruchomienie niczego nie zmienia');
});

test('rabaty Black Weeks i najniższa cena z 30 dni: rabat od obecnej ceny do 5 zł, tylko w czasie kampanii, przy wstrzymanej sprzedaży (decyzja 116)', () => {
  const fs = require('fs'), path = require('path');
  const site = path.join(__dirname, '..', 'site');
  const src = fs.readFileSync(path.join(site, 'js', 'app.js'), 'utf8');
  const kawalek = (re) => src.match(re)[0];
  const fn = kawalek(/  function terazMs\(\) \{[\s\S]*?\n  \}\n  var startStrony = Date\.now\(\);\n/) +
    kawalek(/  function cenaRabatu\(grosze, proc\) \{.*\n/) + kawalek(/  function withRabaty\(data\) \{[\s\S]*?\n  \}\n/) +
    kawalek(/  function withNajnizsza\(data\) \{[\s\S]*?\n  \}\n/);
  const H = new Function('window', fs.readFileSync(path.join(site, 'js', 'ceny-30dni.js'), 'utf8') + '\nreturn window.NicciCeny30;')({});
  const R = new Function('window', fs.readFileSync(path.join(site, 'js', 'rabaty-kampanii.js'), 'utf8') + '\nreturn window.NicciRabaty;')({});
  const przelicz = (teraz, data, tryb) => {
    const w = { NicciCeny30: H, NicciRabaty: Object.assign({}, R, { PROCENT: tryb || R.PROCENT }), NicciKampanie: { teraz: new Date(teraz) } };
    return new Function('window', 'location', fn + '\nreturn function (d) { return withNajnizsza(withRabaty(d)); };')(w, { search: '' })(data);
  };
  const live = () => ({ sprzedaz: false, products: [
    { id: 'p55', promocja: 0, variants: [{ ml: 10, price: 9000 }, { ml: 20, price: 15000 }] },
    { id: 'p35', promocja: 0, variants: [{ ml: 5, price: 12000 }, { ml: 10, price: 21000 }, { ml: 20, price: 36000 }] },
    { id: 'p21', promocja: 0, variants: [{ ml: 10, price: 11000 }, { ml: 20, price: 17000 }] },
    { id: 'p14', promocja: 0, variants: [{ ml: 10, price: 17000 }] }
  ] });
  const v = (p) => p.variants.map((x) => [x.ml, x.price / 100, x.wasPrice ? x.wasPrice / 100 : null, x.obnizka || null, x.najnizsza30 ? x.najnizsza30 / 100 : null]);
  // przed kampanią i przy otwartej sprzedaży: bez rabatów
  deq(przelicz('2026-11-22T23:59:00+01:00', live()).products.map(v), live().products.map(v));
  deq(przelicz('2026-11-25T12:00:00+01:00', Object.assign(live(), { sprzedaz: true })).products.map(v), live().products.map(v));
  // w kampanii: procent z listy od obecnej ceny, cena do najbliższych 5 zł (2,5 i 7,5 w górę), pod spodem najniższa z 30 dni
  const d = przelicz('2026-11-23T00:00:30+01:00', live());
  const [eros, tv, lemon, smw] = d.products;
  deq(v(eros), [[10, 55, 90, 40, 70], [20, 75, 150, 50, 130]]);
  deq(v(tv), [[5, 120, null, null, null], [10, 185, 210, 12.5, 190], [20, 270, 360, 25, 360]]);
  deq(v(lemon), [[10, 105, 110, 5, 90], [20, 155, 170, 10, 145]]);
  deq(v(smw), [[10, 170, null, null, null]], 'zapach spoza listy bez zmian');
  assert.equal(eros.promocja, 50); assert.equal(eros.promocjaDo, true); assert.equal(tv.promocja, 25);
  // drugie przeliczenie (katalog z pamięci sesji) daje to samo, a po końcu kampanii wraca zwykła cena
  const again = przelicz('2026-11-26T10:00:00+01:00', JSON.parse(JSON.stringify(d)));
  deq(again.products.map(v), d.products.map(v));
  // po Black Weeks od razu Święta (decyzja 119): 10 ml −10%, 20 ml −20%, a najniższa cena z 30 dni to cena z Black Weeks
  const po = przelicz('2026-11-30T00:00:01+01:00', JSON.parse(JSON.stringify(d)));
  deq(v(po.products[0]), [[10, 80, 90, 10, 55], [20, 120, 150, 20, 75]]);
  deq(v(po.products[1]), [[5, 120, null, null, null], [10, 190, 210, 10, 185], [20, 290, 360, 20, 270]]);
  deq(v(po.products[2]), [[10, 110, null, null, null], [20, 170, null, null, null]], 'Mancera Lemon Line poza listą świąteczną');
  // po Świętach bez rabatów
  const koniec = przelicz('2026-12-25T00:00:01+01:00', JSON.parse(JSON.stringify(po)));
  deq(koniec.products.map(v), live().products.map(v));
  assert.ok(koniec.products.every((p) => !p.promocja));
  // tryb zgodny z wyrokiem C-330/23: procent od najniższej ceny z 30 dni, pozorne obniżki bez oznaczenia
  const z = przelicz('2026-11-23T00:00:30+01:00', live(), 'od-najnizszej-30');
  deq(v(z.products[0]), [[10, 55, 70, 21, 70], [20, 75, 130, 42, 130]]);
  deq(v(z.products[2]), [[10, 110, null, null, null], [20, 170, null, null, null]], 'Mancera: 105 zł to więcej niż 90 zł sprzed 30 dni');
  assert.equal(z.products[2].promocja, 0);
  // lista: każdy wpis to istniejący zapach z arkusza, procent od 1 do 90, tylko 10 i 20 ml
  const ids = new Set(productRows.map((r) => r.id));
  R.kampanie.forEach((k) => Object.keys(k.rabaty).forEach((id) => {
    assert.ok(ids.has(id), id);
    Object.keys(k.rabaty[id]).forEach((ml) => { assert.ok(['10', '20'].includes(ml), id + ' ' + ml); assert.ok(k.rabaty[id][ml] >= 1 && k.rabaty[id][ml] <= 90, id); });
  }));
  // ceny-30dni.js wygenerowany z aktualnych danych; oba pliki ładowane przed app.js na każdej stronie z app.js
  const { execSync } = require('child_process');
  const przed = fs.readFileSync(path.join(site, 'js', 'ceny-30dni.js'), 'utf8');
  execSync('python3 dev/generuj_ceny_30dni.py', { cwd: path.join(__dirname, '..') });
  assert.equal(fs.readFileSync(path.join(site, 'js', 'ceny-30dni.js'), 'utf8'), przed, 'ceny-30dni.js aktualny');
  fs.readdirSync(site).filter((f) => f.endsWith('.html')).forEach((f) => {
    const html = fs.readFileSync(path.join(site, f), 'utf8');
    const a = html.indexOf('/js/app.js');
    if (a === -1) return;
    ['/js/ceny-30dni.js', '/js/rabaty-kampanii.js'].forEach((s) => { const k = html.indexOf(s); assert.ok(k !== -1 && k < a, f + ': ' + s + ' przed app.js'); });
  });
});

test('zestawy 2026-11: funkcja dla arkusza zdejmuje z01 i z03, włącza p60, więc Winter Discovery Set jest dostępny', () => {
  const fs = require('fs'), path = require('path'), vm = require('vm');
  const code = fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'Code.gs'), 'utf8') + '\n' +
    fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'Zestawy_2026_11.gs'), 'utf8');
  const ctx = { console, Intl, Date, JSON, Math, Logger: { log() {} }, CacheService: { getScriptCache: () => ({ remove() {} }) } };
  vm.createContext(ctx);
  vm.runInContext(code + '\n;this.SHEET = SHEET;', ctx, { filename: 'Zestawy_2026_11.gs' });
  const kopia = (t) => JSON.parse(JSON.stringify(t));
  const ss = fakeSpreadsheet({ [ctx.SHEET.ZESTAWY]: kopia(sheet.Zestawy), [ctx.SHEET.PRODUKTY]: kopia(sheet.Produkty), [ctx.SHEET.LOG]: [['czas', 'poziom', 'zdarzenie', 'szczegoly']] });
  ctx.SpreadsheetApp = { getActiveSpreadsheet: () => ss };
  assert.match(vm.runInContext('zestawy_2026_11()', ctx), /z01: TAK → NIE; z03: TAK → NIE; p60: NIE → TAK/);
  const P = be.tableToObjects_(ss.sheets[ctx.SHEET.PRODUKTY].grid), Z = be.tableToObjects_(ss.sheets[ctx.SHEET.ZESTAWY].grid);
  const c = be.buildCatalog_(P, Z, {}, cfg, NOW);
  deq(c.sets.map((z) => z.id).filter((id) => id === 'z01' || id === 'z03'), [], 'LV i Nous Tous poza katalogiem');
  assert.equal(c.sets.find((z) => z.id === 'z07').available, true, 'Winter Discovery Set dostępny');
  assert.match(vm.runInContext('zestawy_2026_11()', ctx), /z01: już NIE; z03: już NIE; p60: już TAK/, 'drugie uruchomienie niczego nie zmienia');
});


test('nuty: każda miniatura z reguł ma plik i podpis, a nuty dostają właściwe zdjęcie (decyzja 106)', () => {
  const fs = require('fs'), path = require('path');
  const N = require(path.join(__dirname, '..', 'site', 'js', 'nuty.js'));
  const pliki = new Set(fs.readdirSync(path.join(__dirname, '..', 'site', 'img', 'nuty')).map((f) => f.replace(/\.webp$/, '')));
  const slugi = [...new Set(N.REGULY.map((r) => r[1]))];
  deq(slugi.filter((s) => !pliki.has(s)), [], 'reguła bez pliku');
  deq(slugi.filter((s) => !N.NAZWY[s]), [], 'miniatura bez podpisu');
  deq([...pliki].filter((f) => slugi.indexOf(f) === -1), [], 'plik, którego żadna reguła nie używa');
  const oczek = {
    'truskawka': 'truskawka', 'Absolut kawy': 'kawa', 'pieprz różowy': 'rozowy-pieprz', 'różowy pieprz': 'rozowy-pieprz', 'drzewo różane': 'drewno',
    'róża damasceńska': 'roza', 'czarny i różowy pieprz': 'rozowy-pieprz', 'karmel': 'karmel', 'Karmel dulce de leche': 'karmel', 'miód': 'miod', 'Mango': 'mango', 'marakuja': 'marakuja',
    'figa': 'figa', 'Daktyle': 'suszone-owoce', 'śliwka': 'sliwka', 'agrest': 'agrest', 'Morela': 'morela', 'sosna': 'sosna', 'igły sosnowe': 'sosna',
    'jodła himalajska': 'sosna', 'Jagody jałowca': 'jalowiec', 'Cade (jałowiec)': 'jalowiec', 'jałowiec wirginijski': 'cedr', 'cedr': 'cedr',
    'limonka': 'limonka', 'cytryna': 'cytryna', 'osmanthus': 'osmanthus', 'czerwona piwonia': 'piwonia', 'Magnolia': 'magnolia', 'mimoza': 'mimoza',
    'Kwiat bzu': 'bez', 'Konwalia': 'konwalia', 'Białe kwiaty': 'biale-kwiaty', 'gardenia tahitańska': 'biale-kwiaty', 'kwiat pomarańczy': 'kwiat-pomaranczy',
    'gałka muszkatołowa': 'galka', 'kolendra': 'kolendra', 'Esencja liścia kurkumy': 'kurkuma', 'kmin': 'przyprawy', 'Fiołek': 'fiolek',
    'liść fiołka': 'fiolek', 'gruszka': 'gruszka', 'Herbata oolong': 'herbata', 'Czarna orchidea': 'orchidea', 'gorzki migdał': 'migdal',
    'orzech laskowy': 'orzechy', 'Esencja koniaku': 'koniak', 'absolut rumowy': 'koniak', 'likier wiśniowy': 'wisnia', 'Syrop czereśniowy': 'wisnia',
    'białe piżma': 'pizmo', 'absolut tonki': 'tonka', 'lawandyna': 'lawenda', 'mirra': 'zywice', 'Balsam peruwiański': 'zywice', 'amberwood': 'drewno',
    'Kaszmeran': 'drewno', 'meksykańska czekolada': 'kakao', 'ambroksan': 'ambra'
  };
  Object.keys(oczek).forEach((n) => assert.equal(N.slug(n), oczek[n], n));
  assert.equal(N.slug('cyklamen'), null, 'cyklamen bez miniatury (wcześniej zdjęcie konwalii): sam tekst');
  assert.equal(N.slug('davana'), null, 'davana bez miniatury: sam tekst');
});

// ---------- nowe zapachy z 2.12.2026 (decyzja 122) ----------
test('nowe zapachy 2026-12: pliki strony i Apps Script aktualne, dane jak reszta katalogu, nuty z miniaturami', () => {
  const fs = require('fs'), path = require('path');
  const gen = require('./nowe_zapachy_2026_12');
  const w = gen.zbuduj(gen.dane());
  assert.equal(fs.readFileSync(path.join(__dirname, '..', 'site', 'js', 'nowe-zapachy.js'), 'utf8'), w.js, 'nowe-zapachy.js aktualny (node dev/nowe_zapachy_2026_12.js)');
  assert.equal(fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'Nowe_2026_12.gs'), 'utf8'), w.gs, 'Nowe_2026_12.gs aktualny');
  deq(w.produkty.map((p) => p.id), ['p101', 'p102', 'p103', 'p104', 'p105', 'p106', 'p107', 'p108', 'p109', 'p110']);
  const stare = new Set(productRows.map((r) => r.id));
  const kanon = ['świeża', 'cytrusowa', 'aromatyczna', 'wodna', 'drzewna', 'skórzana', 'szyprowa', 'słodka', 'orientalna', 'ambrowa', 'gourmand', 'kwiatowa'];
  const N = require(path.join(__dirname, '..', 'site', 'js', 'nuty.js'));
  w.produkty.forEach((p) => {
    assert.ok(!stare.has(p.id), p.id + ' nie koliduje z arkuszem');
    assert.ok(kanon.indexOf(p.rodzina) !== -1, p.id + ' rodzina ' + p.rodzina);
    assert.ok(p.klimat.length && p.klimat.every((k) => ['cytrusowy', 'aromatyczny', 'drzewny', 'slodki', 'orientalny', 'kwiatowy'].indexOf(k) !== -1), p.id + ' klimat');
    assert.ok(['męski', 'damski', 'unisex'].indexOf(p.profil) !== -1 && ['dzień', 'wieczór', 'uniwersalna'].indexOf(p.pora) !== -1, p.id);
    assert.equal(p.intensywnosc, gen.intensywnosc(p.projekcja), p.id + ' intensywność za projekcją');
    deq(p.variants.map((v) => v.ml), [10, 20], p.id + ' 10 i 20 ml jak w arkuszu właściciela');
    assert.ok(p.variants.every((v) => v.available && v.price > 0), p.id);
    assert.ok(p.podobne.length && p.podobne.every((id) => stare.has(id) || /^p1(0[1-9]|10)$/.test(id)), p.id + ' podobne');
    assert.ok(p.opis.length > 200 && p.nuty.glowy.length && p.nuty.serca.length && p.nuty.bazy.length, p.id + ' opis i nuty');
    [].concat(p.nuty.glowy, p.nuty.serca, p.nuty.bazy).forEach((n) => {
      const s = N.slug(n);
      if (n !== 'kastoreum') assert.ok(s && fs.existsSync(path.join(__dirname, '..', 'site', 'img', 'nuty', s + '.webp')), p.id + ': ' + n);
    });
  });
  // treść: bez półpauz i myślników, bez zakazanych słów marki, bez imbiru w Egypt i różowego pieprzu w Alexandria II
  const tekst = JSON.stringify(gen.dane());
  assert.doesNotMatch(tekst, /[–—]/);
  assert.doesNotMatch(tekst.toLowerCase(), /odkryj|zanurz się|wyjątkow|kompleksow/);
  const opis = (id) => w.produkty.find((p) => p.id === id);
  assert.doesNotMatch(JSON.stringify([opis('p107').opis, opis('p107').nuty]), /imbir/i);
  assert.doesNotMatch(JSON.stringify([opis('p108').opis, opis('p108').nuty]), /różow\w* pieprz/i);
  assert.equal(N.slug('melon miodowy'), 'melon', 'melon miodowy nie dostaje miodu');
  assert.equal(N.slug('goździk'), 'gozdzik');
  assert.equal(N.slug('benzoes'), 'zywice');
  // zdjęcie ma każdy nowy zapach poza YSL Babycat (strona marki odpowiada 403, zdjęcie dośle właściciel)
  deq(w.produkty.filter((p) => !p.zdjecie).map((p) => p.id), ['p105']);
});

test('nowe zapachy 2026-12: strona dokłada je tylko, gdy arkusza ich nie ma, i nie dubluje przy drugim przejściu', () => {
  const fs = require('fs'), path = require('path');
  const src = fs.readFileSync(path.join(__dirname, '..', 'site', 'js', 'app.js'), 'utf8');
  const window = {};
  new Function('window', fs.readFileSync(path.join(__dirname, '..', 'site', 'js', 'nowe-zapachy.js'), 'utf8'))(window);
  const withNowe = new Function('window', 'return ' + src.match(/function withNowe\(data\) \{[\s\S]*?\n  \}/)[0])(window);
  const kat = be.buildCatalog_(productRows, [], {}, cfg, NOW);
  const n = kat.products.length;
  withNowe(kat);
  assert.equal(kat.products.length, n + 10);
  withNowe(kat);
  assert.equal(kat.products.length, n + 10, 'drugie przejście (katalog z pamięci sesji) niczego nie dubluje');
  // zapach o tym samym id w arkuszu ma pierwszeństwo
  const zArkusza = { products: [{ id: 'p103', nazwa: 'z arkusza' }] };
  withNowe(zArkusza);
  assert.equal(zArkusza.products.filter((p) => p.id === 'p103').length, 1);
  assert.equal(zArkusza.products.find((p) => p.id === 'p103').nazwa, 'z arkusza');
  // kopia, nie ten sam obiekt: rabaty i najniższa cena z 30 dni nie zmieniają danych z nowe-zapachy.js
  kat.products.find((p) => p.id === 'p101').variants[0].price = 1;
  assert.equal(window.NicciNowe.find((p) => p.id === 'p101').variants[0].price, 6000);
  // plik ładuje się na każdej stronie z katalogiem, przed app.js
  fs.readdirSync(path.join(__dirname, '..', 'site')).filter((f) => /\.html$/.test(f)).forEach((f) => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'site', f), 'utf8');
    if (html.indexOf('/js/app.js') === -1) return;
    assert.ok(html.indexOf('/js/nowe-zapachy.js') !== -1 && html.indexOf('/js/nowe-zapachy.js') < html.indexOf('/js/app.js'), f);
  });
});

test('nowe zapachy 2026-12: nowe_2026_12 dopisuje brakujące wiersze w arkuszu sklepu, drugi raz niczego nie dubluje', () => {
  const fs = require('fs'), path = require('path'), vm = require('vm');
  const code = fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'Code.gs'), 'utf8') + '\n' +
    fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'Nowe_2026_12.gs'), 'utf8');
  const usuniete = [];
  const ctx = { console, Intl, Date, JSON, Math, Logger: { log() {} }, CacheService: { getScriptCache: () => ({ remove: (k) => usuniete.push(k) }) } };
  vm.createContext(ctx);
  vm.runInContext(code + '\n;this.SHEET = SHEET;', ctx, { filename: 'Nowe_2026_12.gs' });
  const tab = JSON.parse(JSON.stringify(sheet.Produkty));
  // właściciel dopisał już p103 po swojemu: zostaje bez zmian
  const head = tab[0];
  const wlasny = head.map((k) => ({ id: 'p103', aktywny: 'TAK', marka: 'Montale', nazwa: 'Aoud Leather (własny)', cena_10: 75 }[k] || ''));
  tab.push(wlasny);
  const ss = fakeSpreadsheet({ [ctx.SHEET.PRODUKTY]: tab, [ctx.SHEET.LOG]: [['czas', 'poziom', 'zdarzenie', 'szczegoly']] });
  ctx.SpreadsheetApp = { getActiveSpreadsheet: () => ss };
  const opis = vm.runInContext('nowe_2026_12()', ctx);
  assert.match(opis, /^Nowe zapachy: dopisane 9 z 10 \(p101, p102, p104, p105, p106, p107, p108, p109, p110\); już w arkuszu: p103\.$/, opis);
  assert.ok(usuniete.length > 0, 'katalog odświeżony');
  assert.ok(ss.sheets[ctx.SHEET.LOG].grid.some((r) => r[2] === 'nowe_2026_12'), 'wpis w zakładce Log');
  const rows = be.tableToObjects_(ss.sheets[ctx.SHEET.PRODUKTY].grid);
  assert.equal(rows.find((r) => r.id === 'p103').nazwa, 'Aoud Leather (własny)');
  // katalog z arkusza po dopisaniu: te same zapachy co strona dokładała wcześniej (poza p103 właściciela)
  const gen = require('./nowe_zapachy_2026_12');
  const kat = be.buildCatalog_(rows, [], {}, be.CONFIG, NOW);
  gen.zbuduj(gen.dane()).produkty.filter((p) => p.id !== 'p103').forEach((p) => {
    const z = kat.products.find((x) => x.id === p.id);
    deq(Object.assign({}, z, { podobne: [] }), Object.assign({}, JSON.parse(JSON.stringify(p)), { podobne: [] }), p.id);
  });
  const drugi = vm.runInContext('nowe_2026_12()', ctx);
  assert.match(drugi, /^Nowe zapachy: dopisane 0 z 10; już w arkuszu: p101, p102, p103/, drugi);
  assert.equal(be.tableToObjects_(ss.sheets[ctx.SHEET.PRODUKTY].grid).filter((r) => /^p1(0[1-9]|10)$/.test(r.id)).length, 10);
});

(async () => {
  for (const [name, fn] of tests) {
    try { await fn(); passed++; console.log('ok   ' + name); } catch (e) { console.log('FAIL ' + name + '\n     ' + e.message); process.exitCode = 1; }
  }
  console.log(`\n${passed}/${tests.length} testów przeszło`);
})();
