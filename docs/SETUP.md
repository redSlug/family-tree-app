# Setup

Everything you need to run your own copy: the data format, running it on your computer, deploying it to Cloudflare, and the checks.

[← Back to the README](../README.md)

## The data

The data repo (private) holds:

| File | What it is |
|---|---|
| `family.json` | People, marriages, records (sources) with their pictures, the family sides, the site title, the welcome note on the Home page, the family's own places for the map, and route settings |
| `scopes.json` | The family sides a relative can be given (each sees only their side) |
| `history.json` | World events and yearly headlines for the timeline, map and journeys |

Record pictures stay out of git. The originals are kept privately; web-sized copies are made from them and uploaded to the private bucket.

A made-up example family in `test/fixtures/sample-family/` shows the format and is what the automated checks run against.

The Home page's welcome note lives in `family.json` under `views.welcome`, so no family text is kept in this repo. `text` is a list of paragraphs and `signedBy` is optional:

```json
"views": { "welcome": { "text": ["Hello, family.", "Second paragraph."], "signedBy": "Your name" } }
```


## Running it on your computer

Put the data repo next to this one (or point `DATA_DIR` at it), then:

```bash
npm install
npm run dev      # builds the full local copy of the data, then opens the app
npm run data     # rebuild the data after editing it
```

The local copy shows everything, living people included, and is for your computer only.


## Hosting (Cloudflare)

Everything is set up and deployed by GitHub Actions; nothing is deployed from a laptop.

- **Public Worker:** a landing page with a sign-in link. It has no access to any data.
- **Private Worker:** the app, the family data and the pictures, behind Google sign-in. It reads the data from a private bucket and works out each person's view on request.
- **Admin page** (`/admin`, admin only): approve people, choose which side they see, turn on photo uploads for them, and remove comments or photos.
- **Deploy** (Actions, "Deploy"): runs the checks, creates anything missing in Cloudflare (buckets, databases, the sign-in app and Google sign-in), applies database changes from `migrations/`, uploads changed data files, deploys both Workers and checks they answer. It runs on every push to `main` and when the data repo says its data changed.
- **Policy as code:** `config/access.json` (who may reach the site) and `migrations/` (database tables).

To deploy your own copy, set these in the repo's GitHub settings (Secrets and variables, Actions):

| Secret | What it is |
|---|---|
| `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` | Your Cloudflare account and a token allowed to manage Workers, R2, D1 and Access |
| `PUBLIC_NAME`, `PRIVATE_NAME`, `SUBDOMAIN` | Your two Worker names (for example `my-tree-public` and `my-tree-members`) and your workers.dev subdomain |
| `ADMIN_EMAIL` | The admin's Google address |
| `OAUTH_GOOGLE_CLIENT_ID`, `OAUTH_GOOGLE_CLIENT_SECRET` | Google sign-in for Cloudflare Access |
| `DATA_REPO_TOKEN` | A read-only token for your private data repo |

| Variable | What it does |
|---|---|
| `DEPLOY_ENABLED` | `true` to deploy on every push to `main` |
| `ACCESS_ENABLED` | `true` to turn on Google sign-in |
| `CONTRIBUTIONS` | `off`, `comments` (any approved relative can comment) or `on` (comments, and photos for people the admin allows) |

Set secrets with `pbpaste | gh secret set NAME` so a value never appears in a terminal or chat. Site names are kept as secrets so they never show in the (possibly public) logs.

New record pictures are uploaded with `bash scripts/publish-data.sh <picture names>`, run with your own Cloudflare login.


## Checks

```bash
npm run check    # TypeScript, app and Workers
npm run lint     # oxlint
npm test         # Worker, privacy and permission tests
npm run screens  # opens every page at phone and desktop width with the sample family and fails on layout bugs
```

The same checks run in GitHub Actions before every deploy.
