import { useEffect, useMemo, useState } from 'react';
import { asset, lifespan, type Index } from '../lib';
import { classify } from '../professions';
import { isStory, yearNum, type Life, type Side } from '../timeline';
import type { GuidePlace, Source, TreeData } from '../types';
import { useContribMe } from '../components/Contribute';
import { Pic } from '../components/Pic';
import { buildGroups, order, routeUrl } from './Places';

type Go = 'journey' | 'map' | 'river' | 'professions' | 'religion' | 'places' | 'tree';

interface Props {
  data: TreeData;
  index: Index;
  lives: Life[];
  sides: Side[];
  onGo: (view: Go) => void;
  onSearch: () => void;
  /** The Tree view from the start, as it first opens */
  onTree: () => void;
  /** The Tree view with every branch open */
  onWholeTree: () => void;
  /** One person's story */
  onStory: (id: string) => void;
  /** The map, playing from its first year */
  onPlayMap: () => void;
  /** The Places page, open on one region or tour */
  onTour: (key: string) => void;
}

const town = (place?: string) => place?.split(',')[0].trim();
const hasPoint = (p: GuidePlace) => typeof p.lat === 'number' && typeof p.lon === 'number';

/** One line about someone's life, from the records: a move, a war, their work, or where they were born. */
function hookOf(l: Life): string {
  const born = l.events.find((e) => e.kind === 'birth');
  const find = (k: string) => l.events.find((e) => e.kind === k && !e.context);
  const came = find('immigration');
  if (came) return `Came to ${town(came.place) ?? 'a new country'} in ${came.year}`;
  const served = find('military');
  if (served) return `Served in the military, ${served.year}`;
  const moved = l.events.find((e) => e.kind === 'residence' && town(e.place) && town(e.place) !== town(born?.place));
  if (moved) return `Lived in ${town(moved.place)} by ${moved.year}`;
  const job = l.person.facts?.find((f) => f.type === 'occupation' && !f.inferred);
  if (job) {
    const label = classify(job.text).label.toLowerCase();
    return `Worked as ${/^[aeiou]/.test(label) ? 'an' : 'a'} ${label}`;
  }
  if (born?.place) return `Born in ${town(born.place)}`;
  return 'Read their story';
}

/** Home: the family's front door. A welcome from whoever built the site, one obvious way in, the people, and every part of the site with a real fact from it. */
export function About({ data, index, lives, sides, onGo, onSearch, onTree, onWholeTree, onStory, onPlayMap, onTour }: Props) {
  const welcome = data.views?.welcome;
  const me = useContribMe();
  const [contact, setContact] = useState<string | null>(null);
  useEffect(() => {
    if (!window.location.hostname.endsWith('.workers.dev')) return;
    let live = true;
    fetch('/api/me')
      .then((r) => (r.ok ? r.json() : null))
      .then((m: { contact?: string } | null) => {
        if (live && m?.contact) setContact(m.contact);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  const s = useMemo(() => {
    const real = data.people.filter((p) => !p.generic && !p.redacted);
    const hidden = data.people.filter((p) => p.redacted).length;
    // Generations: count back through parents from where the tree starts, leaving out generations with no one to show.
    const gen = new Map<string, number>();
    const queue: Array<[string, number]> = [[data.defaultRoot, 0]];
    while (queue.length) {
      const [id, g] = queue.shift()!;
      if (gen.has(id)) continue;
      gen.set(id, g);
      const p = index.byId.get(id);
      if (p?.fatherId) queue.push([p.fatherId, g + 1]);
      if (p?.motherId) queue.push([p.motherId, g + 1]);
    }
    const realIds = new Set(real.map((p) => p.id));
    const gens = new Set([...gen].filter(([id]) => realIds.has(id)).map(([, g]) => g)).size;
    const oldest = real.map((p) => yearNum(p.birth?.date)).filter((y): y is number => y !== undefined).sort((a, b) => a - b)[0];
    const stories = lives.filter((l) => !l.person.generic && !l.person.redacted && isStory(l));
    const featured = [...stories]
      .sort((a, b) => b.events.filter((e) => !e.context).length - a.events.filter((e) => !e.context).length || a.start - b.start)
      .slice(0, 4);
    const pictures = data.sources.filter((x) => x.src).length;
    const places = new Set(lives.flatMap((l) => l.events.flatMap((e) => (e.loc ? [e.loc.id] : [])))).size;
    const rank = (list: string[]) => [...list.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1]).map(([x]) => x);
    const jobs = rank(real.flatMap((p) => (p.facts ?? []).filter((f) => f.type === 'occupation').map((f) => classify(f.text).label)));
    const faiths = rank(real.flatMap((p) => (p.religion ? [p.religion.name.replace(/\s*\(.*\)\s*$/, '')] : [])));
    const noPhoto = stories.filter((l) => !l.person.portraitSrc).slice(0, 2).map((l) => l.person);
    return { people: real.length, hidden, gens, oldest, stories: stories.length, featured, pictures, places, jobs, faiths, noPhoto };
  }, [data, index, lives]);

  const tours = useMemo(() => buildGroups(data.locations ?? []), [data.locations]);
  const tour = useMemo(() => [...tours].sort((a, b) => b.places.length - a.places.length)[0], [tours]);
  const stops = useMemo(() => (tour ? order(tour.places).filter(hasPoint).slice(0, 10) : []), [tour]);
  const route = stops.length ? routeUrl(stops) : undefined;

  // Home pictures chosen in the data, by record id. A record this viewer may not see is not in their data, so it is simply left out.
  const home = data.views?.home;
  const pic = useMemo(() => {
    const byId = new Map(data.sources.filter((x) => x.src).map((x) => [x.id, x]));
    return (id?: string): Source | undefined => (id ? byId.get(id) : undefined);
  }, [data.sources]);
  const strip = (home?.photos ?? []).flatMap((ph) => {
    const src = pic(ph.source);
    return src ? [{ src, caption: ph.caption }] : [];
  });
  // The first six tours, each with its picture and line when one is chosen and this viewer may see it. Shown as cards once any tour has a picture.
  const tourPics = tours.slice(0, 6).map((g) => {
    const t = home?.tours?.[g.key];
    const src = pic(t?.source);
    return { g, src, caption: src ? t?.caption : undefined };
  }).sort((a, b) => Number(!a.src) - Number(!b.src));
  const tourCards = tourPics.some((t) => t.src);

  const sideOf = (id: string) => sides.find((sd) => sd.ids.has(id))?.color ?? 'var(--accent)';
  const list = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

  const cards: Array<{ key: string; show: boolean; icon: React.ReactNode; title: string; text: string; where: string; go: () => void }> = [
    { key: 'tree', show: s.gens > 0, icon: <TreeIcon />, title: 'The family tree', text: `${s.gens} generations${s.oldest ? `, back to about ${s.oldest}` : ''}.`, where: 'Family tree', go: onTree },
    { key: 'stories', show: s.stories > 0, icon: <FacesIcon people={s.featured.map((l) => [l.person.name, sideOf(l.person.id)])} />, title: 'Life stories', text: `${s.stories} ${s.stories === 1 ? 'person has' : 'people have'} a story: where they were born, lived, worked and rested.`, where: 'Stories', go: () => onGo('journey') },
    { key: 'map', show: s.places > 0, icon: <MapIcon />, title: 'Where they lived', text: `${s.places} ${s.places === 1 ? 'place' : 'places'} on the map. Press play to watch the family move, year by year.`, where: 'Where & when › Map', go: onPlayMap },
    { key: 'river', show: lives.length > 0, icon: <BarsIcon />, title: 'Through the years', text: 'See who was alive for each war, invention and hard time.', where: 'Where & when › Timeline', go: () => onGo('river') },
    { key: 'work', show: s.jobs.length > 0, icon: <BubblesIcon />, title: 'What they did', text: `${s.jobs.length} kinds of work, most often ${list(s.jobs.slice(0, 3).map((j) => j.toLowerCase()))}.`, where: 'Explore › Work', go: () => onGo('professions') },
    { key: 'faith', show: s.faiths.length > 0, icon: <ChurchIcon />, title: 'Faith', text: `${s.faiths.length} ${s.faiths.length === 1 ? 'faith' : 'faiths'} in the records, most often ${list(s.faiths.slice(0, 2))}.`, where: 'Explore › Faith', go: () => onGo('religion') },
  ];

  const facts = [
    s.people > 0 && `${s.people.toLocaleString()} people`,
    s.gens > 0 && `${s.gens} generations`,
    s.oldest && `oldest birth c. ${s.oldest}`,
    s.stories > 0 && `${s.stories} life stories`,
    s.pictures > 0 && `${s.pictures} records with pictures`,
  ].filter(Boolean);
  const canAdd = !!me && (me.can.comment || me.can.photo);

  return (
    <div className="view ab">
      <div className="ab-inner">
        {strip.length > 0 && (
          <div className="ab-strip">
            {strip.map((x) => (
              <Pic key={x.src.id} path={x.src.thumb ?? x.src.src!} source={x.src} alt={x.caption} title={x.caption} />
            ))}
          </div>
        )}
        <header className="ab-hero">
          <h2>{data.title}</h2>
          <hr />
          {s.gens > 0 && <p>{s.gens} generations{s.oldest ? `, from about ${s.oldest}` : ''}</p>}
        </header>

        <section className="ab-letter">
          {welcome?.text.map((t, i) => <p key={i}>{t}</p>)}
          <p>
            If you have suggestions, please{' '}
            {contact ? (
              <>
                email me at <a href={`mailto:${contact}`}>{contact}</a>.
              </>
            ) : (
              'contact me.'
            )}
          </p>
          {welcome?.signedBy && <p className="ab-sig">{welcome.signedBy}</p>}
        </section>

        <div className="ab-start">
          <button className="btn primary ab-go" onClick={onTree}>Open the family tree</button>
          <div className="ab-links">
            {s.stories > 0 && <button className="link" onClick={() => onGo('journey')}>Read their stories</button>}
            {s.places > 0 && <button className="link" onClick={() => onGo('map')}>See where they lived</button>}
            <button className="link" onClick={onSearch}>Find a person</button>
          </div>
        </div>

        {s.featured.length > 0 && (
          <section>
            <h3>Meet your ancestors</h3>
            <div className="ab-people">
              {s.featured.map((l) => (
                <button key={l.person.id} className="ab-person" onClick={() => onStory(l.person.id)}>
                  {l.person.portraitSrc ? (
                    <img className="ab-face" src={asset(l.person.portraitSrc)} alt="" loading="lazy" />
                  ) : (
                    <i style={{ background: sideOf(l.person.id) }}>{l.person.name.charAt(0)}</i>
                  )}
                  <b>{l.person.name}</b>
                  <small>{lifespan(l.person)}</small>
                  <small>{hookOf(l)}</small>
                </button>
              ))}
            </div>
          </section>
        )}

        <section>
          <h3>Ways to explore</h3>
          <div className="ab-cards">
            {cards.filter((c) => c.show).map((c) => (
              <button key={c.key} className="ab-card" onClick={c.go}>
                {pic(home?.cards?.[c.key]) ? <Pic className="ab-card-pic" path={pic(home?.cards?.[c.key])!.thumb ?? pic(home?.cards?.[c.key])!.src!} source={pic(home?.cards?.[c.key])} alt="" loading="lazy" /> : c.icon}
                <b>{c.title}</b>
                <span>{c.text}</span>
                <small>{c.where} {'→'}</small>
              </button>
            ))}
          </div>
        </section>

        {tour && (
          <section>
            <h3>Visit where they lived</h3>
            {tourCards ? (
              <>
                <p className="muted">Ready-made tours of the houses and towns in the records. Each stop says what to look for when you get there.</p>
                <div className="ab-tours">
                  {tourPics.map(({ g, src, caption }) => (
                    <button key={g.key} className="ab-tourcard" onClick={() => onTour(g.key)}>
                      {src && <Pic path={src.thumb ?? src.src!} source={src} alt="" loading="lazy" />}
                      <b>{g.label}</b>
                      <small>{g.places.length} {g.places.length === 1 ? 'stop' : 'stops'}</small>
                      {caption && <span>{caption}</span>}
                    </button>
                  ))}
                </div>
                {route && <a className="btn primary ab-tours-go" href={route} target="_blank" rel="noreferrer">Open {tour.label} in Google Maps</a>}
              </>
            ) : (
            <div className="ab-tour">
              <div className="ab-sketch-wrap"><RouteSketch stops={stops} /></div>
              <div className="ab-tour-text">
                <p className="muted">Ready-made tours of the houses, towns and cemeteries in the records. Each stop says what to look for when you get there.</p>
                <div className="ab-tour-list">
                  {tours.slice(0, 6).map((g) => (
                    <button key={g.key} onClick={() => onTour(g.key)}>
                      <b>{g.label}</b>
                      <span>{g.places.length} {g.places.length === 1 ? 'stop' : 'stops'}</span>
                    </button>
                  ))}
                </div>
                <div className="ab-tour-btns">
                  {route && <a className="btn primary" href={route} target="_blank" rel="noreferrer">Open {tour.label} in Google Maps</a>}
                  <button className="btn" onClick={() => onTour(tour.key)}>See every stop</button>
                </div>
              </div>
            </div>
            )}
          </section>
        )}

        {canAdd && (
          <section className="ab-gaps">
            <h3>Help fill the gaps</h3>
            <ul>
              {s.noPhoto.map((p) => (
                <li key={p.id}>
                  We have no photo of <button className="link" onClick={() => onStory(p.id)}>{p.name}</button>{lifespan(p) ? ` (${lifespan(p)})` : ''}.
                </li>
              ))}
              <li>Know a story, a date or a face we're missing? Open a person and add a comment{me?.can.photo ? ' or a photo' : ''}.</li>
            </ul>
          </section>
        )}

        <section className="ab-read">
          <h3>How to read the tree</h3>
          <div className="ab-key">
            {sides.length > 1 && sides.map((sd) => <span key={sd.label}><i style={{ background: sd.color }} />{sd.label}</span>)}
            <span><i style={{ background: 'var(--sib)' }} />Brothers, sisters and other relatives</span>
          </div>
          <p className="muted">
            People marked <b>?</b> are not confirmed yet, and <b>!</b> means the records disagree.
            {s.hidden > 0 ? ' Living relatives are in the tree but hidden for privacy.' : ''}
          </p>
          <button className="link" onClick={onWholeTree}>See the whole tree with every branch open</button>
        </section>

        <footer className="ab-foot">
          {facts.join(' · ')}
          {sides.length > 1 && <><br />Counts follow the family side you are viewing. Change it in Settings.</>}
        </footer>
      </div>
    </div>
  );
}

/** The featured tour's stops, drawn where they are relative to each other and joined in visiting order. */
function RouteSketch({ stops }: { stops: GuidePlace[] }) {
  const W = 300;
  const H = 200;
  const lats = stops.map((p) => p.lat!);
  const lons = stops.map((p) => p.lon!);
  const [a, b, c, d] = [Math.min(...lons), Math.max(...lons), Math.min(...lats), Math.max(...lats)];
  // One scale for both directions (a degree of latitude is about 1.3 of longitude at these latitudes), fitted inside the box.
  const k = Math.min((W - 60) / Math.max(b - a, 1e-6), (H - 50) / Math.max((d - c) * 1.3, 1e-6));
  const pt = (p: GuidePlace) => [W / 2 + (p.lon! - (a + b) / 2) * k, H / 2 - (p.lat! - (c + d) / 2) * 1.3 * k];
  const pts = stops.map(pt);
  return (
    <svg className="ab-sketch" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Sketch of ${stops.length} stops`}>
      <path className="ab-streets" d="M0 60H300M0 140H300M70 0V200M190 0V200M250 0V200" />
      {pts.length > 1 && <polyline points={pts.map((p) => p.join(',')).join(' ')} className="ab-path" />}
      {pts.map(([x, y], i) => (
        <g key={i}>
          <circle className="ab-stop" cx={x} cy={y} r={11} />
          <text className="ab-stop-n" x={x} y={y + 4}>{i + 1}</text>
        </g>
      ))}
    </svg>
  );
}

const ico = { width: 120, height: 58, viewBox: '0 0 120 58', 'aria-hidden': true } as const;
function TreeIcon() {
  return (
    <svg {...ico} className="ab-ico">
      <path className="ab-ico-line" d="M24 29H40V12H56M40 29V46H56M80 12H88V5H96M88 12V19H96M80 46H88V39H96M88 46V53H96" />
      <rect className="ab-ico-box" x="4" y="22" width="20" height="14" rx="3" />
      <rect className="ab-ico-box" x="56" y="5" width="24" height="14" rx="3" />
      <rect className="ab-ico-box" x="56" y="39" width="24" height="14" rx="3" />
      {[1, 15, 35, 49].map((y) => <rect key={y} className="ab-ico-fill" x="96" y={y} width="18" height="8" rx="2" />)}
    </svg>
  );
}
function FacesIcon({ people }: { people: Array<[string, string]> }) {
  return (
    <svg {...ico} className="ab-ico">
      {people.slice(0, 4).map(([name, color], i) => (
        <g key={i}>
          <circle cx={18 + i * 26} cy={29} r={15} style={{ fill: color }} className="ab-ico-face" />
          <text x={18 + i * 26} y={34} className="ab-ico-letter">{name.charAt(0)}</text>
        </g>
      ))}
    </svg>
  );
}
function MapIcon() {
  return (
    <svg {...ico} className="ab-ico">
      <path className="ab-ico-path" d="M8 42C30 8 70 4 112 30" />
      {[[8, 42], [58, 14], [112, 30]].map(([x, y]) => <circle key={x} className="ab-ico-fill" cx={x} cy={y} r={5} />)}
    </svg>
  );
}
function BarsIcon() {
  return (
    <svg {...ico} className="ab-ico">
      {[[0, 44], [14, 52], [30, 48], [50, 52], [58, 58]].map(([x, w], i) => <rect key={i} className="ab-ico-fill" x={x} y={3 + i * 11} width={w} height={7} rx={2} />)}
      <line className="ab-ico-mark" x1="42" y1="0" x2="42" y2="58" />
    </svg>
  );
}
function BubblesIcon() {
  return (
    <svg {...ico} className="ab-ico">
      <circle cx="44" cy="31" r="24" style={{ fill: '#6f7f2f' }} />
      <circle cx="84" cy="22" r="17" style={{ fill: '#6c4c86' }} />
      <circle cx="104" cy="45" r="11" style={{ fill: '#3f7a4c' }} />
      <circle cx="14" cy="44" r="11" style={{ fill: '#2f6a86' }} />
    </svg>
  );
}
function ChurchIcon() {
  return (
    <svg {...ico} className="ab-ico">
      <path className="ab-ico-line" d="M44 56V30L60 18 76 30V56ZM60 18V4M54 9H66M55 56V44A5 5 0 0 1 65 44V56M20 56H100" />
    </svg>
  );
}
