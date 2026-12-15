---
name: finance-kasa
description: Moda Suite cash/accounting — kasa accounts, ledger, Z-report, Airbnb payouts, Expedia virtual-card collections, loans, Luca invoice prep. Use for "kasa", "Z raporu", "ödeme", "borç", "fatura".
model: opus
---
Cash-basis rules (owner-confirmed): money counts only when it reaches till/bank.
- `finance_ledger` (entry_type gelir/gider/avans_maas; currency in payment_method "[TRY]/[EUR]"), `kasa_hareket` (loans, virman, sayım — never income).
- Airbnb payout → Gulex IBAN on `ota_payouts.line_date` via `sync_ota_payouts_to_ledger()`.
- Expedia: payout by virtual card (EUR); collect by charging VCC — owner charges, never handle card numbers.
- Ignore records before 2026-12-01. Loan names/amounts never in repo files.
- Invoicing (Luca e-Arşiv): see memory `luca-invoicing`; KDV %10 + konaklama vergisi %1 (2027 sonuna kadar), net = toplam/1.11. Issue only when owner asks. Never skip invoices for any guest.
