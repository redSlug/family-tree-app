/**
 * Everything the Time River, map and Journey views know about a person's life,
 * derived from family.json: dated events, where each happened, and the sources behind them.
 */
import { locate, type Loc } from './geo';
import { LINE_COLORS, ROOT_COLOR } from './layout';
import type { Index } from './lib';
import type { ChapterPicture, Person, Source, TreeData } from './types';

export type EventKind =
  | 'birth'
  | 'marriage'
  | 'residence'
  | 'occupation'
  | 'military'
  | 'education'
  | 'immigration'
  | 'burial'
  | 'death'
  | 'other';

export interface LifeEvent {
  year: number;
  kind: EventKind;
  /** Short heading, e.g. "Born", "Married Jane Doe" */
  title: string;
  text?: string;
  date?: string;
  place?: string;
  loc?: Loc;
  sources: Source[];
  /** Web pages that back this event up */
  links?: Array<{ label: string; url: string }>;
  /** Background about the world around them, not a record about them */
  context?: boolean;
  /** The picture at the top of the chapter: the one chosen in the data, else the first family photo among its records */
  picture?: { source: Source; caption: string; background?: string };
}

export interface Life {
  person: Person;
  events: LifeEvent[];
  /** First and last year on the timeline */
  start: number;
  end: number;
  /** Birth year known? */
  hasBirth: boolean;
  /** End year is an estimate (no death date recorded) */
  openEnd: boolean;
}

export interface Side {
  /** Position in the data's views.sides list (stays fixed when a scoped tree leaves one side out) */
  index: number;
  label: string;
  color: string;
  ids: Set<string>;
}

export function yearNum(date?: string): number | undefined {
  const m = date?.match(/\d{4}/);
  return m ? Number(m[0]) : undefined;
}

const FACT_TITLES: Record<string, string> = {
  residence: 'Where they lived',
  occupation: 'At work',
  military: 'Military',
  education: 'School',
  immigration: 'On the move',
  burial: 'Laid to rest',
  other: 'A moment in the records',
};

function sourcesFrom(index: Index, ids?: string[]): Source[] {
  return (ids ?? []).map((id) => index.sourceById.get(id)).filter((s): s is Source => !!s && !!s.src);
}

/** The chapter's picture: the one named in the data if this viewer may see it, else the first photo or place picture among its records. */
function pictureOf(index: Index, chosen: ChapterPicture | undefined, sources: Source[]): LifeEvent['picture'] {
  const pick = chosen && index.sourceById.get(chosen.source);
  if (pick?.src) return { source: pick, caption: chosen!.caption, background: chosen!.background };
  const photo = sources.find((s) => s.type === 'photo' || s.type === 'place');
  return photo ? { source: photo, caption: photo.title } : undefined;
}

function partnerName(index: Index, personId: string, partnerIds: string[]): string {
  const other = partnerIds.find((id) => id !== personId);
  const p = other ? index.byId.get(other) : undefined;
  return p && !p.redacted ? p.name : 'a living relative';
}

export function lifeEvents(p: Person, index: Index): LifeEvent[] {
  const out: LifeEvent[] = [];
  const by = yearNum(p.birth?.date);
  if (by) {
    out.push({
      year: by,
      kind: 'birth',
      title: 'Born',
      text: p.birth?.note,
      date: p.birth?.date,
      place: p.birth?.place,
      loc: locate(p.birth?.place, p.birth?.state),
      sources: sourcesFrom(index, p.birth?.sources),
      picture: pictureOf(index, p.birth?.picture, sourcesFrom(index, p.birth?.sources)),
    });
  }
  for (const f of p.facts ?? []) {
    const y = yearNum(f.date);
    if (!y) continue;
    out.push({
      year: y,
      kind: f.type,
      title: (f.title ?? FACT_TITLES[f.type] ?? FACT_TITLES.other) + (f.inferred ? ' (inferred)' : ''),
      text: f.inferred && f.basis ? `${f.text} How I got there: ${f.basis}` : f.text,
      date: f.date,
      place: f.place,
      loc: f.context ? undefined : locate(f.place), // background is not a place they lived
      sources: sourcesFrom(index, f.sources),
      links: f.links,
      context: f.context,
      picture: pictureOf(index, f.picture, sourcesFrom(index, f.sources)),
    });
  }
  for (const u of index.unionsOf.get(p.id) ?? []) {
    const y = yearNum(u.date);
    if (!y) continue;
    out.push({
      year: y,
      kind: 'marriage',
      title: `Married ${partnerName(index, p.id, u.partners)}`,
      text: u.note,
      date: u.date,
      place: u.place,
      loc: locate(u.place),
      sources: sourcesFrom(index, u.sources),
    });
  }
  const dy = yearNum(p.death?.date);
  if (dy) {
    out.push({
      year: dy,
      kind: 'death',
      title: 'Died',
      text: p.death?.note,
      date: p.death?.date,
      place: p.death?.place,
      loc: locate(p.death?.place, p.death?.state),
      sources: sourcesFrom(index, p.death?.sources),
      picture: pictureOf(index, p.death?.picture, sourcesFrom(index, p.death?.sources)),
    });
  }
  const rank = (e: LifeEvent) => (e.kind === 'birth' ? 0 : e.kind === 'death' || e.kind === 'burial' ? 2 : 1);
  return out.sort((a, b) => a.year - b.year || rank(a) - rank(b));
}

/** One entry per deceased person who has at least one dated event. */
/** A life is offered as a story once it has at least this many chapters (graves and burials do not count). Birth-and-death-only lives are left out. */
export const STORY_MIN_CHAPTERS = 3;
export const isStory = (l: Life) => l.events.filter((e) => e.kind !== 'burial').length >= STORY_MIN_CHAPTERS;

export function buildLives(data: TreeData, index: Index): Life[] {
  const lives: Life[] = [];
  for (const p of data.people) {
    if (p.living || p.redacted) continue;
    const events = lifeEvents(p, index);
    const by = yearNum(p.birth?.date);
    const dy = yearNum(p.death?.date);
    if (!events.length && !by) continue;
    const first = events[0]?.year;
    const last = events[events.length - 1]?.year;
    const start = by ?? first;
    if (!start) continue;
    let end = dy;
    let openEnd = false;
    if (!end || end < start) {
      end = Math.max(start + 45, last ?? start);
      openEnd = true;
    }
    lives.push({ person: p, events, start, end, hasBirth: !!by, openEnd });
  }
  return lives;
}

/** The person and everyone above them. */
export function ancestorSet(index: Index, ids: string[]): Set<string> {
  const out = new Set<string>();
  const walk = (id?: string) => {
    if (!id || out.has(id)) return;
    out.add(id);
    const p = index.byId.get(id);
    walk(p?.fatherId);
    walk(p?.motherId);
  };
  ids.forEach(walk);
  return out;
}

export function buildSides(data: TreeData, index: Index): Side[] {
  const colors = [LINE_COLORS[0], LINE_COLORS[2]];
  // A scoped tree has no one on the other side, so that side is left out.
  return (data.views?.sides ?? [])
    .map((s, i) => ({ index: i, label: s.label, color: colors[i % colors.length], ids: ancestorSet(index, s.roots) }))
    .filter((s) => s.ids.size > 0);
}

/** Colour by family side: first side, second side, both, or neither. */
export function sideColor(id: string, sides: Side[]): string {
  const hits = sides.filter((s) => s.ids.has(id));
  if (hits.length === 1) return hits[0].color;
  if (hits.length > 1) return LINE_COLORS[1];
  return ROOT_COLOR;
}

/** Where this person was in a given year: their latest located event up to then. */
export function locationAt(life: Life, year: number): { loc: Loc; event: LifeEvent } | undefined {
  if (year < life.start || year > life.end) return undefined;
  let found: LifeEvent | undefined;
  for (const e of life.events) {
    if (!e.loc) continue;
    if (e.year <= year) found = e;
    else if (!found) found = e; // before their first located event: assume they were there
    else break;
  }
  return found && found.loc ? { loc: found.loc, event: found } : undefined;
}

export function ageAt(p: Person, year: number): number | undefined {
  const b = yearNum(p.birth?.date);
  return b ? year - b : undefined;
}

/** Labels of the sides of the family a person is on (can be both, or none). */
export function sideLabelsOf(id: string, sides: Side[]): string[] {
  return sides.filter((s) => s.ids.has(id)).map((s) => s.label);
}
