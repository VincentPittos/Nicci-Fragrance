/**
 * NICCI: powłoka każdej podstrony.
 *   NicciApp.src()            źródło wejścia z tej sesji (?src=reel12)
 *   NicciApp.url(path)        adres wewnętrzny z doklejonym src
 *   NicciApp.catalog(force)   katalog z sessionStorage, odświeżany w tle po 2 minutach (Promise)
 *   NicciApp.onCatalog(fn)    powiadomienie, gdy przyjdzie świeższy katalog w tle
 *   NicciApp.dropCatalog()    wymusza pobranie przy następnym wywołaniu (po zamówieniu, po braku stanu)
 * Nagłówek: przezroczysty nad hero, po przewinięciu ciemny z rozmyciem. Menu na telefonie w szufladzie.
 */
(function () {
  'use strict';
  var N = window.Nicci;
  var SRC_KEY = 'nicci_src';
  var CAT_KEY = 'nicci_catalog_v1';
  // Zapisany katalog pokazujemy od razu; starszy niż 2 minuty dodatkowo odświeżamy w tle (onCatalog).
  // Backend trzyma katalog w cache 5 minut (CONFIG.CACHE_SECONDS), więc zmiana ceny w arkuszu dociera na stronę w tym czasie.
  var FRESH_MS = 2 * 60 * 1000;

  // ---------- wysokość ekranu ----------
  // Zapamiętana przy wejściu i zmieniana tylko razem z szerokością (obrót telefonu). W przeglądarkach Instagrama
  // i Messengera dolny pasek chowa się przy przewijaniu i widok rośnie; układ oparty na --screen-h (tokens.css)
  // zostaje wtedy w miejscu, zamiast powiększać kadr hero i przesuwać sekcje w trakcie przewijania.
  var screenW = 0, screenH = 0;
  function lockScreen() {
    if (window.innerWidth === screenW || window.innerHeight < 200) return;
    screenW = window.innerWidth;
    screenH = window.innerHeight;
    document.documentElement.style.setProperty('--screen-h', screenH + 'px');
  }
  lockScreen();
  window.addEventListener('resize', lockScreen);
  window.addEventListener('pageshow', lockScreen);

  function ss(method, key, value) {
    try { return method === 'get' ? sessionStorage.getItem(key) : method === 'set' ? sessionStorage.setItem(key, value) : sessionStorage.removeItem(key); }
    catch (e) { return null; } // tryb prywatny: działamy bez pamięci sesji
  }

  // ---------- źródło wejścia ----------
  // nicci-api.js zapisuje src do zamówienia (readUrlParams). Tu pilnujemy, żeby przetrwał każdy link w sesji.
  var params = N.readUrlParams();
  if (new URLSearchParams(location.search).get('src')) ss('set', SRC_KEY, params.src);
  function src() { return ss('get', SRC_KEY) || ''; }

  function url(path) {
    var s = src();
    var u = new URL(path, location.href);
    if (u.origin !== location.origin || !s || u.searchParams.has('src')) return u.origin === location.origin ? u.pathname + u.search + u.hash : u.href;
    u.searchParams.set('src', s);
    return u.pathname + u.search + u.hash;
  }

  function decorate(a) {
    var href = a.getAttribute('href');
    if (!href || href.charAt(0) === '#' || /^(mailto|tel|javascript|sms):/i.test(href)) return;
    var u = new URL(a.href);
    if (u.origin !== location.origin) return;
    var next = url(u.pathname + u.search + u.hash);
    if (next !== href) a.setAttribute('href', next);
  }
  function decorateAll(root) { (root || document).querySelectorAll('a[href]').forEach(decorate); }
  // linki dodane później (karty, szuflady) dostają src w chwili kliknięcia
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href]');
    if (a) decorate(a);
  }, true);

  // ---------- podgląd i atrapa ----------
  // Na lokalnym serwerze (localhost, 127.0.0.1) zapytania do API zawsze idą do atrapy backendu (dev/serwer.py →
  // dev/atrapa_backendu.js, te same funkcje co Code.gs), także przy prawdziwym API_URL: testy i próby na komputerze
  // nie tworzą prawdziwych zamówień ani maili. Na hostingu bez uzupełnionego API_URL katalog przychodzi ze statycznego
  // site/podglad/katalog.json (node dev/zbuduj_mock.js), a zamówienie dostaje odpowiedź „podglad” i nie idzie dalej.
  // Na hostingu z prawdziwym API_URL ten fragment nic nie robi.
  var local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  var preview = /UZUPELNIJ/.test(N.CONFIG.API_URL);
  if ((local || preview) && window.fetch) {
    var realFetch = window.fetch.bind(window);
    window.fetch = function (input, init) {
      var u = typeof input === 'string' ? input : input && input.url;
      if (!u || u.indexOf(N.CONFIG.API_URL) !== 0) return realFetch(input, init);
      if (local) return realFetch('/__dev/api' + u.slice(N.CONFIG.API_URL.length), init);
      if (/[?&]action=catalog\b/.test(u)) return realFetch('/podglad/katalog.json', init);
      return Promise.resolve(new Response(JSON.stringify({ ok: false, error: 'podglad' }), { headers: { 'Content-Type': 'application/json' } }));
    };
  }

  // ---------- katalog ----------
  var memory = null;
  var listeners = [];
  var inflight = null;

  function isDev() { return local || preview; }

  function fetchFresh(force) {
    if (inflight && !force) return inflight;
    var p = N.fetchCatalog(force);
    inflight = p.then(function (data) {
      memory = data = prepare(data);
      ss('set', CAT_KEY, JSON.stringify({ t: Date.now(), data: data }));
      inflight = null;
      return data;
    }, function (err) { inflight = null; throw err; });
    return inflight;
  }

  // Zapachy dodane 2.12.2026 (decyzja 122): strona dokłada je z site/js/nowe-zapachy.js (dev/nowe_zapachy_2026_12.js),
  // dopóki arkusz sklepu ich nie ma (sprzedaż wstrzymana, zamówienia przez Instagram). Zapach o tym samym id w arkuszu
  // ma pierwszeństwo, więc po uruchomieniu Nowe_2026_12.gs w arkuszu sklepu ten fragment niczego nie zmienia.
  function withNowe(data) {
    var nowe = window.NicciNowe || [];
    if (!data || !data.products) return data;
    var byly = {};
    data.products.forEach(function (p) { byly[p.id] = true; });
    nowe.forEach(function (p) { if (!byly[p.id]) data.products.push(JSON.parse(JSON.stringify(p))); });
    return data;
  }

  // Zapachy, których zdjęcie leży na stronie (site/img/produkty/pNN-800.webp). Gdy w arkuszu komórka zdjecie_url
  // jest pusta, karta i szczegóły biorą ten plik zamiast kadru zastępczego. Listę pilnuje test w dev/testy_backendu.js.
  var ZDJECIA = '01 02 03 04 05 06 07 08 09 10 11 12 14 15 16 17 19 20 21 22 23 24 25 27 28 29 30 31 32 33 34 35 36 37 38 39 40 41 42 43 44 45 46 47 48 49 50 51 52 53 54 55 56 59 60 61 62 63 64 65 66 67 68 69 70 71 72 73 74 75 76 77 78 79 80 81 82 83 84 85 86 87 88 89 90 91 92 93 94 95 96 97 98 99 100 101 102 103 104 105 106 107 108 109 110'.split(' ');
  function withPhotos(data) {
    ((data && data.products) || []).forEach(function (p) {
      if (!p.zdjecie && ZDJECIA.indexOf(String(p.id).slice(1)) !== -1) p.zdjecie = '/img/produkty/' + p.id + '-800.webp';
    });
    return data;
  }

  // Poprawki nut i opisów z weryfikacji (site/js/korekty-katalogu.js, decyzja 86). Pole zapachu podmieniamy tylko
  // wtedy, gdy katalog z arkusza ma jeszcze stare wartości (skrót h); po aktualizacji arkusza (Korekta_2026_11.gs)
  // albo po zmianie wpisu przez właściciela poprawka przestaje działać i decyduje arkusz.
  function fnv(s) {
    var h = 0x811c9dc5;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return h.toString(36);
  }
  function withKorekty(data) {
    var K = window.NicciKorekty || [];
    var byId = {};
    ((data && data.products) || []).forEach(function (p) { byId[p.id] = p; });
    K.forEach(function (k) {
      var p = byId[k.id];
      if (!p) return;
      var val = function (pole) { return pole === 'opis' ? p.opis : pole.indexOf('nuty_') === 0 ? (p.nuty || {})[pole.slice(5)] : p[pole]; };
      if (fnv(JSON.stringify(k.pola.map(val))) !== k.h) return;
      k.pola.forEach(function (pole) {
        var v = k.nowe[pole];
        if (pole.indexOf('nuty_') === 0) { p.nuty = p.nuty || {}; p.nuty[pole.slice(5)] = v.slice(); } else p[pole] = v;
      });
    });
    return data;
  }

  // Zestawy (decyzja 99): LV Discovery Set i Nous Tous Discovery Set zdjęte ze strony od razu, zanim właściciel
  // uruchomi Zestawy_2026_11.gs (po zmianie w arkuszu tych zestawów i tak nie ma w katalogu). Każdy zestaw dostaje
  // grafikę z site/img/zestawy (dev/grafiki/zestawy_grafiki.py), a pusty opis w arkuszu zastępuje opis poniżej;
  // opis wpisany w arkuszu ma pierwszeństwo.
  var ZESTAWY_UKRYTE = ['z01', 'z03'];
  // grafiki zestawów: z Nano Banana Pro przez Muapi (decyzje 102 do 104), dev/grafiki/zestawy_muapi.py
  var ZESTAWY_ZDJECIA = { essentials: 'essentials-v3', z04: 'z04-v3', z05: 'z05-v3', z06: 'z06-v3', z07: 'z07-v2' };
  var ZESTAWY_OPISY = {
    z04: 'Pięć słodkich zapachów, z których każdy idzie w inną stronę: kakao z pomarańczą, cola z cynamonem, wiśniowy likier, owocowa Erba Pura i szafranowy Baccarat Rouge 540. Dla kogoś, kto lubi, gdy zapach otula, i chce sprawdzić, która słodycz pasuje mu najbardziej.',
    z05: 'Pięć zapachów na dobry początek: świeży grejpfrut, cytryna z imbirem, kwiatowa elegancja Amouage, drzewa z kadzidłem i miękka skóra Toma Forda. Każdy jest inny, więc szybko poczujesz, w którą stronę ciągnie Cię nos.',
    z06: 'Pięć zapachów na chłodniejsze dni: świeży Y Parfum, ciepły Sauvage Parfum z wanilią, zamszowy Ganymede, otulający Noir Extreme i Cedrat Boise, w którym cytryna spotyka skórę. Dla kogoś, kto szuka zapachu na jesień i chce wybrać go po kilku dniach noszenia.',
    z07: 'Pięć ciepłych zapachów na zimowe wieczory: bursztynowy Grand Soir, tytoń z wanilią Toma Forda, szafran z oudem i tonką od Montale, marakuja z różą i oudem od Maison Crivelli oraz Bottled Absolu od Hugo Boss. Dla kogoś, kto lubi zapachy gęste, słodkie i wyraźne.'
  };
  // Zestawy prezentowe na Święta (decyzja 120; skład i ceny z arkusza kalkulacji właściciela): 4 × 5 ml, widoczne od
  // 30.11 do 25.12. Strona dokłada je sama, bo arkusz sklepu ich nie ma (sprzedaż wstrzymana, zamówienia przez
  // Instagram); zestaw o tym samym id w arkuszu ma pierwszeństwo. Bez „ceny osobno”: 5 ml większości z nich nie
  // ma w sprzedaży, więc oszczędności nie da się uczciwie policzyć.
  var ZESTAWY_PREZENTOWE = {
    od: '2026-11-30T00:00:00+01:00', do: '2026-12-25T00:00:00+01:00',
    lista: [
      ['dla-niej', 'GIFT SET FOR HER', 26000, ['p40', 'p98', 'p29', 'p87'], 'Cztery zapachy po 5 ml, które otulają i zostają w pamięci: owocowa Kirke z marakują i brzoskwinią, wiśniowy likier Wet Cherry Liquor, kakao z pomarańczą w Chocolate Greedy i ciemna, zmysłowa Black Orchid z trufą i śliwką. Prezent dla niej, jeśli lubi zapachy słodkie i wyraziste.'],
      ['dla-niego', 'GIFT SET FOR HIM', 25000, ['p10', 'p11', 'p45', 'p30'], 'Cztery zapachy po 5 ml dla niego: Naxos z miodem, tytoniem i lawendą, Aventus z ananasem i dymną brzozą, cytrusowy Vibrato z magnolią i Honey Aoud, w którym miód spotyka skórę i oud. Od dziennej świeżości po wieczorne ciepło w jednym pudełku.'],
      ['dla-mamy', 'GIFT SET FOR MOTHER', 26500, ['p74', 'p73', 'p84', 'p27'], 'Cztery zapachy po 5 ml dla mamy: Opera z różą turecką i ambrą, Akigala Mandarino z mandarynką i maliną, herbaciany Wūlóng Chá z bergamotką i figą oraz Intense Café, w którym kawa łączy się z różą i wanilią. Elegancki prezent dla kogoś, kto lubi kwiaty, owoce i ciepłe akcenty.'],
      ['dla-taty', 'GIFT SET FOR FATHER', 22500, ['p32', 'p44', 'p53', 'p31'], 'Cztery zapachy po 5 ml dla taty: skórzany Ombré Leather z kardamonem, drzewny Bois Impérial z kadzidłem i wetywerią, korzenny Sauvage Elixir z cynamonem i lawendą oraz Intense Pepper z czarnym pieprzem i cedrem. Klasyka na co dzień i do garnituru w jednym pudełku.']
    ]
  };
  ZESTAWY_PREZENTOWE.lista.forEach(function (z) { ZESTAWY_ZDJECIA[z[0]] = z[0] + '-v1'; });
  function withPrezenty(data) {
    var teraz = terazMs();
    if (teraz < Date.parse(ZESTAWY_PREZENTOWE.od) || teraz >= Date.parse(ZESTAWY_PREZENTOWE.do)) return data;
    var byId = {};
    (data.products || []).forEach(function (p) { byId[p.id] = p; });
    ZESTAWY_PREZENTOWE.lista.forEach(function (z) {
      if (data.sets.some(function (s) { return s.id === z[0]; })) return;
      var sklad = z[3].map(function (id) {
        var p = byId[id];
        return p && { id: id, marka: p.marka, nazwa: p.nazwa, ml: 5, available: (p.variants || []).some(function (v) { return v.available; }) };
      }).filter(Boolean);
      if (sklad.length !== z[3].length) return;
      data.sets.push({ id: z[0], nazwa: z[1], opis: z[4], rodzina: '', price: z[2], cenaOsobno: null, sklad: sklad,
        available: sklad.every(function (x) { return x.available; }) });
    });
    return data;
  }
  function withZestawy(data) {
    if (!data || !data.sets) return data;
    data.sets = data.sets.filter(function (s) { return ZESTAWY_UKRYTE.indexOf(s.id) === -1; });
    withPrezenty(data);
    data.sets.forEach(function (s) {
      if (!s.zdjecie && ZESTAWY_ZDJECIA[s.id]) s.zdjecie = '/img/zestawy/' + ZESTAWY_ZDJECIA[s.id] + '-800.webp';
      if (!s.opis && ZESTAWY_OPISY[s.id]) s.opis = ZESTAWY_OPISY[s.id];
    });
    return data;
  }
  // Moment oglądania: ?teraz= z kalendarza kampanii (js/oferty-kampanie.js) albo z adresu, inaczej zegar przeglądarki.
  function terazMs() {
    var K = window.NicciKampanie;
    if (K && K.teraz) return K.teraz.getTime() + (Date.now() - startStrony);
    var q = new URLSearchParams(location.search).get('teraz');
    var t = q ? Date.parse(q + (/[+Z]/.test(q.slice(10)) ? '' : '+01:00')) : NaN;
    return isNaN(t) ? Date.now() : t + (Date.now() - startStrony);
  }
  var startStrony = Date.now();

  // Rabaty kampanii z site/js/rabaty-kampanii.js (decyzja 116): procent dla pojemności, od obecnej ceny z arkusza,
  // cena po rabacie do najbliższych 5 zł, końcówki 2,5 i 7,5 w górę (właściciel 22.11: 104,50 → 105, 183,75 → 185,
  // 152,50 → 155, 136 → 135). Tylko w czasie kampanii i przy wstrzymanej sprzedaży (przy otwartej cenę
  // zamówienia liczy serwer, który ich nie zna). Pozycja z obniżką z arkusza (wasPrice z serwera) zostaje bez zmian.
  // Katalog z pamięci sesji przechodzi tu drugi raz: rabat naliczony wcześniej (v.rabat) nie nalicza się ponownie,
  // a po końcu kampanii wraca cena sprzed rabatu.
  function cenaRabatu(grosze, proc) { return Math.floor(grosze * (100 - proc) / 50000 + 0.5 + 1e-9) * 500; }
  function withRabaty(data) {
    var R = window.NicciRabaty;
    if (!data || !data.products) return data;
    var teraz = terazMs();
    var k = R && !data.sprzedaz ? (R.kampanie || []).filter(function (x) { return teraz >= Date.parse(x.od) && teraz < Date.parse(x.do); })[0] : null;
    data.products.forEach(function (p) {
      var r = k && k.rabaty[p.id];
      (p.variants || []).forEach(function (v) {
        var proc = r ? r[v.ml] : 0;
        if (v.rabat && v.rabat !== proc) {
          v.price = v.cenaBazowa;
          delete v.wasPrice; delete v.rabat; delete v.cenaBazowa; delete v.obnizka; delete v.najnizsza30; delete v.wasTyp;
        }
        if (!proc || v.rabat || v.wasPrice) return;
        var nowa = cenaRabatu(v.price, proc);
        if (!(nowa > 0 && nowa < v.price)) return;
        v.cenaBazowa = v.price; v.wasPrice = v.price; v.price = nowa; v.rabat = proc;
      });
    });
    return data;
  }

  // Najniższa cena z 30 dni przed obniżką (decyzja 116; ustawa o informowaniu o cenach, art. 4 ust. 2): pod każdą
  // obniżką strona podaje najniższą cenę z 30 dni przed jej startem (dawne ceny: site/js/ceny-30dni.js; start to
  // początek trwającej kampanii, poza kampanią chwila oglądania). Jak liczyć procent i co przekreślić, wybiera
  // NicciRabaty.PROCENT: 'od-ceny-przed' to cena sprzed obniżki i procent z listy (rabat z rabaty-kampanii.js albo
  // procent z arkusza), 'od-najnizszej-30' to najniższa cena z 30 dni i procent od niej (wyrok TSUE C-330/23), a cena,
  // która nie jest od niej niższa o co najmniej 1%, nie jest wtedy pokazywana jako promocja.
  function withNajnizsza(data) {
    var H = window.NicciCeny30 || {};
    if (!data || !data.products) return data;
    var odNajnizszej = (window.NicciRabaty || {}).PROCENT === 'od-najnizszej-30';
    var teraz = terazMs();
    var start = teraz;
    (H.kampanie || []).forEach(function (k) {
      var od = Date.parse(k.od);
      if (teraz >= od && teraz < Date.parse(k.do)) start = od;
    });
    var okresy = (H.okresy || []).filter(function (o) { return Date.parse(o.do) > start - 30 * 86400000; });
    // rabaty kampanii zakończonych w ciągu 30 dni przed startem (np. Black Weeks przed Świętami): cena z tamtego
    // rabatu liczona od tej samej ceny bazowej, tak jak naliczała ją wtedy strona (withRabaty)
    var minione = ((window.NicciRabaty || {}).kampanie || []).filter(function (k) {
      return Date.parse(k.do) <= start && Date.parse(k.do) > start - 30 * 86400000;
    });
    data.products.forEach(function (p) {
      var max = 0, min = 100;
      (p.variants || []).forEach(function (v) {
        if (!v.wasPrice) return;
        var przed = v.wasTyp === 'najnizsza' ? v.cenaPrzed : v.wasPrice;
        var low = Math.min(przed, v.najnizsza30 || przed);
        okresy.forEach(function (o) {
          var c = ((o.produkty || {})[p.id] || {})[String(v.ml)];
          if (c > 0 && c * 100 < low) low = c * 100;
        });
        minione.forEach(function (k) {
          var r = (k.rabaty[p.id] || {})[v.ml];
          var c = r ? cenaRabatu(przed, r) : 0;
          if (c > 0 && c < low) low = c;
        });
        v.cenaPrzed = przed;
        v.najnizsza30 = low;
        var proc;
        if (odNajnizszej) {
          proc = Math.floor((1 - v.price / low) * 100 + 1e-9);
          if (proc < 1) {
            if (v.rabat) { v.price = v.cenaBazowa; delete v.rabat; delete v.cenaBazowa; }
            delete v.wasPrice; delete v.obnizka; delete v.najnizsza30; delete v.cenaPrzed; delete v.wasTyp;
            return;
          }
          v.wasPrice = low; v.wasTyp = 'najnizsza';
        } else {
          proc = v.rabat || Math.floor((1 - v.price / przed) * 100 + 1e-9);
          v.wasPrice = przed; v.wasTyp = 'przed';
        }
        v.obnizka = proc;
        if (proc > max) max = proc;
        if (proc < min) min = proc;
      });
      if (p.promocja || max) { p.promocja = max; p.promocjaDo = max > 0 && min < max; }
    });
    return data;
  }

  function prepare(data) { return withNajnizsza(withRabaty(withZestawy(withKorekty(withPhotos(withNowe(data)))))); }

  function catalog(force) {
    if (force) return fetchFresh(true);
    if (memory) return Promise.resolve(memory);
    var saved = null;
    try { saved = JSON.parse(ss('get', CAT_KEY) || 'null'); } catch (e) { saved = null; }
    if (saved && saved.data) {
      memory = prepare(saved.data);
      if (Date.now() - saved.t > FRESH_MS) {
        fetchFresh(true).then(function (d) { listeners.forEach(function (fn) { fn(d); }); }, function () {});
      }
      return Promise.resolve(memory);
    }
    return fetchFresh(false);
  }
  function onCatalog(fn) { listeners.push(fn); }
  // Sprzedaż otwiera tylko jawne sprzedaz: true z backendu (zakładka Sklep w arkuszu, wiersz sprzedaz: TAK).
  // Katalog bez tego pola (starsza wersja Code.gs) też oznacza wstrzymaną sprzedaż.
  function salesOpen(c) { return !!c && c.sprzedaz === true; }
  function dropCatalog() { memory = null; ss('remove', CAT_KEY); }

  // ---------- liczebniki ----------
  /** plural(64, ['zapach','zapachy','zapachów']) → „zapachy” */
  function plural(n, forms) {
    var d = n % 10, dd = n % 100;
    if (n === 1) return forms[0];
    if (d >= 2 && d <= 4 && (dd < 12 || dd > 14)) return forms[1];
    return forms[2];
  }

  // ---------- nagłówek ----------
  function initHeader() {
    var header = document.querySelector('[data-header]');
    if (!header) return;
    var ticking = false;
    function update() {
      ticking = false;
      header.toggleAttribute('data-scrolled', window.scrollY > 8);
    }
    window.addEventListener('scroll', function () { if (!ticking) { ticking = true; requestAnimationFrame(update); } }, { passive: true });
    update();

    var menuBtn = header.querySelector('[data-menu]');
    var nav = header.querySelector('[data-nav]');
    if (menuBtn && nav && window.NicciDrawer) {
      menuBtn.addEventListener('click', function () {
        var list = nav.querySelector('ul').cloneNode(true);
        list.className = 'menu-list';
        list.removeAttribute('id');
        var d = window.NicciDrawer.open({
          title: 'Menu', body: list, trigger: menuBtn, side: 'right',
          onClose: function () { menuBtn.setAttribute('aria-expanded', 'false'); }
        });
        d.root.classList.add('drawer--menu');
        d.panel.classList.add('theme-dark');
        menuBtn.setAttribute('aria-expanded', 'true');
        list.addEventListener('click', function (e) {
          var a = e.target.closest('a');
          if (!a) return;
          var hash = a.hash && a.pathname === location.pathname ? a.hash : '';
          if (hash) {
            e.preventDefault();
            d.close(true);
            var target = document.querySelector(hash);
            if (target) {
              target.scrollIntoView({ behavior: window.NicciMotion.reduced() ? 'auto' : 'smooth', block: 'start' });
              history.replaceState(null, '', hash);
            }
          }
        });
      });
    }
  }

  // ---------- stopka: rok i Instagram z konfiguracji ----------
  function igHandle() {
    var h = N.CONFIG.IG_HANDLE;
    return h && !/UZUPELNIJ/.test(h) ? h : '';
  }
  function initFooter() {
    document.querySelectorAll('[data-year]').forEach(function (el) { el.textContent = String(new Date().getFullYear()); });
    var h = igHandle();
    document.querySelectorAll('[data-ig]').forEach(function (a) { if (h) a.href = 'https://instagram.com/' + h; });
    document.querySelectorAll('[data-ig-dm]').forEach(function (a) { if (h) a.href = 'https://ig.me/m/' + h; });
  }

  function init() {
    decorateAll();
    initHeader();
    initFooter();
    if (window.NicciUI) window.NicciUI.initCart();
    if (window.NicciMotion) window.NicciMotion.reveal(document.querySelectorAll('[data-reveal]'));
  }

  window.NicciApp = {
    src: src, url: url, decorate: decorateAll, catalog: catalog, onCatalog: onCatalog, dropCatalog: dropCatalog,
    plural: plural, params: params, isDev: isDev, igHandle: igHandle, salesOpen: salesOpen,
    screenH: function () { return screenH || window.innerHeight; }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
