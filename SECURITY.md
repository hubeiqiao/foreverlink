# ForeverLink security

On GitHub, use **Security → Report a vulnerability** when private reporting is enabled. If that option is unavailable, open an issue asking a maintainer for a private contact channel. Share the affected revision, impact and a reproduction using synthetic data in the private report. Keep credentials and gameplay records private.

The companion reads local files. Treat your private configuration and state directory as sensitive and restrict access to your OS account. Keep Cloudflare consent, write and optional read keys separate. Use the exact OAuth callback supplied by your client. Keep the Worker origin restricted to the HTTPS hostname you control.

In ForeverLink Cloud mode the companion serves **ForeverLink Pairing** on `127.0.0.1:47615` only. It answers requests addressed to that host, so a website cannot read it through DNS rebinding, and it mints codes only for requests from its own page. Anyone signed in to the same computer can open it, as they could read an unprotected configuration. A pairing code lasts 30 minutes and connects at most six assistants. Each connection shows its character on the consent page before access is allowed.

A linked browser carries a signed, HttpOnly, `SameSite=Lax` cookie for the Cloud origin. It lets that browser's own consent pages show the player's character with one **Allow** button and no code; it never routes another person's sign-in to the account. The authorization code still goes only to the registered callback of the app that started the flow, so a site that opens the consent page in a linked browser gains nothing. Links come from a one-time URL the companion requests with its upload token, or from a successful pairing code, never from a reviewer code. Unlinking, or deleting the account, ends a link.

For a suspected exposure, stop the companion, revoke connected clients, rotate the relevant Worker secrets and update the local configuration. Clear OAuth KV records to invalidate existing OAuth grants when appropriate. Remove private Worker and local state if you no longer need it.
