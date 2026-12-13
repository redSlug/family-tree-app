import { EventLink } from '../components/EventLink';
import { useEffect, useMemo, useRef, useState } from 'react';
import { HISTORY, HISTORY_KINDS, KIND_COLOR, visibleFor, type HistoryEvent, type HistoryKind } from '../history';
import type { Index } from '../lib';
import { ancestorSet, sideColor, sideLabelsOf, type Life, type Side } from '../timeline';
import type { TreeData } from '../types';

interface Props {
  data: TreeData;
  index: Index;
  lives: Life[];
  sides: Side[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}

const Y_END = 2050; // a little past today so labels at the right edge are not cut off

function overlap(life: Life, labels: string[]): string[] {
  return HISTORY.filter((e) => life.start <= e.end && life.end >= e.start && visibleFor(e, labels)).map((e) => {
    const a = Math.max(e.start, life.start) - life.start;
    const z = Math.min(e.end, life.end) - life.start;
    return `${e.name} (${z - a <= 1 ? `age ${a}` : `ages ${a}–${z}`})`;
  });
}

/** Events a person lived through: a few at first, the rest on request, never a wall of text. Keyed by person so it closes for the next one. */
const SHOWN = 8;
function LivedThrough({ items }: { items: string[] }) {
  const [all, setAll] = useState(false);
  if (!items.length) return <> none of the listed events.</>;
  const shown = all ? items : items.slice(0, SHOWN);
  return (
    <>
      <span className={all ? 'rv-lived rv-lived-all' : 'rv-lived'}> {shown.join('; ')}</span>
      {items.length > SHOWN && (
        <>
          {all ? '' : `; and ${items.length - SHOWN} more`}{' '}
          <button className="link" onClick={() => setAll((v) => !v)}>
            {all ? 'Show fewer' : `Show all ${items.length}`}
          </button>
        </>
      )}
    </>
  );
}

export function TimeRiver({ index, lives, sides, selectedId, onSelect }: Props) {
  const [root, setRoot] = useState(''); // '', 'side:0', 'side:1', or a person id
  const [layers, setLayers] = useState<Set<HistoryKind>>(new Set(['Inventions']));
  const [event, setEvent] = useState<HistoryEvent | null>(null);
  // Phones: how much of the chart the history events take (the rest is people). Drag the bar between them to change it.
  const [split, setSplit] = useState(() => {
    try { const v = Number(localStorage.getItem('rv-split')); return v >= 0.1 && v <= 0.8 ? v : 0.2; } catch { return 0.2; }
  });
  const bodyRef = useRef<HTMLDivElement>(null);
  const dragSplit = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!(e.buttons & 1) && e.pointerType === 'mouse') return;
    const r = bodyRef.current?.getBoundingClientRect();
    if (!r) return;
    const v = Math.min(0.8, Math.max(0.1, (e.clientY - r.top) / r.height));
    setSplit(v);
    try { localStorage.setItem('rv-split', String(v)); } catch { /* not saved */ }
  };
  const [kindsOpen, setKindsOpen] = useState(false); // phones: the event-type chips open from one Filter button
  const [hover, setHover] = useState<number | null>(null);
  const [showWho, setShowWho] = useState(false); // the names of everyone who lived through the chosen event
  useEffect(() => setShowWho(false), [event]);
  // Phones: the two instruction lines are replaced by one tip that floats at the bottom until it is dismissed (remembered).
  const [tipOpen, setTipOpen] = useState(() => {
    try { return localStorage.getItem('rv-tip-seen') !== '1'; } catch { return true; }
  });
  const closeTip = () => {
    setTipOpen(false);
    try { localStorage.setItem('rv-tip-seen', '1'); } catch { /* not saved */ }
  };
  const overRef = useRef<HTMLDivElement>(null);

  const list = useMemo(() => {
    let keep: Set<string> | null = null;
    if (root.startsWith('side:')) keep = sides[Number(root.slice(5))]?.ids ?? null;
    else if (root) keep = ancestorSet(index, [root]);
    return lives.filter((l) => !keep || keep.has(l.person.id)).sort((a, b) => a.start - b.start || a.person.name.localeCompare(b.person.name));
  }, [lives, sides, root, index]);

  // Which sides' history to show: the chosen side, the chosen person's side(s), or everything.
  const showLabels = useMemo(
    () => (root.startsWith('side:') ? [sides[Number(root.slice(5))]?.label ?? ''] : root ? sideLabelsOf(root, sides) : undefined),
    [root, sides],
  );

  // The axis starts just before the earliest birth, so the first lives are on screen.
  const y0 = Math.floor((Math.min(...lives.map((l) => l.start)) - 10) / 50) * 50;
  const pct = (y: number) => ((y - y0) / (Y_END - y0)) * 100;
  const ticks: number[] = [];
  for (let y = y0; y <= Y_END; y += 50) ticks.push(y);

  const pickable = useMemo(
    () => lives.filter((l) => l.person.fatherId || l.person.motherId).sort((a, b) => a.person.name.localeCompare(b.person.name)),
    [lives],
  );

  // Every event gets a readable label: events are packed into as many rows as needed so labels never overlap.
  const labelPct = (e: HistoryEvent) => e.name.length * 0.62 + 1.5;
  const lanes = useMemo(() => {
    const out = new Map<HistoryKind, Array<Array<{ e: HistoryEvent; dot: boolean }>>>();
    const p = (y: number) => ((y - y0) / (Y_END - y0)) * 100;
    for (const k of HISTORY_KINDS) {
      const rows: Array<{ end: number; items: Array<{ e: HistoryEvent; dot: boolean }> }> = [];
      for (const e of HISTORY.filter((x) => x.kind === k && visibleFor(x, showLabels)).sort((a, b) => a.start - b.start)) {
        const startP = p(e.start);
        const labelEnd = Math.max(p(e.end), startP + labelPct(e));
        let row = rows.find((r) => r.end + 0.4 < startP);
        if (!row) {
          row = { end: -99, items: [] };
          rows.push(row);
        }
        row.items.push({ e, dot: false });
        row.end = labelEnd;
      }
      out.set(k, rows.map((r) => r.items));
    }
    return out;
  }, [y0, showLabels]);

  const toggleLayer = (k: HistoryKind) =>
    setLayers((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });

  const rows = useMemo(
    () =>
      list.map((l) => {
        const color = sideColor(l.person.id, sides);
        return (
          <div className="rv-row lane" key={l.person.id}>
            <div className="rv-label" title={l.person.name}>
              <button className={`rv-name${l.person.id === selectedId ? ' sel' : ''}`} onClick={() => onSelect(l.person.id)}>
                {l.person.name}
              </button>
            </div>
            <div className="rv-track">
              <button
                className={`rv-bar${l.openEnd ? ' open' : ''}${l.person.id === selectedId ? ' sel' : ''}${l.person.confidence === 'potential' ? ' potential' : ''}`}
                style={{ left: `${pct(l.start)}%`, width: `${Math.max(pct(l.end) - pct(l.start), 0.8)}%`, background: color }}
                onClick={() => onSelect(l.person.id)}
                title={`${l.person.name}, ${l.hasBirth ? l.start : '?'}–${l.openEnd ? 'death unknown' : l.end}`}
              >
                {l.hasBirth ? l.start : '?'}–{l.openEnd ? '?' : l.end}
              </button>
            </div>
          </div>
        );
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [list, selectedId, sides, y0],
  );

  const alive = hover === null ? [] : list.filter((l) => l.start <= hover && l.end >= hover);
  const selectedLife = selectedId ? lives.find((l) => l.person.id === selectedId) : undefined;

  const onMove = (e: React.MouseEvent) => {
    const el = overRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right) return setHover(null);
    setHover(Math.round(y0 + ((e.clientX - r.left) / r.width) * (Y_END - y0)));
  };

  return (
    <div className="view rv">
      <div className="view-head">
        <div className="view-controls">
          <label className="field">
            <span>Show ancestors of</span>
            <select value={root} onChange={(e) => { setRoot(e.target.value); setEvent(null); }}>
              <option value="">Everyone in the tree</option>
              {sides.map((s, i) => (
                <option key={s.label} value={`side:${i}`}>
                  {s.label}
                </option>
              ))}
              <optgroup label="One person's line">
                {pickable.map((l) => (
                  <option key={l.person.id} value={l.person.id}>
                    {l.person.name} ({l.start})
                  </option>
                ))}
              </optgroup>
            </select>
          </label>
          <span className="muted">{list.length} people</span>
          <button className="chip rv-kinds-btn" aria-expanded={kindsOpen} onClick={() => setKindsOpen((v) => !v)}>
            History topics {'\u00b7'} {layers.size} {kindsOpen ? '\u25b4' : '\u25be'}
          </button>
          <span className={`rv-kinds${kindsOpen ? ' open' : ''}`}>
          <button className="chip" onClick={() => setLayers(new Set(HISTORY_KINDS))}>All</button>
          <button className="chip" onClick={() => setLayers(new Set())}>None</button>
          {HISTORY_KINDS.map((k) => (
            <button key={k} className={`chip${layers.has(k) ? ' on' : ''}`} aria-pressed={layers.has(k)} onClick={() => toggleLayer(k)}>
              {k}
            </button>
          ))}
          </span>
          <span className="vw-legend">
            {sides.map((s) => (
              <span key={s.label}>
                <i style={{ background: s.color }} />
                {s.label}
              </span>
            ))}
          </span>
        </div>
        <div className={`rv-readout${hover === null ? ' idle' : ''}`} aria-live="polite">
          {hover === null ? (
            <span className="muted">Move across the chart to see who was alive in any year.</span>
          ) : (
            <>
              <b className="rv-year">{hover}</b>
              {alive.length ? (
                <>
                  {alive.length} alive:{' '}
                  {alive.slice(0, 6).map((l, n) => (
                    <span key={l.person.id}>
                      {n > 0 ? ' \u00b7 ' : ''}
                      <button className="link rv-who" onClick={() => onSelect(l.person.id)} title="Open their profile">{l.person.name}</button> ({hover - l.start})
                    </span>
                  ))}
                  {alive.length > 6 ? ` \u00b7 +${alive.length - 6} more` : ''}
                </>
              ) : (
                'Nobody shown is recorded as alive.'
              )}
            </>
          )}
        </div>
        <div className={`rv-info${!event && !selectedLife ? ' idle' : ''}`}>
          {event ? (
            <>
              <b>
                {event.long ?? event.name}, {event.start === event.end ? event.start : `${event.start}–${event.end}`}.
              </b>
              <EventLink e={event} />{' '}
              
              {(() => {
                const through = list.filter((l) => l.start <= event.end && l.end >= event.start);
                return (
                  <>
                    {through.length} of {list.length} shown lived through some of it.{' '}
                    {through.length > 0 && (
                      <button className="link" onClick={() => setShowWho((v) => !v)} aria-expanded={showWho}>
                        {showWho ? 'Hide' : 'Who?'}
                      </button>
                    )}
                    {showWho && (
                      <span className="rv-who-list">
                        {through.slice(0, 40).map((l) => (
                          <button key={l.person.id} className="chip" onClick={() => onSelect(l.person.id)} title="Open their profile">{l.person.name}</button>
                        ))}
                        {through.length > 40 && <span className="muted">+{through.length - 40} more</span>}
                      </span>
                    )}
                  </>
                );
              })()}
            </>
          ) : selectedLife ? (
            <>
              <b>{selectedLife.person.name}</b> ({selectedLife.start}–{selectedLife.openEnd ? '?' : selectedLife.end}). Lived through:
              <LivedThrough key={selectedLife.person.id} items={overlap(selectedLife, sideLabelsOf(selectedLife.person.id, sides))} />
            </>
          ) : (
            <span className="muted">Click a name or a bar for a person's details, or a history event to see how many relatives lived through it.</span>
          )}
        </div>
      </div>

      <div className="rv-scroll" onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
        <div className="rv-body" ref={bodyRef} style={{ ["--split" as string]: split }}>
          <div className="rv-head">
            <div className="rv-axis">
              <div />
              <div className="rv-ticks">
                {ticks.map((y) => (
                  <span key={y} style={{ left: `${pct(y)}%` }}>
                    {y}
                  </span>
                ))}
              </div>
            </div>
            {HISTORY_KINDS.filter((k) => layers.has(k)).flatMap((k) =>
              (lanes.get(k) ?? []).map((lane, n) => (
                <div className="rv-row" key={`${k}${n}`}>
                  <div className="rv-label rv-cat" title={k}>{n === 0 ? k : ''}</div>
                  <div className="rv-track">
                    {lane.map(({ e, dot }) => (
                      <button
                        key={e.name}
                        className={`rv-ev${dot ? ' dot' : ''}${event === e ? ' on' : ''}`}
                        style={{ background: KIND_COLOR[k], left: `${pct(e.start)}%`, minWidth: dot ? undefined : `${Math.max(pct(e.end) - pct(e.start), labelPct(e))}%`, width: dot ? `max(${pct(e.end) - pct(e.start)}%, 9px)` : undefined }}
                        title={`${e.long ?? e.name} (${e.start === e.end ? e.start : `${e.start}\u2013${e.end}`})`}
                        onClick={() => setEvent(event === e ? null : e)}
                      >
                        {dot ? '' : e.name}
                      </button>
                    ))}
                  </div>
                </div>
              )),
            )}
          </div>
          <div
            className="rv-split"
            role="separator"
            aria-orientation="horizontal"
            aria-label="Drag to change how much room events and people get"
            onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
            onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && dragSplit(e)}
          >
            <i />
          </div>
          <div className="rv-people">{rows}</div>
          <div className="rv-over" ref={overRef}>
            {event && (
              <div className="rv-stripe" style={{ left: `${pct(event.start)}%`, width: `${Math.max(pct(event.end) - pct(event.start), 0.4)}%` }} />
            )}
            {hover !== null && <div className="rv-cursor" style={{ left: `${pct(hover)}%` }} />}
          </div>
        </div>
      </div>
      {tipOpen && (
        <div className="rv-tip" role="status">
          <span>Tap a name or bar for someone's details, or an event to see how many relatives lived through it.</span>
          <button className="chip" onClick={closeTip}>Got it</button>
        </div>
      )}
      <p className="vw-note">Dotted right edge = death year not recorded, so the bar shows an assumed 45 years or the last dated record.</p>
    </div>
  );
}
