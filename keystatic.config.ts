import { collection, config, fields, singleton } from '@keystatic/core';

/**
 * Panel treści dla Natalii - /keystatic
 * Lokalnie: storage 'local' (zapis do plików). Produkcja (logowanie GitHub) - osobny etap.
 */
export default config({
  storage: { kind: 'local' },
  locale: 'pl-PL',
  ui: {
    brand: { name: 'by N. candles' },
    navigation: {
      Sklep: ['products', 'categories'],
      Ustawienia: ['settings'],
    },
  },

  collections: {
    products: collection({
      label: 'Produkty',
      slugField: 'name',
      path: 'src/content/products/*',
      format: { data: 'yaml' },
      columns: ['name', 'category', 'status'],
      schema: {
        name: fields.slug({
          name: { label: 'Nazwa produktu', validation: { isRequired: true, length: { max: 80 } } },
          slug: { label: 'Adres URL', description: 'Np. swieca-sojowa-wanilia - pojawi się w /sklep/…' },
        }),
        status: fields.select({
          label: 'Status',
          options: [
            { label: 'Dostępny', value: 'available' },
            { label: 'Wkrótce', value: 'comingSoon' },
            { label: 'Wyprzedany', value: 'soldOut' },
            { label: 'Ukryty (niewidoczny na stronie)', value: 'hidden' },
          ],
          defaultValue: 'hidden',
        }),
        featured: fields.checkbox({ label: 'Pokaż na stronie głównej', defaultValue: false }),
        category: fields.relationship({ label: 'Kategoria', collection: 'categories' }),
        price: fields.number({
          label: 'Cena (zł)',
          description: 'Zostaw puste, żeby użyć ceny domyślnej z Ustawień sklepu.',
          step: 0.01,
          validation: { min: 0 },
        }),
        salePrice: fields.number({
          label: 'Cena promocyjna (zł)',
          description: 'Zostaw puste, jeśli brak promocji.',
          step: 0.01,
          validation: { min: 0 },
        }),
        lowestPrice30Days: fields.number({
          label: 'Najniższa cena z 30 dni przed promocją (zł)',
          description: 'Wymagane przy promocji (dyrektywa Omnibus).',
          step: 0.01,
          validation: { min: 0 },
        }),
        stock: fields.integer({
          label: 'Stan magazynowy (szt.)',
          description:
            'Ile sztuk łącznie wystawiasz do sprzedaży. Sprzedaż w sklepie odejmuje się automatycznie - nie zmniejszaj tej liczby po zamówieniu. Gdy dorobisz nowe sztuki, DODAJ je do tej liczby (np. było 5, dorobiłaś 3 → wpisz 8). Sprzedałaś poza sklepem (np. na Instagramie)? Wtedy odejmij.',
          defaultValue: 0,
          validation: { min: 0 },
        }),
        shortDescription: fields.text({
          label: 'Krótki opis',
          description: 'Do 160 znaków - wyświetlany w Google i na liście produktów.',
          validation: { isRequired: true, length: { max: 160 } },
        }),
        description: fields.text({
          label: 'Pełny opis',
          description: 'Akapity oddzielaj pustą linią.',
          multiline: true,
        }),
        images: fields.array(
          fields.object({
            image: fields.image({
              label: 'Zdjęcie',
              directory: 'src/assets/products',
              publicPath: '../../assets/products/',
              validation: { isRequired: true },
            }),
            alt: fields.text({
              label: 'Opis zdjęcia (alt)',
              description: 'Co widać na zdjęciu - ważne dla Google i osób niewidomych.',
              validation: { isRequired: true },
            }),
          }),
          {
            label: 'Zdjęcia',
            description: 'Pierwsze zdjęcie jest główne.',
            itemLabel: (p) => p.fields.alt.value || 'Zdjęcie',
            validation: { length: { min: 1 } },
          },
        ),
        scent: fields.object(
          {
            topNotes: fields.text({ label: 'Nuty głowy' }),
            heartNotes: fields.text({ label: 'Nuty serca' }),
            baseNotes: fields.text({ label: 'Nuty bazy' }),
          },
          { label: 'Kompozycja zapachowa' },
        ),
        details: fields.object(
          {
            wax: fields.select({
              label: 'Wosk',
              options: [
                { label: 'Sojowy', value: 'soy' },
                { label: 'Pszczeli', value: 'beeswax' },
                { label: 'Sojowy z pszczelim', value: 'soyBeeswax' },
                { label: 'Rzepakowy', value: 'rapeseed' },
                { label: 'Kokosowy', value: 'coconut' },
                { label: 'Mieszanka', value: 'blend' },
                { label: 'Inny', value: 'other' },
              ],
              defaultValue: 'soy',
            }),
            dimensions: fields.text({
              label: 'Wymiary',
              description: 'Wysokość × szerokość × głębokość, np. 9 × 7 × 6 cm - kluczowe przy świecach-rzeźbach.',
            }),
            wick: fields.text({ label: 'Knot', description: 'Np. bawełniany, drewniany' }),
            weightGrams: fields.integer({ label: 'Gramatura (g)', validation: { min: 0 } }),
            burnTimeHours: fields.integer({ label: 'Czas palenia (h, orientacyjnie)', validation: { min: 0 } }),
            container: fields.text({ label: 'Pojemnik', description: 'Np. szkło bursztynowe z pokrywką' }),
          },
          { label: 'Szczegóły' },
        ),
        safety: fields.text({
          label: 'Ostrzeżenia i informacje CLP',
          description: 'Zwroty H/P i alergeny z karty charakterystyki olejku zapachowego (wymóg prawny).',
          multiline: true,
        }),
        seo: fields.object(
          {
            title: fields.text({ label: 'Tytuł w Google (opcjonalnie)', validation: { length: { max: 60 } } }),
            description: fields.text({ label: 'Opis w Google (opcjonalnie)', validation: { length: { max: 160 } } }),
          },
          { label: 'SEO' },
        ),
      },
    }),

    categories: collection({
      label: 'Kategorie',
      slugField: 'name',
      path: 'src/content/categories/*',
      format: { data: 'yaml' },
      schema: {
        name: fields.slug({ name: { label: 'Nazwa kategorii', validation: { isRequired: true } } }),
        description: fields.text({
          label: 'Opis kategorii',
          description: 'Tekst nad listą produktów - ważny dla SEO (2-4 zdania).',
          multiline: true,
        }),
        order: fields.integer({ label: 'Kolejność', defaultValue: 0 }),
      },
    }),
  },

  singletons: {
    settings: singleton({
      label: 'Ustawienia sklepu',
      path: 'src/content/settings',
      format: { data: 'yaml' },
      schema: {
        email: fields.text({ label: 'E-mail kontaktowy' }),
        defaultPrice: fields.number({
          label: 'Cena domyślna produktu (zł)',
          description: 'Obowiązuje dla każdego produktu bez własnej ceny - zmień tutaj, żeby zmienić cenę całego sklepu.',
          step: 0.01,
        }),
        shippingLocker: fields.number({ label: 'Koszt wysyłki - Paczkomat InPost (zł)', step: 0.01, defaultValue: 0 }),
        shippingCourier: fields.number({ label: 'Koszt wysyłki - Kurier InPost (zł, puste = wyłączony)', step: 0.01 }),
        freeShippingFrom: fields.number({ label: 'Darmowa wysyłka od (zł, puste = brak)', step: 0.01 }),
        promo2plus1: fields.checkbox({
          label: 'Promocja 2+1',
          description: 'Przy 3 sztukach w koszyku najtańsza gratis (co trzecia sztuka).',
          defaultValue: false,
        }),
        fulfillmentDays: fields.integer({
          label: 'Czas realizacji (dni robocze)',
          description: 'Od zaksięgowania płatności do nadania paczki - pokazywany w regulaminie i na stronie dostawy.',
          defaultValue: 3,
        }),
        seller: fields.object(
          {
            name: fields.text({ label: 'Imię i nazwisko', validation: { isRequired: true } }),
            address: fields.text({ label: 'Adres (ulica, kod, miejscowość)', validation: { isRequired: true } }),
          },
          { label: 'Sprzedawca (regulamin, polityka prywatności, strona kontaktu)' },
        ),
        manufacturer: fields.object(
          {
            name: fields.text({ label: 'Nazwa producenta / firmy' }),
            address: fields.text({ label: 'Adres', multiline: true }),
            contact: fields.text({ label: 'E-mail lub telefon do kontaktu' }),
          },
          { label: 'Dane producenta (GPSR - wyświetlane przy produktach)' },
        ),
      },
    }),
  },
});
