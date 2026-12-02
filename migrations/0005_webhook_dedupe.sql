-- Powiadomienia płatności (F1):
-- 1. Jedno podpisane powiadomienie = jeden wiersz. Klucz to podpis HotPay policzony przez Workera (obejmuje kwotę,
--    ID płatności, ID zamówienia i status), więc powtórzenia tylko zwiększają licznik - także te odtworzone przez kogoś,
--    kto zdobył prawdziwe, podpisane powiadomienie.
-- 2. Indeksy pod usuwanie starych wpisów (cron raz na dobę) - bez nich każde przejście czytałoby całe tabele.
-- 3. Usunięcie odrzuconych powiadomień zapisanych przed poprawką - to treści od atakujących, nie od HotPay.
ALTER TABLE webhook_events ADD COLUMN dedupe_key TEXT;
ALTER TABLE webhook_events ADD COLUMN repeat_count INTEGER NOT NULL DEFAULT 1;
ALTER TABLE webhook_events ADD COLUMN last_received_at INTEGER;
CREATE UNIQUE INDEX webhook_events_dedupe ON webhook_events (dedupe_key);  -- NULL (stare wiersze) się nie zderzają
CREATE INDEX webhook_events_received ON webhook_events (received_at);
CREATE INDEX order_events_created ON order_events (created_at);

DELETE FROM webhook_events WHERE signature_valid = 0;
DELETE FROM order_events WHERE type = 'webhook_rejected';
