-- 012: Dovizli (EUR/USD) odalarda TL (₺) ekstra tutarinin 1:1 dovize eklenmesini onle
ALTER TABLE public.reservations
  DROP COLUMN IF EXISTS remaining_balance;

ALTER TABLE public.reservations
  ADD COLUMN remaining_balance NUMERIC(10,2) GENERATED ALWAYS AS (
    CASE
      WHEN currency IN ('EUR', 'USD') THEN GREATEST(0, guest_paid_total - paid_amount)
      ELSE GREATEST(0, (guest_paid_total + folio_extras_total + late_checkout_fee) - paid_amount)
    END
  ) STORED;
