# WB Soul Stats

Static dashboard for Whitechain SoulDrop. Open a Soul with `?soulid=21147`. Preferences are stored locally per site.

Serve locally with `python3 -m http.server 8080 -d public`. Run the offline tests with `node --test` on Node 22+. No build step.

The browser reads a single Whitechain block per refresh. The 30-day projections compound unclaimed rewards using the scheduled next rate. Both sites use the Cloudflare Pages Functions in functions/api for price and claimed totals.

Publish public/ to gh-pages and run `npx wrangler pages deploy public --project-name wbtsoulstats --branch main` from this directory for production Cloudflare Pages. The Cloudflare branch label is independent of Git. The previous Flutter source is archived on flutter-old.
