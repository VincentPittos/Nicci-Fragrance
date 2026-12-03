#!/usr/bin/env python3
"""
Zdjęcia zapachów dodanych w grudniu 2026 (Lp. 101 do 110 w arkuszu doradcy, p101 do p110).

Zasady jak w pobierz_nowe.py: oficjalne strony i sklepy producentów, każdy adres sprawdzony w robots.txt,
bez obchodzenia blokad, źródło każdego pliku w dev/zdjecia/zrodla.csv. Strona YSL odpowiada 403, więc zdjęcie
Babycat nie pobieramy (u sprzedawców obrazy są zablokowane), zdjęcie przysłał właściciel
(dev/zdjecia/zdjecia_wlasciciela.py).
Pliki trafiają do dev/zdjecia/zrodla/ (poza gitem) jako {id}_{n}.{rozszerzenie}.

Użycie:
  python3 dev/zdjecia/pobierz_2026_12.py            # wszystkie
  python3 dev/zdjecia/pobierz_2026_12.py p101 p108  # wybrane
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from pobierz_nowe import allowed  # noqa: E402
from pobierz_zdjecia import log, save  # noqa: E402

# id: [(strona produktu, adres zdjęcia), ...]
ZRODLA = {
    'p101': [('https://parfums.mercedes-benz.com/products/mercedes-benz-club-black-eau-de-parfum',
              'https://cdn.shopify.com/s/files/1/0688/4435/5867/files/MB_Club_Black_EDP_100ml_Topshot_BD.jpg'),
             ('https://parfums.mercedes-benz.com/products/mercedes-benz-club-black-eau-de-parfum',
              'https://cdn.shopify.com/s/files/1/0688/4435/5867/files/MB_Club_Black_EDP_100ml_Etui_Bottle_BD.jpg')],
    'p102': [('https://maisoncrivelli.com/products/iris-malikhan',
              'https://cdn.shopify.com/s/files/1/0948/6018/1769/files/IM_FACE.png')],
    'p103': [('https://montaleparfums.com/en/aoud/17-78-aoud-leather-or-brillant.html',
              'https://www.montaleparfums.com/1276-large_default2x/aoud-leather-or-brillant.jpg')],
    'p104': [('https://www.montaleparfums.com/en/amber/9-amandes-orientales-argent.html',
              'https://www.montaleparfums.com/1342-large_default2x/amandes-orientales-argent.jpg')],
    'p106': [('https://nishane.com/product/ani-x/',
              'https://nishane.com/wp-content/uploads/2023/04/ANI-X-Collection-Packshot.jpg')],
    'p107': [('https://eightandbob.com/products/egypt-perfume-100-ml',
              'https://cdn.shopify.com/s/files/1/0276/1657/5621/files/egypt_1.webp'),
             ('https://eightandbob.com/products/egypt-perfume-100-ml',
              'https://cdn.shopify.com/s/files/1/0276/1657/5621/files/egypt_2.webp')],
    'p108': [('https://xerjoff.com/oud-stars/397-alexandria-iiparfum-100ml-8033488154967.html',
              'https://www.xerjoff.com/cdn/shop/files/gallery-xerjoff-alexandriaII-eau-de-parfum-100ml.png')],
    'p109': [('https://www.manceraparfums.com/en/oriental/73-aoud-exclusif.html',
              'https://www.manceraparfums.com/871-large_default2x/aoud-exclusif.jpg'),
             ('https://www.manceraparfums.com/en/oriental/73-aoud-exclusif.html',
              'https://www.manceraparfums.com/1117-large_default2x/aoud-exclusif.jpg')],
    'p110': [('https://panadora.se/products/opuluxe',
              'https://cdn.shopify.com/s/files/1/0364/8798/7340/files/Opuluxe.jpg')],
}


def main(ids):
    rows = []
    for pid, lista in ZRODLA.items():
        if ids and pid not in ids:
            continue
        for n, (strona, obraz) in enumerate(lista):
            if not allowed(obraz):
                print(pid, 'robots.txt nie pozwala:', obraz)
                continue
            try:
                path = save(pid, obraz, n)
            except Exception as e:  # jedna marka nie zatrzymuje reszty
                print(pid, 'BŁĄD', str(e)[:120])
                continue
            rows.append({'id': pid, 'wariant': n, 'tytul': '', 'strona': strona, 'obraz': obraz, 'wymiary': '',
                         'plik': os.path.basename(path)})
            print(pid, n, os.path.basename(path), os.path.getsize(path))
    log(rows)


if __name__ == '__main__':
    main(set(sys.argv[1:]))
