import type { Person } from './types';

export const NODE_W = 236;
export const NODE_H = 68;
const GAP_X = 78;
const GAP_Y = 22;

/** One colour per grandparent line (when the chart is rooted at a person). */
export const LINE_COLORS = ['#3b6ea5', '#7a5ea8', '#c4702b', '#2f8f6b'];
export const ROOT_COLOR = '#6b7280';

export interface Placed {
  id: string;
  depth: number;
  x: number;
  y: number;
  color: string;
  hasParents: boolean;
  collapsed: boolean;
}

export interface Link {
  id: string;
  source: string; // the child
  target: string; // the parent
  color: string;
}

function parentsOf(p: Person, byId: Map<string, Person>): string[] {
  return [p.fatherId, p.motherId].filter((x): x is string => !!x && byId.has(x));
}

/**
 * Ancestor ("pedigree") layout: the root on the left, each generation one column to
 * the right. Every parent is centred between its own parents, so couples line up.
 */
export function layoutAncestors(byId: Map<string, Person>, rootId: string, collapsed: Set<string>) {
  const placed = new Map<string, Placed>();
  const links: Link[] = [];
  let nextSlot = 0;

  const colorFor = (line: number) => (line < 0 ? ROOT_COLOR : LINE_COLORS[line % LINE_COLORS.length]);

  function visit(id: string, depth: number, line: number, trail: Set<string>): number {
    const existing = placed.get(id);
    if (existing) return existing.y;
    const person = byId.get(id);
    if (!person || trail.has(id)) return nextSlot++;

    const all = parentsOf(person, byId);
    const isCollapsed = collapsed.has(id) && all.length > 0;
    const shown = isCollapsed ? [] : all;
    const nextTrail = new Set(trail).add(id);

    let y: number;
    if (shown.length === 0) {
      y = nextSlot++;
    } else {
      const roles: Array<{ pid: string; line: number }> = [];
      const hasFather = person.fatherId && shown.includes(person.fatherId);
      for (const pid of shown) {
        const isFather = hasFather && pid === person.fatherId;
        let childLine = line;
        if (depth === 0) childLine = isFather ? 0 : 2;
        else if (depth === 1) childLine = line + (isFather ? 0 : 1);
        roles.push({ pid, line: childLine });
      }
      const ys = roles.map((r) => visit(r.pid, depth + 1, r.line, nextTrail));
      y = ys.reduce((a, b) => a + b, 0) / ys.length;
      for (const r of roles) {
        links.push({ id: `${id}>${r.pid}`, source: id, target: r.pid, color: colorFor(r.line) });
      }
    }

    placed.set(id, {
      id,
      depth,
      x: depth * (NODE_W + GAP_X),
      y: y * (NODE_H + GAP_Y),
      color: colorFor(line),
      hasParents: all.length > 0,
      collapsed: isCollapsed,
    });

    // Siblings marked `showInTree` sit in the same column, linked to the same (shown) parents.
    if (shown.length > 0) {
      for (const sib of byId.values()) {
        if (!sib.showInTree || sib.id === id || placed.has(sib.id)) continue;
        const sameParents = shown.some((pid) => pid === sib.fatherId || pid === sib.motherId);
        if (!sameParents) continue;
        placed.set(sib.id, {
          id: sib.id,
          depth,
          x: depth * (NODE_W + GAP_X),
          y: nextSlot++ * (NODE_H + GAP_Y),
          color: colorFor(line),
          hasParents: false,
          collapsed: false,
        });
        for (const pid of shown) {
          if (pid !== sib.fatherId && pid !== sib.motherId) continue;
          links.push({ id: `${sib.id}>${pid}`, source: sib.id, target: pid, color: colorFor(line) });
        }
        // A sibling's other parent (for example a mother's other husband) is placed one column over, in the parents' column.
        for (const pid of sib.showOtherParent ? [sib.fatherId, sib.motherId] : []) {
          if (!pid || shown.includes(pid) || !byId.has(pid)) continue;
          if (!placed.has(pid)) {
            placed.set(pid, {
              id: pid,
              depth: depth + 1,
              x: (depth + 1) * (NODE_W + GAP_X),
              y: nextSlot++ * (NODE_H + GAP_Y),
              color: colorFor(line),
              hasParents: false,
              collapsed: false,
            });
          }
          links.push({ id: `${sib.id}>${pid}`, source: sib.id, target: pid, color: colorFor(line) });
        }
      }
    }
    return y;
  }

  visit(rootId, 0, -1, new Set());
  return { nodes: [...placed.values()], links };
}

/** Ids that sit exactly `depthLimit` generations from the root and have parents: collapsed by default. */
export function defaultCollapsed(byId: Map<string, Person>, rootId: string, depthLimit: number): Set<string> {
  const out = new Set<string>();
  const seen = new Set<string>();
  const walk = (id: string, depth: number) => {
    const p = byId.get(id);
    if (!p || seen.has(id)) return;
    seen.add(id);
    const ps = parentsOf(p, byId);
    if (depth >= depthLimit) {
      if (ps.length) out.add(id);
      return;
    }
    ps.forEach((pid) => walk(pid, depth + 1));
  };
  walk(rootId, 0);
  return out;
}
