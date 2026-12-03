#!/usr/bin/env python3
"""
Nowe miniatury nut z Nano Banana Pro (Muapi), w stylu obecnych (decyzja 106): kremowe tło, widok z góry, miękkie
światło. Wzorem stylu są trzy obecne miniatury ze strony (gruszka, morela, kardamon), podawane jako obrazy
referencyjne. Klucz API dokłada pośrednik sesji; w repozytorium go nie ma.

Wynik: surowy plik w dev/grafiki/zrodla/nuty/{slug}.png (poza gitem) i site/img/nuty/{slug}.webp 256 × 256
(miniatury nut są tylko w WebP, decyzja 82). Kadr: środkowy kwadrat, przy drobnych surowcach ciaśniejszy (ZOOM).

Użycie:
  python3 dev/grafiki/nuty_muapi.py melon gozdzik cyprys      # generuje i zapisuje
  python3 dev/grafiki/nuty_muapi.py --tylko-zapis melon        # tylko przelicza z surowego pliku
"""
import json
import os
import sys
import time
import urllib.request

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
RAW = os.path.join(ROOT, 'dev', 'grafiki', 'zrodla', 'nuty')
OUT = os.path.join(ROOT, 'site', 'img', 'nuty')
API = 'https://api.muapi.ai/api/v1'
WZORY = ['https://niccifragrance.pl/img/nuty/gruszka.webp', 'https://niccifragrance.pl/img/nuty/morela.webp',
         'https://niccifragrance.pl/img/nuty/kardamon.webp']
STYL = ('Use images 1 to 3 only as a style reference and do not copy their subjects. Create a new square photograph '
        'in exactly the same style: plain warm cream paper background in the same colour, view from directly above, '
        'soft natural daylight from the upper left with a short soft shadow, minimal food-styling composition '
        'centred with generous empty margin around it, photorealistic, sharp, no text, no props, no hands. Subject: ')
TEMATY = {
    'melon': 'a honeydew melon: one half of a pale green honeydew melon showing its light green flesh and seeds, '
             'and one thin crescent slice lying next to it.',
    'gozdzik': 'whole dried cloves (the spice): a small neat pile of dark brown dried clove buds with a few loose '
               'cloves scattered next to it.',
    'cyprys': 'a single fresh sprig of Italian cypress (Cupressus sempervirens) with flat, scale-like dark green '
              'foliage and two small round grey-brown cypress cones next to it.',
}


# bok kadru jako część krótszego boku źródła: przy drobnych surowcach model zostawił dużo pustego tła
ZOOM = {'gozdzik': 0.6, 'cyprys': 0.82}


def req(url, body=None):
    data = json.dumps(body).encode() if body is not None else None
    r = urllib.request.Request(url, data=data, headers={'Content-Type': 'application/json'} if data else {})
    with urllib.request.urlopen(r, timeout=60) as f:
        return json.loads(f.read().decode())


def generuj(slug):
    odp = req(API + '/nano-banana-pro-edit', {'prompt': STYL + TEMATY[slug], 'images_list': WZORY,
                                              'aspect_ratio': '1:1', 'resolution': '1k'})
    rid = odp.get('request_id') or odp.get('id')
    print(slug, 'zlecenie', rid, odp.get('cost', {}).get('amount_usd'))
    for _ in range(60):
        time.sleep(5)
        try:
            w = req(API + '/predictions/' + rid + '/result')
        except urllib.error.HTTPError as e:
            w = json.loads(e.read().decode())
        w = w.get('detail', w) if isinstance(w.get('detail'), dict) else w
        if w.get('status') == 'completed':
            os.makedirs(RAW, exist_ok=True)
            urllib.request.urlretrieve(w['outputs'][0], os.path.join(RAW, slug + '.png'))
            return True
        if w.get('status') == 'failed':
            print(slug, 'błąd:', w.get('error'))
            return False
    print(slug, 'brak wyniku po 5 minutach')
    return False


def zapisz(slug):
    im = Image.open(os.path.join(RAW, slug + '.png')).convert('RGB')
    b = int(min(im.size) * ZOOM.get(slug, 1))
    x, y = (im.width - b) // 2, (im.height - b) // 2
    im.crop((x, y, x + b, y + b)).resize((256, 256), Image.LANCZOS).save(os.path.join(OUT, slug + '.webp'), 'WEBP',
                                                                          quality=82, method=6)
    print(slug, '->', os.path.join('site', 'img', 'nuty', slug + '.webp'))


if __name__ == '__main__':
    args = sys.argv[1:]
    tylko = '--tylko-zapis' in args
    for s in [a for a in args if not a.startswith('--')]:
        if tylko or generuj(s):
            zapisz(s)
