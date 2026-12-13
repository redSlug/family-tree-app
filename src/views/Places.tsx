import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { asset, type Index } from '../lib';
import type { GuideEvidence, GuidePlace, Source } from '../types';

interface Props {
  /** Places to visit, already cut by the server to what this viewer may see */
  places: GuidePlace[];
  index: Index;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onOpenSource: (s: Source) => void;
  /** A record picture is open on top: Escape then closes only that */
  covered: boolean;
  /** Which region or tour to open on (from Home) */
  startGroup?: string | null;
}

const US_STATES: Record<string, string> = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware',
  DC: 'Washington D.C.', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas',
  KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi',
  MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York State',
  NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island',
  SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington',
  WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming',
};
/** Country codes counted as Europe. */
const EUROPE = new Set(['AT', 'BE', 'CH', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI', 'FR', 'GB', 'GR', 'HR', 'HU', 'IE', 'IS', 'IT', 'LT', 'LU', 'LV', 'NL', 'NO', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK', 'UK', 'UA']);
/** A city (or county) with at least this many stops gets its own entry; smaller ones are listed under their state. */
const MIN_CITY_STOPS = 3;
/** Google Maps directions take an origin, a destination and up to 8 stops between. */
const MAX_ROUTE = 10;

/** Theme tours, listed after the regions. Each shows every place carrying that tag, wherever it is. */
const THEMES: Array<[tag: string, label: string]> = [['native-american', 'Native American']];

export interface Group {
  key: string;
  label: string;
  places: GuidePlace[];
}

/** DE is both Germany and Delaware: it is Germany unless the place's map point is in America. */
const abroad = (p: GuidePlace) => (p.state === 'DE' ? p.lon === undefined || p.lon > -30 : !(p.state in US_STATES));
const hasCoords = (p: GuidePlace) => p.lat !== undefined && p.lon !== undefined;
const hasProof = (p: GuidePlace) => p.documents.length > 0 || p.visits.some((v) => v.evidence.some((e) => e.id || e.src));
const label = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const yearOf = (d?: string) => d?.match(/\d{4}/)?.[0];

/** Regions: a big city (with its addresses, cemeteries...) on its own, the rest by state, and places abroad together. */
export function buildGroups(places: GuidePlace[]): Group[] {
  const byId = new Map(places.map((p) => [p.id, p]));
  /** The outermost place this one is in. If that is a place with no visits of its own (so not sent), only its id is known. */
  const top = (p: GuidePlace): { id: string; place?: GuidePlace } => {
    let cur = p;
    const seen = new Set([p.id]);
    while (cur.parent && byId.has(cur.parent) && !seen.has(cur.parent)) {
      seen.add(cur.parent);
      cur = byId.get(cur.parent)!;
    }
    return cur.parent && !byId.has(cur.parent) ? { id: cur.parent } : { id: cur.id, place: cur };
  };
  const tops = new Map(places.map((p) => [p.id, top(p)]));
  const size = new Map<string, number>();
  for (const t of tops.values()) size.set(t.id, (size.get(t.id) ?? 0) + 1);

  const groups = new Map<string, Group>();
  for (const p of places) {
    let key: string;
    let name: string;
    const t = tops.get(p.id)!;
    if (abroad(p)) {
      key = EUROPE.has(p.state) ? 'europe' : 'abroad';
      name = EUROPE.has(p.state) ? 'Europe' : 'Other countries';
    } else if (t.place && (size.get(t.id) ?? 0) >= MIN_CITY_STOPS && ['city', 'county'].includes(t.place.kind)) {
      key = `top:${t.id}`;
      name = t.place.name.replace(/\s*\(.*\)\s*$/, '');
    } else {
      key = `state:${p.state}`;
      name = US_STATES[p.state] ?? p.state;
    }
    if (!groups.has(key)) groups.set(key, { key, label: name, places: [] });
    groups.get(key)!.places.push(p);
  }
  // Big cities first, then the rest of each state, then places abroad; within each, the most stops first.
  const rank = (g: Group) => (g.key.startsWith('top:') ? 0 : g.key.startsWith('state:') ? 1 : 2);
  const regions = [...groups.values()].sort((a, b) => rank(a) - rank(b) || b.places.length - a.places.length || a.label.localeCompare(b.label));
  // Then theme tours (a place can be in its region and in a tour).
  const tours = THEMES.map(([tag, name]) => ({ key: `theme:${tag}`, label: name, places: places.filter((p) => p.themes?.includes(tag)) })).filter((g) => g.places.length > 0);
  return [...regions, ...tours];
}

/** Stops in a walking / driving order: start at the busiest place, then always the nearest one not yet visited. Places with no map point go last. */
export function order(places: GuidePlace[]): GuidePlace[] {
  const pts = places.filter(hasCoords);
  const rest = places.filter((p) => !hasCoords(p)).sort((a, b) => a.name.localeCompare(b.name));
  if (!pts.length) return rest;
  const left = [...pts].sort((a, b) => b.visits.length - a.visits.length);
  const out = [left.shift()!];
  const d = (a: GuidePlace, b: GuidePlace) => {
    const k = Math.cos(((a.lat! + b.lat!) / 2) * (Math.PI / 180));
    return (a.lat! - b.lat!) ** 2 + ((a.lon! - b.lon!) * k) ** 2;
  };
  while (left.length) {
    const last = out[out.length - 1];
    let best = 0;
    for (let i = 1; i < left.length; i++) if (d(last, left[i]) < d(last, left[best])) best = i;
    out.push(left.splice(best, 1)[0]);
  }
  return [...out, ...rest];
}

const point = (p: GuidePlace) => `${p.lat},${p.lon}`;

export function routeUrl(stops: GuidePlace[]): string | undefined {
  const pts = stops.filter(hasCoords).slice(0, MAX_ROUTE);
  if (!pts.length) return undefined;
  if (pts.length === 1) return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(point(pts[0]))}`;
  const q = new URLSearchParams({ api: '1', origin: point(pts[0]), destination: point(pts[pts.length - 1]) });
  if (pts.length > 2) q.set('waypoints', pts.slice(1, -1).map(point).join('|'));
  return `https://www.google.com/maps/dir/?${q.toString()}`;
}

function mapsUrl(p: GuidePlace): string {
  if (p.googleMaps) return p.googleMaps;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(hasCoords(p) ? point(p) : p.name)}`;
}

function thumbOf(p: GuidePlace): { src: string; alt: string } | undefined {
  for (const v of p.visits) for (const e of v.evidence) if (e.thumb) return { src: e.thumb, alt: e.title };
  for (const d of p.documents) if (d.thumb) return { src: d.thumb, alt: d.title };
  for (const ph of p.photos) return { src: ph.thumb, alt: ph.shows ?? `Photo of ${p.name}` };
  return undefined;
}

/** The Places view: a visit guide by city, with the people who were at each place and the records that prove it. */
export function Places({ places, index, selectedId, onSelect, onOpenSource, covered, startGroup }: Props) {
  const [proofOnly, setProofOnly] = useState(false);
  const [groupKey, setGroupKey] = useState<string | null>(startGroup ?? null);
  const [proofOf, setProofOf] = useState<GuidePlace | null>(null);

  const groups = useMemo(() => buildGroups(places), [places]);
  const shown = useMemo(
    () => groups.map((g) => ({ ...g, places: order(proofOnly ? g.places.filter(hasProof) : g.places) })).filter((g) => g.places.length > 0),
    [groups, proofOnly],
  );
  const current = shown.find((g) => g.key === groupKey) ?? shown[0];
  const route = current ? routeUrl(current.places) : undefined;
  const routed = current ? Math.min(MAX_ROUTE, current.places.filter(hasCoords).length) : 0;

  const person = (id: string, name: string, then?: () => void) =>
    index.byId.has(id) ? (
      <button className={`link${id === selectedId ? ' sel' : ''}`} onClick={() => { onSelect(id); then?.(); }}>
        {name}
      </button>
    ) : (
      <span>{name}</span>
    );

  if (!places.length) {
    return (
      <div className="view pl">
        <p className="muted">No places to visit yet.</p>
      </div>
    );
  }

  return (
    <div className="view pl">
      <div className="pl-layout">
        <aside className="pl-side" aria-label="Regions">
          <ul className="pl-groups">
            {shown.map((g) => (
              <li key={g.key}>
                <button className={`pl-group${g.key === current?.key ? ' on' : ''}`} aria-pressed={g.key === current?.key} onClick={() => setGroupKey(g.key)}>
                  <span>{g.label}</span>
                  <span className="pl-count" aria-label={`${g.places.length} stops`}>{g.places.length}</span>
                </button>
              </li>
            ))}
          </ul>
          <label className="pl-check">
            <input type="checkbox" checked={proofOnly} onChange={(e) => setProofOnly(e.target.checked)} />
            Only places with proof
          </label>
        </aside>

        <section className="pl-main" aria-labelledby="pl-title">
          {current ? (
            <>
              <div className="pl-head">
                <h2 id="pl-title">
                  {current.label}: {current.places.length} stop{current.places.length === 1 ? '' : 's'}
                </h2>
                <div className="pl-actions">
                  {route && (
                    <a className="btn" href={route} target="_blank" rel="noreferrer">
                      Open route in Google Maps{routed < current.places.filter(hasCoords).length ? ` (first ${routed} stops)` : ''}
                    </a>
                  )}
                  <button className="btn" onClick={() => window.print()}>
                    Print guide
                  </button>
                </div>
              </div>
              <ol className="pl-grid">
                {current.places.map((p, i) => {
                  const thumb = thumbOf(p);
                  const people = [...new Map(p.visits.map((v) => [v.personId, v])).values()];
                  return (
                    <li key={p.id} className="pl-card">
                      <div className="pl-card-top">
                        <span className="pl-num" aria-hidden="true">{i + 1}</span>
                        <div className="pl-title">
                          <h3>
                            <span className="sr-only">Stop {i + 1}: </span>
                            {p.name}
                          </h3>
                          <small className="muted">{label(p.kind)}</small>
                        </div>
                      </div>
                      <p className="pl-who">
                        {people.slice(0, 4).map((v, k) => (
                          <span key={v.personId}>
                            {k > 0 && '; '}
                            {person(v.personId, v.person)}
                            <span className="muted"> {[v.type, yearOf(v.date) ?? v.date].filter(Boolean).join(' ')}</span>
                          </span>
                        ))}
                        {people.length > 4 && <span className="muted">; and {people.length - 4} more</span>}
                      </p>
                      {thumb && (
                        <img className="pl-thumb" src={asset(thumb.src)} alt={thumb.alt} />
                      )}
                      {current.key.startsWith('theme:') && p.themeNotes?.[current.key.slice(6)] && (
                        <p className="pl-look pl-story">
                          <b>{current.label} history:</b> {p.themeNotes[current.key.slice(6)]}
                        </p>
                      )}
                      {p.lookFor && (
                        <p className="pl-look">
                          <b>Look for:</b> {p.lookFor}
                        </p>
                      )}
                      <div className="pl-card-actions">
                        <a className="btn" href={mapsUrl(p)} target="_blank" rel="noreferrer" aria-label={`Google Maps: ${p.name}`}>
                          Google Maps
                        </a>
                        <button className="btn" onClick={() => setProofOf(p)} aria-label={`See proof: ${p.name}`}>
                          See proof
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </>
          ) : (
            <p className="muted">No places with proof yet.</p>
          )}
        </section>
      </div>
      {proofOf && (
        <Proof
          place={proofOf}
          index={index}
          person={person}
          covered={covered}
          onClose={() => setProofOf(null)}
          onOpenSource={onOpenSource}
        />
      )}
    </div>
  );
}

interface ProofProps {
  place: GuidePlace;
  index: Index;
  person: (id: string, name: string, then?: () => void) => React.ReactNode;
  covered: boolean;
  onClose: () => void;
  onOpenSource: (s: Source) => void;
}

/** Everything behind one place: each visit with its text and records, the records filed under the place, and photos of it. */
function Proof({ place, index, person, covered, onClose, onOpenSource }: ProofProps) {
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => close.current?.focus(), []);
  useEffect(() => {
    if (covered) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, covered]);

  const open = (e: { id?: string; title: string; src?: string; summary?: string }, personId?: string) => {
    const known = e.id ? index.sourceById.get(e.id) : undefined;
    if (known) return onOpenSource(known);
    if (e.src) onOpenSource({ id: `place-${e.src}`, title: e.title, type: 'other', image: '', src: e.src, summary: e.summary, people: personId ? [personId] : [] });
  };
  const pic = (e: GuideEvidence | { title: string; thumb?: string; src?: string; id?: string }, personId?: string) =>
    e.thumb || e.src ? (
      <button className="pl-ev-img" onClick={() => open(e, personId)} aria-label={`Open ${e.title}`}>
        <img src={asset((e.thumb ?? e.src)!)} alt={e.title} loading="lazy" />
      </button>
    ) : null;

  // On the page itself (not inside the view), so the person panel never covers it; a record picture opened from it still goes on top.
  return createPortal(
    <div className="lightbox pl-proof-scrim" role="dialog" aria-modal="true" aria-labelledby="pl-proof-title" onClick={onClose}>
      <div className="lb-card pl-proof" onClick={(e) => e.stopPropagation()}>
        <div className="lb-head">
          <div>
            <h2 id="pl-proof-title">{place.name}</h2>
            <p className="muted">{label(place.kind)}</p>
          </div>
          <button ref={close} className="btn" onClick={onClose}>
            Close
          </button>
        </div>
        <div className="pl-proof-body">
          <h3>Who was here</h3>
          <ul className="pl-visits">
            {place.visits.map((v, i) => (
              <li key={i}>
                <div className="pl-visit-top">
                  {person(v.personId, v.person, onClose)}
                  <span className="muted">{[label(v.type), v.date].filter(Boolean).join(' · ')}</span>
                </div>
                {v.placeAsWritten.length > 0 && <small className="muted">As written: {v.placeAsWritten.join('; ')}</small>}
                {v.text && <p>{v.text}</p>}
                {v.status && <p className="muted pl-status">{v.status}</p>}
                {v.evidence.length > 0 ? (
                  <ul className="pl-evidence">
                    {v.evidence.map((e, k) => (
                      <li key={k}>
                        {pic(e, v.personId)}
                        <div>
                          <b>{e.title}</b>
                          {e.type && <span className="muted"> · {e.type}</span>}
                          {e.summary && <p className="muted">{e.summary}</p>}
                          {e.url && (
                            <a href={e.url} target="_blank" rel="noreferrer">
                              Open the web page
                            </a>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="muted pl-status">No record attached yet.</p>
                )}
              </li>
            ))}
          </ul>
          {place.documents.length > 0 && (
            <>
              <h3>Records filed under this place</h3>
              <ul className="pl-evidence">
                {place.documents.map((d) => (
                  <li key={d.sourceId}>
                    {pic({ id: d.sourceId, title: d.title, src: d.src, thumb: d.thumb })}
                    <div>
                      <b>{d.title}</b>
                      <span className="muted"> {[d.type, d.date].filter(Boolean).join(' · ')}</span>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
          {place.photos.length > 0 && (
            <>
              <h3>Photos of the place</h3>
              <ul className="pl-evidence">
                {place.photos.map((ph) => (
                  <li key={ph.src}>
                    {pic({ title: ph.shows ?? `Photo of ${place.name}`, src: ph.src, thumb: ph.thumb })}
                    <div>{ph.shows && <span>{ph.shows}</span>}</div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
