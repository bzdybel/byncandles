-- Kod rabatowy podany przez klienta (po normalizacji: wielkie litery). NULL = bez kodu.
-- Rabat z kodu jest wliczony w kolumnę discount (razem z promocją 2+1).
ALTER TABLE orders ADD COLUMN promo_code TEXT;
