# family-tree

Private family-history app: React and TypeScript front end, Cloudflare Workers behind it. Setup and data format: `docs/SETUP.md`.

## Privacy

- This repo is public and holds no family information. People, records and photos live in the private `family-tree-data` repo (next to this one, or set `DATA_DIR`) and a private bucket.
- Never commit names, emails, site names, family data or photos. CI logs are public too.
- What a relative may see (living people, private records, family sides) is worked out on the server. Don't move those checks to the client.

## Commands

- `npm run dev` runs locally with the real data; `npm run data` rebuilds it.
- Before finishing a change: `npm run check`, `npm run lint`, `npm test`, `npm run privacy`.
- For layout changes, also run `npm run screens` on the sample family (see the "Screen check" step in `.github/workflows/ci.yml`).

## Git and deploys

- Commit and push finished, checked changes to `main` without asking.
- A push to `main` deploys when the repo variable `DEPLOY_ENABLED` is `true`.
- Deploys and Cloudflare changes go only through GitHub Actions. No local deploys or `wrangler login`, and no workflow may depend on a local machine.
