import { useMemo } from 'react';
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
}

const BLOG_URL = 'https://www.bradleydettmer.me/blog/searching-for-morningstar';

/** The landing page: how big the tree is, for what this viewer can see, with each number leading into the view behind it. */
export function About({ data, index, lives, sides, onGo, onSearch }: Props) {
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
    const years = real.map((p) => yearNum(p.birth?.date)).filter((y): y is number => y !== undefined);
    const stories = lives.filter((l) => l.events.filter((e) => e.kind !== 'burial').length >= 2).length;
    const pictures = data.sources.filter((x) => x.src).length;
    const places = new Set(lives.flatMap((l) => l.events.flatMap((e) => (e.loc ? [e.loc.id] : [])))).size;
    const jobs = new Set(real.flatMap((p) => (p.facts ?? []).filter((f) => f.type === 'occupation').map((f) => classify(f.text).label))).size;
    const faiths = new Set(real.flatMap((p) => (p.religion ? [p.religion.name.replace(/\s*\(.*\)\s*$/, '')] : []))).size;
    const split = sides.map((sd) => ({ label: sd.label, color: sd.color, n: real.filter((p) => sd.ids.has(p.id)).length })).filter((x) => x.n > 0);
    return { people: real.length, hidden, perGen, generations: perGen.length, oldest: years.length ? Math.min(...years) : undefined, stories, pictures, places, jobs, faiths, split };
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
        <div className="ab-head">
          <div className="ab-head-text">
            <h1 className="ab-title">About</h1>
            <p className="muted ab-sub">{data.title}</p>
          </div>
          <a className="ab-story" href={BLOG_URL} target="_blank" rel="noopener noreferrer">
            How this was built <span aria-hidden="true">{'↗'}</span>
          </a>
        </div>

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
              <p className="muted ab-split-label">Direct ancestors on each side</p>
              <div className="ab-split-key">
                {s.split.map((x) => (
                  <span key={x.label}>
                    <i style={{ background: x.color }} />
                    {x.label} <b>{x.n}</b>
                  </span>
                ))}
              </div>
            </>
          )}
        </section>

        <section className="ab-tiles">
          <div className="ab-tile">
            <b>{s.generations}</b>
            <span>generations</span>
          </div>
          <div className="ab-tile">
            <b>{s.oldest ? `c. ${s.oldest}` : '–'}</b>
            <span>oldest birth</span>
          </div>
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
              <span>{s.oldest ? `c. ${s.oldest}` : 'Earliest'}</span>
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
