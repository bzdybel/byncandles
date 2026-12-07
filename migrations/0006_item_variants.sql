-- Kolor i zapach wybrane przez klienta (świece z wyborem). Jeden wiersz na produkt zostaje - stan rezerwowany jest
-- per produkt; tutaj JSON [{"color": "...", "scent": "...", "qty": 2}, ...] z sumą qty równą quantity. NULL = bez wyboru.
ALTER TABLE order_items ADD COLUMN variants TEXT;
