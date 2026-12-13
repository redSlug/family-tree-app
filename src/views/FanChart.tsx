import { useEffect, useMemo, useRef, useState } from 'react';
import { findLeadGroups, type NodeRole } from '../layout';
import type { Index } from '../lib';
import { yearNum } from '../timeline';
import type { Person, Source, Union } from '../types';

interface Props {
  index: Index;
  unions: Union[];
  sources: Source[];
  rootId: string;
  selectedId: string | null;
  onSelect: (id: string) => void;
  showSiblings?: boolean;
  showLeads?: boolean;
}

const PLOT = 430; // radius (px in the SVG) of the oldest ring
const GEN_COLORS = ['#3b6ea5', '#f39a2d', '#3aa04b', '#d9433a', '#8e6bbf', '#2aa0a0', '#c0407a', '#8a6d1f', '#5d6b7a'];

interface Node {
  p: Person;
  g: number;
  year: number;
  /** Where in the birth-year-less guess the date came from */
  guessed: boolean;
  role: NodeRole;
  parents: Node[];
  leaf: number; // position among the outermost people; parents sit at the average of theirs
  r: number;
  a: number;
}

interface FanEdge {
  key: string;
  from: Node;
  to: Node;
  kind: NodeRole;
  potential: boolean;
}

const pt = (r: number, a: number): [number, number] => [r * Math.cos(a), r * Math.sin(a)];
const P = (r: number, a: number) => pt(r, a).map((n) => n.toFixed(1)).join(',');

function shortName(p: Person, g: number): string {
  const parts = p.name.split(' ');
  if (parts.length < 2) return p.name;
  return g <= 2 ? `${parts[0]} ${parts[parts.length - 1]}` : `${parts[0]} ${parts[parts.length - 1][0]}.`;
}

/**
 * Ancestors, siblings, and research leads as a single radial tree: you in the middle, each person a clickable bubble
 * on the ring of their birth year (older = further out), with curved lines to parents or anchor relatives.
 * Mockup 1 status colours: direct ancestors keep generation colour, siblings/relatives are teal, conflicts amber, leads lavender.
 */
export function FanChart({ index, unions, sources, rootId, selectedId, onSelect, showSiblings = true, showLeads = true }: Props) {
  const maxGens = useMemo(() => {
    const depth = (id: string | undefined, seen: Set<string>): number => {
      const q = id ? index.byId.get(id) : undefined;
      if (!q || seen.has(q.id)) return 0;
      const next = new Set(seen).add(q.id);
      return 1 + Math.max(depth(q.fatherId, next), depth(q.motherId, next));
    };
    return Math.max(1, depth(rootId, new Set()) - 1);
  }, [index, rootId]);

  const [pick, setPick] = useState<number | null>(5);
  const gens = pick === null ? maxGens : Math.min(pick, maxGens);

  const { nodes, edges, rings, totalReal, shownReal } = useMemo(() => {
    const all: Node[] = [];
    const nodeById = new Map<string, Node>();
    const edgeList: FanEdge[] = [];

    const build = (id: string | undefined, g: number, childYear: number): Node | undefined => {
      const p = id ? index.byId.get(id) : undefined;
      if (!p) return undefined;
      const existing = nodeById.get(p.id);
      if (existing) return existing;
      const known = yearNum(p.birth?.date);
      const n: Node = { p, g, year: known ?? childYear - 30, guessed: !known, role: 'direct', parents: [], leaf: 0, r: 0, a: 0 };
      all.push(n);
      nodeById.set(p.id, n);
      if (g < gens) {
        n.parents = [build(p.fatherId, g + 1, n.year), build(p.motherId, g + 1, n.year)].filter((x): x is Node => !!x);
      }
      return n;
    };

    const root = build(rootId, 0, 2000);
    if (!root) return { nodes: [] as Node[], edges: [] as FanEdge[], rings: [] as number[], totalReal: 0, shownReal: 0 };

    let leaves = 0;
    const place = (n: Node, visited: Set<string>): number => {
      if (visited.has(n.p.id)) return n.leaf;
      visited.add(n.p.id);
      n.leaf = n.parents.length ? n.parents.map((q) => place(q, visited)).reduce((x, y) => x + y, 0) / n.parents.length : leaves++;
      return n.leaf;
    };
    place(root, new Set());

    const leafSpan = Math.max(leaves, 1);
    const angleForLeaf = (leaf: number) => (leaf / leafSpan) * 2 * Math.PI - Math.PI / 2;
    for (const n of all) n.a = angleForLeaf(n.leaf);

    // Direct parent edges.
    for (const n of all) {
      for (const q of n.parents) {
        edgeList.push({ key: `${n.p.id}>${q.p.id}`, from: n, to: q, kind: 'direct', potential: q.p.confidence === 'potential' });
      }
    }

    // Partner lookup from unions.
    const partnersOf = new Map<string, string[]>();
    for (const u of unions) {
      const [a, b] = u.partners;
      if (!index.byId.has(a) || !index.byId.has(b)) continue;
      partnersOf.set(a, [...(partnersOf.get(a) ?? []), b]);
      partnersOf.set(b, [...(partnersOf.get(b) ?? []), a]);
    }

    // Track small angular offsets used around each anchor so sibling & lead bubbles fan out cleanly without stacking.
    const usedOffsets = new Map<string, number>();
    const nextAngleNear = (anchor: Node, step = 0.038) => {
      const k = usedOffsets.get(anchor.p.id) ?? 0;
      usedOffsets.set(anchor.p.id, k + 1);
      const sign = k % 2 === 0 ? 1 : -1;
      const mag = Math.floor(k / 2) + 1;
      return anchor.a + sign * mag * step;
    };

    // 1. Render EVERY sibling of every shown direct ancestor right on their actual birth-year ring (no "+9" collapse).
    if (showSiblings) {
    const directSnapshot = [...all];
    for (const n of directSnapshot) {
      if (!n.parents.length) continue;
      const shownParentIds = new Set(n.parents.map((q) => q.p.id));
      const sibs = [...index.byId.values()]
        .filter((s) => !s.generic && !s.redacted && !nodeById.has(s.id) && ((s.fatherId && shownParentIds.has(s.fatherId)) || (s.motherId && shownParentIds.has(s.motherId))))
        .sort((a, b) => (yearNum(a.birth?.date) ?? 9999) - (yearNum(b.birth?.date) ?? 9999));

      for (const sib of sibs) {
        const known = yearNum(sib.birth?.date);
        const sNode: Node = {
          p: sib,
          g: n.g,
          year: known ?? n.year,
          guessed: !known,
          role: 'sibling',
          parents: [],
          leaf: n.leaf,
          r: 0,
          a: nextAngleNear(n, 0.032),
        };
        all.push(sNode);
        nodeById.set(sib.id, sNode);
        for (const par of n.parents) {
          if (par.p.id === sib.fatherId || par.p.id === sib.motherId) {
            edgeList.push({ key: `${sib.id}>${par.p.id}`, from: sNode, to: par, kind: 'sibling', potential: sib.confidence === 'potential' });
          }
        }
        // Any sibling's other parent not yet shown.
        for (const pid of [sib.fatherId, sib.motherId]) {
          if (!pid || nodeById.has(pid)) continue;
          const otherP = index.byId.get(pid);
          if (!otherP || otherP.generic || otherP.redacted) continue;
          const pk = yearNum(otherP.birth?.date);
          const pNode: Node = {
            p: otherP,
            g: n.g + 1,
            year: pk ?? sNode.year - 30,
            guessed: !pk,
            role: 'sibling',
            parents: [],
            leaf: n.leaf,
            r: 0,
            a: nextAngleNear(sNode, 0.03),
          };
          all.push(pNode);
          nodeById.set(otherP.id, pNode);
          edgeList.push({ key: `${sib.id}>${otherP.id}`, from: sNode, to: pNode, kind: 'sibling', potential: otherP.confidence === 'potential' });
        }
      }
    }

    // 2. Place remaining connected spouses, children, and parents of non-direct placed relatives.
    let progress = true;
    while (progress) {
      progress = false;
      for (const node of all.slice()) {
        // Spouses from unions.
        for (const spId of partnersOf.get(node.p.id) ?? []) {
          if (nodeById.has(spId)) continue;
          const sp = index.byId.get(spId);
          if (!sp || sp.generic || sp.redacted) continue;
          const known = yearNum(sp.birth?.date);
          const spNode: Node = {
            p: sp,
            g: node.g,
            year: known ?? node.year,
            guessed: !known,
            role: 'sibling',
            parents: [],
            leaf: node.leaf,
            r: 0,
            a: nextAngleNear(node, 0.032),
          };
          all.push(spNode);
          nodeById.set(sp.id, spNode);
          edgeList.push({ key: `sp:${node.p.id}>${sp.id}`, from: node, to: spNode, kind: 'sibling', potential: sp.confidence === 'potential' });
          progress = true;
        }
        // Parents & children of non-direct placed relatives.
        if (node.role === 'sibling') {
          for (const pid of [node.p.fatherId, node.p.motherId]) {
            if (!pid || nodeById.has(pid)) continue;
            const par = index.byId.get(pid);
            if (!par || par.generic || par.redacted) continue;
            const known = yearNum(par.birth?.date);
            const pNode: Node = {
              p: par,
              g: node.g + 1,
              year: known ?? node.year - 30,
              guessed: !known,
              role: 'sibling',
              parents: [],
              leaf: node.leaf,
              r: 0,
              a: nextAngleNear(node, 0.032),
            };
            all.push(pNode);
            nodeById.set(par.id, pNode);
            edgeList.push({ key: `${node.p.id}>${par.id}`, from: node, to: pNode, kind: 'sibling', potential: par.confidence === 'potential' });
            progress = true;
          }
          for (const child of index.byId.values()) {
            if (child.generic || child.redacted || nodeById.has(child.id)) continue;
            if (child.fatherId !== node.p.id && child.motherId !== node.p.id) continue;
            const known = yearNum(child.birth?.date);
            const cNode: Node = {
              p: child,
              g: Math.max(0, node.g - 1),
              year: known ?? node.year + 28,
              guessed: !known,
              role: 'sibling',
              parents: [],
              leaf: node.leaf,
              r: 0,
              a: nextAngleNear(node, 0.032),
            };
            all.push(cNode);
            nodeById.set(child.id, cNode);
            edgeList.push({ key: `${child.id}>${node.p.id}`, from: cNode, to: node, kind: 'sibling', potential: child.confidence === 'potential' });
            progress = true;
          }
        }
      }
    }
    }

    // 3. Attach all unlinked & conflicting research leads right inside the radial chart beside their anchor person.
    if (showLeads) {
    const fullAdj = new Map<string, string[]>();
    const addFull = (a: string, b: string) => {
      fullAdj.set(a, [...(fullAdj.get(a) ?? []), b]);
      fullAdj.set(b, [...(fullAdj.get(b) ?? []), a]);
    };
    for (const p of index.byId.values()) {
      if (p.fatherId && index.byId.has(p.fatherId)) addFull(p.id, p.fatherId);
      if (p.motherId && index.byId.has(p.motherId)) addFull(p.id, p.motherId);
    }
    for (const u of unions) if (index.byId.has(u.partners[0]) && index.byId.has(u.partners[1])) addFull(u.partners[0], u.partners[1]);
    const connected = new Set<string>();
    const cq = [rootId];
    while (cq.length) {
      const cur = cq.shift()!;
      if (connected.has(cur)) continue;
      connected.add(cur);
      for (const n of fullAdj.get(cur) ?? []) if (!connected.has(n)) cq.push(n);
    }

    const leadGroups = findLeadGroups(index.byId, unions, sources, connected, rootId);
    for (const g of leadGroups) {
      const anchor = nodeById.get(g.anchorId) ?? (pick === null ? root : undefined);
      if (!anchor) continue;
      const memberSet = new Set(g.members.map((m) => m.id));
      const baseAngle = nextAngleNear(anchor, 0.055);

      const q: Array<[Person, number, number, number]> = [[g.entry, g.outward ? anchor.g + 1 : anchor.g, g.outward ? anchor.year - 30 : anchor.year, baseAngle]];
      const seen = new Set<string>();
      while (q.length) {
        const [mp, mg, estYear, ang] = q.shift()!;
        if (seen.has(mp.id) || nodeById.has(mp.id)) continue;
        seen.add(mp.id);
        const known = yearNum(mp.birth?.date);
        const mNode: Node = {
          p: mp,
          g: mg,
          year: known ?? estYear,
          guessed: !known,
          role: g.kind,
          parents: [],
          leaf: anchor.leaf,
          r: 0,
          a: ang,
        };
        all.push(mNode);
        nodeById.set(mp.id, mNode);

        let subIdx = 0;
        const nextSubAngle = () => {
          const s = subIdx++;
          return ang + (s === 0 ? 0 : (s % 2 === 1 ? 1 : -1) * Math.ceil(s / 2) * 0.036);
        };
        for (const pid of [mp.fatherId, mp.motherId]) {
          if (pid && memberSet.has(pid) && !seen.has(pid)) {
            const pp = index.byId.get(pid);
            if (pp) q.push([pp, mg + 1, mNode.year - 30, nextSubAngle()]);
          }
        }
        for (const spId of partnersOf.get(mp.id) ?? []) {
          if (memberSet.has(spId) && !seen.has(spId)) {
            const sp = index.byId.get(spId);
            if (sp) q.push([sp, mg, mNode.year, nextSubAngle()]);
          }
        }
        for (const other of g.members) {
          if ((other.fatherId === mp.id || other.motherId === mp.id) && !seen.has(other.id)) {
            q.push([other, Math.max(0, mg - 1), mNode.year + 28, nextSubAngle()]);
          }
        }
      }

      const entryNode = nodeById.get(g.entry.id);
      if (entryNode) {
        edgeList.push({ key: `lead:${anchor.p.id}>${entryNode.p.id}`, from: anchor, to: entryNode, kind: g.kind, potential: true });
      }
      const addedInternal = new Set<string>();
      for (const m of g.members) {
        const mn = nodeById.get(m.id);
        if (!mn) continue;
        for (const pid of [m.fatherId, m.motherId]) {
          const pn = pid && memberSet.has(pid) ? nodeById.get(pid) : undefined;
          if (pn) {
            const k = `${m.id}>${pid}`;
            if (!addedInternal.has(k)) {
              addedInternal.add(k);
              edgeList.push({ key: k, from: mn, to: pn, kind: g.kind, potential: true });
            }
          }
        }
        for (const spId of partnersOf.get(m.id) ?? []) {
          const sn = memberSet.has(spId) ? nodeById.get(spId) : undefined;
          if (sn) {
            const k = [m.id, spId].sort().join('~');
            if (!addedInternal.has(k)) {
              addedInternal.add(k);
              edgeList.push({ key: `sp:${k}`, from: mn, to: sn, kind: g.kind, potential: true });
            }
          }
        }
      }
    }
    }

    // Compute radial distance for every node from its birth year.
    const maxY = Math.max(...all.map((n) => n.year));
    const minY = Math.min(...all.map((n) => n.year));
    const scale = PLOT / Math.max(maxY - minY, 1);
    for (const n of all) n.r = (maxY - n.year) * scale;

    const step = [10, 25, 50, 100].find((s) => (maxY - minY) / s <= 9) ?? 100;
    const ticks: number[] = [];
    for (let y = Math.ceil(minY / step) * step; y <= maxY; y += step) ticks.push(y);

    const totalReal = [...index.byId.values()].filter((p) => !p.generic && !p.redacted).length;
    const shownReal = all.filter((n) => !n.p.generic && !n.p.redacted).length;
    return { nodes: all, edges: edgeList, rings: ticks, totalReal, shownReal };
  }, [index, unions, sources, rootId, gens, pick, showSiblings, showLeads]);

  const maxY = nodes.length ? Math.max(...nodes.map((n) => n.year)) : 0;
  const minY = nodes.length ? Math.min(...nodes.map((n) => n.year)) : 0;
  const rOf = (y: number) => (maxY - y) * (PLOT / Math.max(maxY - minY, 1));
  const V = PLOT + 140;

  const scrollRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const stageRef = useRef<SVGGElement>(null);
  const zoomBtnRef = useRef<HTMLButtonElement>(null);
  const [dragging, setDragging] = useState(false);
  const camRef = useRef({ zoom: 1, x: 0, y: 0 });
  const dragRef = useRef<{ x: number; y: number; cx: number; cy: number; moved: boolean } | null>(null);
  const suppressClick = useRef(false);

  const clampZoom = (z: number) => Math.max(0.5, Math.min(5, z));

  // Mutate the SVG group's transform directly in the DOM so wheel/pinch/drag runs at 60-120fps with zero React re-renders.
  const applyCam = (next: { zoom: number; x: number; y: number }) => {
    camRef.current = next;
    if (stageRef.current) {
      stageRef.current.setAttribute('transform', `scale(${next.zoom.toFixed(4)}) translate(${(-next.x).toFixed(2)}, ${(-next.y).toFixed(2)})`);
    }
    if (zoomBtnRef.current) {
      zoomBtnRef.current.textContent = `${Math.round(next.zoom * 100)}%`;
    }
  };

  // Intercept wheel, trackpad pinch, Safari gesture events, and two-finger touch pinch so ONLY the Fan SVG zooms (just like ReactFlow on Tree).
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    const unitsPerPxFor = (zoom: number) => {
      const rect = svgRef.current?.getBoundingClientRect();
      const size = Math.min(rect?.width ?? 600, rect?.height ?? 600) || 600;
      return (2 * V) / zoom / size;
    };

    const clientToSvgOffset = (clientX: number, clientY: number, zoom: number) => {
      const rect = svgRef.current?.getBoundingClientRect();
      if (!rect) return [0, 0] as const;
      const u = unitsPerPxFor(zoom);
      return [(clientX - (rect.left + rect.width / 2)) * u, (clientY - (rect.top + rect.height / 2)) * u] as const;
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const cur = camRef.current;
      // Match ReactFlow: wheel and trackpad pinch always zoom smoothly around the cursor (drag pans).
      // Normalize line/page wheel modes and cap per-event delta so fast flicks never jump wildly.
      const rawDy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * 120 : e.deltaY;
      const dy = Math.max(-120, Math.min(120, rawDy));
      const factor = Math.exp(-dy * (e.ctrlKey ? 0.012 : 0.0028));
      const nextZoom = clampZoom(cur.zoom * factor);
      if (nextZoom === cur.zoom) return;
      const [ox, oy] = clientToSvgOffset(e.clientX, e.clientY, cur.zoom);
      const ratio = 1 - cur.zoom / nextZoom;
      applyCam({ zoom: nextZoom, x: cur.x + ox * ratio, y: cur.y + oy * ratio });
    };

    // Safari trackpad pinch fires non-standard gesture events; block native page zoom.
    const blockGesture = (e: Event) => e.preventDefault();

    let pinch: { dist: number; zoom: number; midX: number; midY: number; cx: number; cy: number } | null = null;
    let touchPan: { x: number; y: number; cx: number; cy: number; moved: boolean } | null = null;
    const touchDist = (a: Touch, b: Touch) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        e.preventDefault();
        touchPan = null;
        const [a, b] = [e.touches[0], e.touches[1]];
        const cur = camRef.current;
        pinch = {
          dist: touchDist(a, b) || 1,
          zoom: cur.zoom,
          midX: (a.clientX + b.clientX) / 2,
          midY: (a.clientY + b.clientY) / 2,
          cx: cur.x,
          cy: cur.y,
        };
      } else if (e.touches.length === 1) {
        suppressClick.current = false; // a new touch is a fresh tap unless it moves; otherwise one pan would block every later tap
        const t = e.touches[0];
        const cur = camRef.current;
        touchPan = { x: t.clientX, y: t.clientY, cx: cur.x, cy: cur.y, moved: false };
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 2 && pinch) {
        e.preventDefault();
        const [a, b] = [e.touches[0], e.touches[1]];
        const dist = touchDist(a, b) || 1;
        const nextZoom = clampZoom(pinch.zoom * (dist / pinch.dist));
        const midX = (a.clientX + b.clientX) / 2;
        const midY = (a.clientY + b.clientY) / 2;
        const u = unitsPerPxFor(nextZoom);
        applyCam({ zoom: nextZoom, x: pinch.cx - (midX - pinch.midX) * u, y: pinch.cy - (midY - pinch.midY) * u });
      } else if (e.touches.length === 1 && touchPan) {
        const t = e.touches[0];
        const dx = t.clientX - touchPan.x;
        const dy = t.clientY - touchPan.y;
        if (!touchPan.moved && Math.hypot(dx, dy) < 6) return;
        e.preventDefault();
        touchPan.moved = true;
        suppressClick.current = true;
        const u = unitsPerPxFor(camRef.current.zoom);
        applyCam({ zoom: camRef.current.zoom, x: touchPan.cx - dx * u, y: touchPan.cy - dy * u });
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) pinch = null;
      if (e.touches.length === 0) touchPan = null;
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('gesturestart', blockGesture);
    el.addEventListener('gesturechange', blockGesture);
    el.addEventListener('touchstart', onTouchStart, { passive: false });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd);
    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('gesturestart', blockGesture);
      el.removeEventListener('gesturechange', blockGesture);
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
    };
  }, [V]);

  // Center smoothly on the selected person on small screens.
  useEffect(() => {
    const n = selectedId ? nodes.find((q) => q.p.id === selectedId) : undefined;
    if (!n || window.innerWidth >= 700) return;
    const [x, y] = pt(n.r, n.a);
    applyCam({ zoom: Math.max(camRef.current.zoom, 1.5), x, y });
  }, [selectedId]); // eslint-disable-line react-hooks/exhaustive-deps

  const baseViewBox = `${-V} ${-V} ${2 * V} ${2 * V}`;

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
        <div className="fan-zoom" role="group" aria-label="Zoom fan chart">
          <button className="btn" aria-label="Zoom out" onClick={() => applyCam({ ...camRef.current, zoom: clampZoom(camRef.current.zoom / 1.25) })}>−</button>
          <button ref={zoomBtnRef} className="btn" aria-label="Reset zoom" onClick={() => applyCam({ zoom: 1, x: 0, y: 0 })}>100%</button>
          <button className="btn" aria-label="Zoom in" onClick={() => applyCam({ ...camRef.current, zoom: clampZoom(camRef.current.zoom * 1.25) })}>+</button>
        </div>
        <span className="fan-count">
          Showing <b>{shownReal}</b> of <b>{totalReal}</b> people
        </span>
        <div className="fan-legend">
          <span><i className="fl-dot direct" />Direct ancestor</span>
          <span><i className="fl-dot sibling" />Brothers, sisters & other relatives</span>
          <span><i className="fl-dot conflict" />! Records disagree</span>
          <span><i className="fl-dot lead" />? Not yet confirmed</span>
        </div>
      </div>
      <div
        className={`fan-scroll${dragging ? ' dragging' : ''}`}
        ref={scrollRef}
        onPointerDown={(e) => {
          if (e.button !== 0 || e.pointerType === 'touch') return;
          dragRef.current = { x: e.clientX, y: e.clientY, cx: camRef.current.x, cy: camRef.current.y, moved: false };
          suppressClick.current = false;
          setDragging(true);
        }}
        onPointerMove={(e) => {
          const d = dragRef.current;
          if (!d) return;
          const dxPx = e.clientX - d.x;
          const dyPx = e.clientY - d.y;
          if (!d.moved && Math.hypot(dxPx, dyPx) < 5) return;
          d.moved = true;
          suppressClick.current = true;
          const rect = svgRef.current?.getBoundingClientRect();
          const size = Math.min(rect?.width ?? 600, rect?.height ?? 600) || 600;
          const unitsPerPx = (2 * V) / camRef.current.zoom / size;
          applyCam({ zoom: camRef.current.zoom, x: d.cx - dxPx * unitsPerPx, y: d.cy - dyPx * unitsPerPx });
        }}
        onPointerUp={() => {
          dragRef.current = null;
          setDragging(false);
        }}
        onPointerCancel={() => {
          dragRef.current = null;
          setDragging(false);
        }}
        onPointerLeave={() => {
          dragRef.current = null;
          setDragging(false);
        }}
      >
        <svg ref={svgRef} className="fan-svg" viewBox={baseViewBox} role="img" aria-label="Family tree as concentric rings of birth years">
          <g ref={stageRef}>
          {rings.map((y) => (
            <g key={y}>
              <circle className="fan-ring" r={rOf(y)} />
              <text className="fan-year" y={-rOf(y) + 4} textAnchor="middle">
                {y}
              </text>
            </g>
          ))}
          {edges.map((e) => {
            const rm = (e.from.r + e.to.r) / 2;
            const cls = ['fan-link', e.kind !== 'direct' ? e.kind : '', e.potential ? 'potential' : ''].filter(Boolean).join(' ');
            return (
              <path
                key={e.key}
                className={cls}
                d={`M${P(e.from.r, e.from.a)}C${P(rm, e.from.a)} ${P(rm, e.to.a)} ${P(e.to.r, e.to.a)}`}
              />
            );
          })}
          {nodes.map((n) => {
            const flip = Math.cos(n.a) < 0;
            const deg = (n.a * 180) / Math.PI;
            const [x, y] = pt(n.r, n.a);
            const sel = n.p.id === selectedId;
            const isDirect = n.role === 'direct';
            const radius = n.g === 0 && isDirect ? 7 : isDirect ? 5.5 : 5;
            const roleTag =
              n.role === 'conflict'
                ? ' · records disagree'
                : n.role === 'lead'
                  ? ' · not yet confirmed'
                  : n.role === 'sibling'
                    ? ' · brother, sister or other relative'
                    : '';
            return (
              <g key={n.p.id} className={`fan-node role-${n.role}${sel ? ' sel' : ''}`} onClick={() => !suppressClick.current && onSelect(n.p.id)}>
                <title>{`${n.p.name}${n.guessed ? '' : ` (b. ${n.year})`}${roleTag}`}</title>
                <circle
                  cx={x}
                  cy={y}
                  r={radius}
                  style={isDirect ? { stroke: GEN_COLORS[n.g % GEN_COLORS.length] } : undefined}
                  className={n.guessed ? 'guessed' : ''}
                />
                {n.g === 0 && isDirect ? (
                  <text className="fan-label" y={24} textAnchor="middle">
                    {n.p.name}
                  </text>
                ) : (
                  <text
                    className={`fan-label role-${n.role}`}
                    transform={`rotate(${deg + (flip ? 180 : 0)}) translate(${flip ? -(n.r + 8) : n.r + 8},0)`}
                    textAnchor={flip ? 'end' : 'start'}
                    dominantBaseline="central"
                  >
                    {shortName(n.p, n.g)}
                  </text>
                )}
              </g>
            );
          })}
          </g>
        </svg>
      </div>
      <p className="vw-note">
        Each ring is a birth year (older = further out). Click any bubble for details. People with no recorded birth year are placed ~30 years before their child (dashed circle).
      </p>
    </div>
  );
}
