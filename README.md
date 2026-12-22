# Album Club 2027

Open Preview.html after running `node preview.mjs`. This standalone fictional sample resets on refresh. Open [the moodboard](docs/board.html) alongside it.

Use Node 24.2+ for `node local.mjs`. Visit http://127.0.0.1:4321 with demo keys A, B or C. Use separate browser profiles to simulate members. A chooses the first album. B and C can react. Use Archive to filter or download JSON and CSV. Demo writes stay in demo.sqlite.

Run `node --test` for SQLite and API checks. Run `node check.mjs must open` to filter [requirements](docs/requirements.csv). See [architecture and release plan](docs/architecture.md). Edit public/style.css for site-wide styles and icon.mjs for the mark. Run `node icon.mjs` to regenerate PNGs.

## Staging only

Use a free Worker and empty free D1 database. Replace the placeholder binding in wrangler.jsonc. Apply schema.sql to that database. Configure CLUB as a Worker secret containing a JSON array of three objects with name and key fields. Use unique private random keys of at least 32 bytes. Never use local demo keys. Keep the order fixed. Deploy only public/ as static assets alongside worker.mjs. Verify unauthorized reads fail, each selector can pick and exports match a fresh read. Review release gates before real use.
