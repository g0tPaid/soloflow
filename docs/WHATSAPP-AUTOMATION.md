# WhatsApp automation

Customer and order messages sent as approved Meta utility templates through the existing WhatsApp backend
(`POST $WHATSAPP_API_URL` with `Authorization: Bearer $WHATSAPP_INTERNAL_API_KEY`, body
`{to, type:'template', name, language, components}`).

Settings: Settings > WhatsApp (OWNER/ADMIN). Every trigger is OFF by default.

## Rules
- Customers need the "agreed to WhatsApp updates" opt-in and a phone number that starts with `+` or `00` (digits 8-15). Local-format numbers are skipped, never guessed.
- Customer welcome fires only on a successful `POST /customers`; edits never do.
- Invoice created: non-draft sales invoices (on create, or when a draft first becomes non-draft). Payment receipt: when a payment brings the invoice to PAID. Warehouse arrival / QC completed: fulfillment status changes to those stages. Shipped: SHIPPED_INTERNATIONAL (or SHIPPED_TO_CHINA_CENTER for LOCAL shipping). Tracking added: a local or international tracking number is newly set or changed.
- Each event has a unique key, so repeated saves cannot queue it twice.
- Messages wait in the outbox as "Needs your OK" until an admin presses Send.
- Private link: the customer's existing `https://sourcing.center/c/<code>` link; created once if the customer has none. A legacy link whose token can't be rebuilt is never replaced; the message fails with `private_link_unavailable`. The link is resolved at send time and is not stored in the outbox or logged.

## Delivery
- Claimed atomically (QUEUED to SENDING), so two workers cannot send the same row.
- Retried automatically (30s, 2m, 8m, 32m, max 5 attempts) only when the request provably never reached the backend: connection refused, DNS failure, HTTP 429.
- Timeouts, connection resets, 5xx, redirects and a crash mid-send become AMBIGUOUS: never auto-retried. An admin can Resend after checking the chat.
- Other 4xx: FAILED, no retry.

## Templates (body parameters in the order listed; names/languages/parameters are editable in settings)
| Trigger | Default name | Parameters |
|---|---|---|
| customer_welcome | soloflow_customer_welcome | {{1}} name, {{2}} customer ID, {{3}} private link |
| invoice_created | soloflow_invoice_created | name, invoice number, total, private link |
| payment_received | soloflow_payment_receipt | name, invoice number, amount paid, private link |
| warehouse_arrival | soloflow_warehouse_arrival | name, invoice number |
| qc_completed | soloflow_qc_completed | name, invoice number, private link |
| shipped | soloflow_order_shipped | name, invoice number, carrier, tracking number |
| tracking_added | soloflow_tracking_added | name, invoice number, carrier, tracking number |

Customer ID is the dropshipper prefix+number, otherwise the customer's internal ID.

## Environments
Outside `NODE_ENV=production` (and in tests) a mock transport is used even if credentials are set; nothing is sent.
In production without `WHATSAPP_API_URL` (https) and `WHATSAPP_INTERNAL_API_KEY`, messages stay queued.
