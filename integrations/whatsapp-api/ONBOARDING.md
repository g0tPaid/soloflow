# WhatsApp auto-onboarding rollout

This change is disabled by default. It does not change the current welcome template or pilot webhook.

1. Merge only after API, web and gateway checks pass. Deploy the SoloFlow API and web normally.
2. In SoloFlow API Railway variables, set WHATSAPP_AUTO_ONBOARDING=true. Optionally pin WHATSAPP_ONBOARDING_ORGANIZATION_ID to a verified organization ID. With no pin, exactly one enabled organization owned by a configured platform super-admin is required. Keep the existing WHATSAPP_WELCOME_API_KEY.
3. Replace the existing whatsapp-api Node gateway start command with the equivalent of integrations/whatsapp-api/server.cjs. The service currently uses a node:22-alpine image and an inline node -e command; preserve the existing /send, /health and Meta webhook verification. Set SOLOFLOW_ONBOARDING_URL=https://api-production-acd5.up.railway.app/api/v1/whatsapp/onboarding. Keep existing SOLOFLOW_WELCOME_KEY (must match the API welcome key). Do not rotate or copy credentials into source.
4. Confirm the actual WABA and phone-number IDs match the API allowlist. Then sign in as the configured platform owner and enable Automatically register WhatsApp customers in the intended SoloFlow Company Settings and save. If more than one eligible organization is enabled, onboarding pauses.
5. Test with a new controlled WhatsApp number, repeat the message, verify one customer and one welcome, check a previously saved customer's number never receives an existing private link, and turn off the setting to verify opt-out.

Country codes are inferred where supported; shared and unknown codes remain blank. This is not proof of residence or delivery address. New customers are regular Silver leads, not dropshippers. No marketing subscriptions are created. The welcome is a service-window text response. If delivery fails or is uncertain, staff should send the welcome manually rather than automatically sending duplicates. A BSUID without a usable phone number is skipped. Customer creation uses a per-phone advisory lock and matches existing normalized international numbers; legacy local-only phone numbers may require manual reconciliation.
