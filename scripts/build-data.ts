/**
 * Turns data/family.json (the single source of truth) into what the web app loads:
 *   public/data/tree.json  – people / unions / sources (redacted in "public" mode)
 *   public/media/*.webp    – web-sized images + thumbnails for the sources that are allowed
 *
 * Modes
 *   private (npm run dev / npm run data): everything, for use on this computer only.
 *   public  (npm run build):              living people redacted, private notes removed,
 *                                         private / living-containing images left out.
 *
 * Anything in public/ is copied into the deployed site, so public/media is wiped and
 * rebuilt on every run – nothing private can linger from a previous private run.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import type { OverlayOptions } from 'sharp';
import type { FamilyData, Person, Source, TreeData, Union } from '../src/types';
import { locImages, placesFor, type LocationsFile } from '../worker/shared/places';

const ROOT = process.cwd();
export const DATA_DIR = process.env.DATA_DIR ?? path.join(ROOT, 'data');
const DATA_FILE = path.join(DATA_DIR, 'family.json');
const OUT_DIR = path.join(ROOT, 'public', 'data');
const MEDIA_DIR = path.join(ROOT, 'public', 'media');
const CACHE_DIR = path.join(ROOT, '.cache', 'media');
/** Where the `images/...` paths in the data point: next to the data when it holds an images folder (CI, the data repo), else the project folder. */
export const IMAGES_ROOT = process.env.IMAGES_ROOT ?? (fs.existsSync(path.join(DATA_DIR, 'images')) ? DATA_DIR : ROOT);

type Mode = 'private' | 'public';

/** The data repo's short commit id, shown in Settings as the data build (undefined if the data folder is not a git checkout). */
function dataCommit(): string | undefined {
  try {
    return execFileSync('git', ['-C', DATA_DIR, 'rev-parse', '--short', 'HEAD'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() || undefined;
  } catch {
    return undefined;
  }
}

export function readFamily(): FamilyData {
  return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')) as FamilyData;
}

/** The data repo's places to visit (locations.json), if it has one. Its picture paths are relative to the data folder. */
export function readLocations(): LocationsFile | undefined {
  const file = path.join(DATA_DIR, 'locations.json');
  return fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, 'utf8')) as LocationsFile) : undefined;
}

/** The places' own pictures as stand-in sources (absolute paths), so makeImages turns them into media/loc-*.webp like any record. */
export function locationSources(locations: LocationsFile | undefined): Source[] {
  return locImages(locations).map(({ id, image }) => ({ id, image: path.resolve(DATA_DIR, image), title: '', type: 'other', people: [] }));
}

export function writeFamily(data: FamilyData): void {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2) + '\n');
}

export function redactPerson(p: Person): Person {
  return {
    id: p.id,
    name: 'Living relative',
    living: true,
    redacted: true,
    fatherId: p.fatherId,
    motherId: p.motherId,
  };
}

export function stripPrivate(p: Person): Person {
  const { privateNotes: _privateNotes, ...rest } = p;
  return rest;
}

export function warn(msg: string) {
  console.warn(`  ! ${msg}`);
}

export function validate(data: FamilyData) {
  const ids = new Set(data.people.map((p) => p.id));
  const sourceIds = new Set(data.sources.map((s) => s.id));
  const refSources = (where: string, list?: string[]) =>
    list?.forEach((s) => !sourceIds.has(s) && warn(`${where}: unknown source "${s}"`));
  for (const p of data.people) {
    for (const k of ['fatherId', 'motherId'] as const) {
      const v = p[k];
      if (v && !ids.has(v)) warn(`${p.id}.${k} -> unknown person "${v}"`);
    }
    refSources(`${p.id}.birth`, p.birth?.sources);
    refSources(`${p.id}.death`, p.death?.sources);
    p.facts?.forEach((f) => refSources(`${p.id}.facts`, f.sources));
  }
  for (const u of data.unions) {
    u.partners.forEach((x) => !ids.has(x) && warn(`union ${u.id}: unknown person "${x}"`));
    refSources(`union ${u.id}`, u.sources);
  }
  for (const s of data.sources) {
    s.people.forEach((x) => !ids.has(x) && warn(`source ${s.id}: unknown person "${x}"`));
  }
  if (!ids.has(data.defaultRoot)) warn(`defaultRoot "${data.defaultRoot}" not found`);
  if (!ids.has(data.publicDefaultRoot)) warn(`publicDefaultRoot "${data.publicDefaultRoot}" not found`);
}

export async function makeImages(sources: Source[], mediaDir = MEDIA_DIR): Promise<Source[]> {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.rmSync(mediaDir, { recursive: true, force: true });
  fs.mkdirSync(mediaDir, { recursive: true });

  const out: Source[] = [];
  for (const s of sources) {
    if (!s.image) {
      warn(`source ${s.id}: no image – skipped`);
      continue;
    }
    // resolve, not join: the places' pictures come with absolute paths into the data folder.
    const input = path.resolve(IMAGES_ROOT, s.image);
    if (!fs.existsSync(input)) {
      warn(`source ${s.id}: image not found (${path.basename(s.image)}) – skipped`);
      continue;
    }
    // Optional display crop (fractions of the original image). The original file is never changed,
    // and portraits are still cut from the uncropped original, so crops never move a face thumbnail.
    const tag =
      (s.crop ? '.c' + s.crop.map((n) => Math.round(n * 1000)).join('-') : '') +
      (s.cover?.length ? '.v' + createHash('md5').update(JSON.stringify(s.cover)).digest('hex').slice(0, 8) : '');
    const full = path.join(CACHE_DIR, `${s.id}${tag}.webp`);
    const thumb = path.join(CACHE_DIR, `${s.id}${tag}.thumb.webp`);
    const inputTime = fs.statSync(input).mtimeMs;
    const stale = (f: string) => !fs.existsSync(f) || fs.statSync(f).mtimeMs < inputTime;
    const base = async () => {
      let img = sharp(input).rotate();
      if (s.cover?.length) {
        // Paint over small overlays (e.g. hint badges) with the colour next to them. Fractions of the original.
        const buf = await img.png().toBuffer();
        const m = await sharp(buf).metadata();
        const W = m.width ?? 1;
        const H = m.height ?? 1;
        const layers: OverlayOptions[] = [];
        for (const [cx, cy, cw, ch, side] of s.cover) {
          const x = Math.round(cx * W);
          const y = Math.round(cy * H);
          const w = Math.max(1, Math.round(cw * W));
          const h = Math.max(1, Math.round(ch * H));
          const sx = Math.min(W - 3, Math.max(0, side === 'right' ? x + w + 2 : x - 5));
          const px = side.startsWith('#')
            ? Buffer.from(side.slice(1).match(/../g)!.map((h2) => parseInt(h2, 16)))
            : await sharp(buf)
                .extract({ left: sx, top: Math.min(H - h, y), width: 3, height: Math.min(h, H) })
                .resize(1, 1)
                .removeAlpha()
                .raw()
                .toBuffer();
          layers.push({
            input: await sharp({ create: { width: w, height: h, channels: 3, background: { r: px[0], g: px[1], b: px[2] } } })
              .png()
              .toBuffer(),
            left: x,
            top: y,
          });
        }
        img = sharp(await sharp(buf).composite(layers).png().toBuffer());
      }
      if (s.crop) {
        const meta = await sharp(await img.toBuffer()).metadata();
        const W = meta.width ?? 1;
        const H = meta.height ?? 1;
        const [cx, cy, cw, ch] = s.crop;
        const left = Math.max(0, Math.round(cx * W));
        const top = Math.max(0, Math.round(cy * H));
        img = sharp(await img.toBuffer()).extract({
          left,
          top,
          width: Math.min(W - left, Math.round(cw * W)),
          height: Math.min(H - top, Math.round(ch * H)),
        });
      }
      return img;
    };
    if (stale(full)) {
      await (await base()).resize({ width: 1800, withoutEnlargement: true }).webp({ quality: 80 }).toFile(full);
    }
    if (stale(thumb)) {
      await (await base()).resize({ width: 420, withoutEnlargement: true }).webp({ quality: 72 }).toFile(thumb);
    }
    fs.copyFileSync(full, path.join(mediaDir, `${s.id}.webp`));
    fs.copyFileSync(thumb, path.join(mediaDir, `${s.id}.thumb.webp`));
    // The picture's main colour and shape, so the page can hold its place (a solid box) while the picture loads on a slow connection.
    const tm = await sharp(thumb).metadata();
    const { dominant } = await sharp(thumb).stats();
    const color = `#${[dominant.r, dominant.g, dominant.b].map((c) => c.toString(16).padStart(2, '0')).join('')}`;
    const ratio = tm.width && tm.height ? Math.round((tm.width / tm.height) * 1000) / 1000 : undefined;
    out.push({ ...s, src: `media/${s.id}.webp`, thumb: `media/${s.id}.thumb.webp`, color, ratio });
  }
  return out;
}

export async function makePortraits(people: Person[], all: Source[], mediaDir = MEDIA_DIR): Promise<Person[]> {
  const out: Person[] = [];
  for (const p of people) {
    if (!p.portrait || p.redacted) {
      const { portrait: _drop, ...rest } = p;
      out.push(rest);
      continue;
    }
    const s = all.find((x) => x.id === p.portrait!.source);
    const input = s && path.join(IMAGES_ROOT, s.image);
    if (!input || !fs.existsSync(input)) {
      warn(`${p.id}: portrait source missing`);
      out.push(p);
      continue;
    }
    const meta = await sharp(input).metadata();
    const W = meta.width ?? 1;
    const H = meta.height ?? 1;
    const [cx, cy, cw, ch] = p.portrait.crop;
    const left = Math.max(0, Math.round(cx * W));
    const top = Math.max(0, Math.round(cy * H));
    const width = Math.min(W - left, Math.round(cw * W));
    const height = Math.min(H - top, Math.round(ch * H));
    await sharp(input)
      .extract({ left, top, width, height })
      .resize(320, 320, { fit: 'cover' })
      .webp({ quality: 80 })
      .toFile(path.join(mediaDir, `portrait-${p.id}.webp`));
    out.push({ ...p, portraitSrc: `media/portrait-${p.id}.webp` });
  }
  return out;
}

/**
 * What anyone but the admin may receive: living people redacted (with anonymous ids, because an id like "jane-doe"
 * would leak a name), private notes removed, private / living-containing sources left out.
 */
export function shareView(family: FamilyData) {
  const livingIds = new Set(family.people.filter((p) => p.living).map((p) => p.id));
  const alias = new Map<string, string>();
  [...livingIds].forEach((id, i) => alias.set(id, `living-${i + 1}`));
  const rid = (id?: string) => (id ? (alias.get(id) ?? id) : id);

  const people = family.people
    .map((p) => {
      const q = p.living ? redactPerson(p) : stripPrivate(p);
      return { ...q, id: rid(q.id)!, fatherId: rid(q.fatherId), motherId: rid(q.motherId) };
    })
    // Drop undefined keys so the JSON stays tidy
    .map((p) => JSON.parse(JSON.stringify(p)) as Person);
  const unions = family.unions.map((u) => {
    const partners = u.partners.map((x) => rid(x)!) as [string, string];
    return u.partners.some((x) => livingIds.has(x)) ? ({ id: u.id, partners } as Union) : { ...u, partners };
  });
  const sources = family.sources
    .filter((s) => !s.private && !s.containsLiving)
    .map((s) => ({ ...s, people: s.people.filter((id) => !livingIds.has(id)) }));
  return { people, unions, sources, rid, livingIds };
}

export async function buildData(mode: Mode): Promise<TreeData> {
  const family = readFamily();
  console.log(`Building ${mode} data (${family.people.length} people, ${family.sources.length} sources)`);
  validate(family);

  const livingIds = new Set(family.people.filter((p) => p.living).map((p) => p.id));

  let people: Person[] = family.people;
  let unions: Union[] = family.unions;
  let sources: Source[] = family.sources;

  let defaultRoot = family.defaultRoot;

  if (mode === 'public') {
    ({ people, unions, sources } = shareView(family));
    defaultRoot = family.publicDefaultRoot;
  }

  const locations = readLocations();
  const locIds = new Set(locationSources(locations).map((s) => s.id));
  const made = await makeImages([...sources, ...locationSources(locations)]);
  const withImages = made.filter((s) => !locIds.has(s.id));
  const files = new Set(made.filter((s) => locIds.has(s.id)).flatMap((s) => [s.src!, s.thumb!]));

  people = await makePortraits(people, family.sources);

  // Places to visit: the local copy shows everything; the public build uses the same rules as the server (worker/shared/places.ts).
  const shown = mode === 'private' ? people : people.filter((p) => !p.redacted && !p.generic);
  const shownIds = new Set(shown.map((p) => p.id));
  const guide = placesFor(locations, {
    people: new Map(shown.map((p) => [p.id, p])),
    sources: new Map(withImages.map((s) => [s.id, s])),
    files,
    admin: mode === 'private',
    hiddenNames: mode === 'private' ? [] : family.people.filter((p) => !p.generic && !shownIds.has(p.id)).map((p) => p.name),
  });

  const tree: TreeData = {
    title: family.title,
    defaultRoot,
    views: family.views,
    people,
    unions,
    sources: withImages,
    mode,
    generatedAt: new Date().toISOString(),
    dataBuild: dataCommit(),
    places: family.places,
    locations: guide.places,
  };

  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(path.join(OUT_DIR, 'tree.json'), JSON.stringify(tree));
  // The app fetches history at start-up, so it is served next to the tree rather than bundled into the code.
  fs.copyFileSync(path.join(DATA_DIR, 'history.json'), path.join(OUT_DIR, 'history.json'));
  const hidden = family.sources.length - withImages.length;
  console.log(
    `  -> public/data/tree.json, ${withImages.length} images` +
      `, ${guide.places.length} places to visit` +
      (mode === 'public' ? `, ${livingIds.size} living people redacted, ${hidden} images held back` : ''),
  );
  return tree;
}

// CLI: tsx scripts/build-data.ts --mode=private|public
if (process.argv[1]?.endsWith('build-data.ts')) {
  const arg = process.argv.find((a) => a.startsWith('--mode='))?.split('=')[1];
  const mode: Mode = arg === 'public' ? 'public' : 'private';
  buildData(mode).catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
