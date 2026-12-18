# Sourcing Center ChatGPT plugin — staged development

This branch implements only the internal read-only order data boundary. It does not expose an HTTP route, MCP server, or customer authentication endpoint. Do not deploy as a public plugin until the following requirements are implemented and tested.

## Initial tool contract

- list_my_orders(offset?: integer): paginated order numbers, payment/invoice status, fulfillment stage, carrier, international tracking number, last fulfillment event.
- get_my_order_status(order_number: string): same fields for a single order.
- Both tools are read-only. No customer ID, organization ID, phone number, bearer token or private dashboard URL is accepted as a tool argument.
- The server must derive the verified customer and organization from authenticated credentials on every call. Missing, expired, revoked or cross-tenant credentials must fail closed.
- Order number alone is never proof of ownership. Never return private link tokens, shipping addresses, supplier costs, raw customer records or staff notes.

## Authentication and deployment gates

1. Establish customer account linking through OAuth 2.1 authorization code flow with PKCE. Authenticate the customer in a first-party Sourcing Center page; verify ownership with an appropriate existing trusted channel. Staff login is not customer login. Resolve an unambiguous, active customer record in the configured Sourcing Center organization.
2. Implement short-lived audience-bound access tokens, refresh/revocation, OAuth discovery and protected resource metadata, redirect validation, consent and rate limits. Do not reuse a private dashboard bearer link as a ChatGPT access token.
3. Deploy an isolated authenticated MCP service on Railway using a supported MCP SDK and an HTTPS endpoint. Connect to the order reader through a secure internal boundary. Do not give the model arbitrary SQL access.
4. Add end-to-end tests for authentication, revoked customer access, expired and wrong-audience tokens, guessing another customer's order number, tenant isolation, and data minimization. The included unit tests only cover the query boundary; they do not validate OAuth or transport.
5. Test in ChatGPT with consenting test accounts. Then prepare a privacy policy, support contact, branding, developer identity verification and review submission. Public availability requires approval.

References:
- https://developers.openai.com/plugins/build/mcp-server
- https://developers.openai.com/plugins/build/auth
- https://developers.openai.com/plugins/deploy/submission

## Account-linking foundation added

The internal identity resolver checks the existing private dashboard credential only inside a future first-party authorization page and revalidates active customer and portal hash on every authenticated request. A separate trusted-channel verification step and explicit consent are still required before enabling account linking. The Redis-backed grant primitive uses exact preconfigured client, redirect and resource identifiers, S256 PKCE, two-minute one-time codes, and 15-minute read-only access tokens. It does not yet support refresh tokens, OAuth metadata, a consent page, public HTTP endpoints or MCP transport. Unit tests are staged but have not been executed. Keep the branch undeployed until the remaining release gates are met.


## Standalone service implementation

The service now has a browser-bound account consent flow with a private dashboard credential plus a one-time code delivered to the existing customer's email address, OAuth discovery and token endpoints, rotating refresh tokens, revocation, and a stateless JSON-RPC MCP HTTP endpoint. No existing API bootstrap or customer portal route is changed.

Deploy the branch only to a new Railway service, not the existing SoloFlow API or web service. Build from the repository root with `pnpm install --frozen-lockfile && pnpm --filter @flowbooks/database generate && pnpm --filter @flowbooks/database build && pnpm --filter @flowbooks/shared build && pnpm --filter @flowbooks/api build`. Start with `node apps/api/dist/chatgpt-plugin/main.js`. Health check: `/health`. MCP endpoint: `/mcp`.

### Required service configuration

- SOURCING_CHATGPT_ENABLED=true (enable only after test and security review)
- SOURCING_CHATGPT_PUBLIC_ORIGIN=https://chatgpt.sourcing.center (proposed domain; configure DNS and TLS first)
- SOURCING_CHATGPT_ORGANIZATION_ID (verify the actual Sourcing Center organization ID)
- SOURCING_CHATGPT_DATABASE_URL (dedicated read-only Postgres role; SELECT only on the columns required by customer, portal, invoice and fulfillment queries; never use the production database owner credential)
- SOURCING_CHATGPT_REDIS_URL (dedicated session-store Redis connection)
- SOURCING_CHATGPT_OTP_SECRET and SOURCING_CHATGPT_PROFILE_SECRET (separate, stable, cryptographically random secrets; do not put them in GitHub)
- SOURCING_CHATGPT_RESEND_API_KEY and SOURCING_CHATGPT_EMAIL_FROM (authorized verified transactional sender; do not share credentials in chat)

The first release requires the customer to have a current private link and an accessible email address already saved in SoloFlow. Customers without an email will require staff-assisted account verification; do not let users change the recipient email during OAuth. The authorization page is served on a Sourcing Center HTTPS subdomain. No private links, OTPs, portal hashes, addresses or customer database identifiers are returned to the model. The service verifies the fixed ChatGPT client metadata document and exact callback/resource; no arbitrary registration URLs are fetched.

The standalone MCP transport implements JSON-RPC over HTTP directly using existing Express dependencies. Confirm compatibility with MCP Inspector and ChatGPT developer mode; passing local unit tests does not establish protocol or public-review compliance. Test real Redis expiration/replay, actual database grants, browser consent, email delivery with a test customer, cross-customer isolation, client metadata and the full OAuth refresh flow before any customer launch. Do not use live customers as test accounts without consent. Confirm privacy policy, support details, and review requirements before submitting to OpenAI.

