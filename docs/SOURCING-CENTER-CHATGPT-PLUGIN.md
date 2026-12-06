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
