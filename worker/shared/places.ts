/**
 * The Places view's data: the data repo's locations.json, cut down to what one viewer may see. Pure code (no files, no Cloudflare APIs),
 * used by the private Worker for each view and by the local build.
 *
 * Rules (the same as for people and records):
 * - a visit is kept only if its person is someone this viewer may see in full (never a living person outside the admin view,
 *   never a name-only partner from the other family side);
 * - a piece of evidence or a document that points at a record is kept only if that record is in the viewer's tree, and its picture
 *   is that record's own picture (so the record's existing access rules apply);
 * - general photos of a place (captures of kind "place") go with the place; other captures (screenshots not linked to a record) are admin only;
 * - free text that names a person the viewer may not see is dropped;
 * - a place left with no visits is dropped.
 */
import type { GuideDoc, GuideEvidence, GuidePhoto, GuidePlace, GuideVisit, Person, Source } from '../../src/types';

export interface RawEvidence {
  id?: string | null;
  title?: string;
  type?: string;
  url?: string | null;
  image?: string | null;
  summary?: string;
  private?: boolean;
  containsLiving?: boolean;
}

export interface RawVisit {
  personId: string;
  person?: string;
  type?: string;
  date?: string | null;
  placeAsWritten?: string[];
  text?: string;
  evidence?: RawEvidence[];
  status?: string | null;
}

export interface RawLocation {
  id: string;
  name: string;
  state?: string;
  kind?: string;
  parent?: string | null;
  lat?: number | null;
  lon?: number | null;
  lookFor?: string;
  captures?: Array<{ file: string; shows?: string; kind?: string | null }> | null;
  googleMaps?: string;
  googleMapsIsExact?: boolean;
  /** Theme tags, e.g. 'native-american' */
  themes?: string[] | null;
  /** A short story per theme tag */
  themeNotes?: Record<string, string> | null;
  visits?: RawVisit[];
  documents?: Array<{ sourceId?: string; title?: string; type?: string; date?: string }>;
}

/** Theme tags are short lower-case words (e.g. native-american); anything else is dropped. */
const themes = (t: unknown): string[] => (Array.isArray(t) ? t.filter((x): x is string => typeof x === 'string' && /^[a-z][a-z-]{1,30}$/.test(x)) : []);

export interface LocationsFile {
  locations: RawLocation[];
}

/** A short, stable media name for a picture in the data repo (e.g. captures/x/y.png -> loc-1a2b3c4d5e6f7a8b). */
export function locMediaId(file: string): string {
  const fnv = (seed: number) => {
    let h = seed >>> 0;
    for (let i = 0; i < file.length; i++) {
      h ^= file.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).padStart(8, '0');
  };
  return `loc-${fnv(0x811c9dc5)}${fnv(0x01000193)}`;
}

/** Every picture in locations.json that is not a record's own picture: these are made into media/loc-*.webp by the build. */
export function locImages(file: LocationsFile | undefined): Array<{ id: string; image: string }> {
  const out = new Map<string, string>();
  for (const l of file?.locations ?? []) {
    for (const c of l.captures ?? []) if (c.file) out.set(locMediaId(c.file), c.file);
    for (const v of l.visits ?? []) for (const e of v.evidence ?? []) if (!e.id && e.image) out.set(locMediaId(e.image), e.image);
  }
  return [...out].map(([id, image]) => ({ id, image }));
}

const isUrl = (u?: string | null): u is string => !!u && /^https?:\/\//i.test(u);

export interface PlacesInput {
  /** People this viewer may see in full, by id (already decided by the view) */
  people: Map<string, Person>;
  /** The viewer's records, with src / thumb filled in where a picture exists */
  sources: Map<string, Source>;
  /** Names of the processed picture files that exist, e.g. "media/loc-1a2b.webp" */
  files: Set<string>;
  admin: boolean;
  /** Full names of people this viewer may not see; text naming any of them is left out */
  hiddenNames: string[];
}

export function placesFor(file: LocationsFile | undefined, input: PlacesInput): { places: GuidePlace[]; media: Set<string> } {
  const media = new Set<string>();
  const hidden = input.hiddenNames.map((n) => n.trim().toLowerCase()).filter((n) => n.length >= 5 && n.includes(' '));
  const clean = (t?: string | null) => {
    if (!t) return undefined;
    const low = t.toLowerCase();
    return hidden.some((n) => low.includes(n)) ? undefined : t;
  };
  const picture = (rel: string) => {
    const id = locMediaId(rel);
    const src = `media/${id}.webp`;
    const thumb = `media/${id}.thumb.webp`;
    if (!input.files.has(src)) return undefined;
    media.add(src);
    if (input.files.has(thumb)) media.add(thumb);
    return { src, thumb: input.files.has(thumb) ? thumb : src };
  };

  const places: GuidePlace[] = [];
  const seen = new Set<string>();
  for (const l of file?.locations ?? []) {
    // An id listed twice keeps its first entry.
    if (!l?.id || !l.name || seen.has(l.id)) continue;
    seen.add(l.id);

    const visits: GuideVisit[] = [];
    for (const v of l.visits ?? []) {
      const who = input.people.get(v.personId);
      if (!who) continue;
      const evidence: GuideEvidence[] = [];
      for (const e of v.evidence ?? []) {
        if (e.id) {
          // A record: only if the viewer has it, and then with the record's own title and picture.
          const s = input.sources.get(e.id);
          if (!s) continue;
          evidence.push({ id: s.id, title: s.title, type: s.type, summary: clean(e.summary), src: s.src, thumb: s.thumb });
          continue;
        }
        if (!input.admin && (e.private || e.containsLiving)) continue;
        const title = clean(e.title);
        if (!title) continue;
        const pic = e.image ? picture(e.image) : undefined;
        evidence.push({ title, type: e.type, url: isUrl(e.url) ? e.url : undefined, summary: clean(e.summary), ...pic });
      }
      visits.push({
        personId: who.id,
        person: who.name,
        type: v.type ?? 'other',
        date: v.date ?? undefined,
        placeAsWritten: (v.placeAsWritten ?? []).map((p) => clean(p)).filter((p): p is string => !!p),
        text: clean(v.text),
        status: clean(v.status),
        evidence,
      });
    }
    if (!visits.length) continue;

    const documents: GuideDoc[] = [];
    for (const d of l.documents ?? []) {
      const s = d.sourceId ? input.sources.get(d.sourceId) : undefined;
      if (!s) continue;
      documents.push({ sourceId: s.id, title: s.title, type: s.type, date: s.date, src: s.src, thumb: s.thumb });
    }

    const photos: GuidePhoto[] = [];
    for (const c of l.captures ?? []) {
      if (!c.file || (!input.admin && c.kind !== 'place')) continue;
      const shows = clean(c.shows);
      if (c.shows && !shows) continue;
      const pic = picture(c.file);
      if (pic) photos.push({ ...pic, shows, kind: c.kind ?? undefined });
    }

    places.push({
      id: l.id,
      name: l.name,
      state: l.state ?? '',
      kind: l.kind ?? 'place',
      parent: l.parent ?? undefined,
      lat: typeof l.lat === 'number' ? l.lat : undefined,
      lon: typeof l.lon === 'number' ? l.lon : undefined,
      lookFor: clean(l.lookFor),
      googleMaps: isUrl(l.googleMaps) ? l.googleMaps : undefined,
      googleMapsIsExact: !!l.googleMapsIsExact,
      visits,
      documents,
      photos,
      ...(themes(l.themes).length ? { themes: themes(l.themes) } : {}),
      ...(() => {
        // Notes only for the place's own tags, and run through the same hidden-name check as other text.
        const notes: Record<string, string> = {};
        for (const t of themes(l.themes)) {
          const n = l.themeNotes?.[t];
          const c = typeof n === 'string' ? clean(n) : undefined;
          if (c) notes[t] = c;
        }
        return Object.keys(notes).length ? { themeNotes: notes } : {};
      })(),
    });
  }
  return { places, media };
}
