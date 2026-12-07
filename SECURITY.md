# ForeverLink security

On GitHub, use **Security → Report a vulnerability** when private reporting is enabled. If that option is unavailable, open an issue asking a maintainer for a private contact channel. Share the affected revision, impact and a reproduction using synthetic data in the private report. Keep credentials and gameplay records private.

The companion reads local files. Treat your private configuration and state directory as sensitive and restrict access to your OS account. Keep Cloudflare consent, write and optional read keys separate. Use the exact OAuth callback supplied by your client. Keep the Worker origin restricted to the HTTPS hostname you control.

For a suspected exposure, stop the companion, revoke connected clients, rotate the relevant Worker secrets and update the local configuration. Clear OAuth KV records to invalidate existing OAuth grants when appropriate. Remove private Worker and local state if you no longer need it.
