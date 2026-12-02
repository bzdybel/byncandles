-- Koniec rezerwacji zapisany przy zamówieniu (zamiast stałej RESERVATION_MS liczonej od created_at):
-- pozwala skrócić rezerwację pod presją (worker/domain/order.ts → holdDuration) i jest jedynym warunkiem
-- „trzyma sztuki” w SQL (OrderStorage → ACTIVE_HOLDS) i w kodzie (holdsStock).
ALTER TABLE orders ADD COLUMN hold_until INTEGER;

-- Dotychczasowe zamówienia: jak dotąd 45 min od utworzenia (RESERVATION_MS = 2 700 000 ms).
UPDATE orders SET hold_until = created_at + 2700000 WHERE hold_until IS NULL;

-- Zapytania o aktywne rezerwacje idą od statusu i końca rezerwacji.
CREATE INDEX orders_hold ON orders (status, hold_until);
