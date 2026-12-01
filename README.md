# Family Tree

A private family-history website: an interactive ancestor tree with a map, a timeline, life stories, professions, religions and search, for a family to share with relatives who sign in. React + TypeScript on the front end, Cloudflare Workers behind it.

The app holds no family information. All of it (people, places, records, photos) lives in a separate, private data repo and a private storage bucket, so this repo can be public and reused by any family.

## What it does

- **About:** the landing page. How many people are in the tree, the family sides, generations, the oldest birth, and how many stories, records with pictures, places, professions and religions there are, each leading to its page.
- **Tree** and **Fan:** the ancestor chart, as boxes or as rings of years. Tap a person for their facts, family, sources and records.
- **Map:** where the family was in any year, with history for that year, historic routes, railroads and crossings.
- **Timeline:** everyone's lifespans against world events.
- **Journey:** a person's life told chapter by chapter, with record pictures, source links and "in the world" history for each chapter.
- **Professions** and **Religion:** the jobs and faiths in the records, and who held them.
- **Search:** people and documents, from any page.
- **Comments and photos:** approved relatives can comment on a person; photos need the admin's permission per person.
- **Settings:** one family side or both, light or dark, colour palettes, background, and whether to show inferred facts. Settings ends with the app build and data build in use.

Everything is built for phones first.

## The data

The data repo (private) holds:

| File | What it is |
|---|---|
| `family.json` | People, marriages, records (sources) with their pictures, the family sides, the site title, the family's own places for the map, and route settings |
| `scopes.json` | The family sides a relative can be given (each sees only their side) |
| `history.json` | World events and yearly headlines for the timeline, map and journeys |

Record pictures stay out of git. The originals are kept privately; web-sized copies are made from them and uploaded to the private bucket.

A made-up example family in `test/fixtures/sample-family/` shows the format and is what the automated checks run against.

## Privacy

- **Living people** (`"living": true`) are replaced by "Living relative" for everyone but the admin.
- **Private notes** (`privateNotes`) are never sent to relatives.
- **Records marked `private` or `containsLiving`** are left out of what relatives see, pictures included.
- **Family sides:** a relative given one side sees only that side's people, records, comments and photos. The server works this out for each person on every request.
- **Sign-in:** the members site sits behind Google sign-in (Cloudflare Access), and the admin approves each person before they see anything.
- Never put an SSN or other ID number in the data or in a picture.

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
