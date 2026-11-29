/**
 * NICCI: karta produktu w siatce.
 *   NicciCard.render(product, {variant:'grafit'|'krem', img, imgW, imgH, noteImg}) → HTML
 *   Domyślnie wariant B (grafitowy pasek), wybrany przez właściciela. Poniżej ~17rem szerokości karta
 *   przechodzi w tryb kompaktowy (dwie kolumny na telefonie): nuty i opis są wtedy w szczegółach.
 *   Zdjęcie: opts.img albo p.zdjecie (plik *-800.webp dostaje srcset z wersją 400). Bez zdjęcia: kadr
 *   zastępczy z inicjałem marki. Nuty: najpierw te z miniaturą (NicciNuty), bez powtórzeń tej samej.
 *   NicciCard.buy(p) → blok wyboru pojemności, ceny i akcji (używa go też szuflada szczegółów)
 *   NicciCard.mount(root)  obsługa zdarzeń dla wszystkich kart wewnątrz root (delegacja)
 * Zdarzenia na dokumencie: nicci:open-product {id}, nicci:similar {id}.
 */
(function () {
  'use strict';
  var U = window.NicciUI;
  var M = window.NicciMotion;
  var MAX = 5;
  var uid = 0;

  // szerokość karty w katalogu (pomiar 8.10.2026): od 74rem do 336 px, od 64rem ok. 33vw, węziej ok. 44vw
  var SIZES = '(min-width: 74rem) 21rem, (min-width: 64rem) 33vw, 45vw';

  function initials(brand) {
    var w = String(brand || '').trim().split(/\s+/);
    return (w[0] ? w[0].charAt(0) : '') + (w.length > 1 && w[1].length > 2 ? w[1].charAt(0) : '');
  }

  /** Zdjęcie produktu: plik ze strony (/img/produkty/pNN-800.webp) w 400, 600 i 800 px, AVIF z zapasem WebP;
   *  inny adres z arkusza jako zwykły obraz; bez zdjęcia kadr zastępczy. */
  function mediaHtml(p, opts) {
    var src = opts.img || p.zdjecie;
    if (!src) {
      // napisy z CSS (attr), żeby widoczny tekst nie rozjeżdżał się z nazwą przycisku „Szczegóły: …”
      return '<span class="card__ph" aria-hidden="true"><span class="card__ph-mark" data-t="' + U.esc(initials(p.marka)) + '"></span>' +
        '<span class="card__ph-brand" data-t="' + U.esc(p.marka) + '"></span></span>';
    }
    var attrs = ' alt="" width="' + (opts.imgW || 800) + '" height="' + (opts.imgH || 1000) + '" loading="lazy" decoding="async">';
    if (!/^\/img\/produkty\/p\d+-800\.webp$/.test(src)) return '<img src="' + U.esc(src) + '"' + attrs;
    var base = src.replace(/-800\.webp$/, '');
    var sizes = opts.sizes || SIZES;
    var set = function (ext) { return [400, 600, 800].map(function (w) { return base + '-' + w + '.' + ext + ' ' + w + 'w'; }).join(', '); };
    return '<picture class="pic"><source type="image/avif" srcset="' + U.esc(set('avif')) + '" sizes="' + sizes + '">' +
      '<img src="' + U.esc(base + '-400.webp') + '" srcset="' + U.esc(set('webp')) + '" sizes="' + sizes + '"' + attrs + '</picture>';
  }

  /** Kluczowe nuty z miniaturą: kolejność z przebiegu zapachu, ta sama miniatura tylko raz. */
  function cardNotes(p, n) {
    var N = window.NicciNuty;
    var all = U.keyNotes(p, 12);
    if (!N) return all.slice(0, n).map(function (l) { return { label: l, img: null }; });
    var used = {}, withImg = [], rest = [];
    all.forEach(function (l) {
      var s = N.slug(l);
      if (s && !used[s]) { used[s] = true; withImg.push({ label: l, img: '/img/nuty/' + s + '.webp' }); }
      else if (!s) rest.push({ label: l, img: null });
    });
    var pick = withImg.slice(0, n);
    // uzupełnienie nutami bez miniatury, w kolejności z karty
    for (var i = 0; pick.length < n && i < rest.length; i++) pick.push(rest[i]);
    var order = all.map(function (l) { return l; });
    return pick.sort(function (a, b) { return order.indexOf(a.label) - order.indexOf(b.label); });
  }

  // przy promocji na start najmniejsza pojemność z obniżką, żeby od razu było widać cenę przed i po
  function defaultVariant(p) {
    var av = U.availableVariants(p);
    var promo = av.filter(function (v) { return v.wasPrice; });
    return promo.length ? promo[0].ml : av.length ? av[0].ml : null;
  }

  /** Etykieta promocji, np. „Promocja −10%”; procent liczy app.js (withNajnizsza), a gdy pojemności mają różne
   *  procenty, najwyższy z dopiskiem „do”. */
  // krotko: wstążka na karcie (właściciel 23.11: w jednym rzędzie), np. „do −25%”; pełna wersja w szczegółach i wyniku quizu
  function promoLabel(p, krotko) {
    var proc = '−' + String(p.promocja).replace('.', ',') + '%';
    return krotko ? (p.promocjaDo ? 'do ' : '') + proc : 'Promocja ' + (p.promocjaDo ? 'do ' : '') + proc;
  }

  /** Cena przed obniżką i najniższa cena z 30 dni (wymóg przy obniżce); ukryte, gdy wybrana pojemność jej nie ma. */
  function wasHtml(p, v) {
    var on = !!(v && v.wasPrice);
    return '<p class="price-was" data-was' + (on ? '' : ' hidden') + '>' + (on ? wasInner(p, v) : '') + '</p>';
  }
  function wasInner(p, v) {
    return '<span class="visually-hidden">' + (v.wasTyp === 'najnizsza' ? 'Najniższa cena z 30 dni przed obniżką' : 'Cena przed obniżką') + ': </span><s>' + U.price(v.wasPrice) + '</s>' +
      '<span class="price-off">−' + String(v.obnizka || p.promocja).replace('.', ',') + '%</span>';
  }
  function lowHtml(v) {
    var on = !!(v && v.wasPrice);
    return '<p class="price-low" data-low30' + (on ? '' : ' hidden') + '>' + (on ? lowText(v) : '') + '</p>';
  }
  // krótko i dyskretnie (właściciel 30.11), ale czytelnie: to informacja wymagana przy obniżce
  function lowText(v) { return 'Najniższa cena z 30 dni: ' + U.price(v.najnizsza30 || v.wasPrice); }

  function actionHtml(p, ml) {
    if (U.isSoldOut(p)) {
      return '<button type="button" class="btn btn--outline btn--block" data-similar>Zobacz podobne</button>';
    }
    var qty = U.cartQty(p.id, ml);
    if (!qty) {
      return '<button type="button" class="btn btn--primary btn--block" data-add><span>Dodaj<span class="card__cta-rest"> do koszyka</span></span></button>';
    }
    return '<div class="card__incart">' +
      '<p>W koszyku<span>' + ml + ' ml, zmień ilość tutaj</span></p>' +
      '<div class="stepper" role="group" aria-label="Ilość ' + ml + ' ml">' +
        '<button type="button" data-qty="-1" aria-label="Odejmij jedną sztukę">&minus;</button>' +
        '<output aria-live="polite">' + qty + '</output>' +
        '<button type="button" data-qty="1" aria-label="Dodaj jedną sztukę"' + (qty >= MAX ? ' disabled' : '') + '>+</button>' +
      '</div></div>';
  }

  function render(p, opts) {
    opts = opts || {};
    var variant = opts.variant === 'krem' ? 'krem' : 'grafit';
    var soldOut = U.isSoldOut(p);
    var id = 'c' + (++uid);
    var tags = U.tags(p);
    var notes = cardNotes(p, 4);
    var h = [];

    h.push('<article class="card card--' + variant + (variant === 'grafit' ? ' theme-graphite' : '') + '"' +
      ' data-card data-id="' + U.esc(p.id) + '"' + (soldOut ? ' data-soldout' : '') + ' aria-labelledby="' + id + '-t">');
    h.push('<div class="card__media">');
    // zdjęcie otwiera szczegóły: na telefonie w trybie kompaktowym to jedyna droga do nut i opisu
    h.push('<button type="button" class="card__media-btn" data-open aria-haspopup="dialog" aria-label="' +
      U.esc('Szczegóły: ' + p.marka + ' ' + p.nazwa) + '">');
    h.push(mediaHtml(p, opts));
    h.push('</button>');
    if (soldOut) h.push('<span class="card__flag">Wyprzedane</span>');
    else if (p.bestseller || p.nowosc || p.promocja) {
      h.push('<span class="card__flags">' + (p.promocja ? '<span class="card__flag card__flag--promo"><span class="visually-hidden">Promocja </span>' + promoLabel(p, true) + '</span>' : '') +
        (p.nowosc ? '<span class="card__flag card__flag--new">Nowość</span>' : '') +
        (p.bestseller ? '<span class="card__flag card__flag--best">Bestseller</span>' : '') + '</span>');
    }
    h.push('</div><div class="card__body">');

    var hl = opts.hl || 3; // poziom nagłówka: w katalogu pod nagłówkiem grupy to h4
    h.push('<header class="card__head"><p class="card__brand">' + U.esc(p.marka) + '</p>' +
      '<h' + hl + ' class="card__name" id="' + id + '-t">' + U.esc(p.nazwa) + '</h' + hl + '></header>');
    if (tags.length) {
      h.push('<ul class="chips" aria-label="Charakter zapachu">' + tags.map(function (t) {
        return '<li class="chip">' + U.esc(t) + '</li>';
      }).join('') + '</ul>');
    }
    if (p.malo && p.zostalo) {
      h.push('<p class="scarcity">Zostało ' + p.zostalo + '&nbsp;ml tego zapachu</p>');
    }
    if (notes.length) {
      h.push('<ul class="notes" aria-label="Główne nuty">' + notes.map(function (n) {
        var img = (opts.noteImg && opts.noteImg(n.label)) || n.img;
        return '<li class="note">' + (img
          ? '<img class="note__img" src="' + U.esc(img) + '" alt="" width="256" height="256" loading="lazy" decoding="async">'
          : '<span class="note__ph" aria-hidden="true">' + U.esc(n.label.charAt(0)) + '</span>') +
          '<span class="note__label">' + U.esc(n.label) + '</span></li>';
      }).join('') + '</ul>');
    }
    if (p.opis) {
      h.push('<p class="card__desc">' + U.esc(p.opis) + '</p>' +
        '<button type="button" class="link card__more" data-open aria-haspopup="dialog">Rozwiń opis</button>');
    }

    h.push(buy(p, id));
    h.push('</div></article>'); // zamyka card__body i kartę; blok zakupu domyka się sam
    return h.join('');
  }

  /** Pojemność, cena i akcja. idBase musi być unikalne na stronie (nazwy radia i podpowiedzi). */
  function buy(p, idBase) {
    idBase = idBase || 'b' + (++uid);
    var soldOut = U.isSoldOut(p);
    var ml = defaultVariant(p);
    var v = ml ? p.variants.filter(function (x) { return x.ml === ml; })[0] : null;
    var h = ['<div class="card__buy">'];
    if (!soldOut && p.variants.length) {
      h.push('<fieldset class="seg"><legend class="visually-hidden">Pojemność</legend>');
      p.variants.forEach(function (x) {
        var tipId = idBase + '-tip' + x.ml;
        h.push('<label class="seg__opt"><input type="radio" name="' + idBase + '-ml" value="' + x.ml + '"' +
          (x.ml === ml ? ' checked' : '') +
          (x.available ? '' : ' aria-disabled="true" aria-describedby="' + tipId + '"') + '>' +
          '<span>' + x.ml + '&nbsp;ml</span>' +
          (x.available ? '' : '<span class="seg__tip" role="tooltip" id="' + tipId + '">Tej pojemności chwilowo brakuje</span>') +
          '</label>');
      });
      h.push('</fieldset>');
      h.push('<div class="card__row"><p class="price' + (v && v.wasPrice ? ' price--promo' : '') + '" data-price aria-live="polite">' + (v ? U.price(v.price) : '') + '</p>' +
        (p.promocja ? wasHtml(p, v) : '') + '</div>' + (p.promocja ? lowHtml(v) : ''));
    }
    h.push('<div class="card__action" data-action>' + actionHtml(p, ml) + '</div>');
    h.push('</div>');
    return h.join('');
  }

  // ---------- zachowanie ----------
  var products = {};
  var priceSprings = new WeakMap();

  function register(list) { list.forEach(function (p) { products[p.id] = p; }); }

  function selectedMl(card) {
    var r = card.querySelector('.seg input:checked');
    return r ? Number(r.value) : null;
  }

  function swapAction(card, animate) {
    var p = products[card.dataset.id];
    var slot = card.querySelector('[data-action]');
    slot.innerHTML = actionHtml(p, selectedMl(card));
    if (animate) {
      var child = slot.firstElementChild;
      M.set(child, { opacity: 0, scale: 0.96 });
      M.animate(child, { opacity: 1, scale: 1 }, { preset: 'snappy' });
    }
  }

  function updatePrice(card) {
    var p = products[card.dataset.id];
    var ml = selectedMl(card);
    var v = p.variants.filter(function (x) { return x.ml === ml; })[0];
    var el = card.querySelector('[data-price]');
    if (!v || !el) return;
    var s = priceSprings.get(el);
    if (!s) {
      var start = Number(el.dataset.value || v.price);
      s = M.value(start, function (x) {
        // w trakcie ruchu pełne złote, w spoczynku dokładna cena (np. 110,50 zł)
        var target = Number(el.dataset.value);
        el.textContent = U.price(x === target ? x : Math.round(x / 100) * 100);
      }, { preset: 'ui' });
      priceSprings.set(el, s);
    }
    el.dataset.value = v.price;
    s.to(v.price);
    // czytnik dostaje dokładną cenę od razu, bez klatek pośrednich
    el.setAttribute('aria-label', 'Cena ' + ml + ' ml: ' + U.price(v.price) + (v.wasPrice ? ', przed obniżką ' + U.price(v.wasPrice) : ''));
    el.classList.toggle('price--promo', !!v.wasPrice);
    var was = card.querySelector('[data-was]'), low = card.querySelector('[data-low30]');
    if (was) { was.hidden = !v.wasPrice; was.innerHTML = v.wasPrice ? wasInner(p, v) : ''; }
    if (low) { low.hidden = !v.wasPrice; low.textContent = v.wasPrice ? lowText(v) : ''; }
  }

  function onChange(e) {
    var input = e.target;
    if (!input.matches('.seg input')) return;
    var card = input.closest('[data-card]');
    if (input.getAttribute('aria-disabled') === 'true') {
      // wariant niedostępny: wracamy do poprzedniego wyboru
      var prev = card.dataset.ml;
      var back = card.querySelector('.seg input[value="' + prev + '"]');
      if (back) back.checked = true;
      return;
    }
    card.dataset.ml = input.value;
    updatePrice(card);
    swapAction(card, false);
  }

  function onClick(e) {
    var card = e.target.closest('[data-card]');
    if (!card) return;
    if (e.target.matches('.seg input[aria-disabled="true"]')) { e.preventDefault(); return; }
    var p = products[card.dataset.id];
    var ml = selectedMl(card);

    if (e.target.closest('[data-add]')) {
      window.Nicci.cart.addDecant(p.id, ml, 1);
      swapAction(card, true);
      var focusTarget = card.querySelector('[data-qty="1"]');
      if (focusTarget) focusTarget.focus({ preventScroll: true });
      U.bumpCart();
      U.announce('Dodano do koszyka: ' + p.marka + ' ' + p.nazwa + ', ' + ml + ' ml.');
      return;
    }
    var q = e.target.closest('[data-qty]');
    if (q) {
      var idx = U.cartIndex(p.id, ml);
      if (idx === -1) return;
      var next = window.Nicci.cart.items()[idx].qty + Number(q.dataset.qty);
      window.Nicci.cart.setQty(idx, Math.min(MAX, next));
      if (next <= 0) {
        swapAction(card, true);
        var add = card.querySelector('[data-add]');
        if (add) add.focus({ preventScroll: true });
        U.announce('Usunięto z koszyka: ' + p.marka + ' ' + p.nazwa + ', ' + ml + ' ml.');
      } else {
        swapAction(card, false);
        var same = card.querySelector('[data-qty="' + q.dataset.qty + '"]:not([disabled])') || card.querySelector('[data-qty]');
        if (same) same.focus({ preventScroll: true });
        if (Number(q.dataset.qty) > 0) U.bumpCart();
        U.announce('W koszyku ' + Math.min(MAX, next) + ' szt. ' + ml + ' ml.' + (next >= MAX ? ' To maksymalna liczba sztuk.' : ''));
      }
      return;
    }
    if (e.target.closest('[data-open]')) {
      document.dispatchEvent(new CustomEvent('nicci:open-product', { detail: { id: p.id, trigger: e.target.closest('[data-open]') } }));
      return;
    }
    if (e.target.closest('[data-similar]')) {
      document.dispatchEvent(new CustomEvent('nicci:similar', { detail: { id: p.id, trigger: e.target.closest('[data-similar]') } }));
      return;
    }
    // klik w dowolne miejsce karty, które nie jest przyciskiem, linkiem ani wyborem pojemności, też otwiera szczegóły
    // (właściciel 23.11); nie, gdy ktoś zaznacza tekst; stopka szczegółów (data-card bez [data-open]) się nie liczy
    var otworz = card.querySelector('[data-open]');
    if (!otworz || e.target.closest('button, a, input, label, select, textarea, fieldset, [data-action]')) return;
    var sel = window.getSelection && window.getSelection();
    if (sel && !sel.isCollapsed && card.contains(sel.anchorNode)) return;
    document.dispatchEvent(new CustomEvent('nicci:open-product', { detail: { id: p.id, trigger: otworz } }));
  }

  function mount(root, list) {
    register(list || []);
    root.querySelectorAll('[data-card]').forEach(function (card) {
      var ml = selectedMl(card);
      if (ml) card.dataset.ml = ml;
      var price = card.querySelector('[data-price]');
      var p = products[card.dataset.id];
      var v = p && p.variants.filter(function (x) { return x.ml === ml; })[0];
      if (price && v) price.dataset.value = v.price;
    });
    if (root.dataset.cardsMounted) return;
    root.dataset.cardsMounted = '1';
    root.addEventListener('change', onChange);
    root.addEventListener('click', onClick);
    document.addEventListener('nicci:cart-sync', function () {
      root.querySelectorAll('[data-card]').forEach(function (c) { swapAction(c, false); });
    });
  }

  window.NicciCard = { render: render, buy: buy, mount: mount, register: register, media: mediaHtml, notes: cardNotes, initials: initials, promoLabel: promoLabel };
})();
