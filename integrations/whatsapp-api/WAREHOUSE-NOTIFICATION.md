# Warehouse arrival notification
Manual only. Uses existing gateway and tenant binding; no automation when warehouse is marked. In WhatsApp Manager create a **UTILITY** template named `soloflow_warehouse_arrival_v1`, language English (en), positional variables. Exact body:

Hello {{1}}, the products for invoice {{2}} have arrived at our warehouse. Open your dashboard to view your order status.

Examples: Customer, INV-1001. Add exactly one website URL button labeled Open Dashboard, dynamic URL `https://sourcing.center/c/{{1}}` (example: https://sourcing.center/c/abcdefghijklmnopqrstuv). Submit for Meta approval. The gateway checks status, category, body and URL before sending. No outbound test to actual customers. Verify first with a controlled consenting account after approval. If a send is ambiguous it remains locked, with no auto-retry. Accepted means Meta accepted, not proof of delivery.

## Image header rollout
The gateway prefers an approved Utility English (en) template named soloflow_warehouse_arrival_v2 with the exact same body and dynamic URL and an IMAGE header. If v1 has an approved IMAGE header it is also supported. If the approved v1 has no header, it sends the original text and dashboard button only. Upload the actual sample from https://sourcing.center/whatsapp-media/warehouse.jpg when creating the image template. No separate image message is sent and no unapproved template is used. Startup logs report readiness without sending to a customer.
