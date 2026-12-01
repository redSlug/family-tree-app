import { useEffect, useMemo, useRef, useState } from 'react';
import type { Index } from '../lib';
import { yearNum } from '../timeline';
import type { Person } from '../types';

interface Props {
  index: Index;
  rootId: string;
  selectedId: string | null;
  onSelect: (id: string) => void;
}

const PLOT = 430; // radius (px in the SVG) of the oldest ring
const GEN_COLORS = ['#3b6ea5', '#f39a2d', '#3aa04b', '#d9433a', '#8e6bbf', '#2aa0a0', '#c0407a', '#8a6d1f', '#5d6b7a'];

interface Node {
  p: Person;
  g: number;
  year: number;
  /** Where in the birth-year-less guess the date came from */
  guessed: boolean;
  parents: Node[];
  leaf: number; // position among the outermost people; parents sit at the average of theirs
  r: number;
  a: number;
}

const pt = (r: number, a: number): [number, number] => [r * Math.cos(a), r * Math.sin(a)];
const P = (r: number, a: number) => pt(r, a).map((n) => n.toFixed(1)).join(',');

function shortName(p: Person, g: number): string {
  const parts = p.name.split(' ');
  if (parts.length < 2) return p.name;
  return g <= 2 ? `${parts[0]} ${parts[parts.length - 1]}` : `${parts[0]} ${parts[parts.length - 1][0]}.`;
}

/**
 * Ancestors as a radial tree: you in the middle, each person a circle on the ring of their birth year
 * (older = further out), with a curved line to each parent.
 */
export function FanChart({ index, rootId, selectedId, onSelect }: Props) {
  // How many generations of ancestors exist above the centre person; the chart opens at 7 and can be set to fewer or to all.
  const maxGens = useMemo(() => {
    const depth = (id: string | undefined, seen: Set<string>): number => {
      const q = id ? index.byId.get(id) : undefined;
      if (!q || seen.has(q.id)) return 0;
      const next = new Set(seen).add(q.id);
      return 1 + Math.max(depth(q.fatherId, next), depth(q.motherId, next));
    };
    return Math.max(1, depth(rootId, new Set()) - 1);
  }, [index, rootId]);
  const [pick, setPick] = useState<number | null>(typeof window !== 'undefined' && window.innerWidth < 700 ? 5 : 7); // null = all generations; opens at 7 (5 on a phone, so names stay readable)
  const gens = pick === null ? maxGens : Math.min(pick, maxGens);

  const { nodes, rings } = useMemo(() => {
    const all: Node[] = [];
    const build = (id: string | undefined, g: number, childYear: number): Node | undefined => {
      const p = id ? index.byId.get(id) : undefined;
      if (!p) return undefined;
      const known = yearNum(p.birth?.date);
      const n: Node = { p, g, year: known ?? childYear - 30, guessed: !known, parents: [], leaf: 0, r: 0, a: 0 };
      all.push(n);
      if (g < gens) n.parents = [build(p.fatherId, g + 1, n.year), build(p.motherId, g + 1, n.year)].filter((x): x is Node => !!x);
      return n;
    };
    const root = build(rootId, 0, 2000);
    if (!root) return { nodes: [] as Node[], rings: [] as number[] };

    let leaves = 0;
    const place = (n: Node): number => {
      n.leaf = n.parents.length ? n.parents.map(place).reduce((x, y) => x + y, 0) / n.parents.length : leaves++;
      return n.leaf;
    };
    place(root);
    const maxY = Math.max(...all.map((n) => n.year));
    const minY = Math.min(...all.map((n) => n.year));
    const scale = PLOT / Math.max(maxY - minY, 1);
    for (const n of all) {
      n.r = (maxY - n.year) * scale;
      n.a = (n.leaf / Math.max(leaves, 1)) * 2 * Math.PI - Math.PI / 2;
    }
    const step = [10, 25, 50, 100].find((s) => (maxY - minY) / s <= 9) ?? 100;
    const ticks: number[] = [];
    for (let y = Math.ceil(minY / step) * step; y <= maxY; y += step) ticks.push(y);
    return { nodes: all, rings: ticks };
  }, [index, rootId, gens]);

  const maxY = nodes.length ? Math.max(...nodes.map((n) => n.year)) : 0;
  const minY = nodes.length ? Math.min(...nodes.map((n) => n.year)) : 0;
  const rOf = (y: number) => (maxY - y) * (PLOT / Math.max(maxY - minY, 1));
  const V = PLOT + 120;

  // On a phone the chart is drawn at a readable size and scrolled, starting at its centre.
  const scrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = scrollRef.current;
    if (el && window.innerWidth < 700) {
      el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2;
    }
  }, [pick]);
  // On a phone, picking a person scrolls the chart so that person sits in the middle of the half of the screen the chart keeps.
  useEffect(() => {
    const el = scrollRef.current;
    const svg = el?.querySelector('svg');
    const n = selectedId ? nodes.find((q) => q.p.id === selectedId) : undefined;
    if (!el || !svg || !n || window.innerWidth >= 700) return;
    const frame = requestAnimationFrame(() => {
      const [x, y] = pt(n.r, n.a);
      const k = svg.clientWidth / (2 * V);
      el.scrollTo({ left: (x + V) * k - el.clientWidth / 2, top: (y + V) * k - el.clientHeight / 2, behavior: 'smooth' });
    });
    return () => cancelAnimationFrame(frame);
  }, [selectedId]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="view fan">
      <div className="view-controls">
        <label className="field">
          <span>Generations</span>
          <select value={pick === null ? 'all' : gens} onChange={(e) => setPick(e.target.value === 'all' ? null : Number(e.target.value))}>
            <option value="all">All ({maxGens})</option>
            {Array.from({ length: Math.max(maxGens - 2, 0) }, (_, i) => i + 2).map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <span className="muted">Each ring is a year; the further out, the older. Colour = generation. Click a person for details.</span>
      </div>
      <div className="fan-scroll" ref={scrollRef}>
      <svg className="fan-svg" viewBox={`${-V} ${-V} ${2 * V} ${2 * V}`} role="img" aria-label="Ancestor tree as concentric rings of years">
        {rings.map((y) => (
          <g key={y}>
            <circle className="fan-ring" r={rOf(y)} />
            <text className="fan-year" y={-rOf(y) + 4} textAnchor="middle">
              {y}
            </text>
          </g>
        ))}
        {nodes.flatMap((n) =>
          n.parents.map((q) => {
            const rm = (n.r + q.r) / 2;
            return (
              <path
                key={`${n.p.id}-${q.p.id}-${q.g}-${q.leaf}`}
                className={`fan-link${q.p.confidence === 'potential' ? ' potential' : ''}`}
                d={`M${P(n.r, n.a)}C${P(rm, n.a)} ${P(rm, q.a)} ${P(q.r, q.a)}`}
              />
            );
          }),
        )}
        {nodes.map((n, i) => {
          const flip = Math.cos(n.a) < 0;
          const deg = (n.a * 180) / Math.PI;
          const [x, y] = pt(n.r, n.a);
          const sel = n.p.id === selectedId;
          return (
            <g key={i} className={`fan-node${sel ? ' sel' : ''}`} onClick={() => onSelect(n.p.id)}>
              <title>{`${n.p.name}${n.guessed ? '' : ` (b. ${n.year})`}`}</title>
              <circle cx={x} cy={y} r={n.g === 0 ? 7 : 5.5} style={{ stroke: GEN_COLORS[n.g % GEN_COLORS.length] }} className={n.guessed ? 'guessed' : ''} />
              {n.g === 0 ? (
                <text className="fan-label" y={24} textAnchor="middle">
                  {n.p.name}
                </text>
              ) : (
                <text
                  className="fan-label"
                  transform={`rotate(${deg + (flip ? 180 : 0)}) translate(${flip ? -(n.r + 9) : n.r + 9},0)`}
                  textAnchor={flip ? 'end' : 'start'}
                  dominantBaseline="central"
                >
                  {shortName(n.p, n.g)}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      </div>
      <p className="vw-note">
        People with no recorded birth year are placed about 30 years before their child (hollow dashed circle).
      </p>
    </div>
  );
}
