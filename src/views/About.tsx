import { useEffect, useMemo, useState } from 'react';
import type { Index } from '../lib';
import { classify } from '../professions';
import { yearNum, type Life, type Side } from '../timeline';
import type { TreeData } from '../types';

interface Props {
  data: TreeData;
  index: Index;
  lives: Life[];
  sides: Side[];
  onGo: (view: 'journey' | 'map' | 'professions' | 'religion' | 'tree') => void;
  onSearch: () => void;
  /** The Tree view with every branch open */
  onWholeTree: () => void;
  /** The Tree view, centred on one person */
  onPerson: (id: string) => void;
}

/** The landing page: how big the tree is, for what this viewer can see, with each number leading into the view behind it. */
export function About({ data, index, lives, sides, onGo, onSearch, onWholeTree, onPerson }: Props) {
  const [contact, setContact] = useState<string | null>(null);
  useEffect(() => {
    if (!window.location.hostname.endsWith('.workers.dev')) return;
    let live = true;
    fetch('/api/me')
      .then((r) => (r.ok ? r.json() : null))
      .then((me: { contact?: string } | null) => {
        if (live && me?.contact) setContact(me.contact);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  const s = useMemo(() => {
    const real = data.people.filter((p) => !p.generic && !p.redacted);
    const realIds = new Set(real.map((p) => p.id));
    const hidden = data.people.filter((p) => p.redacted).length;
    // Generations: count back through parents from where the tree starts.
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
    const perGen: number[] = [];
    for (const [id, g] of gen) if (realIds.has(id) || index.byId.get(id)?.generic) perGen[g] = (perGen[g] ?? 0) + (realIds.has(id) ? 1 : 0);
    while (perGen.length && !perGen[perGen.length - 1]) perGen.pop();
    while (perGen.length && !perGen[0]) perGen.shift(); // the stand-in box and hidden living generations have no one to show
    const born = real
      .flatMap((p) => { const year = yearNum(p.birth?.date); return year === undefined ? [] : [{ id: p.id, name: p.name, year }]; })
      .sort((a, b) => a.year - b.year);
    const stories = lives.filter((l) => l.events.filter((e) => e.kind !== 'burial').length >= 2).length;
    const pictures = data.sources.filter((x) => x.src).length;
    const places = new Set(lives.flatMap((l) => l.events.flatMap((e) => (e.loc ? [e.loc.id] : [])))).size;
    const jobs = new Set(real.flatMap((p) => (p.facts ?? []).filter((f) => f.type === 'occupation').map((f) => classify(f.text).label))).size;
    const faiths = new Set(real.flatMap((p) => (p.religion ? [p.religion.name.replace(/\s*\(.*\)\s*$/, '')] : []))).size;
    // Connected family graph from defaultRoot (parent/child + union edges), to tell connected relatives from unlinked leads.
    const adj = new Map<string, string[]>();
    const link = (a: string, b: string) => {
      adj.set(a, [...(adj.get(a) ?? []), b]);
      adj.set(b, [...(adj.get(b) ?? []), a]);
    };
    for (const p of data.people) {
      if (p.fatherId && index.byId.has(p.fatherId)) link(p.id, p.fatherId);
      if (p.motherId && index.byId.has(p.motherId)) link(p.id, p.motherId);
    }
    for (const u of data.unions) if (index.byId.has(u.partners[0]) && index.byId.has(u.partners[1])) link(u.partners[0], u.partners[1]);
    const connected = new Set<string>();
    const cq = [data.defaultRoot];
    while (cq.length) {
      const cur = cq.shift()!;
      if (connected.has(cur)) continue;
      connected.add(cur);
      for (const n of adj.get(cur) ?? []) if (!connected.has(n)) cq.push(n);
    }
    const directIds = new Set<string>();
    const split: Array<{ label: string; color: string; n: number }> = [];
    for (const sd of sides) {
      const n = real.filter((p) => sd.ids.has(p.id) && !directIds.has(p.id)).length;
      for (const id of sd.ids) if (realIds.has(id)) directIds.add(id);
      if (n > 0) split.push({ label: `${sd.label} (direct)`, color: sd.color, n });
    }
    const otherConnected = real.filter((p) => !directIds.has(p.id) && connected.has(p.id)).length;
    const unlinked = real.filter((p) => !directIds.has(p.id) && !connected.has(p.id)).length;
    if (otherConnected > 0) split.push({ label: 'Siblings, spouses & other relatives', color: 'var(--sib)', n: otherConnected });
    if (unlinked > 0) split.push({ label: 'Unlinked research leads', color: 'var(--lead)', n: unlinked });
    return { people: real.length, hidden, perGen, generations: perGen.length, oldest: born[0], stories, pictures, places, jobs, faiths, split };
  }, [data, index, lives, sides]);

  const max = Math.max(1, ...s.perGen.map((n) => n ?? 0));
  const splitTotal = s.split.reduce((a, b) => a + b.n, 0) || 1;
  const rows: Array<[number, string, string, () => void]> = [
    [s.stories, s.stories === 1 ? 'Journey story' : 'Journey stories', 'Journey', () => onGo('journey')],
    [s.pictures, s.pictures === 1 ? 'record with a picture' : 'records with pictures', 'Search', onSearch],
    [s.places, s.places === 1 ? 'place on the map' : 'places on the map', 'Map', () => onGo('map')],
    [s.jobs, s.jobs === 1 ? 'profession' : 'professions', 'Professions', () => onGo('professions')],
    [s.faiths, s.faiths === 1 ? 'recorded religion' : 'recorded religions', 'Religion', () => onGo('religion')],
  ];

  return (
    <div className="view ab">
      <div className="ab-inner">
        <h1 className="ab-title">About</h1>
        <p className="muted ab-sub">{data.title}</p>

        <section className="ab-intro">
          <p>
            <strong className="ab-lead">A little context...</strong> I got curious about our family’s ancestry. I’m a tech geek so I decided to marry our family’s ancestry data with an interactive portal. This is the end result of that exploration. I hope you like it!
          </p>
          <p>
            There’s capability to add comments and documents. If you have suggestions, please{' '}
            {contact ? (
              <>
                email me at <a href={`mailto:${contact}`}>{contact}</a>.
              </>
            ) : (
              'contact me.'
            )}
          </p>
        </section>

        <section className="ab-hero">
          <div className="ab-big">
            {s.people.toLocaleString()} <span>people</span>
          </div>
          <p className="muted">
            {s.hidden > 0 ? `${s.hidden} living ${s.hidden === 1 ? 'relative is' : 'relatives are'} in the tree but not shown.` : 'Everyone in the tree you can see.'}
          </p>
          {s.split.length > 0 && (
            <>
              <div className="ab-split" aria-hidden="true">
                {s.split.map((x) => (
                  <i key={x.label} style={{ width: `${(x.n / splitTotal) * 100}%`, background: x.color }} />
                ))}
              </div>
              <p className="muted ab-split-label">How the {s.people.toLocaleString()} people break down</p>
              <div className="ab-split-key">
                {s.split.map((x) => (
                  <span key={x.label}>
                    <i style={{ background: x.color }} />
                    {x.label} <b>{x.n}</b>
                  </span>
                ))}
              </div>
              {s.split.length > 1 && (
                <p className="muted ab-split-sum">
                  {s.split.map((x) => x.n).join(' + ')} = <b>{s.people.toLocaleString()}</b> people
                </p>
              )}
            </>
          )}
        </section>

        <section className="ab-tiles">
          <button className="ab-tile" onClick={onWholeTree} title="Open the whole tree">
            <b>{s.generations}</b>
            <span>generations {'\u2192'}</span>
          </button>
          {s.oldest ? (
            <button className="ab-tile" onClick={() => onPerson(s.oldest!.id)} title={`Find ${s.oldest.name} in the tree`}>
              <b>c. {s.oldest.year}</b>
              <span>oldest birth {'\u2192'}</span>
            </button>
          ) : (
            <div className="ab-tile">
              <b>–</b>
              <span>oldest birth</span>
            </div>
          )}
          <button className="ab-tile" onClick={() => onGo('journey')}>
            <b>{s.stories}</b>
            <span>with a Journey story</span>
          </button>
          <button className="ab-tile" onClick={onSearch}>
            <b>{s.pictures}</b>
            <span>records with pictures</span>
          </button>
        </section>

        {s.perGen.length > 1 && (
          <section className="ab-gens">
            <h2>People per generation</h2>
            <div className="ab-bars" role="img" aria-label={`People per generation: ${s.perGen.map((n, i) => `generation ${i + 1}: ${n ?? 0}`).join(', ')}`}>
              {s.perGen.map((n, i) => (
                <div key={i} className="ab-bar" title={`Generation ${i + 1}: ${n ?? 0} people`}>
                  <i style={{ height: `${((n ?? 0) / max) * 100}%` }} />
                  <span>{n ?? 0}</span>
                </div>
              ))}
            </div>
            <div className="ab-axis muted">
              <span>Today</span>
              <span>{s.oldest ? `c. ${s.oldest.year}` : 'Earliest'}</span>
            </div>
          </section>
        )}

        <section className="ab-rows">
          <h2>What's in it</h2>
          {rows.map(([n, what, label, go]) => (
            <button key={label} className="ab-row" onClick={go}>
              <b>{n}</b>
              <span>{what}</span>
              <span className="ab-go">{label} {'→'}</span>
            </button>
          ))}
          <button className="ab-row" onClick={() => onGo('tree')}>
            <b>{s.people}</b>
            <span>people in the family tree</span>
            <span className="ab-go">Tree {'→'}</span>
          </button>
        </section>

        <p className="muted ab-note">Counts follow the family side you are viewing. Change it in Settings.</p>
      </div>
    </div>
  );
}
