# Moje Menu na iPhone'a (wersja web)

Aplikacja w przeglądarce, którą dodaje się do ekranu początkowego: przepisy, plan posiłków, listy zakupów, spiżarnia,
cele i ceny. Działa bez internetu i bez konta, a dane zostają w telefonie. Działa też na Androidzie i komputerze.
Plik z danymi i kody QR z listami są wspólne z natywną aplikacją na Androida.

## Instalacja na iPhonie (iOS 16.4 lub nowszy)

1. Otwórz https://artslo.github.io/moje-menu-web/ w **Safari** → Udostępnij → **Do ekranu początkowego**.
2. Uruchom ją z ikony i dopiero wtedy dodawaj dane: aplikacja z ikony ma osobną pamięć niż Safari.
3. Dane z innego telefonu: tam „Eksport”, tutaj Przepisy → ⋯ → „Import, eksport i kopia danych” → Wybierz plik.

Usunięcie ikony kasuje dane, a automatycznej kopii nie ma. Raz w miesiącu aplikacja przypomina o zapisaniu pliku.

## Czego nie ma w porównaniu z aplikacją na Androida

Widżetów, powiadomień o terminach ważności i automatycznej kopii: strona nie działa w tle.
Minutnik dzwoni tylko przy otwartej aplikacji.

## Dla programisty

Czysty JavaScript (moduły ES) z Preact + htm, bez budowania. Biblioteki są w `app/vendor/` razem z licencjami.

```
app/src/domain/    czysta logika, odpowiednik modułu :domain: text, dates, model, meals (zamienniki, spiżarnia, układanie dnia),
                   shopping (listy, kod QR), bundle (plik wymiany), importer (scalanie), changes (zmiany stanu)
app/src/store.js   stan i zapis w IndexedDB
app/src/ui/        router, wspólne elementy, aparat, udostępnianie, minutniki
app/src/screens/   ekrany
app/sw.js          praca offline
tests/             testy (node:test)
```

Zależności biegną w jedną stronę: `screens → ui → store → domain`. Dane zmienia wyłącznie `update(stan => nowyStan)`
z funkcjami z `changes.js`.

```sh
npm start        # http://localhost:8080; tryb offline włącza dopiero ?sw
node --test
```

- Nowy plik w `app/` dopisz do listy w `app/sw.js` (pilnuje tego test).
- `app/data/catalog.json` to kopia katalogu z aplikacji na Androida; po zmianie skopiuj go i podnieś `CATALOG_VERSION` w `store.js`.
- Zmiana reguł lub formatu pliku dotyczy obu aplikacji: modułu `:domain` i `app/src/domain/`.

**Publikacja:** `.github/workflows/deploy.yml` po wypchnięciu na `main` uruchamia testy i publikuje `app/` na GitHub Pages
(Settings → Pages → Source: GitHub Actions). Kod powstaje w prywatnym repozytorium `moje-menu`; do publicznego
`moje-menu-web` trafia tylko katalog `web/`:

```sh
git push web "$(git subtree split --prefix=web main)":main
```
