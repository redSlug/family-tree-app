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


Pictures in stories and on the Home page are also set in `family.json`:

- A record with `"type": "place"` is a picture of a place or its time (an old photo, a map, a view today). Give it `credit` (who made it and its licence) and `link` (where it came from).
- Any birth, death or fact can have `"picture": { "source": "<record id>", "caption": "...", "background": "..." }`. The picture goes at the top of that story chapter. The caption should say in one sentence why the picture matters to that person. `background` is an optional note on what life was like there. Without a `picture`, a chapter shows the first family photo among its records.
- `views.home` picks the Home page photos by record id: `photos` (a short strip under the title), `cards` (a small photo on each "Ways to explore" card: `tree`, `stories`, `map`, `river`, `work`, `faith`) and `tours` (one picture and line per tour, by tour key such as `state:KY`). A record a viewer may not see is left out for them.

- A person can have `"nearby": [{ "year", "title", "text", "kind", "source", "links" }]`: a "Nearby in <year>" card beside the first chapter of that year, with a picture of the place and its time. `source` is a `place` record (its title is the caption, its `credit` and `link` say where it came from), `kind` is `then` (made at the time), `today` (a modern view) or `still` (it still stands), and `links` are the pages the facts come from.
- An event or headline in `history.json` can have `"picture": { "source", "caption", "url" }`, shown with it under "In the world". A `place` record with an empty `people` list goes to every family side.
- Every picture is a record in the family's own bucket: the app never loads pictures from other sites.

New pictures go online once with `bash scripts/publish-data.sh <record ids>` (see Hosting).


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
