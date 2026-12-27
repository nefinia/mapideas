# Learn private beta

Open index.html locally for a device-only preview with sample lessons and map. No network calls in file mode. The production version uses the existing Worker and D1. No public stars or links are created.

Before enabling on a staging Worker, configure LEARN_USER_ID as a private Worker secret matching the exact id in /api/me for the intended signed-in user. Missing configuration locks Learn. Configure existing login and DB bindings. Use a separate staging DB and verify that an unrelated sign-in is denied. The shared Anthropic budget applies to Explore. A topic alone goes to Claude. The map is a private revisioned JSON document capped at about 900 KB. Reload after external saves. There is no billing implementation.

For chat testing, sign in to the hosted site first. Add the canonical HTTPS origin plus /learn/mcp in the chat client's connector settings. Select OAuth with dynamic registration, public client authentication and S256 PKCE. The implementation accepts only the stable ChatGPT and Claude callback addresses. Clients requiring other redirect addresses, refresh tokens or confidential client authentication are unsupported. Grants expire after 24 hours. Connect in Learn revokes all grants. No automatic history import or chat reading.

Run node learn/test.mjs with Node 25. Verify client discovery, consent, save_lesson, private visibility and revocation against real clients on staging before production. Before a broader rollout, review OAuth with a maintained provider, add rate limits, multi-user isolation tests and better conflict resolution.
