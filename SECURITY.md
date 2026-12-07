# ForeverLink security

Use your repository host’s private vulnerability-reporting feature when available. If it is unavailable, open a public issue asking for a private contact channel and leave out the technical details until a maintainer responds. Include the affected revision, impact, and a reproduction with synthetic data in the private report. Keep credentials and gameplay records out of reports.

The companion reads local files. Treat your private configuration and state directory as sensitive and restrict access to your OS account. Keep Cloudflare consent, write and optional read keys separate. Use the exact OAuth callback supplied by your client. Keep the Worker origin restricted to the HTTPS hostname you control.

For a suspected exposure, stop the companion, revoke connected clients, rotate the relevant Worker secrets and update the local configuration. Clear OAuth KV records to invalidate existing OAuth grants when appropriate. Remove private Worker and local state if you no longer need it.
