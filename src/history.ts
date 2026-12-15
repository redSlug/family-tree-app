/**
 * World-history context for family events. The events live in data/history.json, so adding one
 * (or a whole new category with its colour) means editing that file only.
 */

export type HistoryKind = string;

export interface HistoryEvent {
  name: string;
  /** Longer wording for tooltips and the Journey view */
  long?: string;
  start: number;
  end: number;
  kind: HistoryKind;
  /** Only relevant to one side of the family (text matched against the side label from the data) */
  side?: string;
  /** A page to read more, shown as a link beside the text */
  url?: string;
  /** A picture shown with it in the Journey view */
  picture?: HistoryPicture;
}

/** A picture for a world event or headline: a 'place' record in family.json (so it is served from the family's own bucket, never hotlinked). */
export interface HistoryPicture {
  /** Source id */
  source: string;
  /** What the picture shows, with its date */
  caption: string;
  /** The page the facts come from (e.g. the Wikipedia article) */
  url?: string;
}

type Headline = { year: number; text: string; side?: string; picture?: HistoryPicture };

/** What data/history.json holds. The app fetches it when it starts (see setHistory), so each visitor gets only their own scope's events. */
export interface HistoryFile {
  kinds: Array<{ name: string; color: string }>;
  events: HistoryEvent[];
  headlines: Headline[];
}

// Filled in place by setHistory, so every module that imported these sees the loaded data.
export const HISTORY_KINDS: HistoryKind[] = [];
export const KIND_COLOR: Record<string, string> = {};
export const HISTORY: HistoryEvent[] = [];
const HEADLINES: Headline[] = [];

export function setHistory(raw: HistoryFile): void {
  HISTORY_KINDS.splice(0, HISTORY_KINDS.length, ...raw.kinds.map((k) => k.name));
  for (const k of Object.keys(KIND_COLOR)) delete KIND_COLOR[k];
  Object.assign(KIND_COLOR, Object.fromEntries(raw.kinds.map((k) => [k.name, k.color])));
  HISTORY.splice(0, HISTORY.length, ...raw.events);
  HEADLINES.splice(0, HEADLINES.length, ...raw.headlines);
}

/** Whether something tagged for one side of the family should show for someone on the given sides (no sides = show all). */
export function visibleFor(item: { side?: string }, sideLabels?: string[]): boolean {
  return !item.side || !sideLabels || sideLabels.length === 0 || sideLabels.some((l) => l.includes(item.side!));
}

/** One-line headlines for individual years. */

/** The headline for a year (or the year either side), with its label as shown ("1849: ..." when it is a neighbouring year) and its picture. */
export function headlineEntry(year: number, sideLabels?: string[]): { label: string; picture?: HistoryPicture } | undefined {
  const ok = HEADLINES.filter((h) => visibleFor(h, sideLabels));
  const exact = ok.find((h) => h.year === year);
  if (exact) return { label: exact.text, picture: exact.picture };
  const near = ok.find((h) => Math.abs(h.year - year) <= 1);
  return near ? { label: `${near.year}: ${near.text}`, picture: near.picture } : undefined;
}

export function activeEvents(year: number, sideLabels?: string[]): HistoryEvent[] {
  return HISTORY.filter((e) => e.start <= year && year <= e.end && visibleFor(e, sideLabels));
}
