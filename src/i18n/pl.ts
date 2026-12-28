/**
 * by N. candles - WSZYSTKIE teksty interfejsu w jednym pliku (język: polski).
 *
 * Zasady:
 * - Każda przestrzeń nazw to osobny eksport nazwany - skrypty w przeglądarce importują tylko to,
 *   czego potrzebują (np. `cart`), więc reszta tekstów nie trafia do paczki JS.
 * - Zmienne w tekstach: {nazwa} - wypełniane przez `fill()` z `src/lib/i18n.ts`.
 * - Odmiana liczebników: krotka [1, 2-4, 5+] - używana przez `plural()`.
 * - Fragmenty z wyróżnieniem (kursywa) są rozbite na części: `title` + `titleEm`.
 * - Treści produktów, kategorii i ustawień sklepu pochodzą z panelu Keystatic, nie stąd.
 */

/** Christmas decoration (Seasonal.astro) - switched on in the panel. */
export const seasonal = {
  lastOrder: 'Zamów do {date}, a paczka zdąży przed Wigilią',
  greeting: 'Ciepłych, pachnących Świąt',
} as const;

export const brand = {
  name: 'by N. candles',
  author: 'Natalia',
  description:
    'Ręcznie robione świece z wosku sojowego i pszczelego - róże, muszle, misie, Budda i inne małe rzeźby.',
  /** Other spellings of the name people type into Google - schema.org alternateName (site name in search results). */
  alternateNames: ['by N candles', 'byN candles', 'byncandles'],
  tagline: 'wosk sojowy i pszczeli · rękodzieło',
  logoMark: 'by N.',
  logoSub: 'candles',
  homeLabel: '{name} - strona główna',
} as const;

export const common = {
  skipLink: 'Przejdź do treści',
  breadcrumbs: 'Okruszki',
  instagramHandle: '@by_n.candles',
  instagramCta: 'Napisz na Instagramie',
  openInstagram: 'Otwórz Instagram',
  goToShop: 'Przejdź do sklepu',
  seeCollection: 'Zobacz kolekcję',
  seeCandles: 'Zobacz świece',
  customOrder: 'Zamówienie indywidualne',
  readMore: 'Przeczytaj więcej',
  priceRegular: 'Cena regularna ',
  pricePromo: 'Cena promocyjna ',
} as const;

export const nav = {
  label: 'Główna nawigacja',
  shop: 'Sklep',
  contact: 'Kontakt',
} as const;

export const footer = {
  intro: 'Ręcznie robione świece z wosku sojowego i pszczelego.',
  shop: 'Sklep',
  info: 'Informacje',
  follow: 'Obserwuj',
  allCandles: 'Wszystkie świece',
  delivery: 'Dostawa i zwroty',
  customOrders: 'Zamówienia indywidualne',
  contact: 'Kontakt',
  terms: 'Regulamin',
  privacy: 'Polityka prywatności',
  instagram: 'Instagram {handle}',
  instagramStrip: 'Obserwuj {handle}',
  carouselLabel: 'Zdjęcia z Instagrama',
  carouselPrev: 'Poprzednie zdjęcia',
  carouselNext: 'Następne zdjęcia',
  copyright: '© {year} {name} · {tagline}',
  cookieSettings: 'Ustawienia cookies',
} as const;

/** Consent banner for Google Analytics (shown only when PUBLIC_GA_ID is set). */
export const consent = {
  label: 'Zgoda na pliki cookie',
  text: 'Za Twoją zgodą używamy Google Analytics, żeby wiedzieć, ile osób odwiedza sklep i które świece oglądają. Bez zgody nic nie zbieramy. Zdanie możesz zmienić w każdej chwili w stopce strony.',
  more: 'Więcej w polityce prywatności',
  accept: 'Akceptuję',
  reject: 'Odrzucam',
} as const;

export const status = {
  available: 'Dostępny',
  comingSoon: 'Wkrótce',
  soldOut: 'Wyprzedany',
  hidden: 'Ukryty',
  promo: 'Promocja',
} as const;

/** Texts for search engines only (titles, structured data). */
export const seoText = {
  /** Product page title when the product has no seo.title and its name does not say "świeca" ({name} = product name). */
  productTitle: 'Świeca {name}',
  /** Word stems that already say it is a candle - then the name is used as the title as is. */
  candleWords: ['świec', 'zestaw'],
  /** Added after the name in the product title ("Świeca Róża z wosku sojowego") when the title stays short. */
  titleWax: {
    soy: 'z wosku sojowego',
    beeswax: 'z wosku pszczelego',
    soyBeeswax: 'z wosku sojowo-pszczelego',
    rapeseed: 'z wosku rzepakowego',
    coconut: 'z wosku kokosowego',
  } as Partial<Record<string, string>>,
  /** schema.org Product.material, {wax} = a wax label below. */
  material: 'wosk {wax}',
} as const;

export const wax = {
  soy: 'sojowy',
  beeswax: 'pszczeli (100%)',
  soyBeeswax: 'sojowy z dodatkiem pszczelego',
  rapeseed: 'rzepakowy',
  coconut: 'kokosowy',
  blend: 'mieszanka wosków',
  other: 'inny',
} as const;

export const home = {
  /** Starts with the brand name, so it is not repeated after "|" (src/components/Seo.astro). */
  metaTitle: 'by N. candles - ręcznie robione świece sojowe i z wosku pszczelego',
  metaDescription:
    'by N. candles - ręcznie odlewane świece z wosku sojowego i pszczelego: róże, muszle, misie, Budda i inne małe rzeźby. Idealne na prezent.',
  heroTitle: 'Ręcznie robione świece z wosku sojowego i pszczelego',
  heroQuote:
    'Wierzę, że w rzeczach tworzonych ręcznie kryje się coś wyjątkowego – cząstka czasu, serca i uwagi, których nie da się powielić. Dlatego każda świeca jest wyjątkowa i ma swój własny, niepowtarzalny charakter.',
  heroSignature: 'Natalia',
  featured: 'Wybrane świece',
  featuredMore: 'Cała kolekcja',
  processTitle: 'Jak powstaje świeca',
  processTitleEm: 'by N.',
  processSteps: [
    { title: 'Knot i forma', text: 'Każdą formę przygotowuję ręcznie - knot musi stać idealnie pośrodku, żeby świeca paliła się równo.' },
    { title: 'Wosk i zapach', text: 'Roztapiam wosk sojowy lub pszczeli i dodaję olejek zapachowy, odmierzany co do kropli.' },
    { title: 'Odlewanie', text: 'Wosk wlewam powoli do formy. Potem świeca musi spokojnie zastygnąć - tego etapu nie da się przyspieszyć.' },
  ],
  galleryOverline: 'Moje prace',
  galleryMore: 'Więcej na Instagramie',
  materialsTitle: 'Z czego powstają świece',
  materialsTitleEm: 'by N.',
  materials: [
    {
      title: 'Wosk sojowy',
      category: 'wosk-sojowy',
      link: 'Świece sojowe',
      text: 'Roślinny, czysto palący się wosk, który świetnie oddaje detale formy - od żłobień muszli po płatki róż.',
    },
    {
      title: 'Wosk pszczeli z rodzinnej pasieki',
      category: 'wosk-pszczeli',
      link: 'Świece z wosku pszczelego',
      text: 'Świece w 100% z naturalnego wosku pszczelego, bez zbędnych dodatków - tylko naturalny kolor i charakterystyczny, delikatny zapach miodu.',
    },
  ],
  giftTitle: 'Na prezent i',
  giftTitleEm: 'na zamówienie',
  giftText: [
    'Świece pakuję w różowe pudełka z okienkiem albo w celofan przewiązany sznurkiem - gotowe do wręczenia.',
    'Szukasz czegoś wyjątkowego? Przygotowuję też zamówienia indywidualne: wybrany kolor, zapach albo zestaw na prezent dla bliskiej osoby.',
  ],
  giftCta: 'Zapytaj o zamówienie',
  giftSecondary: 'Wybierz ze sklepu',
} as const;


export const contact = {
  metaTitle: 'Kontakt i zamówienia indywidualne',
  metaDescription: 'Napisz do by N. candles - pytania o świece, zamówienia indywidualne, zestawy na prezent i współpraca.',
  title: 'Napisz',
  titleEm: 'do mnie',
  lead: 'Masz pytanie o świecę, chcesz zamówić coś specjalnego albo przygotować zestaw na prezent? Odpiszę i pomogę wybrać.',
  fastest: 'Najszybciej',
  instagramMessage: 'Wiadomość na Instagramie',
  email: 'E-mail',
  customTitle: 'Zamówienia indywidualne',
  customText:
    'Wybrany kolor, zapach, forma albo zestaw kilku świec w prezentowym pudełku - napisz, czego szukasz i na kiedy. Dobrze, jeśli podasz też budżet; wtedy od razu zaproponuję konkretne rozwiązanie.',
  returnsBefore: 'Zwroty i reklamacje: ',
  returnsLink: 'jak to zrobić',
} as const;

export const delivery = {
  metaTitle: 'Dostawa i zwroty',
  metaDescription: 'Wysyłka świec by N. do Paczkomatów InPost, czas realizacji, bezpieczne pakowanie, 14 dni na zwrot i reklamacje krok po kroku.',
  title: 'Dostawa i zwroty',
  lead: 'Świece wysyłam starannie zapakowane, żeby dotarły w idealnym stanie - także te o delikatnych, rzeźbionych kształtach.',
  shippingTitle: 'Dostawa',
  locker: 'Paczkomat InPost',
  courier: 'Kurier InPost',
  freeShipping: 'Darmowa dostawa',
  freeFrom: 'od {price}',
  free: 'bezpłatnie',
  costInCart: 'koszt podany w koszyku',
  area: 'Obszar dostawy',
  areaValue: 'Polska',
  handling: 'Nadanie paczki',
  handlingValue: 'do {days} od zaksięgowania płatności, przy zamówieniu powyżej {from} szt. - do {bulkDays}',
  transit: 'Doręczenie',
  transitValue: 'zwykle 1-2 dni robocze od nadania',
  tracking: 'Po nadaniu paczki InPost wyśle Ci SMS i e-mail z numerem przesyłki i kodem odbioru.',
  returnTitle: 'Zwrot w 14 dni',
  returnLead: 'Kupując jako konsument, możesz odstąpić od umowy bez podawania przyczyny w ciągu 14 dni od odebrania paczki.',
  returnSteps: [
    { title: 'Daj znać', text: 'Napisz na {email} - podaj numer zamówienia i co zwracasz. Możesz skorzystać z gotowego formularza, ale nie musisz.' },
    { title: 'Odeślij świecę', text: 'W ciągu 14 dni od wiadomości wyślij ją na adres podany w regulaminie (§ 8). Zapakuj starannie - wosk jest delikatny. Nie wysyłaj za pobraniem.' },
    { title: 'Odbierz pieniądze', text: 'Zwrócę cenę produktu i koszt dostawy do Ciebie w ciągu 14 dni od Twojej wiadomości, tą samą metodą płatności. Mogę wstrzymać zwrot do otrzymania paczki lub dowodu jej nadania.' },
  ],
  returnForm: 'Wzór formularza odstąpienia',
  returnCost: 'Koszt odesłania świecy pokrywasz Ty. Zwracana świeca nie powinna być zapalona - używanie jej ponad zwykłe obejrzenie może obniżyć kwotę zwrotu.',
  returnException:
    'Wybrany zapach nie wpływa na zwrot - możesz zwrócić każdą świecę. Wyjątek: świece z personalizacją (np. napisem) wykonane na indywidualne zamówienie - w ich przypadku prawo odstąpienia od umowy nie przysługuje.',
  complaintTitle: 'Reklamacje',
  complaintText: [
    'Każda świeca powstaje ręcznie, dlatego poszczególne egzemplarze mogą nieznacznie różnić się od siebie odcieniem, fakturą czy detalami wykonania.',
    'Jeśli otrzymany produkt jest uszkodzony lub niezgodny z opisem albo zamówieniem, możesz złożyć reklamację.',
    'Napisz na {email}, opisując problem i dołączając zdjęcie produktu oraz numer zamówienia.',
    'Reklamacje rozpatruję w terminie 14 dni. W przypadku uznania reklamacji produkt zostanie doprowadzony do zgodności z umową zgodnie z obowiązującymi przepisami.',
    'Koszty związane z reklamacją ponoszę ja.',
    'Naturalne cechy wosku, takie jak delikatny frosting, nieznaczne różnice kolorystyczne czy ślady procesu ręcznego odlewania, nie stanowią same w sobie wady produktu.',
  ],
  complaintBefore: 'Pełne zasady znajdziesz w ',
  complaintLink: 'regulaminie',
  question: 'Masz pytanie? Napisz',
} as const;

export const legal = {
  /** Termin nadania w regulaminie i na stronie dostawy (odmiana: 1 / 2-4 / 5+). */
  workingDays: ['{n} dnia roboczego', '{n} dni roboczych', '{n} dni roboczych'],
  terms: 'Regulamin sklepu',
  termsDescription: 'Regulamin sklepu internetowego by N. candles: zamówienia, płatności, dostawa, zwroty i reklamacje.',
  privacy: 'Polityka prywatności',
  privacyDescription: 'Polityka prywatności by N. candles - kto przetwarza Twoje dane, w jakim celu, jak długo i jakie masz prawa.',
  effective: 'Obowiązuje od {date}',
  summary: 'W skrócie',
  toc: 'Spis treści',
  save: 'Możesz zapisać lub wydrukować ten dokument przyciskiem przeglądarki (Ctrl+S / Ctrl+P).',
  questionsBefore: 'Masz pytanie do tego dokumentu? ',
  questionsLink: 'Napisz do mnie',
} as const;

export const notFound = {
  metaTitle: 'Nie znaleziono strony',
  overline: 'Błąd 404',
  title: 'Ups, tej strony',
  titleEm: 'nie ma',
  lead: 'Mogła zostać przeniesiona albo adres zawiera literówkę.',
  home: 'Strona główna',
} as const;

export const shop = {
  metaTitle: 'Sklep - ręcznie robione świece sojowe i z wosku pszczelego',
  metaDescription:
    'Świece-rzeźby by N.: róże, muszle, misie, Budda i inne formy z wosku sojowego i pszczelego. Ręcznie odlewane, gotowe na prezent.',
  title: 'Kolekcja świec',
  lead: 'Ręcznie odlewane świece z wosku sojowego i pszczelego - każda powstaje w małej partii, więc każdy egzemplarz jest trochę inny.',
  categories: 'Kategorie',
  categoryFallbackDescription: '{name} - ręcznie robione świece by N.',
  emptyLead: 'Pierwsze świece trafią do sklepu już wkrótce.',
  emptyText: 'Do tego czasu możesz zamówić je przez wiadomość na Instagramie - odpiszę i pomogę wybrać.',
  /** Last paragraph of the soy candle category descriptions; {link} = link to the ready-made blends category. */
  blendsNote:
    'Nie możesz wybrać zapachu? Zajrzyj do {link} - to świece o harmonijnych, niepowtarzalnych połączeniach zapachów.',
  blendsNoteLink: 'Gotowych kompozycji',
} as const;

/** Scent chosen by the customer (product page, cart, order, emails); the "unique" note also covers the colour. */
export const variants = {
  scent: 'Zapach',
  label: 'zapach: {scent}',
  unique: 'Każda świeca jest barwiona i aromatyzowana ręcznie, dlatego jej kolor (odcień i nasycenie) i zapach zawsze będą się nieco różnić od zdjęć, opisu i innych sztuk - każda jest unikalna.',
} as const;

export const product = {
  handmade: 'Każda świeca jest wykonywana przeze mnie ręcznie, dlatego poszczególne egzemplarze mogą delikatnie różnić się od tych przedstawionych na zdjęciach. To właśnie urok i wyjątkowość rękodzieła. 🤍',
  gallery: 'Zdjęcia produktu',
  galleryPrev: 'Poprzednie zdjęcie',
  galleryNext: 'Następne zdjęcie',
  gallerySlide: 'Zdjęcie {n} z {total}',
  galleryRole: 'karuzela',
  gallerySlideRole: 'slajd',
  omnibus: 'Najniższa cena z 30 dni przed obniżką: {price}',
  dimensions: 'Wymiary',
  addToCart: 'Dodaj do koszyka',
  /** Sticky buy bar on phones (shown once the main button scrolls out of view). */
  buyBar: 'Zakup',
  /** Bar button when colour/scent have to be chosen - scrolls to the choices. */
  chooseOptions: 'Wybierz wariant',
  /** Products from the same category under the product. */
  related: 'Zobacz też',
  lowStock: 'Zostało {n} szt. - każda świeca to ręcznie odlany egzemplarz.',
  shippingLocker: 'Paczkomat InPost',
  shippingFreeFrom: 'darmowa dostawa od {price}',
  returnDays: '14 dni na zwrot',
  specs: {
    dimensions: 'Wymiary',
    wax: 'Wosk',
    wick: 'Knot',
    weightGrams: 'Gramatura',
    burnTimeHours: 'Czas palenia',
    container: 'Pojemnik',
    scentName: 'Zapach',
    topNotes: 'Nuty głowy',
    heartNotes: 'Nuty serca',
    baseNotes: 'Nuty bazy',
  },
  grams: '{n} g',
  burnHours: 'ok. {n} h',
  /** Under the description of every decorative candle (category „Świece dekoracyjne” and its subcategories). */
  sculptureNote: 'Świece-rzeźby zmieniają kształt podczas palenia - jeśli chcesz zachować formę, traktuj je jako dekorację.',
  safetyTitle: 'Bezpieczeństwo',
  /** Ostrzeżenia dla każdej świecy (wg PN-EN 15494). Ostrzeżenia CLP z karty zapachu - w polu produktu „bezpieczenstwo”. */
  safety: [
    'Nigdy nie pozostawiaj palącej się świecy bez nadzoru.',
    'Pal świecę poza zasięgiem dzieci i zwierząt.',
    'Nie pal świecy na ani w pobliżu przedmiotów łatwopalnych. Ustaw ją na stabilnej, niepalnej podstawce, z dala od przeciągów; zachowaj co najmniej 10 cm odstępu między palącymi się świecami.',
    'Nie gaś świecy wodą - użyj gasidła lub zdmuchnij płomień, przytrzymując dłoń za knotem.',
  ],
  deliveryTitle: 'Dostawa i zwroty',
  delivery: 'Wysyłka do Paczkomatu InPost{price}.',
  deliveryFree: ' Darmowa dostawa od {price}.',
  withdrawal: ' Masz 14 dni na odstąpienie od umowy. ',
  deliveryLink: 'Szczegóły dostawy i zwrotów',
} as const;

/** Teksty używane przez skrypty koszyka w przeglądarce - trzymaj ten eksport mały. */
export const cart = {
  title: 'Koszyk',
  open: 'Koszyk',
  openWithCount: 'Koszyk, {n} {products}',
  products: ['produkt', 'produkty', 'produktów'],
  close: 'Zamknij koszyk',
  promoBar: 'Promocja 2+1 - przy trzech świecach najtańsza gratis',
  emptyLead: 'Twój koszyk jest pusty.',
  emptyText: 'Zajrzyj do kolekcji - każda świeca to ręcznie odlany egzemplarz.',
  perUnit: '{price} / szt.',
  qtyGroup: 'Ilość: {name}',
  decrease: 'Zmniejsz ilość',
  increase: 'Zwiększ ilość',
  remove: 'Usuń',
  limit: 'To już wszystkie dostępne sztuki.',
  free: 'gratis',
  subtotal: 'Produkty',
  discount: 'Promocja 2+1',
  codeDiscount: 'Kod rabatowy',
  codeDiscountNamed: 'Kod {code}',
  shipping: 'Dostawa (Paczkomat InPost)',
  total: 'Razem',
  checkout: 'Przejdź do zamówienia',
  continue: 'Kontynuuj zakupy',
  freeMissing: 'Brakuje {price} do darmowej dostawy',
  freeReached: 'Masz darmową dostawę',
  added: 'Dodano do koszyka ✓',
  addedLive: 'Dodano {name} do koszyka.',
  maxReached: 'Masz już wszystkie dostępne sztuki',
  maxReachedLive: 'Nie można dodać więcej: {name}.',
  orderLimit: 'Zamówienie przez sklep może mieć najwyżej {max} świec - przy większym napisz do mnie.',
  orderLimitReached: 'Najwyżej {max} świec w zamówieniu',
  /** Shown in the cart once it holds the maximum number of candles. {contact} = e-mail link. */
  bulkOrder:
    'W przypadku zamówień obejmujących więcej niż {max} sztuk proszę o wcześniejszy kontakt mailowy ({contact}) w celu ustalenia szczegółów i indywidualnych warunków zamówienia. Każda świeca wykonywana jest ręcznie, przez co czas realizacji większego zamówienia może być nieco dłuższy niż standardowego.',
  bulkOrderContact: 'formularz kontaktowy',
  /** Fulfilment time - in the cart and next to the order summary, so the customer knows it before paying. */
  fulfillment: 'Czas realizacji: do {days}, przy zamówieniu powyżej {from} szt. - do {bulkDays}. Każdą świecę wykonuję ręcznie, na Twoje zamówienie.',
  removedLive: 'Usunięto {name} z koszyka.',
  updated: 'Ceny lub dostępność w koszyku zostały zaktualizowane.',
} as const;

export const checkout = {
  metaTitle: 'Zamówienie',
  title: 'Zamówienie',
  stepContact: 'Dane kontaktowe',
  stepDelivery: 'Dostawa - Paczkomat InPost',
  stepNotes: 'Uwagi',
  name: 'Imię i nazwisko',
  nameError: 'Podaj imię i nazwisko - będą na etykiecie paczki.',
  email: 'E-mail',
  emailHint: 'Wyślę na niego potwierdzenie zamówienia.',
  emailError: 'Wpisz adres e-mail w formacie nazwa@domena.pl.',
  phone: 'Telefon',
  phoneHint: 'InPost wyśle SMS z kodem odbioru.',
  phoneError: 'Wpisz 9-cyfrowy numer telefonu (może być z +48).',
  mapOpen: 'Wybierz paczkomat na mapie',
  mapClose: 'Zamknij mapę',
  mapLabel: 'Wybór paczkomatu',
  locker: 'Kod paczkomatu',
  lockerPlaceholder: 'np. KRA01M',
  lockerHintMap: 'Wybierz na mapie albo wpisz kod ręcznie.',
  mapFailed: 'Mapa się nie wczytała - wpisz kod paczkomatu ręcznie (znajdziesz go na inpost.pl/znajdz-paczkomat).',
  lockerError: 'Podaj kod paczkomatu, np. KRA01M.',
  lockerNotFound: 'Nie znalazłam takiego paczkomatu - sprawdź kod na mapie InPost.',
  lockerSelected: 'Wybrano: {name}',
  gift: 'Zapakuj na prezent',
  giftHint: '(różowe pudełko lub celofan ze sznurkiem)',
  notes: 'Uwagi do zamówienia',
  optional: '(opcjonalnie)',
  promo: 'Kod rabatowy',
  promoApply: 'Użyj',
  promoRemove: 'Usuń',
  promoChecking: 'Sprawdzam…',
  promoApplied: 'Kod {code} dodany - rabat jest w podsumowaniu.',
  promoError: 'Ten kod rabatowy nie działa - sprawdź pisownię albo usuń go, żeby zamówić bez rabatu.',
  promoEmpty: 'Wpisz kod rabatowy.',
  promoNetwork: 'Nie udało się sprawdzić kodu - spróbuj ponownie za chwilę.',
  termsBefore: 'Akceptuję ',
  termsLink: 'regulamin',
  termsMiddle: ' sklepu. Informacje o przetwarzaniu danych znajdziesz w ',
  privacyLink: 'polityce prywatności',
  termsError: 'Zaakceptuj regulamin, aby złożyć zamówienie.',
  submitPay: 'Zamawiam z obowiązkiem zapłaty',
  submitPrepare: 'Przygotuj zamówienie',
  submitting: 'Przekierowuję do płatności…',
  payments: 'Bezpieczna płatność online przez HotPay - metody płatności wybierzesz po przejściu do bramki.',
  submitError: 'Nie udało się utworzyć zamówienia. Spróbuj ponownie za chwilę albo napisz do mnie na Instagramie.',
  /** Dopisywany do komunikatu błędu - po tym kodzie znajdę żądanie w logach. */
  errorRef: 'Kod błędu: {ref}',
  rateLimited: 'Zbyt wiele prób w krótkim czasie - odczekaj minutę i spróbuj ponownie.',
  pendingLimit: 'Masz już nieopłacone zamówienia - dokończ płatność albo spróbuj ponownie za kilkadziesiąt minut. W razie problemu napisz do mnie.',
  captchaError: 'Nie udało się potwierdzić, że nie jesteś robotem - spróbuj ponownie.',
  tooManyItems: 'Zamówienie może mieć najwyżej {max} sztuk. W przypadku większych zamówień proszę o wcześniejszy kontakt mailowy w celu ustalenia szczegółów i indywidualnych warunków.',
  stockError: 'Ktoś właśnie kupił ostatnie sztuki części produktów - zaktualizowałam koszyk. Sprawdź podsumowanie i spróbuj ponownie.',
  summary: 'Podsumowanie',
  due: 'Do zapłaty',
  lockerShipping: 'Paczkomat InPost',
  editCart: 'Edytuj koszyk',
  fallbackTitle: 'Prawie gotowe!',
  fallbackLead:
    'Płatności online uruchomię już wkrótce. Do tego czasu wyślij mi podsumowanie w wiadomości na Instagramie - potwierdzę zamówienie i podam dane do przelewu.',
  copy: 'Skopiuj podsumowanie',
  copied: 'Skopiowano - wklej podsumowanie w wiadomości na Instagramie.',
  copyFailed: 'Nie udało się skopiować automatycznie - zaznacz tekst powyżej i skopiuj go ręcznie.',
  text: {
    header: 'Zamówienie by N. candles',
    line: '• {name} × {qty} - {price}',
    discount: 'Promocja 2+1: −{price}',
    shipping: 'Dostawa (Paczkomat {locker}): {price}',
    total: 'Razem: {price}',
    gift: 'Pakowanie na prezent: tak',
    notes: 'Uwagi: {notes}',
    promo: 'Kod rabatowy: {code}',
  },
} as const;

/** Strona po powrocie z płatności (/zamowienie/dziekuje/). */
export const orderResult = {
  metaTitle: 'Zamówienie',
  checking: 'Sprawdzam płatność…',
  paidTitle: 'Dziękuję za zamówienie!',
  paidLead: 'Płatność przyjęta. Potwierdzenie z numerem {number} wysłałam na Twój e-mail.',
  paidNext: 'Gdy paczka zostanie nadana, InPost wyśle Ci SMS i e-mail z linkiem do śledzenia.',
  pendingTitle: 'Czekam na potwierdzenie płatności',
  pendingLead:
    'Zamówienie {number} jest zapisane, ale operator płatności jeszcze nie potwierdził wpłaty. Jeśli zapłaciłaś/eś, potwierdzenie przyjdzie e-mailem w ciągu kilku minut.',
  stillChecking: 'Sprawdzam status płatności - jeśli się udała, potwierdzenie pojawi się tutaj za chwilę…',
  pendingRetry: 'Płatność została przerwana albo odrzucona? Produkty wciąż są w koszyku - możesz spróbować ponownie.',
  expiredTitle: 'Płatność nie doszła do skutku',
  expiredLead: 'Zamówienie {number} nie zostało opłacone. Produkty wciąż są w koszyku - możesz spróbować ponownie.',
  notFoundTitle: 'Nie znalazłam zamówienia',
  notFoundLead: 'Jeśli płatność się udała, potwierdzenie przyjdzie e-mailem. W razie wątpliwości napisz do mnie.',
  retry: 'Wróć do zamówienia',
  backToShop: 'Wróć do sklepu',
} as const;

/** E-maile wysyłane przez API zamówień (worker/email/templates.ts). Zwykły tekst - czytelny w każdym programie pocztowym. */
/** HTML version of the order confirmation (worker/email/html.ts) - the remaining texts come from `emails`. */
export const emailHtml = {
  preheader: 'Płatność przyjęta - przygotowuję zamówienie {number}.',
  eyebrow: 'Dziękuję za zamówienie',
  order: 'Zamówienie {number}',
  qty: '{qty} szt.',
  variant: 'zapach: {scent}',
  subtotal: 'Produkty',
  discount: 'Promocja 2+1',
  discountCode: 'Rabat (kod {code})',
  shipping: 'Dostawa - Paczkomat {locker}',
  total: 'Razem zapłacono',
  gift: 'Pakowanie na prezent',
  giftYes: 'tak',
  notes: 'Uwagi',
  nextTitle: 'Co dalej?',
  returnsTitle: '14 dni na zwrot',
  returns: 'Możesz zwrócić świecę bez podawania przyczyny - wystarczy odpisać na tę wiadomość.',
  returnsLink: 'Zasady i formularz zwrotu',
  terms: 'Regulamin',
  shop: 'Sklep',
  instagram: 'Instagram',
} as const;

export const emails = {
  customerSubject: 'Dziękuję za zamówienie {number} - by N. candles',
  customerGreeting: 'Cześć {name},',
  customerIntro: 'dziękuję za zamówienie! Płatność została przyjęta - zabieram się za pakowanie.',
  customerShipping: 'Gdy paczka zostanie nadana, InPost wyśle Ci SMS i e-mail z linkiem do śledzenia.',
  customerQuestions: 'Masz pytanie? Po prostu odpowiedz na tę wiadomość.',
  customerSignature: 'Natalia\nby N. candles',
  number: 'Numer zamówienia: {number}',
  line: '• {name} × {qty} - {price}',
  variant: '   – {qty} szt.: zapach {scent}',
  discount: 'Promocja 2+1: −{price}',
  discountCode: 'Rabat (kod {code}): −{price}',
  shipping: 'Dostawa - Paczkomat InPost {locker}: {price}',
  total: 'Razem zapłacono: {price}',
  gift: 'Pakowanie na prezent: tak',
  notes: 'Uwagi: {notes}',
  withdrawal: 'Masz 14 dni od odebrania paczki na zwrot bez podawania przyczyny - wystarczy odpisać na tę wiadomość. Zasady i formularz: {url}',
  legal: 'Regulamin sklepu: {url}',

  shopSubject: 'Nowe zamówienie {number} - {total}',
  shopCustomer: 'Klient: {name} · {email} · {phone}',
  shopShipmentOk: 'Przesyłka założona w Managerze Paczek (ID {id}) - wydrukuj etykietę.',
  shopShipmentFailed: 'UWAGA: przesyłki nie udało się założyć automatycznie ({error}). Załóż ją ręcznie w Managerze Paczek.',
  shopShipmentDisabled: 'Załóż przesyłkę w aplikacji InPost (paczkomat i dane klienta poniżej) - InPost wyśle klientowi SMS i e-mail z numerem.',
  shopLate: 'UWAGA: płatność przyszła po czasie rezerwacji - sprawdź, czy wszystkie sztuki są na stanie.',
  shopCustomerEmailFailed: 'UWAGA: klient nie dostał e-maila z potwierdzeniem - wyślij je ręcznie (wymóg prawny).',
  shopDetails: 'Szczegóły i historia zamówienia: {url}',
} as const;

/** Teksty alternatywne zdjęć (dostępność + SEO grafiki). */
export const images = {
  roses: 'Trzy świece sojowe w kształcie róż - biała, pudrowo-różowa i szara - na białej tacy obok wazonu z kwiatami',
  shells: 'Dwie białe świece sojowe w kształcie muszli przegrzebka',
  heatherRose: 'Wrzosowa świeca w kształcie róży na podstawce z agatu',
  highlandCows: 'Cztery świece w kształcie kudłatych krówek Highland w kolorach różu, bieli, brązu i szarości',
  beeswax: 'Świece z naturalnego wosku pszczelego w kształcie Buddy i buldoga francuskiego na tle wachlarza',
  teddyBears: 'Różowy i biały miś - świece sojowe na białej tacy',
  hen: 'Pudrowo-różowa świeca w kształcie kurki na ceramicznym talerzyku',
  bulldog: 'Biała świeca w kształcie buldoga francuskiego',
  inGlass: 'Świeca sojowa w szklanym naczyniu z pokrywką, udekorowana plastrem pomarańczy i laską cynamonu',
  processWick: 'Dłonie mocujące knot na dnie ryflowanej formy',
  processScent: 'Olejek zapachowy odmierzany kroplami do miarki',
  processPouring: 'Roztopiony wosk wlewany do formy z knotem przytrzymanym drewnianym patyczkiem',
  giftGreenGlass: 'Sojowa świeca w zielonym, żłobionym szklanym pojemniku z uchyloną pokrywką, udekorowana suszoną pomarańczą, cynamonem i goździkami',
  giftAlpaca: 'Świeca-alpaka zapakowana w przezroczysty celofan ze sznurkiem, trzymana w dłoni',
  moai: 'Szaro-beżowa świeca w kształcie głowy Moai obok białego kwiatu',
  skull: 'Różowa świeca w kształcie czaszki na żółtej półce z książkami',
  cowInMoss: 'Różowa świeca w kształcie kudłatej krowy Highland w zielonym mchu, w tle drewniany płot',
  david: 'Biała świeca w kształcie popiersia Dawida obok ryflowanego dyfuzora zapachowego',
  alpacas: 'Trzy świece-alpaki w kolorach szarym, ceglastym i beżowym na tle drewnianego płotu',
  lavender: 'Dwie świece sojowe z lawendą w ryflowanych osłonkach, czarnej i białej, przed książką',
  lemon: 'Żółta świeca w kształcie cytryny na ręcznie malowanej ceramicznej tacce, obok miska z cytrynami',
  buddha: 'Dwie świece w kształcie małego Buddy, niebieska i kremowa, w tle figurka słonia',
} as const;

/** Błędy buildu przy niepoprawnej treści w panelu Keystatic (widzi je osoba edytująca sklep). */
export const shopErrors = {
  missingPrice: '{file}: brak ceny - wpisz cenę w produkcie albo cenę domyślną w Ustawieniach sklepu (src/content/settings.yaml).',
  saleNotLower: '{file}: cena promocyjna ({salePrice} zł) musi być niższa od ceny ({price} zł).',
  missingSettings: 'Brak src/content/settings.yaml - uzupełnij Ustawienia sklepu w panelu Keystatic.',
} as const;

/** Opis płatności widoczny dla klienta w bramce HotPay. */
export const payment = {
  description: 'Zamówienie {number} - {brand}',
} as const;

/** Panel admina (/api/admin/*) - etykiety w odpowiedziach dla właścicielki sklepu. */
export const admin = {
  problems: {
    missing_shipment: 'brak przesyłki',
    missing_customer_email: 'brak e-maila do klienta',
    shop_not_notified: 'sklep niepowiadomiony',
  },
} as const;

/** Panel treści Keystatic (/keystatic) - etykiety i podpowiedzi dla osoby edytującej sklep. */
export const cms = {
  nav: { shop: 'Sklep', settings: 'Ustawienia' },
  products: {
    label: 'Produkty',
    name: 'Nazwa produktu',
    slug: 'Adres URL',
    slugHint: 'Np. swieca-sojowa-wanilia - pojawi się w /sklep/…',
    status: 'Status',
    statuses: { available: 'Dostępny', comingSoon: 'Wkrótce', soldOut: 'Wyprzedany', hidden: 'Ukryty (niewidoczny na stronie)' },
    featured: 'Pokaż na stronie głównej',
    fixedOptions: 'Bez wyboru zapachu',
    fixedOptionsHint: 'Zaznacz, gdy świeca ma jeden stały zapach (np. gotowa kompozycja). Świece z wosku pszczelego nigdy nie mają wyboru. Kolor świecy jest zawsze taki jak na zdjęciach.',
    category: 'Kategoria',
    extraCategories: 'Dodatkowe kategorie',
    extraCategoriesHint: 'Świeca pokaże się też na liście tych kategorii. Okruszki i „Zobacz też” biorą się z kategorii głównej.',
    price: 'Cena (zł)',
    priceHint: 'Zostaw puste, żeby użyć ceny domyślnej z Ustawień sklepu.',
    salePrice: 'Cena promocyjna (zł)',
    salePriceHint: 'Zostaw puste, jeśli brak promocji.',
    lowestPrice30Days: 'Najniższa cena z 30 dni przed promocją (zł)',
    lowestPrice30DaysHint: 'Wymagane przy promocji (dyrektywa Omnibus).',
    stock: 'Stan magazynowy (szt.)',
    stockHint:
      'Ile sztuk łącznie wystawiasz do sprzedaży. Sprzedaż w sklepie odejmuje się automatycznie - nie zmniejszaj tej liczby po zamówieniu. Gdy dorobisz nowe sztuki, DODAJ je do tej liczby (np. było 5, dorobiłaś 3 → wpisz 8). Sprzedałaś poza sklepem (np. na Instagramie)? Wtedy odejmij.',
    shortDescription: 'Krótki opis',
    shortDescriptionHint: 'Do 160 znaków - wyświetlany w Google i na liście produktów.',
    description: 'Pełny opis',
    descriptionHint: 'Akapity oddzielaj pustą linią.',
    image: 'Zdjęcie',
    imageAlt: 'Opis zdjęcia (alt)',
    imageAltHint: 'Co widać na zdjęciu - ważne dla Google i osób niewidomych.',
    images: 'Zdjęcia',
    imagesHint: 'Pierwsze zdjęcie jest główne.',
    scent: 'Kompozycja zapachowa',
    scentName: 'Zapach',
    scentNameHint: 'Np. Słodka pomarańcza. Nuty głowy, serca i bazy są opcjonalne - tylko przy pełnym opisie zapachu.',
    topNotes: 'Nuty głowy',
    heartNotes: 'Nuty serca',
    baseNotes: 'Nuty bazy',
    details: 'Szczegóły',
    wax: 'Wosk',
    waxes: { soy: 'Sojowy', beeswax: 'Pszczeli', soyBeeswax: 'Sojowy z pszczelim', rapeseed: 'Rzepakowy', coconut: 'Kokosowy', blend: 'Mieszanka', other: 'Inny' },
    dimensions: 'Wymiary',
    dimensionsHint: 'Wysokość × szerokość × głębokość, np. 9 × 7 × 6 cm - kluczowe przy świecach-rzeźbach.',
    wick: 'Knot',
    wickHint: 'Np. bawełniany, drewniany',
    weightGrams: 'Gramatura (g)',
    burnTimeHours: 'Czas palenia (h, orientacyjnie)',
    container: 'Pojemnik',
    containerHint: 'Np. szkło bursztynowe z pokrywką',
    safety: 'Ostrzeżenia i informacje CLP',
    safetyHint: 'Zwroty H/P i alergeny z karty charakterystyki olejku zapachowego (wymóg prawny).',
    seo: 'SEO',
    seoTitle: 'Tytuł w Google (opcjonalnie)',
    seoDescription: 'Opis w Google (opcjonalnie)',
  },
  categories: {
    label: 'Kategorie',
    name: 'Nazwa kategorii',
    description: 'Opis kategorii',
    descriptionHint: 'Tekst nad listą produktów - ważny dla SEO (2-4 zdania).',
    parent: 'Kategoria nadrzędna (opcjonalnie)',
    blendsNote: 'Dopisz do opisu zachętę do „Gotowych kompozycji”',
    blendsNoteHint: 'Akapit „Nie możesz zdecydować się na konkretny zapach?” z linkiem do kategorii Gotowe kompozycje.',
    parentHint: 'Np. „Z wosku sojowego” w „Świece dekoracyjne”. Kategoria nadrzędna pokazuje też produkty swoich podkategorii. Tylko jeden poziom.',
    order: 'Kolejność',
    seo: 'SEO',
    seoTitle: 'Tytuł w Google (opcjonalnie)',
    seoTitleHint: 'Hasło, na które kategoria ma się wyświetlać, np. „Świece sojowe ręcznie robione”. Każda kategoria inne.',
    seoDescription: 'Opis w Google (opcjonalnie)',
  },
  settings: {
    label: 'Ustawienia sklepu',
    email: 'E-mail kontaktowy',
    defaultPrice: 'Cena domyślna produktu (zł)',
    defaultPriceHint: 'Obowiązuje dla każdego produktu bez własnej ceny - zmień tutaj, żeby zmienić cenę całego sklepu.',
    shippingLocker: 'Koszt wysyłki - Paczkomat InPost (zł)',
    shippingCourier: 'Koszt wysyłki - Kurier InPost (zł, puste = wyłączony)',
    freeShippingFrom: 'Darmowa wysyłka od (zł, puste = brak)',
    promo2plus1: 'Promocja 2+1',
    promo2plus1Hint: 'Przy 3 sztukach w koszyku najtańsza gratis (co trzecia sztuka).',
    scents: 'Zapachy do wyboru',
    scentsHint: 'Pierwszy na liście jest wybrany domyślnie. Nie dotyczy wosku pszczelego i świec z zaznaczonym „Bez wyboru zapachu”. Pusta lista = brak wyboru w całym sklepie.',
    scent: 'Zapach',
    fulfillmentDays: 'Czas realizacji (dni robocze)',
    fulfillmentDaysHint: 'Od zaksięgowania płatności do nadania paczki - pokazywany w regulaminie, na stronie dostawy, w koszyku i w zamówieniu.',
    bulkFulfillmentFrom: 'Większe zamówienie: powyżej ilu świec',
    bulkFulfillmentFromHint: 'Zamówienia z większą liczbą świec mają dłuższy czas realizacji (pole niżej).',
    bulkFulfillmentDays: 'Czas realizacji większego zamówienia (dni robocze)',
    bulkFulfillmentDaysHint: 'Najdłuższy termin nadania większego zamówienia - klient widzi go przed zapłatą (regulamin, koszyk, zamówienie). Zmiana = zmiana regulaminu (LEGAL_EFFECTIVE).',
    seasonal: 'Wystrój świąteczny',
    seasonalEnabled: 'Włączony',
    seasonalEnabledHint: 'Lampki, śnieg, gwiazdka przy logo i (jeśli zaznaczony niżej) pasek u góry strony.',
    seasonalBar: 'Pasek z życzeniami u góry strony',
    seasonalBarHint: 'Odznacz, żeby ukryć sam pasek, a zostawić resztę wystroju.',
    seasonalUntil: 'Do kiedy (włącznie)',
    seasonalUntilHint: 'Po tym dniu wystrój znika sam, nawet bez zmian w panelu. Puste = do wyłączenia ręcznie.',
    seasonalLastOrder: 'Ostatni dzień zamówień przed Wigilią',
    seasonalLastOrderHint: 'Pasek pokaże „Zamów do …, a paczka zdąży przed Wigilią”. Po tej dacie albo gdy puste - same życzenia.',
    seller: 'Sprzedawca (regulamin; imię i nazwisko także w polityce prywatności)',
    sellerName: 'Imię i nazwisko',
    sellerAddress: 'Adres (ulica, kod, miejscowość)',
    manufacturer: 'Dane producenta (GPSR - wyświetlane przy produktach)',
    manufacturerName: 'Nazwa producenta / firmy',
    manufacturerAddress: 'Adres',
    manufacturerContact: 'E-mail lub telefon do kontaktu',
  },
} as const;
