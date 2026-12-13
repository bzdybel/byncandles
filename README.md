# by N. candles

Strona-wizytówka Natalii i sklep z ręcznie robionymi świecami.
Instagram: [@by_n.candles](https://www.instagram.com/by_n.candles/)

## Stack

- [Astro](https://astro.build) - statyczny HTML, minimum JS (priorytet: SEO i szybkość)
- Hosting: Cloudflare Workers - statyczne assets (darmowe), domena `byncandles.pl` (custom domain w `wrangler.jsonc`)
- Keystatic (CMS na plikach w repo)
- Worker (`worker/`) - API zamówień: Cloudflare D1, HotPay, InPost ShipX, Resend
- Sprzedawca: Natalia, działalność nierejestrowana (bez NIP i VAT) - dane w Ustawieniach sklepu

## Uruchomienie

Wymagany Node ≥ 22.23.4 (zalecany 24 LTS, patrz `.nvmrc`).

```sh
npm install
npm run dev      # http://localhost:4321
npm run build    # wynik w dist/
npm run preview
npm test         # testy logiki (ceny, koszyk, walidacja, teksty)
npm run check    # typy

# API zamówień lokalnie (Worker + lokalna D1, płatności/przesyłki/e-maile „na niby”):
cp .dev.vars.example .dev.vars
npm run db:migrate:local
npm run worker:dev   # http://localhost:8787 - cała strona + /api/*
```

## Architektura

```
src/
  i18n/pl.ts            # WSZYSTKIE teksty interfejsu, opisy zdjęć i meta - jedyne źródło
  styles/global.css     # tokeny (kolory, typografia, odstępy, ruch) + wspólne wzorce - jedyne źródło stylów globalnych
  lib/                  # czyste moduły TS (bez DOM), testowane w tests/
    money.ts            #   grosze ↔ zł, formatowanie kwot (jedyne miejsce konwersji)
    pricing.ts          #   reguły koszyka: sumy, 2+1, darmowa dostawa
    checkout.ts         #   walidacja zamówienia + podsumowanie (teksty wstrzykiwane)
    i18n.ts             #   fill() - zmienne w tekstach, plural() - polska odmiana
    shop.ts             #   zapytania do katalogu (Keystatic), konfiguracja sklepu
    schema.ts           #   JSON-LD dla Google
    media.ts, images.ts #   formaty/rozmiary obrazów, zdjęcia strony
    site.ts             #   URL, nawigacja, noindex (konfiguracja, nie teksty)
  scripts/              # kod przeglądarki
    cart-store.ts       #   stan koszyka (localStorage) + uzgadnianie z /catalog.json
    cart-ui.ts          #   wspólne renderowanie (sumy, licznik, aria-live)
  components/           # UI: Img, Price, CartTotals, CartDrawer, ProductCard, Accordion…
  pages/                # trasy; catalog.json.ts - statyczny katalog cen i stanów
tests/                  # npm test (node --test, bez zależności)
```

### Zasady
- **Teksty** tylko w `src/i18n/pl.ts`, pogrupowane w eksporty nazwane (`home`, `cart`, `checkout`…).
  Skrypty przeglądarki importują wyłącznie `cart`; teksty innych stron osadzamy jako JSON z serwera,
  żeby nie trafiały do wspólnej paczki JS. Wyjątki: komunikaty panelu Keystatic i błędy buildu (dla Natalii/dewelopera)
  oraz treść dokumentów prawnych (`regulamin.astro`, `polityka-prywatnosci.astro` - to tekst umowy, nie interfejs).
- **Style**: wartości (kolor, rozmiar, odstęp, czas) wyłącznie przez tokeny z `global.css`.
  Wzorce używane w 2+ miejscach (`.actions`, `.split`, `.section-head`, `.icon-btn`, `.link-btn`, `.frame`)
  są globalne; style jednego komponentu zostają w nim (scoped).
- **Kwoty** zawsze w groszach (`Minor`); złote tylko na wejściu z panelu (`toMinor`).
- **Importy TS→TS** z rozszerzeniem `.ts` (wymóg `node --test`).

### Wielu klientów jednocześnie
- Strona jest statyczna i serwowana z CDN Cloudflare - liczba klientów nie obciąża serwera (pliki statyczne są darmowe i bez limitu).
- Koszyk każdego klienta żyje w jego przeglądarce; synchronizuje się między kartami (`storage`).
- Ceny i stany w koszyku są uzgadniane z `/catalog.json` (najwyżej raz na minutę, walidacja ETag → zwykle 304)
  oraz zawsze przed złożeniem zamówienia: produkt wyprzedany znika, zmieniona cena się aktualizuje, ilość jest przycinana.
- API zamówień przelicza ceny samo (klient wysyła tylko `id` + `qty`) i rezerwuje stan atomowo w D1 -
  dwie osoby nie kupią ostatniej sztuki (szczegóły: sekcja „API zamówień”).

### Wydajność (decyzje)
- Jost jako font zmienny (2 pliki zamiast 6); fonty 6 zapytań, ~90 KB, preload tylko łacińskich.
- CSS w jednym pliku buforowanym (`inlineStylesheets: 'auto'`): wstawienie do HTML dawało −80 ms FCP na głównej,
  bez zmiany LCP, kosztem +3 KB na każdy HTML - nie warto.
- JS na stronę ~4,3 KB gzip (prefetch, koszyk); strona zamówienia +1,9 KB.

## Panel treści (Keystatic)

`npm run dev` → http://127.0.0.1:4321/keystatic

- **Produkty**: jeden plik `src/content/products/<adres-url>.yaml` = jeden produkt (dodanie pliku dodaje produkt,
  usunięcie lub status *Ukryty* go chowa). Pola: nazwa, cena (opcjonalna), promocja (+ najniższa cena z 30 dni - Omnibus), stan, zdjęcia z opisem `alt`,
  kompozycja zapachowa, szczegóły, ostrzeżenia CLP. Status *Ukryty* = produkt niewidoczny na stronie.
- **Kategorie**: strona kategorii powstaje dopiero, gdy ma co najmniej jeden widoczny produkt.
- **Ustawienia sklepu**: dane sprzedawcy (regulamin, polityka, kontakt), czas realizacji, **cena domyślna** (`defaultPrice` w `src/content/settings.yaml` - cena każdego produktu
  bez własnej ceny, czyli zmiana ceny całego sklepu w jednym miejscu), koszty wysyłki InPost, dane producenta (GPSR).
- **Zdjęcia**: WebP (strona serwuje wyłącznie WebP; JPEG tylko dla podglądów linków w Open Graph).

Zapis tworzy pliki w `src/content/` i `src/assets/products/` - commit + PR publikuje zmiany.
Logowanie przez GitHub dla Natalii (edycja bez lokalnego środowiska) - kolejny etap.

## Koszyk i zamówienia

- Koszyk: `src/scripts/cart-store.ts` + `src/lib/pricing.ts` + panel `src/components/CartDrawer.astro` (`<dialog>`) - szczegóły w sekcji Architektura.
- Promocja 2+1 i koszty dostawy: **Ustawienia sklepu** w panelu Keystatic.
- Zamówienie: `/zamowienie/` → `POST /api/orders` → HotPay → `/zamowienie/dziekuje/`.
  Zmienne buildu (Cloudflare → Settings → Build → Variables):
  - `PUBLIC_CHECKOUT_ENDPOINT=/api/orders` - włącza płatności online. Bez niego formularz tworzy
    podsumowanie do wysłania na Instagramie (wyłącznik awaryjny: usuń zmienną i przebuduj).
  - Mapa paczkomatów: stary InPost Geowidget v4 (`geowidget.easypack24.net`), bez tokenu i bez umowy z InPost.
    InPost już go nie rozwija - gdy przestanie się wczytywać, klient wpisuje kod paczkomatu ręcznie (komunikat na stronie).
    Następca (v5) wymaga tokenu z Managera Paczek, czyli konta firmowego.

## Google Analytics

- Identyfikator GA4 `G-8SDECC27YN` w `src/lib/analytics.ts` (wyłączony w `astro dev`). Zmienna buildu `PUBLIC_GA_ID` go nadpisuje; `PUBLIC_GA_ID=off` wyłącza analitykę, baner i przycisk „Ustawienia cookies”.
- `src/components/ConsentBanner.astro`: Consent Mode v2 w trybie podstawowym - `gtag.js` wczytuje się dopiero po kliknięciu „Akceptuję”;
  wybór w `localStorage` (`consent-analytics`), zmiana przyciskiem w stopce.
- W GA4: Administracja → Przechowywanie danych → **14 miesięcy** (tak mówi polityka prywatności); Google Signals i udostępnianie danych wyłączone.

## API zamówień (worker/)

Strona zostaje statyczna; Worker obsługuje tylko `/api/*` i `/catalog.json` (`run_worker_first` w `wrangler.jsonc`).
Wzorce jak w lavirant-vc: porty i adaptery (prawdziwy dostawca / noop), cienkie handlery → serwisy aplikacyjne →
repozytorium (`OrderStorage`, cały SQL), reguły biznesowe w domenie (czyste funkcje), `AppError` + centralna obsługa
błędów, jedna interpretacja konfiguracji (`config/appConfig.ts` → `prerequisites.ts` i `services/init.ts`), logi z `correlationId`.

```
worker/
  index.ts                    # router: correlationId, limit żądań, Basic auth, błędy, log; cron
  domain/                     # order.ts - statusy, rezerwacja, status publiczny, numer; events.ts - typy zdarzeń
  handlers/                   # HTTP: OrderHandlers, CatalogHandler, AdminOrdersHandler, DevPaymentHandler
  services/
    PlaceOrderService.ts      #   złożenie zamówienia: walidacja, paczkomat, zapis + rezerwacja, rejestracja płatności
    PaymentService.ts         #   powiadomienie HotPay, potwierdzenie wpłaty, odzyskanie zgubionej (cron)
    FulfillmentService.ts     #   przesyłka → e-mail klienta → powiadomienie sklepu (lease + wspólny cykl kroku)
    OrderJournal.ts, StockService.ts, CatalogService.ts, OrderFactory.ts, init.ts (composition root)
  payments/ shipping/ email/  # port + adapter (HotPay / ShipX + punkty InPost / Resend) + noop
  jobs/ReconcileOrdersJob.ts  # cron co 10 min - siatka bezpieczeństwa
  storage/OrderStorage.ts     # D1
migrations/                   # schemat D1 (kolejne pliki = kolejne zmiany)
```

**Walidacja (Zod, `zod/mini`):** jeden schemat formularza w `src/lib/checkout.ts` - ten sam w przeglądarce i w API
(normalizuje telefon i kod paczkomatu). Po stronie serwera schematami są też: żądanie zamówienia (`OrderFactory`),
powiadomienie HotPay, odpowiedzi HotPay/ShipX/Resend (`expectResponse` - zmiana API dostawcy = czytelny błąd w dzienniku),
katalog i konfiguracja z buildu, zmienne środowiska (`appConfig` - zła wartość jest ignorowana z ostrzeżeniem)
i parametry panelu admina. `zod/mini` zamiast `zod`: to samo API w wersji funkcyjnej, które się „wytrząsa” -
strona zamówienia +5 KB gzip zamiast ~90 KB.

**Przepływ:** walidacja + ceny z katalogu z buildu (klient wysyła tylko `id` + `qty`) → sprawdzenie, czy paczkomat
istnieje (publiczne API InPost; awaria API nie blokuje) → zapis i **atomowa rezerwacja** sztuk w jednym batchu D1 →
utworzenie płatności w HotPay (`TYP=INIT`) → klient płaci → powiadomienie HotPay (formularz, podpis SHA-256) → `PAID` + licznik sprzedaży →
przesyłka ShipX → e-mail do klienta → powiadomienie sklepu.
Kroki po opłaceniu są niezależne i idempotentne; lease na zamówieniu nie pozwala webhookowi i cronowi wykonać ich
równolegle (podwójna przesyłka). Nieudany krok ponawia cron (do 3 prób), potem `POST …/retry` z panelu.

**Stan magazynowy:** dostępne = `stock` z panelu − sprzedane (licznik `product_sales`) − zarezerwowane (zamówienia czekające
na płatność, 45 min; HotPay nie ma limitu czasu - wpłata po czasie opłaca zamówienie z ostrzeżeniem `paid_after_expiry`). Licznik zamiast sumowania historii: D1 nalicza odczytane wiersze,
a `/catalog.json` odpytuje każdy koszyk i każda strona produktu. `stock` w panelu = ile sztuk łącznie wystawiono -
dorobione sztuki się **dodaje**, sprzedaż online odejmuje się sama.

**Zabezpieczenia** (każde ma test ataku w `tests/worker/security.test.ts`, sprawdzone też na `wrangler dev`):

| Atak | Ochrona |
|---|---|
| podmiana ceny / ilości w żądaniu | ceny tylko z katalogu z buildu, ilości schematem Zod |
| jedno żądanie rezerwuje cały sklep | limity: 10 szt. produktu, 20 szt. i 20 produktów na zamówienie (`src/lib/checkout.ts`) |
| seryjne nieopłacone zamówienia z jednego IP | max 2 nieopłacone rezerwacje i 20 sztuk w nich na klienta (skrót z solą: IPv4 albo IPv6 /64), sprawdzane atomowo w batchu D1 |
| boty zmieniające IP | Cloudflare Turnstile - **wymagany poza sandboxem** (bez `TURNSTILE_SECRET` zamówienia 503); token sprawdzany z akcją `order` i adresem sklepu |
| blokowanie całego stanu z wielu adresów | rezerwacja ma własny koniec (`hold_until`); gdy nieopłacone trzymają ≥ 50% pozostałych sztuk, nowe dostają 10 min zamiast 45; alarm w logach (`Hold pressure`); `GET /api/admin/holds` + zwolnienie rezerwacji klienta. To podnosi koszt ataku, ale nie zatrzyma rozproszonego atakującego |
| zalew żądań | limity per IP: zamówienia i admin 10/min (`RATE_LIMITER`), odczyty 120/min (`READ_LIMITER`) |
| sfałszowane powiadomienie HotPay | podpis SHA-256 z hasłem notyfikacji + sekret usługi + kwota; brak kluczy = dostawca odrzucający wszystko (nigdy noop) |
| `MOCK_PAYMENTS` na produkcji (opłacenie jednym żądaniem) | adaptery MOCK działają tylko z `SANDBOX=1` |
| zapychanie bazy śmieciowymi powiadomieniami | do D1 trafiają tylko powiadomienia z poprawnym podpisem dla istniejących zamówień; odrzucone - tylko logi |
| powtarzanie prawdziwego, podpisanego powiadomienia | jedno powiadomienie = jeden wiersz (klucz z podpisu, licznik powtórzeń), bez ponownego przetwarzania; max 20 różnych na zamówienie; błąd przetwarzany ponownie najwyżej co 60 s, 10 razy |
| rosnąca bez końca historia | dziennik i powiadomienia starsze niż 180 dni usuwane raz na dobę - poza opłaconymi zamówieniami (dowód wpłaty) |
| anulowanie cudzej rezerwacji (`previous`) | wymagany ten sam e-mail |
| ogromne ciało żądania | limit bajtów sprawdzany przed i w trakcie czytania |
| e-mail z kilkoma adresami (Resend jako przekaźnik) | `z.email()` |
| zamówienie z obcej strony (CSRF) | tylko `Content-Type: application/json` (preflight CORS) |
| zgadywanie hasła admina | Cloudflare Access (MFA u dostawcy tożsamości) + weryfikacja JWT w Workerze i lista `ADMIN_EMAILS` - hasło nie jest wtedy sprawdzane; tryb awaryjny `password`: wygenerowane hasło ≥ 32 znaki (słabsze = panel wyłączony). Bez globalnej blokady - cudze próby nie zablokują właścicielki. Limity Cloudflare liczą per lokalizacja, więc nie są tu zabezpieczeniem |
| panel na workers.dev / podglądach / adresach wersji | token Access sprawdzany w Workerze na każdym adresie; poza `SANDBOX` brak `ADMIN_AUTH_MODE` albo niepełna konfiguracja Access = 503 (nigdy ciche przejście na hasło) |

**Strona powrotu z HotPay** pyta HotPay o stan transakcji (tylko z `HOTPAY_API_KEY`; powiadomienie bywa sekundy za klientem),
a bez klucza odpytuje własne API przez chwilę, czekając na powiadomienie; przesyłka i e-maile idą w tle
(`waitUntil`). W dzienniku: `payment_confirmed_by_check` (zwykły wyścig) vs `payment_recovered` (cron - powiadomienie zginęło).
Powrót z bramki nie mówi, czy płatność odrzucono - nieopłacone zamówienie od razu pokazuje przycisk ponowienia.
Powiadomienia HotPay `PENDING` / `FAILURE` trafiają do dziennika (`webhook_not_paid`), nie zmieniają zamówienia.

**Cron (co 10 min):** pyta HotPay o zamówienia bez powiadomienia (z `HOTPAY_API_KEY`; zgubiony webhook → opłaca), wygasza nieopłacone (`EXPIRED`),
ponawia brakującą przesyłkę / e-maile.

### Co się stało z zamówieniem? (logi i dziennik)

1. **Dziennik zamówienia** (trwały, w D1) - każdy krok z wynikiem, błędem i `correlationId`:
   ```sh
   curl -u admin:$ADMIN_PASSWORD https://<strona>/api/admin/orders/BN-7K3Q9X     # zamówienie, pozycje, dziennik, powiadomienia HotPay (bez sekretu)
   curl -u admin:$ADMIN_PASSWORD 'https://<strona>/api/admin/orders?status=PAID'  # lista z kolumną „problems”
   curl -u admin:$ADMIN_PASSWORD -X POST https://<strona>/api/admin/orders/BN-7K3Q9X/retry  # ponów przesyłkę/e-maile po naprawie
   curl -u admin:$ADMIN_PASSWORD -X POST https://<strona>/api/admin/orders/BN-7K3Q9X/check-payment  # „klient pisze, że zapłacił”
   curl -u admin:$ADMIN_PASSWORD https://<strona>/api/admin/holds                      # kto trzyma nieopłacone sztuki (presja)
   curl -u admin:$ADMIN_PASSWORD -X POST 'https://<strona>/api/admin/holds/release?client=<clientHash>'  # zwolnij rezerwacje klienta
   ```
   (W trybie Cloudflare Access zamiast `-u` - token usługi: `-H "CF-Access-Client-Id: …" -H "CF-Access-Client-Secret: …"`.)
   Albo SQL: `npx wrangler d1 execute byncandles --remote --command "SELECT * FROM order_events WHERE order_id = (SELECT id FROM orders WHERE number = 'BN-7K3Q9X')"`.
2. **Logi Workera** (Cloudflare → Workers → byncandles → Logs, ze stosem błędów i odpowiedziami dostawców):
   filtr `correlationId` z dziennika albo `metadata.orderNumber`. Klient przy błędzie widzi „Kod błędu” =
   pierwsze 8 znaków `correlationId` (filtr „contains”). Każda odpowiedź API ma nagłówek `correlation-id`.
3. **Powiadomienia HotPay** - tabela `webhook_events`: każde przyjęte (poprawny podpis i treść) z treścią (pole `SEKRET` ukryte);
   powtórzone to ten sam wiersz z licznikiem `repeatCount`. Panel pokazuje 200 najnowszych wpisów dziennika i powiadomień
   (`eventsTruncated` / `webhooksTruncated` = starsze pominięte - pełna historia przez `wrangler d1 execute`).
   Odrzucone (zły podpis, obca usługa, niepełne lub z błędną kwotą) nie trafiają do bazy - tylko do logów Workera (`Webhook rejected`, `metadata.orderId`).

Typy zdarzeń: `worker/domain/events.ts` (`OrderEvent`), klucze metadanych w logach: `worker/constants/logKeys.ts`.

### Uruchomienie produkcyjne (jednorazowo)

1. `npx wrangler d1 create byncandles` → `database_id` do `wrangler.jsonc`; `npm run db:migrate`.
   Każda nowa migracja (np. `0002_sales_and_lease.sql`): `npm run db:migrate` **przed** wdrożeniem kodu, który jej potrzebuje -
   migracje tylko dodają tabele/kolumny, więc poprzednia wersja Workera działa na nowym schemacie.
2. Sekrety (`npx wrangler secret put NAZWA`): `HOTPAY_SECRET`, `HOTPAY_NOTIFY_PASSWORD` (opcjonalnie `HOTPAY_API_KEY`),
   `SHIPX_TOKEN`, `SHIPX_ORG_ID`, `RESEND_API_KEY`, `MAIL_FROM`, `SHOP_EMAIL`,
   `TURNSTILE_SECRET` (**wymagany** poza sandboxem - bez niego zamówienia 503; widżet musi być w buildzie przez
   `PUBLIC_TURNSTILE_SITE_KEY`, inaczej każde zamówienie dostanie błąd „captcha”), `CLIENT_HASH_SALT` (losowy ciąg)
   `PROMO_CODES` (opcjonalny) - kody rabatowe jako JSON, np. `{"ZIMA10": {"percent": 10}, "TEST": {"total": 100}}`
   (`percent`: % od produktów po 2+1, bez dostawy; `total`: całe zamówienie kosztuje najwyżej tyle groszy, min. 1 zł).
   Kody tylko w sekrecie, nie w repozytorium (jest publiczne); wielkość liter nie ma znaczenia. Zmiana kodów = nowa wartość
   sekretu (bez buildu). Pusty sekret = pole „Kod rabatowy” zawsze odpowiada „ten kod nie działa”. Migracja `0007_promo_code.sql`;
   oraz dostęp do panelu (punkt 2a). Migracje `0004_hold_until.sql` i `0005_webhook_dedupe.sql` (`npm run db:migrate`) przed wdrożeniem tego kodu. Zmienna buildu: `PUBLIC_TURNSTILE_SITE_KEY`
   (Cloudflare → Turnstile → dodaj witrynę, tryb „Managed”).
   Brak HotPay = API odpowiada 503 (zamówienia nie przechodzą bez płatności); brak ShipX/Resend = ostrzeżenie w logach.
2a. **Panel admina - Cloudflare Access** (zalecane; darmowe do 50 osób):
   Cloudflare → Zero Trust → Access → Applications → Add → Self-hosted: ścieżka `/api/admin` na domenie sklepu
   **i** na adresie `*.workers.dev` / podglądach Workera (Workers → byncandles → Settings → Domains & Routes → Cloudflare Access).
   Polityka: tylko e-mail właścicielki, dostawca tożsamości **z MFA** (np. Google z weryfikacją dwuetapową; jednorazowy kod
   e-mail to jeden składnik - tylko na start). Krótka sesja (np. 8 h). Potem zmienne:
   `ADMIN_AUTH_MODE=access`, `ACCESS_TEAM_DOMAIN=https://<zespol>.cloudflareaccess.com`, `ACCESS_AUD` („Application
   Audience (AUD) Tag” aplikacji), `ADMIN_EMAILS` (e-maile; skrypty: Client ID tokenu usługi Access) - jako **sekret** (`wrangler secret put`), bo repozytorium jest publiczne; trzy pierwsze są w `wrangler.jsonc` → `vars`.
   Panel otwiera się w przeglądarce po zalogowaniu; `curl` - z tokenem usługi (`CF-Access-Client-Id` / `-Secret`).
   Tryb awaryjny bez Access: `ADMIN_AUTH_MODE=password` i `ADMIN_PASSWORD` z `openssl rand -base64 32`.
   Gdy panel jest niedostępny (np. awaria Access): dane zamówień są w D1 - `npx wrangler d1 execute byncandles --remote --command "..."`.
3. Testy przesyłek na sandboxie ShipX (`SANDBOX=1` w `wrangler.jsonc` → `vars`) - przesyłka w sandbox-Managerze Paczek.
4. Produkcja: `SANDBOX` na `"0"`, prawdziwe klucze, `PUBLIC_CHECKOUT_ENDPOINT=/api/orders` w zmiennych buildu.
   Działalność nierejestrowana: limit przychodu na kwartał (2026: 10 813,50 zł) - po przekroczeniu 7 dni na wpis do CEIDG,
   a regulamin i polityka prywatności do zmiany (dane firmy, VAT).
   **HotPay** (hotpay.pl → konto prywatne → Usługi → przelewy): usługa wymaga akceptacji HotPay (podaje się adres sklepu,
   link do regulaminu, e-mail i telefon). W ustawieniach usługi: **adres notyfikacji** `https://<domena>/api/payments/webhook`,
   „Sekret” → `HOTPAY_SECRET`, „Hasło notyfikacji” → `HOTPAY_NOTIFY_PASSWORD`. HotPay nie ma sandboxa - przepływ testuj
   lokalnie z `MOCK_PAYMENTS=1`, a na produkcji jednym prawdziwym zamówieniem za małą kwotę.
   `HOTPAY_API_KEY` (hotpay.pl/profil) włącza sprawdzanie stanu płatności (cron, strona powrotu, admin) - przed włączeniem
   potwierdź w HotPay adres „API konta” (`HOTPAY_TRANSACTIONS_URL` w `worker/payments/HotPayProvider.ts`; w dokumentacji `KONTO` w ścieżce).
5. Dokumenty prawne: `/regulamin/`, `/polityka-prywatnosci/`, `/dostawa-i-zwroty/` (układ `LegalDoc.astro`).
   Dane sprzedawcy, e-mail i czas realizacji biorą z **Ustawień sklepu** (`seller`, `email`, `fulfillmentDays`).
   Zmiana treści dokumentu → nowa data `LEGAL_EFFECTIVE` w `src/lib/site.ts`. Nowy dostawca lub narzędzie
   (np. analityka, newsletter) → aktualizacja polityki prywatności (i ewentualnie baner zgód).

## SEO - zasady

- Kanoniczne URL-e zakończone `/` (`trailingSlash: 'always'`).
- Strona bez docelowej treści → dopisz ją do `NOINDEX_PATHS` w `src/lib/site.ts`
  (dostaje `noindex` i znika z sitemapy). Po uzupełnieniu treści - usuń z listy.
- Zmiana domeny: ustaw `SITE_URL` w zmiennych buildu Cloudflare (patrz Deploy).

## Deploy (Cloudflare Workers)

Repo jest podpięte do Workers Builds - każdy push na `main` wdraża stronę, a każda gałąź/PR
dostaje własny link podglądu. Konfiguracja: `wrangler.jsonc` (statyczna strona + Worker API zamówień).

- Build command: `npm run build` · Deploy command: `npx wrangler deploy`
- Wersja Node z `.nvmrc`
- Adres strony (canonical, sitemap, Open Graph): domyślnie `https://byncandles.pl` (`src/lib/site.ts`);
  inny adres - zmienna `SITE_URL` w ustawieniach buildu (Settings → Build → Variables).
- Domena: `routes` w `wrangler.jsonc` (custom domain). Strefa `byncandles.pl` musi być aktywna w tym samym
  koncie Cloudflare - inaczej `wrangler deploy` się nie powiedzie. `www` → przekierowanie (Redirect Rule) na domenę główną.
- Ręcznie: `npm run deploy` (wymaga `npx wrangler login`).
