import { useEffect, useMemo, useRef, useState } from 'react';
import { PROFESSION_INFO } from '../professionInfo';
import { buildWork, GROUP_COLORS, type Work } from '../professions';
import type { Index } from '../lib';
import type { Source } from '../types';
import { ancestorSet, type Life, type Side } from '../timeline';

interface Props {
  index: Index;
  lives: Life[];
  sides: Side[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onClearPerson: () => void;
  onOpenSource: (s: Source) => void;
}

type Mode = 'bubbles' | 'timeline' | 'list';
const MODES: Array<[Mode, string]> = [
  ['bubbles', 'Bubbles'],
  ['timeline', 'Timeline'],
  ['list', 'A\u2013Z list'],
];

interface Cat {
  key: string;
  group: string;
  works: Work[];
  people: number;
  /** People with at least one job stated in a record (the rest are inferred) */
  sure: number;
  first: number;
}

const colorOf = (g: string) => GROUP_COLORS[g] ?? GROUP_COLORS.Other;
const tagOf = (w: Work) => (w.inferred ? `inferred${w.strength ? `, ${w.strength}` : ''}` : '');

/** The document(s) that state this job, one click from the person. Inferred jobs explain themselves in words instead. */
function Proof({ work, index, onOpen }: { work: Work; index: Index; onOpen: (s: Source) => void }) {
  if (work.inferred) return null;
  const docs = work.sources.map((id) => index.sourceById.get(id)).filter((s): s is Source => !!s);
  if (!docs.length) return <div className="pf-proof muted">No document linked yet</div>;
  return (
    <div className="pf-proof">
      <span className="muted">Proof: </span>
      {docs.map((s) => (
        <button key={s.id} className="link pf-doc" onClick={() => onOpen(s)} title="Open this document">
          {s.title}
        </button>
      ))}
    </div>
  );
}

export function Professions({ index, lives, sides, selectedId, onSelect: selectPerson, onClearPerson, onOpenSource }: Props) {
  const [mode, setMode] = useState<Mode>('bubbles');
  const [grouped, setGrouped] = useState(false);
  const [root, setRoot] = useState('');
  const [sel, setSel] = useState<string | null>(null);
  // Only one panel on the right at a time: picking a profession hides the open person, and picking a person closes the profession.
  useEffect(() => {
    if (sel) onClearPerson();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel]);
  const onSelect = (id: string) => {
    setSel(null);
    selectPerson(id);
  };
  const [showInferred, setShowInferred] = useState(true);
  // Phones: the options fold behind one Filters button, the largest bubble pulses until the first tap, and a drawer at the bottom shows the profession.
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [pfTab, setPfTab] = useState<'people' | 'means'>('people');
  const [tapped, setTapped] = useState(false);
  useEffect(() => setPfTab('people'), [sel]);

  // ---- bubble zoom and pan: the visible window of the 800 x 480 canvas ----
  const FULL = { x: 0, y: 0, w: 800, h: 480 };
  const [vb, setVb] = useState(FULL);
  // The chart takes the shape of the space it is given (tall on a phone), so the bubbles can fill all of it.
  const [ratio, setRatio] = useState(FULL.h / FULL.w);
  const svgRef = useRef<SVGSVGElement>(null);
  useEffect(() => {
    const el = svgRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && window.innerWidth <= 700) setRatio(Math.min(3, Math.max(0.4, r.height / r.width)));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [mode]);
  const drag = useRef<{ sx: number; sy: number; vb: typeof FULL; moved: boolean } | null>(null);
  const moved = useRef(false);

  const toSvg = (cx: number, cy: number, v = vb) => {
    const r = svgRef.current!.getBoundingClientRect();
    const k = Math.min(r.width / v.w, r.height / v.h);
    return { x: v.x + (cx - r.left - (r.width - v.w * k) / 2) / k, y: v.y + (cy - r.top - (r.height - v.h * k) / 2) / k, k };
  };
  const touches = useRef(new Map<number, { x: number; y: number }>()); // fingers on the chart, for pinch zoom
  const pinch = useRef<{ dist: number; mx: number; my: number; vb: typeof FULL } | null>(null);
  // Zoom limits: no further out than a little past the fitted view, no further in than a tenth of it.
  const fitW = useRef(FULL.w);
  const limitW = (w: number) => Math.min(Math.max(w, Math.max(60, fitW.current / 10)), fitW.current * 1.3);
  const zoomAt = (factor: number, px: number, py: number) =>
    setVb((v) => {
      const w = limitW(v.w / factor);
      const f = w / v.w;
      return { x: px - (px - v.x) * f, y: py - (py - v.y) * f, w, h: w * ratio };
    });
  const zoomCenter = (factor: number) => zoomAt(factor, vb.x + vb.w / 2, vb.y + vb.h / 2);

  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      setVb((v) => {
        const k = Math.min(r.width / v.w, r.height / v.h);
        const px = v.x + (e.clientX - r.left - (r.width - v.w * k) / 2) / k;
        const py = v.y + (e.clientY - r.top - (r.height - v.h * k) / 2) / k;
        const w = limitW(v.w * Math.exp(Math.max(-1, Math.min(1, e.deltaY / 100)) * 0.15));
        const f = w / v.w;
        return { x: px - (px - v.x) * f, y: py - (py - v.y) * f, w, h: w * ratio };
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [mode, grouped, root, showInferred]);

  const allWork = useMemo(() => buildWork(lives), [lives]);
  const work = useMemo(() => allWork.filter((w) => showInferred || !w.inferred), [allWork, showInferred]);
  const inferredCount = allWork.filter((w) => w.inferred).length;
  const pickable = useMemo(
    () => lives.filter((l) => l.person.fatherId || l.person.motherId).sort((a, b) => a.person.name.localeCompare(b.person.name)),
    [lives],
  );

  const cats = useMemo<Cat[]>(() => {
    let keep: Set<string> | null = null;
    if (root.startsWith('side:')) keep = sides[Number(root.slice(5))]?.ids ?? null;
    else if (root) keep = ancestorSet(index, [root]);
    const m = new Map<string, Cat>();
    for (const w of work) {
      if (keep && !keep.has(w.life.person.id)) continue;
      const key = grouped ? w.group : w.label;
      const c = m.get(key) ?? { key, group: w.group, works: [], people: 0, sure: 0, first: 9999 };
      c.works.push(w);
      c.first = Math.min(c.first, w.start);
      m.set(key, c);
    }
    for (const c of m.values()) {
      c.people = new Set(c.works.map((w) => w.life.person.id)).size;
      c.sure = new Set(c.works.filter((w) => !w.inferred).map((w) => w.life.person.id)).size;
    }
    return [...m.values()].sort((a, b) => b.people - a.people || a.key.localeCompare(b.key));
  }, [work, grouped, root, sides, index]);

  const chosen = cats.find((c) => c.key === sel) ?? null;
  const peopleCount = new Set(cats.flatMap((c) => c.works.map((w) => w.life.person.id))).size;
  const pick = (key: string) => {
    setTapped(true);
    setSel(sel === key ? null : key);
  };
  const largest = cats.reduce<Cat | null>((m, c) => (!m || c.people > m.people ? c : m), null);
  const activeFilters = (root ? 1 : 0) + (grouped ? 1 : 0) + (showInferred ? 0 : 1) + (mode !== 'bubbles' ? 1 : 0);

  // ---- bubbles: greedy spiral packing, biggest first ----
  const bubbles = useMemo(() => {
    const placed: Array<{ c: Cat; x: number; y: number; r: number }> = [];
    for (const c of cats) {
      const r = 26 + 24 * Math.sqrt(c.people);
      for (let t = 0; t < 400; t += 0.15) {
        const x = 400 + 7 * t * Math.cos(t);
        const y = 240 + 5 * t * Math.sin(t);
        if (placed.every((p) => Math.hypot(p.x - x, p.y - y) >= p.r + r + 4)) {
          placed.push({ c, x, y, r });
          break;
        }
      }
    }
    return placed;
  }, [cats]);

  // The window that fits every bubble, with a margin; Reset returns here.
  const fit = useMemo(() => {
    if (bubbles.length === 0) return FULL;
    const x0 = Math.min(...bubbles.map((b) => b.x - b.r)) - 16;
    const x1 = Math.max(...bubbles.map((b) => b.x + b.r)) + 16;
    const y0b = Math.min(...bubbles.map((b) => b.y - b.r)) - 16;
    const y1b = Math.max(...bubbles.map((b) => b.y + b.r)) + 16;
    const w = Math.max(x1 - x0, (y1b - y0b) / ratio);
    const h = w * ratio;
    return { x: (x0 + x1) / 2 - w / 2, y: (y0b + y1b) / 2 - h / 2, w, h };
  }, [bubbles, ratio]);
  useEffect(() => { fitW.current = fit.w; setVb(fit); }, [fit]);

  // ---- timeline ----
  const years = work.map((w) => [w.start, w.end]).flat();
  const y0 = Math.floor((Math.min(...years, 1900) - 5) / 25) * 25;
  const y1 = 2025;
  const pct = (y: number) => ((y - y0) / (y1 - y0)) * 100;
  const ticks: number[] = [];
  for (let y = y0; y <= y1; y += 25) ticks.push(y);
  const byTime = [...cats].sort((a, b) => a.first - b.first || a.key.localeCompare(b.key));

  return (
    <div className="view pf">
      <div className="view-head">
        <div className="view-controls">
          <button className={`chip pf-filters-btn${activeFilters ? ' on' : ''}`} aria-expanded={filtersOpen} onClick={() => setFiltersOpen((v) => !v)}>
            Filters{activeFilters ? ` \u00b7 ${activeFilters}` : ''} {filtersOpen ? '\u25b4' : '\u25be'}
          </button>
          <span className="muted pf-count-phone">{peopleCount} people</span>
          <span className={`pf-opts${filtersOpen ? ' open' : ''}`}>
          <label className="field">
            <span>Show ancestors of</span>
            <select value={root} onChange={(e) => { setRoot(e.target.value); setSel(null); }}>
              <option value="">Everyone in the tree</option>
              {sides.map((s, i) => (
                <option key={s.label} value={`side:${i}`}>{s.label}</option>
              ))}
              <optgroup label="One person's line">
                {pickable.map((l) => (
                  <option key={l.person.id} value={l.person.id}>{l.person.name} ({l.start})</option>
                ))}
              </optgroup>
            </select>
          </label>
          <span className="muted">{peopleCount} people with a recorded job</span>
          <span className="vw-sep" />
          {MODES.map(([m, label]) => (
            <button key={m} className={`chip${mode === m ? ' on' : ''}`} aria-pressed={mode === m} onClick={() => setMode(m)}>
              {label}
            </button>
          ))}
          <span className="vw-sep" />
          <button className={`chip${grouped ? ' on' : ''}`} aria-pressed={grouped} onClick={() => { setGrouped(!grouped); setSel(null); }} title="Merge similar jobs, such as grocery, bank and railroad clerks, into one">
            Group similar professions
          </button>
          <button className={`chip${showInferred ? ' on' : ''}`} aria-pressed={showInferred} onClick={() => { setShowInferred(!showInferred); setSel(null); }} title="Also show jobs read into the records (military service, family stores, school teaching and so on). Each person's page says how I got there.">
            Show inferred professions{showInferred ? '' : ` (+${inferredCount})`}
          </button>
          </span>
        </div>
        <div className="rv-info pf-hint">
          <span className="muted">Click a profession to see who worked in it, then a name to open that person.</span>
        </div>
      </div>

      <div className="pf-body">
      <div className="pf-stage">
        {cats.length === 0 && <p className="muted">No one in this selection has a recorded profession.</p>}

        {mode === 'bubbles' && cats.length > 0 && (
          <div className="pf-zoomwrap">
          <svg
            ref={svgRef}
            className="pf-bubbles"
            viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`}
            role="img"
            aria-label="Professions as bubbles sized by number of people"
            onPointerDown={(e) => {
              touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
              if (touches.current.size === 2) {
                // Two fingers: pinch to zoom, and the midpoint pans.
                const [a, b] = [...touches.current.values()];
                pinch.current = { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, vb };
                drag.current = null;
                moved.current = true;
                return;
              }
              drag.current = { sx: e.clientX, sy: e.clientY, vb, moved: false };
              moved.current = false;
            }}
            onPointerMove={(e) => {
              if (touches.current.has(e.pointerId)) touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
              const pz = pinch.current;
              if (pz && touches.current.size === 2) {
                const [a, b] = [...touches.current.values()];
                const start = toSvg(pz.mx, pz.my, pz.vb); // the chart point under the fingers when the pinch began
                const w = limitW(pz.vb.w * (pz.dist / (Math.hypot(a.x - b.x, a.y - b.y) || 1)));
                const h = w * ratio;
                // Keep that point under the fingers' current midpoint.
                const r = e.currentTarget.getBoundingClientRect();
                const k = Math.min(r.width / w, r.height / h);
                const cx = (a.x + b.x) / 2 - r.left - (r.width - w * k) / 2;
                const cy = (a.y + b.y) / 2 - r.top - (r.height - h * k) / 2;
                setVb({ x: start.x - cx / k, y: start.y - cy / k, w, h });
                return;
              }
              const d = drag.current;
              if (!d) return;
              if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 5) return;
              d.moved = true;
              moved.current = true;
              const k = toSvg(0, 0, d.vb).k;
              setVb({ ...d.vb, x: d.vb.x - (e.clientX - d.sx) / k, y: d.vb.y - (e.clientY - d.sy) / k });
            }}
            onPointerUp={(e) => { touches.current.delete(e.pointerId); pinch.current = null; drag.current = null; }}
            onPointerCancel={(e) => { touches.current.delete(e.pointerId); pinch.current = null; drag.current = null; }}
            onPointerLeave={(e) => { touches.current.delete(e.pointerId); pinch.current = null; drag.current = null; }}
          >
            {bubbles.map(({ c, x, y, r }) => (
              <g key={c.key} className={`pf-bub${sel === c.key ? ' sel' : ''}${!sel && !tapped && c === largest ? ' pf-pulse' : ''}`} onClick={() => { if (!moved.current) pick(c.key); }}>
                <circle cx={x} cy={y} r={r} className={c.sure === 0 ? 'pf-all-inf' : undefined} style={{ fill: colorOf(c.group), stroke: c.sure === 0 ? colorOf(c.group) : undefined }} />
                <text x={x} y={y - 2} textAnchor="middle" fontSize={Math.min(14, r / 3.2)}>{c.key}</text>
                <text x={x} y={y + 13} textAnchor="middle" fontSize={Math.min(13, r / 3.6)} className="pf-n">{c.people}</text>
              </g>
            ))}
          </svg>
          <div className="pf-zoom" role="group" aria-label="Zoom">
            <button className="chip" onClick={() => zoomCenter(1.4)} aria-label="Zoom in" data-zoom="in">+</button>
            <button className="chip" onClick={() => zoomCenter(1 / 1.4)} aria-label="Zoom out" data-zoom="out">{'\u2212'}</button>
            <button className="chip pf-reset" onClick={() => setVb(fit)}>Reset</button>
          </div>
          </div>
        )}

        {mode === 'list' && cats.length > 0 && (
          <ul className="pf-list">
            {[...cats]
              .sort((a, b) => a.key.localeCompare(b.key))
              .map((c) => (
                <li key={c.key}>
                  <div className="pf-list-head">
                    <i style={{ background: colorOf(c.group) }} />
                    <b>{c.key}</b>
                    <small className="muted">
                      {c.people} {c.people === 1 ? 'person' : 'people'}
                      {c.people > c.sure ? ` (${c.people - c.sure} inferred)` : ''}
                      {!grouped ? ` \u00b7 ${c.group}` : ''}
                    </small>
                  </div>
                  <div className="pf-list-people">
                    {c.works
                      .slice()
                      .sort((a, b) => a.life.person.name.localeCompare(b.life.person.name))
                      .map((w) => (
                        <span key={w.life.person.id + w.label} className="pf-person">
                          <button className={`link pf-who${w.life.person.id === selectedId ? ' sel' : ''}`} onClick={() => onSelect(w.life.person.id)}>
                            {w.life.person.name}
                          </button>
                          <small className="muted">
                            {' '}
                            {grouped && c.key !== w.label ? `${w.label}, ` : ''}
                            {w.est ? 'undated' : w.start === w.end ? w.start : `${w.start}\u2013${w.end}`}
                            {w.inferred && <em className="pf-inf"> ({tagOf(w)})</em>}
                          </small>
                          {w.inferred && w.basis && <div className="pf-basis">{w.basis}</div>}
                          <Proof work={w} index={index} onOpen={onOpenSource} />
                        </span>
                      ))}
                  </div>
                </li>
              ))}
          </ul>
        )}

        {mode === 'timeline' && (
          <div className="pf-time">
            <div className="pf-axis">
              <div />
              <div className="rv-ticks">
                {ticks.map((y) => (
                  <span key={y} style={{ left: `${pct(y)}%` }}>{y}</span>
                ))}
              </div>
            </div>
            {byTime.map((c) => (
              <div className="pf-row" key={c.key}>
                <button className={`pf-rowlabel${sel === c.key ? ' sel' : ''}`} onClick={() => pick(c.key)} title={`${c.people} people`}>
                  {c.key} <small>{c.people}</small>
                </button>
                <div className="pf-track">
                  {c.works.map((w) => (
                    <button
                      key={w.life.person.id + w.label}
                      className={`pf-bar${w.est ? ' est' : ''}${w.inferred ? ' inf' : ''}${w.life.person.id === selectedId ? ' sel' : ''}`}
                      style={{ left: `${pct(w.start)}%`, width: `${Math.max(pct(w.end) - pct(w.start), 1.2)}%`, background: colorOf(w.group) }}
                      title={`${w.life.person.name}: ${w.label}, ${w.est ? 'undated' : `${w.start}–${w.end}`}${w.inferred ? ` (${tagOf(w)}) ${w.basis ?? ''}` : ''}`}
                      onClick={() => onSelect(w.life.person.id)}
                    >
                      {w.life.person.name}
                    </button>
                  ))}
                </div>
              </div>
            ))}
            <p className="vw-note">Faded bars have no date on the record, so they sit at about age 25. Dashed bars are inferred jobs. Click a bar to open that person.</p>
          </div>
        )}

      </div>
      {!chosen && largest && (
        <button className="pf-peek" onClick={() => pick(largest.key)}>
          <span><b>{largest.key}</b> <span className="muted">{'\u00b7'} {largest.people} {largest.people === 1 ? 'person' : 'people'} {'\u00b7'} largest group</span></span>
          <span aria-hidden="true">{'\u2303'}</span>
        </button>
      )}
      {chosen && (
        <aside className={`pf-aside tab-${pfTab}`} aria-label={`People who worked as ${chosen.key}`}>
          <div className="pf-aside-head">
            <i style={{ background: colorOf(chosen.group) }} />
            <h3>{chosen.key}</h3>
            <button className="chip" onClick={() => setSel(null)} aria-label="Close">
              {'\u00d7'}
            </button>
          </div>
          <p className="muted">
            {chosen.people} {chosen.people === 1 ? 'person' : 'people'}
            {chosen.people > chosen.sure ? `, ${chosen.people - chosen.sure} inferred` : ''}
            {!grouped ? ` \u00b7 ${chosen.group}` : ''}
          </p>
          {PROFESSION_INFO[chosen.key] && (
            <div className="pf-tabs" role="tablist">
              <button role="tab" aria-selected={pfTab === 'people'} className={pfTab === 'people' ? 'on' : ''} onClick={() => setPfTab('people')}>People</button>
              <button role="tab" aria-selected={pfTab === 'means'} className={pfTab === 'means' ? 'on' : ''} onClick={() => setPfTab('means')}>What it means</button>
            </div>
          )}
          {PROFESSION_INFO[chosen.key] && (
            <div className="pf-sec pf-sec-means">
              <h4 className="pf-aside-sub">What it means</h4>
              <p className="pf-means">{PROFESSION_INFO[chosen.key]}</p>
            </div>
          )}
          <div className="pf-sec pf-sec-people">
          <h4 className="pf-aside-sub">In the family</h4>
          <ul className="pf-aside-list">
            {chosen.works
              .slice()
              .sort((a, b) => a.start - b.start)
              .map((w) => (
                <li key={w.life.person.id + w.label}>
                  <button className={`link pf-who${w.life.person.id === selectedId ? ' sel' : ''}`} onClick={() => onSelect(w.life.person.id)}>
                    {w.life.person.name}
                  </button>
                  <small className="muted">
                    {' '}
                    {grouped && chosen.key !== w.label ? `${w.label}, ` : ''}
                    {w.est ? 'undated' : w.start === w.end ? w.start : `${w.start}\u2013${w.end}`}
                    {w.inferred && <em className="pf-inf"> ({tagOf(w)})</em>}
                  </small>
                  {w.inferred && w.basis && <div className="pf-basis">{w.basis}</div>}
                  <Proof work={w} index={index} onOpen={onOpenSource} />
                </li>
              ))}
          </ul>
          </div>
        </aside>
      )}
      </div>
      <p className="vw-note">
        Built from each person's "occupation" records ({work.length} entries{showInferred ? ', including inferred ones' : `; ${inferredCount} more inferred ones are hidden`}). Colours show the group. Dashed or labelled "inferred" means I read it into the records; open the person to see how I got there.
      </p>
    </div>
  );
}
