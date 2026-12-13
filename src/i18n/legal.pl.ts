/**
 * by N. candles - dokumenty prawne (język: polski): regulamin i polityka prywatności.
 *
 * - Każda sekcja: `id` (kotwica w adresie, np. /regulamin/#withdrawal-form), `title` (spis treści), `heading`, `html`.
 * - Dane ze Ustawień sklepu wstawiane w miejsca {brand}, {sellerName}, {sellerAddress}, {email}, {days}, {bulkDays}, {from}, {host}
 *   (zabezpieczone przed HTML - fillHtml w src/lib/i18n.ts).
 * - Zmiana treści = zmiana LEGAL_EFFECTIVE w src/lib/site.ts (zamówienia złożone wcześniej podlegają poprzedniej wersji).
 * - Polityka prywatności musi odpowiadać temu, co naprawdę robi kod: dostawcy z worker/ (HotPay, InPost, Resend),
 *   Cloudflare (hosting, D1, Turnstile, logi), Google Analytics (za zgodą, ConsentBanner), skrót IP w D1, koszyk w localStorage. Nowe narzędzie = aktualizacja tekstu.
 */

export const termsOfSale = {
  summary: [
    'Sprzedawcą jest {sellerName} (działalność nierejestrowana). Kontakt: {email}.',
    'Płacisz online przez HotPay. Umowa zostaje zawarta po zaksięgowaniu płatności - potwierdzenie dostaniesz e-mailem.',
    'Świece wykonuję ręcznie, na zamówienie. Paczkę nadaję do Paczkomatu InPost w ciągu {days} od zaksięgowania płatności, a przy zamówieniu powyżej {from} szt. - w ciągu {bulkDays}.',
    'Jako konsument masz 14 dni na zwrot bez podawania przyczyny - także świecy w wybranym kolorze i zapachu (nie dotyczy świec z personalizacją, np. napisem).',
    'Za wady odpowiadam przez 2 lata od dostarczenia. Na reklamację odpowiem w ciągu 14 dni.',
  ],
  sections: [
    {
      id: 'general',
      title: 'Postanowienia ogólne i definicje',
      heading: '§ 1. Postanowienia ogólne i definicje',
      html: `
        <ol>
          <li>Regulamin określa zasady korzystania ze sklepu internetowego {brand} działającego pod adresem {host} (dalej: „Sklep”), składania zamówień, zawierania i wykonywania umów sprzedaży, odstąpienia od umowy oraz składania reklamacji.</li>
          <li>Regulamin jest udostępniany nieodpłatnie przed zawarciem umowy w sposób umożliwiający jego pozyskanie, odtworzenie i utrwalenie (zapisanie lub wydruk).</li>
          <li>Definicje:
            <ul>
              <li><strong>Sprzedawca</strong> - podmiot wskazany w § 2.</li>
              <li><strong>Klient</strong> - osoba fizyczna mająca co najmniej ograniczoną zdolność do czynności prawnych, osoba prawna lub jednostka organizacyjna z przyznaną zdolnością prawną, która korzysta ze Sklepu lub składa zamówienie.</li>
              <li><strong>Konsument</strong> - Klient będący osobą fizyczną, który zawiera umowę niezwiązaną bezpośrednio z jego działalnością gospodarczą lub zawodową (art. 22<sup>1</sup> Kodeksu cywilnego).</li>
              <li><strong>Przedsiębiorca na prawach konsumenta</strong> - osoba fizyczna zawierająca umowę bezpośrednio związaną z jej działalnością gospodarczą, gdy z treści umowy wynika, że nie ma ona dla niej charakteru zawodowego (§ 10).</li>
              <li><strong>Produkt</strong> - rzecz ruchoma (świeca lub inny wyrób) prezentowana w Sklepie.</li>
              <li><strong>Zamówienie</strong> - oświadczenie woli Klienta złożone przez formularz zamówienia, zmierzające do zawarcia umowy sprzedaży.</li>
              <li><strong>Dzień roboczy</strong> - dzień od poniedziałku do piątku z wyłączeniem dni ustawowo wolnych od pracy.</li>
            </ul>
          </li>
        </ol>
      `,
    },
    {
      id: 'seller',
      title: 'Sprzedawca i kontakt',
      heading: '§ 2. Sprzedawca i kontakt',
      html: `
        <ol>
          <li>Sprzedawcą jest <strong>{sellerName}</strong>, adres: {sellerAddress}, prowadząca działalność nierejestrowaną w rozumieniu art. 5 ust. 1 ustawy z dnia 6 marca 2018 r. - Prawo przedsiębiorców. Sprzedawca osobiście wykonuje świece oferowane pod marką {brand}.</li>
          <li>Kontakt ze Sprzedawcą: e-mail <a href="mailto:{email}">{email}</a>, korespondencyjnie na adres wskazany w ust. 1. Pytania można też zadać wiadomością na Instagramie, jednak oświadczenia o odstąpieniu od umowy i reklamacje najlepiej przesyłać e-mailem - ułatwia to ich udokumentowanie.</li>
        </ol>
      `,
    },
    {
      id: 'services',
      title: 'Usługi elektroniczne i wymagania techniczne',
      heading: '§ 3. Usługi elektroniczne i wymagania techniczne',
      html: `
        <ol>
          <li>Sprzedawca świadczy nieodpłatnie usługi drogą elektroniczną: przeglądanie Sklepu, prowadzenie koszyka oraz formularz zamówienia. Umowa o prowadzenie koszyka zawierana jest z chwilą dodania produktu do koszyka i rozwiązuje się z chwilą złożenia zamówienia lub usunięcia zawartości koszyka. Umowa o korzystanie z formularza zawierana jest z chwilą rozpoczęcia jego wypełniania i rozwiązuje się z chwilą złożenia zamówienia lub zaprzestania wypełniania.</li>
          <li>Do korzystania ze Sklepu potrzebne są: urządzenie z dostępem do Internetu, aktualna przeglądarka internetowa z włączoną obsługą JavaScript i pamięci lokalnej (koszyk jest zapisywany w przeglądarce Klienta) oraz aktywny adres e-mail.</li>
          <li>Zabronione jest dostarczanie przez Klienta treści o charakterze bezprawnym oraz działania zakłócające pracę Sklepu (np. masowe składanie nieopłaconych zamówień). Sklep stosuje automatyczne zabezpieczenia przed nadużyciami, w tym weryfikację „nie jestem robotem” i limity liczby zamówień.</li>
          <li>Reklamacje dotyczące usług elektronicznych można składać e-mailem na adres <a href="mailto:{email}">{email}</a>. Sprzedawca rozpatruje je w ciągu 14 dni.</li>
          <li>Korzystanie z Internetu wiąże się z typowymi zagrożeniami (np. złośliwe oprogramowanie, phishing). Sprzedawca nigdy nie prosi o podanie haseł ani danych karty poza bezpiecznym serwisem płatności.</li>
        </ol>
      `,
    },
    {
      id: 'products',
      title: 'Produkty i ceny',
      heading: '§ 4. Produkty i ceny',
      html: `
        <ol>
          <li>Produkty są nowe, wykonywane ręcznie w małych partiach. Każdy egzemplarz może nieznacznie różnić się od zdjęcia odcieniem, fakturą czy kształtem detali - zdjęcia przedstawiają przykładowy egzemplarz. Naturalne cechy wosku sojowego i pszczelego, takie jak delikatny biały nalot (tzw. frosting lub bloom), opisane są przy produktach.</li>
          <li>Przy części produktów Klient wybiera zapach z listy dostępnej w Sklepie; kolor świecy odpowiada zdjęciom produktu. Każda świeca poza świecami z wosku pszczelego (te mają naturalny kolor i zapach wosku) jest barwiona i aromatyzowana ręcznie, dlatego kolor - każdy, w tym jego odcień i nasycenie - oraz zapach i jego intensywność zawsze będą się nieco różnić od zdjęć, opisu i innych egzemplarzy. Nie da się uzyskać dwóch identycznych świec. Takie różnice są naturalną cechą ręcznie wykonanej świecy, a nie wadą.</li>
          <li>Ceny podawane są w złotych polskich i są cenami końcowymi. Sprzedawca nie jest czynnym podatnikiem VAT (zwolnienie podmiotowe - art. 113 ust. 1 ustawy o podatku od towarów i usług), więc ceny nie zawierają podatku VAT. Cena nie obejmuje kosztów dostawy, które są wskazane w koszyku i w formularzu zamówienia przed jego złożeniem.</li>
          <li>Przy obniżce ceny Sklep podaje także najniższą cenę produktu z 30 dni przed wprowadzeniem obniżki.</li>
          <li>Zasady promocji (np. „2+1”) są opisane w Sklepie przy promocji i w koszyku. Promocje nie łączą się, chyba że ich opis stanowi inaczej.</li>
          <li>Prezentacja produktów w Sklepie stanowi zaproszenie do zawarcia umowy (art. 71 Kodeksu cywilnego).</li>
          <li>Informacje o bezpiecznym używaniu produktu oraz dane producenta znajdują się na stronie produktu i na etykiecie. Świece-rzeźby zmieniają kształt podczas palenia - jest to ich naturalna właściwość, a nie wada.</li>
        </ol>
      `,
    },
    {
      id: 'orders',
      title: 'Zamówienia i zawarcie umowy',
      heading: '§ 5. Zamówienia i zawarcie umowy',
      html: `
        <ol>
          <li>Aby złożyć zamówienie, należy dodać produkty do koszyka, przejść do formularza zamówienia, podać imię i nazwisko, adres e-mail, numer telefonu i wybrany Paczkomat InPost, zaakceptować Regulamin, a następnie kliknąć przycisk „Zamawiam z obowiązkiem zapłaty”. Przed kliknięciem Klient widzi podsumowanie: produkty, ich ceny, koszt dostawy i łączną kwotę do zapłaty.</li>
          <li>Po złożeniu zamówienia Klient zostaje przekierowany do serwisu płatności HotPay w celu zapłaty. Produkty z zamówienia są rezerwowane na czas płatności.</li>
          <li>Umowa sprzedaży zostaje zawarta z chwilą wysłania Klientowi e-maila potwierdzającego przyjęcie zamówienia do realizacji, który Sprzedawca wysyła po zaksięgowaniu płatności. E-mail zawiera treść zamówienia, a wraz z niniejszym Regulaminem - dostępnym pod wskazanym w nim adresem - stanowi potwierdzenie zawarcia umowy.</li>
          <li>Jeżeli płatność nie zostanie dokonana w ciągu 45 minut od złożenia zamówienia, zamówienie wygasa, a rezerwacja produktów zostaje zwolniona. Klient może złożyć zamówienie ponownie.</li>
          <li>Jeżeli płatność wpłynie po wygaśnięciu zamówienia, a produkt nie jest już dostępny, Sprzedawca niezwłocznie poinformuje o tym Klienta i zwróci całą wpłaconą kwotę - nie później niż w ciągu 14 dni. Umowa w takim przypadku nie zostaje zawarta.</li>
          <li>Zamówienia indywidualne (np. kolor lub zapach spoza listy w Sklepie, personalizacja, zestaw) ustalane są indywidualnie przez kontakt ze Sprzedawcą; Regulamin stosuje się do nich odpowiednio, z uwzględnieniem § 8 ust. 9.</li>
        </ol>
      `,
    },
    {
      id: 'payments',
      title: 'Płatności i dowód zakupu',
      heading: '§ 6. Płatności i dowód zakupu',
      html: `
        <ol>
          <li>Płatność następuje z góry, za pośrednictwem serwisu płatności HotPay (hotpay.pl). Dostępne metody płatności Klient wybiera w serwisie HotPay.</li>
          <li>Zwroty płatności (np. po odstąpieniu od umowy) są realizowane tą samą metodą, którą Klient zapłacił, chyba że Klient wyraźnie zgodzi się na inny sposób, niewiążący się dla niego z kosztami.</li>
          <li>Potwierdzeniem zakupu jest e-mail z treścią zamówienia. Na żądanie Klienta Sprzedawca wystawia rachunek albo fakturę bez VAT (zwolnienie podmiotowe) - prośbę i dane do dokumentu należy podać w uwagach do zamówienia lub e-mailem.</li>
        </ol>
      `,
    },
    {
      id: 'delivery',
      title: 'Czas realizacji i dostawa',
      heading: '§ 7. Czas realizacji i dostawa',
      html: `
        <ol>
          <li>Dostawa odbywa się na terytorium Polski, do wybranego przez Klienta Paczkomatu InPost.</li>
          <li>Koszt dostawy jest podany w koszyku, w formularzu zamówienia oraz na stronie <a href="/dostawa-i-zwroty/">Dostawa i zwroty</a>.</li>
          <li>Świece oferowane w Sklepie są wykonywane ręcznie, na zamówienie Klienta. Nie wyłącza to prawa odstąpienia od umowy na zasadach z § 8.</li>
          <li>Standardowy czas realizacji zamówienia wynosi do {days} od zaksięgowania płatności - w tym terminie Sprzedawca nadaje przesyłkę.</li>
          <li>Ze względu na ręczny proces produkcji zamówienie obejmujące więcej niż {from} szt. Sprzedawca nadaje w terminie do {bulkDays} od zaksięgowania płatności. Termin ten jest podany w koszyku i w formularzu zamówienia przed jego złożeniem. Sprzedawca może poinformować Klienta e-mailem o przewidywanej dacie nadania większego zamówienia, nie późniejszej niż ten termin.</li>
          <li>Każda świeca wykonywana jest z należytą starannością, dlatego proces produkcji nie jest przyspieszany kosztem jakości wykonania.</li>
          <li>Doręczenie przez InPost trwa zwykle 1-2 dni robocze od nadania. Po nadaniu InPost przesyła Klientowi SMS i e-mail z numerem przesyłki i kodem odbioru.</li>
          <li>Na życzenie Klienta (opcja w formularzu zamówienia) Sprzedawca bezpłatnie pakuje produkty na prezent.</li>
          <li>Klient powinien odebrać przesyłkę w terminie wskazanym przez InPost. Zalecamy sprawdzenie paczki przy odbiorze; w razie uszkodzenia warto zrobić zdjęcia i zgłosić to Sprzedawcy. Nie jest to warunek skorzystania z uprawnień z § 9.</li>
          <li>Jeżeli przesyłka nie zostanie odebrana i wróci do Sprzedawcy, Sprzedawca skontaktuje się z Klientem w celu ustalenia ponownej wysyłki. Gdy Klient - będący konsumentem - nie ustali ponownej wysyłki, Sprzedawca może odstąpić od umowy i zwrócić Klientowi zapłaconą cenę.</li>
        </ol>
      `,
    },
    {
      id: 'withdrawal',
      title: 'Odstąpienie od umowy (zwrot)',
      heading: '§ 8. Odstąpienie od umowy (zwrot)',
      html: `
        <ol>
          <li>Konsument może odstąpić od umowy w terminie <strong>14 dni</strong> bez podawania przyczyny i bez ponoszenia kosztów, z wyjątkiem kosztów wskazanych w ust. 6-7. Termin biegnie od dnia, w którym Konsument (lub wskazana przez niego osoba inna niż przewoźnik) objął produkt w posiadanie; przy zamówieniu obejmującym wiele produktów dostarczanych osobno - od objęcia w posiadanie ostatniego z nich.</li>
          <li>Aby odstąpić od umowy, należy przed upływem terminu złożyć Sprzedawcy jednoznaczne oświadczenie, np. e-mailem na adres <a href="mailto:{email}">{email}</a> lub pisemnie na adres {sellerAddress}. Można skorzystać z <a href="#withdrawal-form">wzoru formularza</a>, ale nie jest to obowiązkowe. Do zachowania terminu wystarczy wysłanie oświadczenia przed jego upływem.</li>
          <li>Sprzedawca niezwłocznie potwierdzi otrzymanie oświadczenia e-mailem.</li>
          <li>Konsument odsyła produkt na adres: <strong>{sellerName}, {sellerAddress}</strong> niezwłocznie, nie później niż w terminie 14 dni od dnia odstąpienia od umowy. Do zachowania terminu wystarczy odesłanie produktu przed jego upływem. Prosimy nie wysyłać zwrotów za pobraniem.</li>
          <li>Sprzedawca zwraca wszystkie otrzymane płatności, w tym koszt dostawy do Klienta (do wysokości najtańszego zwykłego sposobu dostawy oferowanego w Sklepie), niezwłocznie, nie później niż w ciągu 14 dni od otrzymania oświadczenia o odstąpieniu. Sprzedawca może wstrzymać się ze zwrotem do chwili otrzymania produktu lub dostarczenia dowodu jego odesłania, w zależności od tego, które zdarzenie nastąpi wcześniej.</li>
          <li>Konsument ponosi bezpośredni koszt odesłania produktu.</li>
          <li>Konsument odpowiada za zmniejszenie wartości produktu wynikające z korzystania z niego w sposób wykraczający poza konieczny do stwierdzenia jego charakteru, cech i funkcjonowania. W przypadku świecy oznacza to w szczególności jej zapalenie.</li>
          <li>Produkt należy zapakować tak, aby nie uległ uszkodzeniu w transporcie - świece są delikatne, a wosk wrażliwy na wysoką temperaturę.</li>
          <li>Prawo odstąpienia od umowy nie przysługuje w odniesieniu do produktów nieprefabrykowanych, wyprodukowanych według specyfikacji Konsumenta lub służących zaspokojeniu jego zindywidualizowanych potrzeb (art. 38 ust. 1 pkt 3 ustawy o prawach konsumenta), np. świec z personalizacją (np. napisem) wykonanych na indywidualne zamówienie. Wybór koloru lub zapachu - z listy w Sklepie albo ustalony ze Sprzedawcą - nie wyłącza prawa odstąpienia od umowy.</li>
        </ol>
      `,
    },
    {
      id: 'complaints',
      title: 'Reklamacje - niezgodność towaru z umową',
      heading: '§ 9. Reklamacje - niezgodność towaru z umową',
      html: `
        <ol>
          <li>Sprzedawca ma obowiązek dostarczyć produkt zgodny z umową. Odpowiada wobec Konsumenta za brak zgodności z umową istniejący w chwili dostarczenia i ujawniony w ciągu <strong>2 lat</strong> od tej chwili, na zasadach ustawy o prawach konsumenta.</li>
          <li>Reklamację można złożyć e-mailem na adres <a href="mailto:{email}">{email}</a> lub pisemnie na adres {sellerAddress}. Aby ułatwić jej rozpatrzenie, warto podać numer zamówienia, opis niezgodności, datę jej stwierdzenia, swoje żądanie oraz dołączyć zdjęcia - nie są to jednak warunki rozpatrzenia reklamacji.</li>
          <li>W przypadku niezgodności Konsument może żądać naprawy lub wymiany produktu. Sprzedawca może dokonać wymiany, gdy Konsument żąda naprawy, albo naprawy, gdy żąda wymiany, jeśli wybrany sposób jest niemożliwy lub wymagałby nadmiernych kosztów. Ze względu na ręczny charakter wyrobów zwykle proponowana jest wymiana na inny egzemplarz albo zwrot pieniędzy.</li>
          <li>Konsument może złożyć oświadczenie o obniżeniu ceny albo odstąpieniu od umowy, gdy: Sprzedawca odmówił lub nie dokonał naprawy albo wymiany, niezgodność występuje nadal, jest tak istotna, że uzasadnia to bez wcześniejszej naprawy lub wymiany, albo z oświadczenia Sprzedawcy wynika, że nie doprowadzi produktu do zgodności z umową w rozsądnym czasie lub bez nadmiernych niedogodności. Nie można odstąpić od umowy, jeżeli niezgodność jest nieistotna.</li>
          <li>Koszty związane z reklamacją, w tym odesłania produktu, ponosi Sprzedawca.</li>
          <li>Sprzedawca odpowiada na reklamację w ciągu <strong>14 dni</strong> od jej otrzymania. Brak odpowiedzi w tym terminie oznacza uznanie reklamacji.</li>
          <li>Zwrot pieniędzy w związku z reklamacją następuje niezwłocznie, nie później niż w ciągu 14 dni od otrzymania oświadczenia o obniżeniu ceny lub odstąpieniu od umowy.</li>
          <li>Wobec Klientów niebędących Konsumentami ani Przedsiębiorcami na prawach konsumenta odpowiedzialność Sprzedawcy z tytułu rękojmi za wady jest wyłączona.</li>
        </ol>
      `,
    },
    {
      id: 'business-consumers',
      title: 'Przedsiębiorcy na prawach konsumenta',
      heading: '§ 10. Przedsiębiorcy na prawach konsumenta',
      html: `
        <ol>
          <li>Postanowienia Regulaminu dotyczące Konsumentów - w zakresie odstąpienia od umowy, niezgodności towaru z umową i niedozwolonych postanowień umownych - stosuje się także do Przedsiębiorców na prawach konsumenta (art. 7aa i art. 38a ustawy o prawach konsumenta).</li>
          <li>Zawodowy charakter umowy ocenia się w szczególności na podstawie przedmiotu działalności gospodarczej Klienta udostępnionego w CEIDG.</li>
        </ol>
      `,
    },
    {
      id: 'disputes',
      title: 'Pozasądowe rozwiązywanie sporów',
      heading: '§ 11. Pozasądowe rozwiązywanie sporów',
      html: `
        <ol>
          <li>Konsument może skorzystać z pozasądowych sposobów rozpatrywania reklamacji i dochodzenia roszczeń, m.in. zwrócić się o pomoc do miejskiego lub powiatowego rzecznika konsumentów, organizacji konsumenckiej (np. Federacji Konsumentów) albo do wojewódzkiego inspektoratu Inspekcji Handlowej z wnioskiem o mediację lub rozpatrzenie sprawy przez stały polubowny sąd konsumencki.</li>
          <li>Informacje o tych procedurach są dostępne na stronie Urzędu Ochrony Konkurencji i Konsumentów: <a href="https://uokik.gov.pl" rel="noopener">uokik.gov.pl</a>.</li>
          <li>Skorzystanie z tych sposobów jest dobrowolne i nie wyłącza prawa do dochodzenia roszczeń przed sądem.</li>
        </ol>
      `,
    },
    {
      id: 'personal-data',
      title: 'Dane osobowe',
      heading: '§ 12. Dane osobowe',
      html: `
        <p>Administratorem danych osobowych Klientów jest Sprzedawca. Zasady przetwarzania danych i prawa Klientów opisuje <a href="/polityka-prywatnosci/">Polityka prywatności</a>.</p>
      `,
    },
    {
      id: 'final',
      title: 'Postanowienia końcowe',
      heading: '§ 13. Postanowienia końcowe',
      html: `
        <ol>
          <li>Umowy zawierane są w języku polskim, zgodnie z prawem polskim. Wybór prawa nie pozbawia Konsumenta ochrony przyznanej mu przez bezwzględnie obowiązujące przepisy prawa państwa jego zwykłego pobytu.</li>
          <li>Postanowienia Regulaminu nie wyłączają ani nie ograniczają praw Konsumenta wynikających z bezwzględnie obowiązujących przepisów. W sprawach nieuregulowanych stosuje się w szczególności Kodeks cywilny, ustawę o prawach konsumenta oraz ustawę o świadczeniu usług drogą elektroniczną.</li>
          <li>Sprzedawca może zmienić Regulamin z ważnych przyczyn (np. zmiana przepisów, metod płatności lub dostawy). Do zamówień złożonych przed zmianą stosuje się Regulamin w brzmieniu z dnia złożenia zamówienia.</li>
          <li>Spory z Klientami niebędącymi Konsumentami ani Przedsiębiorcami na prawach konsumenta rozstrzyga sąd właściwy dla miejsca zamieszkania Sprzedawcy.</li>
        </ol>
      `,
    },
    {
      id: 'withdrawal-form',
      title: 'Załącznik: wzór formularza odstąpienia',
      heading: 'Załącznik - wzór formularza odstąpienia od umowy',
      html: `
        <p class="t-small t-muted">Formularz należy wypełnić i odesłać tylko w przypadku chęci odstąpienia od umowy. Można go skopiować do wiadomości e-mail.</p>
        <div class="form">
          <p>Adresat: {sellerName}, {sellerAddress}, e-mail: {email}</p>
          <p>Ja/My(*) niniejszym informuję/informujemy(*) o moim/naszym(*) odstąpieniu od umowy sprzedaży następujących rzeczy: ………………………</p>
          <p>Numer zamówienia: ………………………</p>
          <p>Data zawarcia umowy / data odbioru(*): ………………………</p>
          <p>Imię i nazwisko konsumenta(-ów): ………………………</p>
          <p>Adres konsumenta(-ów): ………………………</p>
          <p>Podpis konsumenta(-ów) (tylko jeżeli formularz jest przesyłany w wersji papierowej): ………………………</p>
          <p>Data: ………………………</p>
          <p class="t-small t-muted">(*) Niepotrzebne skreślić.</p>
        </div>
      `,
    },
  ],
} as const;

export const privacyPolicy = {
  summary: [
    'Administratorem Twoich danych jest {sellerName} ({brand}). Kontakt: {email}.',
    'Zbieram tylko dane potrzebne do realizacji zamówienia: imię i nazwisko, e-mail, telefon i wybrany paczkomat.',
    'Dane trafiają tylko do firm, które pomagają zrealizować zamówienie: płatności (HotPay), dostawa (InPost), e-maile i hosting.',
    'Tylko jeśli się zgodzisz, używam Google Analytics do statystyk odwiedzin. Nie używam plików cookie reklamowych i nie wysyłam newslettera.',
    'Możesz w każdej chwili poprosić o wgląd w swoje dane, ich poprawienie lub usunięcie.',
  ],
  sections: [
    {
      id: 'controller',
      title: 'Administrator danych',
      heading: '1. Administrator danych',
      html: `
        <p>Administratorem Twoich danych osobowych jest <strong>{sellerName}</strong>, prowadząca działalność nierejestrowaną - sklep {brand} działający pod adresem {host} (dalej: „Administrator”).</p>
        <p>We wszystkich sprawach dotyczących danych osobowych możesz pisać na adres <a href="mailto:{email}">{email}</a> lub pocztą na adres podany w <a href="/regulamin/">regulaminie</a>. Administrator nie wyznaczył inspektora ochrony danych.</p>
      `,
    },
    {
      id: 'data-collected',
      title: 'Jakie dane i skąd je mamy',
      heading: '2. Jakie dane i skąd je mamy',
      html: `
        <ul>
          <li><strong>Zamówienie</strong> - imię i nazwisko, adres e-mail, numer telefonu, kod wybranego Paczkomatu InPost, zamówione produkty, opcja pakowania na prezent i uwagi do zamówienia (także dane do faktury, jeśli je podasz).</li>
          <li><strong>Płatność</strong> - identyfikator i status transakcji otrzymane od HotPay. Nie mamy dostępu do danych Twojej karty ani konta bankowego.</li>
          <li><strong>Kontakt</strong> - dane z wiadomości, które do nas wysyłasz (e-mail, Instagram), np. przy zamówieniu indywidualnym, odstąpieniu od umowy lub reklamacji.</li>
          <li><strong>Dane techniczne</strong> - adres IP i informacje o przeglądarce, przetwarzane automatycznie przez serwer przy każdym wejściu na stronę. Przy składaniu zamówienia zapisujemy wyłącznie jednokierunkowy skrót adresu IP (z tajną „solą”), z którego nie da się odtworzyć adresu - służy tylko do ograniczania liczby nieopłaconych zamówień z jednego miejsca.</li>
          <li><strong>Statystyki odwiedzin</strong> - tylko jeśli klikniesz „Akceptuję” w okienku o plikach cookie: identyfikator z pliku cookie Google Analytics, odwiedzone podstrony, przybliżona lokalizacja (kraj, miasto), typ urządzenia i przeglądarki, źródło wejścia na stronę.</li>
        </ul>
      `,
    },
    {
      id: 'purposes',
      title: 'Cele i podstawy prawne',
      heading: '3. Cele i podstawy prawne przetwarzania',
      html: `
        <ul>
          <li><strong>Zawarcie i wykonanie umowy sprzedaży</strong> - przyjęcie zamówienia, płatność, wysyłka, e-maile o zamówieniu, obsługa zwrotów (art. 6 ust. 1 lit. b RODO).</li>
          <li><strong>Obowiązki prawne</strong> - prowadzenie ewidencji sprzedaży i dokumentacji podatkowej, wystawianie rachunków, rozpatrywanie reklamacji i odstąpień od umowy (art. 6 ust. 1 lit. c RODO).</li>
          <li><strong>Prawnie uzasadniony interes Administratora</strong> (art. 6 ust. 1 lit. f RODO):
            <ul>
              <li>odpowiadanie na wiadomości i pytania, w tym o zamówienia indywidualne,</li>
              <li>ochrona sklepu przed nadużyciami i atakami (weryfikacja „nie jestem robotem”, limity zamówień, logi serwera),</li>
              <li>ustalenie, dochodzenie i obrona roszczeń.</li>
            </ul>
          </li>
          <li><strong>Statystyki odwiedzin (Google Analytics)</strong> - poznanie, ile osób odwiedza sklep i które produkty oglądają, żeby go ulepszać - wyłącznie na podstawie Twojej zgody (art. 6 ust. 1 lit. a RODO). Zgodę możesz wycofać w każdej chwili przyciskiem „Ustawienia cookies” w stopce strony; nie wpływa to na zgodność z prawem przetwarzania przed jej wycofaniem.</li>
        </ul>
        <p>Twoje dane nie są wykorzystywane do profilowania ani do podejmowania decyzji wywołujących wobec Ciebie skutki prawne w sposób wyłącznie zautomatyzowany. Automatyczne zabezpieczenia (np. limit nieopłaconych zamówień) mogą czasowo uniemożliwić złożenie kolejnego zamówienia - w takiej sytuacji napisz do nas.</p>
      `,
    },
    {
      id: 'retention',
      title: 'Jak długo przechowujemy dane',
      heading: '4. Jak długo przechowujemy dane',
      html: `
        <ul>
          <li><strong>Dane zamówień</strong> - przez czas realizacji umowy, a następnie do upływu terminów przedawnienia roszczeń i obowiązku przechowywania dokumentacji księgowej (5 lat od końca roku podatkowego), łącznie nie dłużej niż 6 lat od końca roku, w którym złożono zamówienie.</li>
          <li><strong>Korespondencja</strong> - przez czas potrzebny do załatwienia sprawy, a jeśli dotyczy zamówienia, reklamacji lub zwrotu - tak długo jak dane tego zamówienia.</li>
          <li><strong>Logi serwera</strong> - krótkotrwale, do 7 dni.</li>
          <li><strong>Statystyki odwiedzin</strong> - szczegółowe dane w Google Analytics do 14 miesięcy, potem zostają tylko zbiorcze, anonimowe zestawienia; plik cookie Google Analytics wygasa po 2 latach lub wcześniej, gdy wycofasz zgodę.</li>
        </ul>
      `,
    },
    {
      id: 'recipients',
      title: 'Komu przekazujemy dane',
      heading: '5. Komu przekazujemy dane',
      html: `
        <p>Dane przekazujemy wyłącznie w zakresie niezbędnym do realizacji opisanych celów:</p>
        <ul>
          <li><strong>operator serwisu płatności HotPay</strong> (hotpay.pl) - obsługa płatności (imię i nazwisko, e-mail, kwota, numer zamówienia); w zakresie płatności przetwarza dane jako odrębny administrator, na zasadach własnej polityki prywatności.</li>
          <li><strong>InPost sp. z o.o.</strong> (Kraków) - doręczenie przesyłki (imię i nazwisko, telefon, e-mail, kod paczkomatu); jest odrębnym administratorem danych w zakresie usługi przewozu. Mapa wyboru paczkomatu na stronie zamówienia jest dostarczana przez InPost.</li>
          <li><strong>Cloudflare, Inc.</strong> - hosting strony, baza danych zamówień, ochrona przed botami (Cloudflare Turnstile) i logi serwera - jako podmiot przetwarzający na zlecenie Administratora.</li>
          <li><strong>Resend</strong> (Plus Five Five, Inc.) - wysyłka e-maili o zamówieniu - jako podmiot przetwarzający.</li>
          <li><strong>Google Ireland Limited</strong> - statystyki odwiedzin (Google Analytics), tylko gdy wyrazisz zgodę - jako podmiot przetwarzający.</li>
          <li>dostawca skrzynki e-mail Administratora, a w razie potrzeby biuro rachunkowe i podmioty świadczące pomoc prawną - jako podmioty przetwarzające lub na podstawie obowiązku zachowania tajemnicy,</li>
          <li>osoby upoważnione przez Administratora, np. pomagające przy pakowaniu i wysyłce zamówień,</li>
          <li>organy publiczne - wyłącznie, gdy wymagają tego przepisy prawa.</li>
        </ul>
        <p>Jeżeli piszesz do nas na Instagramie, Twoje wiadomości przetwarza również Meta Platforms Ireland Ltd. na zasadach opisanych w jej polityce prywatności.</p>
      `,
    },
    {
      id: 'outside-eea',
      title: 'Przekazywanie danych poza EOG',
      heading: '6. Przekazywanie danych poza Europejski Obszar Gospodarczy',
      html: `
        <p>Cloudflare, Resend i Google mogą przetwarzać dane także w Stanach Zjednoczonych. Odbywa się to na podstawie decyzji Komisji Europejskiej stwierdzającej odpowiedni stopień ochrony (EU-US Data Privacy Framework) lub standardowych klauzul umownych zatwierdzonych przez Komisję Europejską (art. 46 RODO). Kopię zabezpieczeń możesz uzyskać, pisząc na adres <a href="mailto:{email}">{email}</a>.</p>
      `,
    },
    {
      id: 'your-rights',
      title: 'Twoje prawa',
      heading: '7. Twoje prawa',
      html: `
        <p>Masz prawo do:</p>
        <ul>
          <li>dostępu do swoich danych i otrzymania ich kopii,</li>
          <li>sprostowania (poprawienia) danych,</li>
          <li>usunięcia danych - jeżeli nie musimy ich dalej przechowywać na podstawie przepisów,</li>
          <li>ograniczenia przetwarzania,</li>
          <li>przenoszenia danych przetwarzanych na podstawie umowy,</li>
          <li>sprzeciwu wobec przetwarzania opartego na prawnie uzasadnionym interesie,</li>
          <li>wniesienia skargi do Prezesa Urzędu Ochrony Danych Osobowych (ul. Stawki 2, 00-193 Warszawa, <a href="https://uodo.gov.pl" rel="noopener">uodo.gov.pl</a>).</li>
        </ul>
        <p>Aby skorzystać z praw, napisz na adres <a href="mailto:{email}">{email}</a>. Odpowiemy bez zbędnej zwłoki, najpóźniej w ciągu miesiąca.</p>
      `,
    },
    {
      id: 'voluntary',
      title: 'Czy musisz podać dane',
      heading: '8. Czy musisz podać dane',
      html: `
        <p>Podanie danych jest dobrowolne, ale niezbędne do złożenia i realizacji zamówienia - bez imienia i nazwiska, adresu e-mail, telefonu i paczkomatu nie możemy wysłać przesyłki ani potwierdzić zamówienia. Dane do faktury podajesz tylko wtedy, gdy chcesz ją otrzymać.</p>
      `,
    },
    {
      id: 'cookies',
      title: 'Pliki cookie i pamięć przeglądarki',
      heading: '9. Pliki cookie i pamięć przeglądarki',
      html: `
        <ul>
          <li>Sklep nie używa plików cookie reklamowych ani śledzących.</li>
          <li>Statystyki odwiedzin (Google Analytics) włączamy wyłącznie, jeśli klikniesz „Akceptuję” w okienku o plikach cookie. Wtedy Google zapisuje pliki cookie <code>_ga</code> i <code>_ga_*</code> (ważne do 2 lat). Jeśli klikniesz „Odrzucam”, skrypt Google nie jest nawet wczytywany. Swój wybór zapamiętujemy w pamięci przeglądarki i możesz go zmienić w każdej chwili przyciskiem „Ustawienia cookies” w stopce strony.</li>
          <li>W pamięci Twojej przeglądarki (localStorage i pamięć sesji) zapisujemy zawartość koszyka, numer ostatniego zamówienia (żeby po powrocie z płatności pokazać jego status) oraz informację, czy pokazano już animację powitalną. Te dane są niezbędne do działania sklepu, nie służą do śledzenia i możesz je usunąć w ustawieniach przeglądarki.</li>
          <li>Weryfikacja „nie jestem robotem” (Cloudflare Turnstile) oraz mapa paczkomatów InPost na stronie zamówienia mogą zapisywać w przeglądarce dane techniczne niezbędne do ich działania. Serwis HotPay, do którego przekierowujemy przy płatności, stosuje własne pliki cookie.</li>
        </ul>
      `,
    },
    {
      id: 'security',
      title: 'Bezpieczeństwo',
      heading: '10. Bezpieczeństwo',
      html: `
        <p>Połączenie ze stroną jest szyfrowane (HTTPS). Dostęp do danych zamówień mają wyłącznie osoby upoważnione, a panel administracyjny jest chroniony hasłem i limitem prób logowania. Nie przechowujemy danych kart płatniczych.</p>
      `,
    },
    {
      id: 'changes',
      title: 'Zmiany polityki',
      heading: '11. Zmiany polityki',
      html: `
        <p>Polityka może zostać zaktualizowana, np. po zmianie przepisów lub dostawców usług. Aktualna wersja jest zawsze dostępna na tej stronie, z datą obowiązywania na górze.</p>
      `,
    },
  ],
} as const;
