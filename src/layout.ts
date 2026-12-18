import type { Person, Source, Union } from './types';

export const NODE_W = 236;
export const NODE_H = 68;
const GAP_X = 78;
const GAP_Y = 22;

/** One colour per grandparent line (when the chart is rooted at a person). */
export const LINE_COLORS = ['#3b6ea5', '#7a5ea8', '#c4702b', '#2f8f6b'];
export const ROOT_COLOR = '#6b7280';

/** Mockup 1 status roles: direct ancestors keep their line color; siblings/relatives, conflicts, and leads get distinct colors. */
export type NodeRole = 'direct' | 'sibling' | 'conflict' | 'lead';

export interface Placed {
  id: string;
  depth: number;
  x: number;
  y: number;
  color: string;
  role: NodeRole;
  hasParents: boolean;
  collapsed: boolean;
}

export interface Link {
  id: string;
  source: string; // the child or anchor
  target: string; // the parent or lead
  color: string;
  kind: NodeRole;
}

export interface LeadGroup {
  members: Person[];
  entry: Person;
  anchorId: string;
  kind: 'conflict' | 'lead';
  outward: boolean;
}

function parentsOf(p: Person, byId: Map<string, Person>): string[] {
  return [p.fatherId, p.motherId].filter((x): x is string => !!x && byId.has(x));
}

function approxYear(s?: string): number | undefined {
  const m = s?.match(/\b(1[5-9]\d{2}|20\d{2})\b/);
  return m ? Number(m[1]) : undefined;
}

function cleanName(s: string): string {
  return s.replace(/[""'"]/g, '').replace(/\s+/g, ' ').trim();
}

function surnameOf(name: string): string {
  const parts = cleanName(name).replace(/\b(Jr\.?|Sr\.?|II|III|IV)\b/gi, '').trim().split(/\s+/);
  return (parts[parts.length - 1] ?? '').toLowerCase();
}

/**
 * Groups any people not connected to `connectedIds` into clusters and picks the best in-tree anchor person
 * for each cluster using their notes, flags, shared sources, or surname—zero hardcoded personal names.
 */
export function findLeadGroups(
  byId: Map<string, Person>,
  unions: Union[],
  sources: Source[],
  connectedIds: Set<string>,
  fallbackAnchorId: string,
): LeadGroup[] {
  const unlinked = [...byId.values()].filter((p) => !p.generic && !p.redacted && !connectedIds.has(p.id));
  if (!unlinked.length) return [];

  const unlinkedSet = new Set(unlinked.map((p) => p.id));
  const adj = new Map<string, Set<string>>();
  const addEdge = (a: string, b: string) => {
    if (!unlinkedSet.has(a) || !unlinkedSet.has(b) || a === b) return;
    if (!adj.has(a)) adj.set(a, new Set());
    if (!adj.has(b)) adj.set(b, new Set());
    adj.get(a)!.add(b);
    adj.get(b)!.add(a);
  };
  for (const p of unlinked) {
    if (p.fatherId) addEdge(p.id, p.fatherId);
    if (p.motherId) addEdge(p.id, p.motherId);
  }
  for (const u of unions) addEdge(u.partners[0], u.partners[1]);

  // Pre-index shared sources per person for fast scoring.
  const personSources = new Map<string, Set<string>>();
  for (const src of sources) {
    for (const pid of src.people) {
      if (!personSources.has(pid)) personSources.set(pid, new Set());
      personSources.get(pid)!.add(src.id);
    }
  }

  const candidates = [...connectedIds]
    .map((id) => byId.get(id))
    .filter((p): p is Person => !!p && !p.generic && !p.redacted);

  const seen = new Set<string>();
  const groups: LeadGroup[] = [];

  for (const seed of unlinked) {
    if (seen.has(seed.id)) continue;
    const members: Person[] = [];
    const q = [seed.id];
    while (q.length) {
      const cur = q.shift()!;
      if (seen.has(cur)) continue;
      seen.add(cur);
      const person = byId.get(cur);
      if (person) members.push(person);
      for (const n of adj.get(cur) ?? []) if (!seen.has(n)) q.push(n);
    }

    const memberIds = new Set(members.map((m) => m.id));
    const hasChildInGroup = new Set<string>();
    for (const m of members) {
      if (m.fatherId && memberIds.has(m.fatherId)) hasChildInGroup.add(m.fatherId);
      if (m.motherId && memberIds.has(m.motherId)) hasChildInGroup.add(m.motherId);
    }
    // Entry point: youngest/most-descendant member with no child inside the cluster (preferring one who has parents in the cluster).
    const leafMembers = members.filter((m) => !hasChildInGroup.has(m.id));
    const pool = leafMembers.length ? leafMembers : members;
    const entry = [...pool].sort((a, b) => {
      const aHasPar = (a.fatherId && memberIds.has(a.fatherId)) || (a.motherId && memberIds.has(a.motherId)) ? 1 : 0;
      const bHasPar = (b.fatherId && memberIds.has(b.fatherId)) || (b.motherId && memberIds.has(b.motherId)) ? 1 : 0;
      if (bHasPar !== aHasPar) return bHasPar - aHasPar;
      return (approxYear(b.birth?.date) ?? 0) - (approxYear(a.birth?.date) ?? 0);
    })[0]!;

    const rawText = members.flatMap((m) => [m.notes ?? '', ...(m.flags ?? [])]).join(' ');
    const textLower = cleanName(rawText).replace(/\b\w+\s+family\s+tree\b/gi, '').toLowerCase();
    const kind: 'conflict' | 'lead' = /conflict/i.test(rawText) ? 'conflict' : 'lead';
    const memberSurnames = new Set(members.map((m) => surnameOf(m.name)).filter((s) => s.length >= 4));
    const memberSrcIds = new Set(members.flatMap((m) => [...(personSources.get(m.id) ?? [])]));
    const entryYear = approxYear(entry.birth?.date);

    let bestId = fallbackAnchorId;
    let bestScore = 0;

    for (const c of candidates) {
      let score = 0;
      const full = cleanName(c.name).toLowerCase();
      const parts = full.split(' ');
      const first = parts[0] ?? '';
      const last = surnameOf(c.name);
      const firstLast = parts.length >= 2 ? `${first} ${last}` : full;

      if (full.length >= 6 && textLower.includes(full)) score += 120;
      else if (first.length >= 3 && last.length >= 4 && textLower.includes(firstLast)) score += 95;
      else if (c.aka?.some((a) => cleanName(a).length >= 6 && textLower.includes(cleanName(a).toLowerCase()))) score += 90;

      // Shared document/photo source is a strong signal (e.g. marriage consent, family photo).
      const cSrcs = personSources.get(c.id);
      if (cSrcs) {
        let shared = 0;
        for (const sid of cSrcs) if (memberSrcIds.has(sid)) shared++;
        score += shared * 60;
      }

      if (last.length >= 4 && (memberSurnames.has(last) || textLower.includes(last))) {
        score += memberSurnames.has(last) ? 45 : 20;
        // Prefer an older ancestor in that surname line (closest in era to the cluster).
        const cy = approxYear(c.birth?.date);
        if (entryYear && cy) {
          const diff = Math.abs(cy - entryYear);
          score += Math.max(0, 15 - Math.floor(diff / 25));
        } else if (cy) {
          score += Math.max(0, 10 - Math.floor((cy - 1700) / 40));
        }
      }

      if (score > bestScore) {
        bestScore = score;
        bestId = c.id;
      }
    }

    const anchor = byId.get(bestId);
    const anchorYear = approxYear(anchor?.birth?.date);
    const outward =
      /father|mother|parent|ancestor|earlier|line/i.test(rawText) ||
      (entryYear !== undefined && anchorYear !== undefined && entryYear < anchorYear - 12);

    // No real match: the group sits by the youngest generations only as a fallback, so don't call it a conflict there.
    groups.push({ members, entry, anchorId: bestId, kind: bestScore > 0 ? kind : 'lead', outward });
  }

  return groups;
}

/**
 * Ancestor ("pedigree") layout with Mockup 1 integration:
 * - Direct ancestors sit on the main pedigree columns in their family line colour.
 * - All siblings, spouses, and collateral relatives appear directly alongside them (teal).
 * - Conflicting parent claims (amber) and unconfirmed/missing-generation leads (lavender)
 *   attach right beside the person they relate to so every person in the dataset appears on one tree.
 */
export function layoutAncestors(
  byId: Map<string, Person>,
  rootId: string,
  collapsed: Set<string>,
  unions: Union[] = [],
  sources: Source[] = [],
  showSiblings = true,
  showLeads = true,
) {
  const placed = new Map<string, Placed>();
  const links: Link[] = [];
  let nextSlot = 0;

  const colorFor = (line: number) => (line < 0 ? ROOT_COLOR : LINE_COLORS[line % LINE_COLORS.length]);

  // Pre-compute visible direct ancestors so inline spouse/relative placement never steals a direct ancestor before DFS visits them.
  const directIds = new Set<string>();
  const markDirect = (id: string) => {
    if (directIds.has(id)) return;
    const p = byId.get(id);
    if (!p) return;
    directIds.add(id);
    const all = parentsOf(p, byId);
    if (collapsed.has(id) && all.length > 0) return;
    for (const pid of all) markDirect(pid);
  };
  markDirect(rootId);

  // Pre-compute connected component from rootId so we can anchor unlinked lead groups right beside their person during DFS.
  const fullAdj = new Map<string, string[]>();
  const addFull = (a: string, b: string) => {
    fullAdj.set(a, [...(fullAdj.get(a) ?? []), b]);
    fullAdj.set(b, [...(fullAdj.get(b) ?? []), a]);
  };
  for (const p of byId.values()) {
    if (p.fatherId && byId.has(p.fatherId)) addFull(p.id, p.fatherId);
    if (p.motherId && byId.has(p.motherId)) addFull(p.id, p.motherId);
  }
  for (const u of unions) if (byId.has(u.partners[0]) && byId.has(u.partners[1])) addFull(u.partners[0], u.partners[1]);
  const connected = new Set<string>();
  const cq = [rootId];
  while (cq.length) {
    const cur = cq.shift()!;
    if (connected.has(cur)) continue;
    connected.add(cur);
    for (const n of fullAdj.get(cur) ?? []) if (!connected.has(n)) cq.push(n);
  }

  // Group leads by their anchor person so they sit immediately adjacent in the tree.
  const leadGroups = findLeadGroups(byId, unions, sources, connected, rootId);
  const leadsByAnchor = new Map<string, LeadGroup[]>();
  for (const g of leadGroups) leadsByAnchor.set(g.anchorId, [...(leadsByAnchor.get(g.anchorId) ?? []), g]);
  const placedGroups = new Set<LeadGroup>();

  // Map partners from unions for quick lookup.
  const partnersOf = new Map<string, string[]>();
  for (const u of unions) {
    const [a, b] = u.partners;
    if (!byId.has(a) || !byId.has(b)) continue;
    partnersOf.set(a, [...(partnersOf.get(a) ?? []), b]);
    partnersOf.set(b, [...(partnersOf.get(b) ?? []), a]);
  }

  // Track occupied Y coordinates per column so spouses can tuck right next to their partner without overlapping anyone.
  const colYs = new Map<number, number[]>();
  const recordY = (depth: number, y: number) => {
    if (!colYs.has(depth)) colYs.set(depth, []);
    colYs.get(depth)!.push(y);
  };
  const fitsInCol = (depth: number, y: number): boolean =>
    !(colYs.get(depth) ?? []).some((existing) => Math.abs(existing - y) < NODE_H + GAP_Y - 1);
  const takeNearY = (depth: number, anchorY: number): number => {
    const step = NODE_H + GAP_Y;
    const maxY = nextSlot * step;
    for (let offset = 1; offset <= 4; offset++) {
      const candidate = anchorY + offset * step;
      if (candidate < maxY && fitsInCol(depth, candidate)) return candidate;
    }
    return nextSlot++ * step;
  };
  const setPlaced = (node: Placed) => {
    // If a shared ancestor's averaged Y collides with an earlier node in the same column, nudge slightly to keep cards legible.
    let y = node.y;
    const step = NODE_H + GAP_Y;
    while (!fitsInCol(node.depth, y)) y += step / 2;
    node.y = y;
    placed.set(node.id, node);
    recordY(node.depth, y);
  };

  const placeLeadGroup = (g: LeadGroup, anchor: Placed) => {
    if (!showLeads || placedGroups.has(g)) return;
    placedGroups.add(g);
    const color = g.kind === 'conflict' ? 'var(--warn)' : 'var(--lead)';
    const startDepth = g.outward ? anchor.depth + 1 : anchor.depth;
    const memberSet = new Set(g.members.map((m) => m.id));

    // Place the cluster via BFS from its entry person so multi-generation clusters extend rightward cleanly.
    const q: Array<[string, number]> = [[g.entry.id, startDepth]];
    const seen = new Set<string>();
    while (q.length) {
      const [cid, d] = q.shift()!;
      if (seen.has(cid) || placed.has(cid)) continue;
      seen.add(cid);
      const cp = byId.get(cid);
      if (!cp) continue;
      setPlaced({
        id: cid,
        depth: d,
        x: d * (NODE_W + GAP_X),
        y: nextSlot++ * (NODE_H + GAP_Y),
        color,
        role: g.kind,
        hasParents: false,
        collapsed: false,
      });
      for (const pid of [cp.fatherId, cp.motherId]) {
        if (pid && memberSet.has(pid) && !seen.has(pid)) q.push([pid, d + 1]);
      }
      for (const sp of partnersOf.get(cid) ?? []) {
        if (memberSet.has(sp) && !seen.has(sp)) q.push([sp, d]);
      }
      for (const other of g.members) {
        if ((other.fatherId === cid || other.motherId === cid) && !seen.has(other.id)) {
          q.push([other.id, Math.max(0, d - 1)]);
        }
      }
    }

    // Soft connector from anchor -> cluster entry.
    if (placed.has(g.entry.id)) {
      links.push({ id: `lead:${anchor.id}>${g.entry.id}`, source: anchor.id, target: g.entry.id, color, kind: g.kind });
    }
    // Internal edges inside the cluster.
    const addedInternal = new Set<string>();
    for (const m of g.members) {
      if (!placed.has(m.id)) continue;
      for (const pid of [m.fatherId, m.motherId]) {
        if (pid && memberSet.has(pid) && placed.has(pid)) {
          const lid = `${m.id}>${pid}`;
          if (!addedInternal.has(lid)) {
            addedInternal.add(lid);
            links.push({ id: lid, source: m.id, target: pid, color, kind: g.kind });
          }
        }
      }
      for (const sp of partnersOf.get(m.id) ?? []) {
        if (memberSet.has(sp) && placed.has(sp)) {
          const key = [m.id, sp].sort().join('~');
          if (!addedInternal.has(key)) {
            addedInternal.add(key);
            links.push({ id: `sp:${key}`, source: m.id, target: sp, color, kind: g.kind });
          }
        }
      }
    }
  };

  /** Place spouses and collateral relatives right beside `seed` immediately so married couples stay adjacent. */
  const placeAttached = (seed: Placed) => {
    if (!showSiblings) return;
    const queue: Placed[] = [seed];
    while (queue.length) {
      const cur = queue.shift()!;
      if (cur.collapsed) continue;
      // Spouses from unions not yet placed (skipping direct ancestors who belong in their own pedigree slot).
      for (const spId of partnersOf.get(cur.id) ?? []) {
        if (placed.has(spId) || directIds.has(spId)) continue;
        const sp = byId.get(spId);
        if (!sp || sp.generic || sp.redacted) continue;
        const spNode: Placed = {
          id: spId,
          depth: cur.depth,
          x: cur.depth * (NODE_W + GAP_X),
          y: takeNearY(cur.depth, cur.y),
          color: 'var(--sib)',
          role: 'sibling',
          hasParents: false,
          collapsed: false,
        };
        setPlaced(spNode);
        links.push({ id: `sp:${cur.id}>${spId}`, source: cur.id, target: spId, color: 'var(--sib)', kind: 'sibling' });
        for (const g of leadsByAnchor.get(spId) ?? []) placeLeadGroup(g, spNode);
        queue.push(spNode);
      }
      // Parents and children of non-direct placed relatives (e.g. a sibling's child or in-law's parent).
      if (cur.role === 'sibling') {
        const np = byId.get(cur.id);
        for (const pid of np ? [np.fatherId, np.motherId] : []) {
          if (!pid || placed.has(pid) || directIds.has(pid)) continue;
          const par = byId.get(pid);
          if (!par || par.generic || par.redacted) continue;
          const pNode: Placed = {
            id: pid,
            depth: cur.depth + 1,
            x: (cur.depth + 1) * (NODE_W + GAP_X),
            y: takeNearY(cur.depth + 1, cur.y),
            color: 'var(--sib)',
            role: 'sibling',
            hasParents: false,
            collapsed: false,
          };
          setPlaced(pNode);
          links.push({ id: `${cur.id}>${pid}`, source: cur.id, target: pid, color: 'var(--sib)', kind: 'sibling' });
          for (const g of leadsByAnchor.get(pid) ?? []) placeLeadGroup(g, pNode);
          queue.push(pNode);
        }
        for (const child of byId.values()) {
          if (child.generic || child.redacted || placed.has(child.id) || directIds.has(child.id)) continue;
          if (child.fatherId !== cur.id && child.motherId !== cur.id) continue;
          const d = Math.max(0, cur.depth - 1);
          const cNode: Placed = {
            id: child.id,
            depth: d,
            x: d * (NODE_W + GAP_X),
            y: takeNearY(d, cur.y),
            color: 'var(--sib)',
            role: 'sibling',
            hasParents: false,
            collapsed: false,
          };
          setPlaced(cNode);
          links.push({ id: `${child.id}>${cur.id}`, source: child.id, target: cur.id, color: 'var(--sib)', kind: 'sibling' });
          for (const g of leadsByAnchor.get(child.id) ?? []) placeLeadGroup(g, cNode);
          queue.push(cNode);
        }
      }
    }
  };

  function visit(id: string, depth: number, line: number, trail: Set<string>): number {
    const existing = placed.get(id);
    if (existing) return existing.y / (NODE_H + GAP_Y);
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
        links.push({ id: `${id}>${r.pid}`, source: id, target: r.pid, color: colorFor(r.line), kind: 'direct' });
      }
    }

    const node: Placed = {
      id,
      depth,
      x: depth * (NODE_W + GAP_X),
      y: y * (NODE_H + GAP_Y),
      color: colorFor(line),
      role: 'direct',
      hasParents: all.length > 0,
      collapsed: isCollapsed,
    };
    setPlaced(node);

    // Place any non-direct spouses right next to this ancestor immediately.
    placeAttached(node);

    // Every sibling sharing a shown parent appears directly in the same column (Mockup 1 teal sibling tint).
    if (showSiblings && shown.length > 0) {
      for (const sib of byId.values()) {
        if (sib.generic || sib.redacted || sib.id === id || placed.has(sib.id) || directIds.has(sib.id)) continue;
        const sameParents = shown.some((pid) => pid === sib.fatherId || pid === sib.motherId);
        if (!sameParents) continue;
        const sibNode: Placed = {
          id: sib.id,
          depth,
          x: depth * (NODE_W + GAP_X),
          y: nextSlot++ * (NODE_H + GAP_Y),
          color: 'var(--sib)',
          role: 'sibling',
          hasParents: false,
          collapsed: false,
        };
        setPlaced(sibNode);
        for (const pid of shown) {
          if (pid !== sib.fatherId && pid !== sib.motherId) continue;
          links.push({ id: `${sib.id}>${pid}`, source: sib.id, target: pid, color: 'var(--sib)', kind: 'sibling' });
        }
        // Any sibling's other parent (e.g. a mother's other husband) goes one column over.
        for (const pid of [sib.fatherId, sib.motherId]) {
          if (!pid || shown.includes(pid) || !byId.has(pid)) continue;
          const otherP = byId.get(pid)!;
          if (otherP.generic || otherP.redacted) continue;
          if (!placed.has(pid) && !directIds.has(pid)) {
            const pNode: Placed = {
              id: pid,
              depth: depth + 1,
              x: (depth + 1) * (NODE_W + GAP_X),
              y: nextSlot++ * (NODE_H + GAP_Y),
              color: 'var(--sib)',
              role: 'sibling',
              hasParents: false,
              collapsed: false,
            };
            setPlaced(pNode);
            placeAttached(pNode);
          }
          links.push({ id: `${sib.id}>${pid}`, source: sib.id, target: pid, color: 'var(--sib)', kind: 'sibling' });
        }
        // Place this sibling's spouse(s) and descendants immediately adjacent before moving on.
        placeAttached(sibNode);
        // Attach any lead groups anchored directly to this sibling.
        for (const g of leadsByAnchor.get(sib.id) ?? []) placeLeadGroup(g, sibNode);
      }
    }

    // Attach any conflict/possible lead groups anchored to this direct ancestor right beside them.
    for (const g of leadsByAnchor.get(id) ?? []) placeLeadGroup(g, node);

    return y;
  }

  visit(rootId, 0, -1, new Set());

  // Safety sweep for any remaining attached relatives if a node's link only became eligible after DFS.
  if (showSiblings) {
    for (const node of Array.from(placed.values())) placeAttached(node);
  }

  // If the tree is fully expanded (no collapsed branches), ensure any remaining unplaced lead groups still appear.
  if (collapsed.size === 0) {
    const rootNode = placed.get(rootId);
    if (rootNode) {
      for (const g of leadGroups) {
        if (!placedGroups.has(g)) placeLeadGroup(g, placed.get(g.anchorId) ?? rootNode);
      }
    }
  }

  return { nodes: [...placed.values()], links };
}

/** Ids that sit exactly `depthLimit` generations from the root and have parents: collapsed. An infinite limit collapses nothing. */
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
