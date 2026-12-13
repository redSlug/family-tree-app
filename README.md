# Family Tree

**A private family-history app that puts your ancestors on a map and a timeline, next to the history they lived through.**

[Read the story](https://www.bradleydettmer.me/blog/searching-for-morningstar) · [Watch the video tour](https://images.bradleydettmer.me/blog/family-tree-tour-1.mp4)

| Tree | Map | Timeline |
|:---:|:---:|:---:|
| <img src="https://images.bradleydettmer.me/projects/family-tree-app-tree.png" width="280"> | <img src="https://images.bradleydettmer.me/projects/family-tree-app-map.png" width="280"> | <img src="https://images.bradleydettmer.me/projects/family-tree-app-timeline.png" width="280"> |
| Ancestors as boxes, colored by family side | Where the family was in any year | Lifespans next to world events |

I built this to find out more about my family's oral history. It is for sharing with relatives who sign in. It is mobile friendly: built phones first and tested on Android and iOS. React and TypeScript on the front end, Cloudflare Workers behind it. It currently runs on Cloudflare's free tier.

## What you can do

| Menu | What it does |
|---|---|
| **Home** | A welcome from whoever built the site, the people with the fullest stories, a way into every part of the site, and the tours. |
| **Family tree** (Tree and Fan) | Browse ancestors as boxes or as rings of years. Tap a person for facts, family, sources and records, and copy a link to their page. |
| **Stories** | Read a person's life chapter by chapter, with record pictures and "in the world" history. |
| **Where & when** (Map and Timeline) | See where the family was in any year, with history, routes, railroads and crossings, or press Play to watch them move. Compare everyone's lifespans with world events. |
| **Explore** (Places to visit, Work and Faith) | Tours of the places in the records, with Google Maps routes and printable guides. The jobs and faiths in the records, and who held them. Parts with no data are left out. |
| **Find a person** | Find people and documents from any page. |
| **Comments and photos** | Approved relatives can comment on a person. Photos need the admin's permission. |
| **Settings** | Show one family side or both, light or dark, colour palettes, and inferred facts. |

## Your family's information stays private

The app holds no family information, so this repo can be public and reused by any family. People, places, records and photos live in a separate private data repo and a private storage bucket.

<details>
<summary>How relatives are kept to their own side</summary>

- **Living people** (`"living": true`) are replaced by "Living relative" for everyone but the admin.
- **Private notes** (`privateNotes`) are never sent to relatives.
- **Records marked `private` or `containsLiving`** are left out of what relatives see, pictures included.
- **Family sides:** a relative given one side sees only that side's people, records, comments and photos. The server works this out for each person on every request.
- **Sign-in:** the members site sits behind Google sign-in (Cloudflare Access), and the admin approves each person before they see anything.
- Never put an SSN or other ID number in the data or in a picture.

</details>

## Try it

```bash
npm install
npm run dev
```

Put your private data repo next to this one first (or point `DATA_DIR` at it). A made-up example family in `test/fixtures/sample-family/` shows the format.

## Docs

- [Setup guide](docs/SETUP.md): the data format, running locally, deploying to Cloudflare, and the checks.
