# Album Club 2027

[Feature map](docs/progress.md) · [Pick up a task](docs/workflow.md) · Run `node project.mjs build` after editing [requirements.json](docs/requirements.json) or changing a tested input. The CSV, map and verification snapshot are generated. Use `node project.mjs status --json` for this checkout.

Open Preview.html after running `node preview.mjs`. This standalone fictional sample resets on refresh. Open [the moodboard](docs/board.html) alongside it.

Use Node 24.2+ for `node local.mjs`. Visit http://127.0.0.1:4321 with demo keys A, B or C. Use separate browser profiles to simulate members. A chooses the first album. B and C can react. Use Archive to filter or download JSON and CSV. Demo writes stay in demo.sqlite.

Run `node --test` for SQLite and API checks. Run `node check.mjs must open` to filter [requirements](docs/requirements.csv). See [architecture and release plan](docs/architecture.md). Edit public/style.css for site-wide styles and icon.mjs for the mark. Run `node icon.mjs` to regenerate PNGs.

## Staging only

Use a free Worker and empty free D1 database. Replace the placeholder binding in wrangler.jsonc. Apply schema.sql to that database. Configure CLUB as a Worker secret containing a JSON array of three objects with name and key fields. Use unique private random keys of at least 32 bytes. Never use local demo keys. Keep the order fixed. Deploy only public/ as static assets alongside worker.mjs. Verify unauthorized reads fail, each selector can pick and exports match a fresh read. Review release gates before real use.

## Sleeve revision

Use the first member to change assignment and theme. Click the selector name or theme tile. Edit album includes a file picker. Reapply schema.sql before updating an existing database. The standalone demo is week two, with fictional data and memory-only edits. JSON embeds images. Leave Preview.html at the root alongside docs/ and public/ when viewing the board. Automated tests cover the API and a simulated demo DOM. Browser layout, Safari upload and deployed D1 checks are pending.
