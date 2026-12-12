import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Background,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { PersonNode, type PersonFlowNode } from './components/PersonNode';
import { DetailPanel } from './components/DetailPanel';
import { Lightbox } from './components/Lightbox';
import { buildIndex, matches, useTree } from './lib';
import { ancestorSet, buildLives, buildSides } from './timeline';
import { TimeRiver } from './views/TimeRiver';
import { Professions } from './views/Professions';
import { Religion } from './views/Religion';
import { Places } from './views/Places';
import { About } from './views/About';
import { SiteSearch } from './components/SiteSearch';
import { FlowBackground } from './components/FlowBackground';
import { SettingsMenu } from './components/SettingsMenu';
import { applySettings, SettingsContext, useSettings, type ShowPeople } from './settings';
import { LogoutLink } from './components/LogoutLink';
import { AdminLink } from './components/AdminLink';
import { MapView } from './views/MapView';
import { Journey } from './views/Journey';
import { FanChart } from './views/FanChart';
import { savedScreen, useScreenHistory } from './navHistory';
import { defaultCollapsed, layoutAncestors, LINE_COLORS, NODE_H, NODE_W } from './layout';
import type { Source, TreeData } from './types';

const nodeTypes = { person: PersonNode };
type ViewName = 'about' | 'tree' | 'fan' | 'river' | 'map' | 'journey' | 'professions' | 'religion' | 'places';
const VIEW_LABELS: Array<[ViewName, string]> = [
  ['about', 'About'],
  ['tree', 'Tree'],
  ['fan', 'Fan'],
  ['map', 'Map'],
  ['river', 'Timeline'],
  ['journey', 'Journey'],
  ['professions', 'Professions'],
  ['religion', 'Religion'],
  ['places', 'Places'],
];
const DEFAULT_GENERATIONS = 4; // root + 4 generations of ancestors shown at first

export default function App() {
  const { data, error } = useTree();
  if (error) return <div className="message error">{error}</div>;
  if (!data) return <div className="message">Loading…</div>;
  return <Shell full={data} />;
}

function Shell({ full }: { full: TreeData }) {
  const { settings, set } = useSettings();
  const data = useMemo(() => applySettings(full, settings), [full, settings.side, settings.uncertain]); // eslint-disable-line react-hooks/exhaustive-deps
  const sideLabels = useMemo(() => (full.views?.sides ?? []).map((s) => s.label), [full]);
  return (
    <SettingsContext.Provider value={settings}>
    <ReactFlowProvider>
      <Tree
        data={data}
        showPeople={settings.people}
        setShowPeople={(people) => set({ people })}
        settingsMenu={<SettingsMenu settings={settings} set={set} sideLabels={sideLabels} dataBuild={full.dataBuild} />}
      />
    </ReactFlowProvider>
    </SettingsContext.Provider>
  );
}

function Tree({ data, showPeople, setShowPeople, settingsMenu }: {
  data: TreeData;
  showPeople: ShowPeople;
  setShowPeople: (mode: ShowPeople) => void;
  settingsMenu: React.ReactNode;
}) {
  const index = useMemo(() => buildIndex(data), [data]);
  const { fitView, setCenter } = useReactFlow();

  const lives = useMemo(() => buildLives(data, index), [data, index]);
  const sides = useMemo(() => buildSides(data, index), [data, index]);
  const [start] = useState(savedScreen); // a reload keeps the screen you were on
  const [view, setView] = useState<ViewName>((start?.view as ViewName | undefined) ?? 'about'); // everyone lands on About
  // The Journey tab opens to a list of stories; choosing one (or arriving from a person's page) opens that journey.
  const [journeyList, setJourneyList] = useState(start?.journeyList ?? true);

  const known = (id: string | null | undefined) => (id && index.byId.has(id) ? id : null);
  const [rootId, setRootId] = useState(() => known(start?.rootId) ?? data.defaultRoot);
  const [collapsed, setCollapsed] = useState(() => defaultCollapsed(index.byId, rootId, DEFAULT_GENERATIONS));
  const [selectedId, setSelectedId] = useState<string | null>(() => known(start?.selectedId));
  const [menuOpen, setMenuOpen] = useState(false); // the phone menu (views and settings)
  const [searchOpen, setSearchOpen] = useState(false); // search people and documents
  // A tap anywhere outside the open menu (or Escape) closes it; the burger itself still toggles.
  useEffect(() => {
    if (!menuOpen) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !(e.target as Element | null)?.closest('.topmenu, .burger')) setMenuOpen(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', close); };
  }, [menuOpen]);
  const [lightbox, setLightbox] = useState<Source | null>(null);
  const [query, setQuery] = useState('');

  // A different side or fact filter starts the views afresh from that tree's own root.
  const firstData = useRef(data);
  useEffect(() => {
    if (firstData.current === data) return;
    firstData.current = data;
    setRootId(data.defaultRoot);
    setCollapsed(defaultCollapsed(index.byId, data.defaultRoot, DEFAULT_GENERATIONS));
    setSelectedId(null);
  }, [data, index]);

  // If the data changes, keep the view but drop ids that no longer exist.
  useEffect(() => {
    if (!index.byId.has(rootId)) setRootId(data.defaultRoot);
  }, [index, rootId, data.defaultRoot]);

  // Opening someone the People setting hides (a lead not yet linked in, say) shows everyone until that setting is changed.
  const [reveal, setReveal] = useState(false);
  useEffect(() => setReveal(false), [showPeople, data]);
  const showSiblings = reveal || showPeople !== 'direct';
  const showLeads = reveal || showPeople === 'all';
  const layout = useMemo(
    () => layoutAncestors(index.byId, rootId, collapsed, data.unions, data.sources, showSiblings, showLeads),
    [index, rootId, collapsed, data.unions, data.sources, showSiblings, showLeads],
  );
  const totalReal = useMemo(() => data.people.filter((p) => !p.generic && !p.redacted).length, [data.people]);
  const shownReal = useMemo(
    () => layout.nodes.filter((n) => { const p = index.byId.get(n.id); return !!p && !p.generic && !p.redacted; }).length,
    [layout.nodes, index],
  );

  const toggle = useCallback((id: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const openPhoto = useCallback(
    (id: string) => {
      const p = index.byId.get(id);
      if (!p?.portrait && !p?.portraitSrc) return;
      const full = p.portrait && index.sourceById.get(p.portrait.source);
      setLightbox(
        full?.src
          ? full
          : { id: `portrait-${id}`, title: p.name, type: 'photo', image: '', src: p.portraitSrc, people: [id] },
      );
    },
    [index],
  );

  const nodes: PersonFlowNode[] = useMemo(
    () =>
      layout.nodes.map((n) => ({
        id: n.id,
        type: 'person',
        position: { x: n.x, y: n.y },
        width: NODE_W,
        height: NODE_H,
        draggable: false,
        data: {
          person: index.byId.get(n.id)!,
          color: n.color,
          role: n.role,
          hasParents: n.hasParents,
          collapsed: n.collapsed,
          selected: n.id === selectedId,
          isRoot: n.id === rootId,
          sourceCount: index.sourcesOf.get(n.id)?.length ?? 0,
          onToggle: toggle,
          onPhoto: openPhoto,
        },
      })),
    [layout, index, selectedId, rootId, toggle, openPhoto],
  );

  const edges: Edge[] = useMemo(
    () =>
      layout.links.map((l) => ({
        id: l.id,
        source: l.source,
        target: l.target,
        type: 'smoothstep',
        style: {
          stroke: l.color,
          strokeWidth: l.kind === 'conflict' ? 2 : l.kind === 'sibling' ? 1.3 : 1.6,
          strokeDasharray:
            l.kind === 'conflict'
              ? '3 4'
              : l.kind === 'lead' || index.byId.get(l.target)?.confidence === 'potential'
                ? '5 4'
                : undefined,
        },
      })),
    [layout, index],
  );

  const refit = useCallback(() => {
    window.setTimeout(() => void fitView({ padding: 0.12, duration: 350, maxZoom: 1 }), 60);
  }, [fitView]);

  const setRoot = useCallback(
    (id: string) => {
      setRootId(id);
      setCollapsed(defaultCollapsed(index.byId, id, DEFAULT_GENERATIONS));
      setSelectedId(id);
      refit();
    },
    [index, refit],
  );

  const results = useMemo(
    () => (query.trim().length < 2 ? [] : data.people.filter((p) => matches(p, query)).slice(0, 8)),
    [data, query],
  );

  const roots = useMemo(
    () => data.people.filter((p) => !p.redacted && (p.fatherId || p.motherId)).sort((a, b) => a.name.localeCompare(b.name)),
    [data],
  );

  const selected = selectedId ? index.byId.get(selectedId) : undefined;
  const focusOn = (id: string) => {
    const n = layout.nodes.find((x) => x.id === id);
    if (n) void setCenter(n.x + NODE_W / 2, n.y + NODE_H / 2, { zoom: 1, duration: 350 });
  };
  // The chain of people from the chart's start person to `id` (or to a sibling of `id` shown beside them).
  const pathTo = (id: string, from = rootId): string[] | null => {
    const target = index.byId.get(id);
    if (!target) return null;
    const parentIds = (q: { fatherId?: string; motherId?: string }) => [q.fatherId, q.motherId].filter((x): x is string => !!x);
    const seen = new Set<string>();
    const dfs = (cur: string): string[] | null => {
      if (seen.has(cur)) return null;
      seen.add(cur);
      const q = index.byId.get(cur);
      if (!q) return null;
      const beside = !!target.showInTree && cur !== id && parentIds(target).some((x) => parentIds(q).includes(x));
      if (cur === id || beside) return [cur];
      for (const par of parentIds(q)) {
        const r = dfs(par);
        if (r) return [cur, ...r];
      }
      return null;
    };
    return dfs(from);
  };
  const pendingFocus = useRef<string | null>(null);
  useEffect(() => {
    const id = pendingFocus.current;
    if (id && layout.nodes.some((n) => n.id === id)) {
      pendingFocus.current = null;
      window.setTimeout(() => focusOn(id), 120);
    }
  });
  const select = (id: string) => {
    setSelectedId(id);
    if (layout.nodes.some((n) => n.id === id)) return focusOn(id);
    // Hidden in a collapsed branch: open that branch in the current chart and scroll to them.
    const path = pathTo(id);
    if (path) {
      setCollapsed((prev) => {
        const next = new Set(prev);
        path.forEach((x) => x !== id && next.delete(x));
        return next;
      });
      pendingFocus.current = id;
    } else {
      // A sibling, lead or relative not on the chart's direct line: show everyone with every branch open so they appear in place.
      setReveal(true);
      setCollapsed(new Set());
      pendingFocus.current = id;
    }
  };
  const locateInTree = (id: string) => {
    setView('tree');
    if (showPeople !== 'direct' || ancestorSet(index, [rootId]).has(id)) {
      window.setTimeout(() => select(id), 150);
      return;
    }

    const expanded = new Set<string>();
    const includesPerson = (showLeads: boolean) =>
      layoutAncestors(index.byId, rootId, expanded, data.unions, data.sources, true, showLeads)
        .nodes.some((node) => node.id === id);

    if (includesPerson(false)) {
      setShowPeople('family');
    } else {
      setShowPeople('all');
      // A different starting person can leave some relatives outside the chart even with all branches open.
      if (!includesPerson(true)) setRootId(id);
    }
    setCollapsed(expanded);
    setSelectedId(id);
    pendingFocus.current = id;
  };

  // Opening a person from search or from a record. Only the Tree tab re-centres the chart: it is hidden on the other tabs,
  // and moving a zero-size chart gives it a NaN viewport that crashes the whole page. About has no person page, so go to the tree.
  const openPerson = (id: string) => {
    if (view === 'journey') { setSelectedId(id); setJourneyList(false); }
    else if (view === 'tree') select(id);
    else if (view === 'about') { setView('tree'); setSelectedId(id); window.setTimeout(() => select(id), 150); }
    else setSelectedId(id);
  };

  // From About: the whole family's tree with every branch open.
  const showWholeTree = () => {
    setRootId(data.defaultRoot);
    setCollapsed(new Set());
    setSelectedId(null);
    setView('tree');
    refit();
  };
  // From About: one person in the tree, with the branches leading to them opened and the chart centred on them.
  const showInTree = (id: string) => {
    const path = pathTo(id, data.defaultRoot);
    const next = path ? defaultCollapsed(index.byId, data.defaultRoot, DEFAULT_GENERATIONS) : new Set<string>();
    path?.forEach((x) => x !== id && next.delete(x));
    if (!path) setReveal(true); // not on the direct line: show everyone so they appear in place
    setRootId(data.defaultRoot);
    setCollapsed(next);
    setSelectedId(id);
    setView('tree');
    pendingFocus.current = id;
  };

  // Phone Back button and back / forward swipes.
  const opened = useRef(new Map<string, Source>());
  useEffect(() => {
    if (lightbox) opened.current.set(lightbox.id, lightbox);
  }, [lightbox]);
  useScreenHistory(
    { view, journeyList, selectedId, rootId, search: searchOpen, lightbox: lightbox?.id ?? null },
    (to) => {
      const root = known(to.rootId) ?? data.defaultRoot;
      if (root !== rootId) setCollapsed(defaultCollapsed(index.byId, root, DEFAULT_GENERATIONS));
      if (to.view === 'tree' && (view !== 'tree' || root !== rootId)) {
        if (known(to.selectedId)) pendingFocus.current = to.selectedId;
        else refit();
      }
      setRootId(root);
      setView(to.view as ViewName);
      setJourneyList(to.journeyList);
      setSelectedId(known(to.selectedId));
      setSearchOpen(to.search);
      setLightbox((to.lightbox && (opened.current.get(to.lightbox) ?? index.sourceById.get(to.lightbox))) || null);
      setMenuOpen(false);
    },
  );

  return (
    <div className="app">
      <header className="topbar">
        <h1>{data.title}</h1>
        <button className="search-btn" aria-label="Search people and documents" title="Search people and documents" onClick={() => { setMenuOpen(false); setSearchOpen(true); }}>
          {'\u{1F50D}'}
        </button>
        <button className="burger" aria-label="Menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((v) => !v)}>
          {'\u2630'}
        </button>
        <div className={`topmenu${menuOpen ? ' open' : ''}`}>
        <nav className="view-tabs" aria-label="Views">
          {VIEW_LABELS.map(([v, label]) => (
            <button key={v} className={view === v ? 'active' : ''} aria-pressed={view === v} onClick={() => { setMenuOpen(false); setView(v); if (v === 'journey') setJourneyList(true); if (v === 'tree') refit(); if (v === 'river' || v === 'professions') setSelectedId(null); }}>
              {label}
            </button>
          ))}
          {rootId !== data.defaultRoot && (
            <button className="reset-root" onClick={() => { setMenuOpen(false); setRoot(data.defaultRoot); setSelectedId(null); }} title="Start the charts from the whole family again">
              Reset root
            </button>
          )}
        </nav>
        {settingsMenu}
        <AdminLink />
        <LogoutLink />
        </div>
        {view === 'tree' && (
        <div className="controls">
          <label className="field">
            <span>Start from</span>
            <select value={rootId} onChange={(e) => setRoot(e.target.value)}>
              {!roots.some((r) => r.id === rootId) && <option value={rootId}>{index.byId.get(rootId)?.name}</option>}
              {data.mode === 'private' &&
                data.people
                  .filter((p) => p.living && !p.redacted)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} (living)
                    </option>
                  ))}
              {roots
                .filter((p) => !p.living)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} {p.birth?.date ? `(${p.birth.date.match(/\d{4}/)?.[0] ?? ''})` : ''}
                  </option>
                ))}
            </select>
          </label>
          <div className="search">
            <input
              type="search"
              placeholder="Find a person…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Find a person"
            />
            {results.length > 0 && (
              <ul className="results">
                {results.map((p) => (
                  <li key={p.id}>
                    <button
                      onClick={() => {
                        setQuery('');
                        select(p.id);
                      }}
                    >
                      {p.name}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <button className="btn" onClick={() => { setCollapsed(new Set()); refit(); }}>Expand all ({totalReal})</button>
          <button className="btn" onClick={() => { setRoot(data.defaultRoot); setSelectedId(null); }}>
            Reset
          </button>
          <button className="btn" onClick={() => void fitView({ padding: 0.12, duration: 350, maxZoom: 1 })}>Fit</button>
          <span className="muted tree-count">{shownReal} of {totalReal} shown</span>
        </div>
        )}
        {data.mode === 'private' && <span className="mode-pill" title="Full data incl. living people and private notes. Never deploy this view.">private · local only</span>}
      </header>

      <main className={selected && view !== 'journey' && view !== 'about' ? `main with-panel view-${view}` : 'main'}>
        <FlowBackground />
        {view === 'fan' && (
          <FanChart
            index={index}
            unions={data.unions}
            sources={data.sources}
            rootId={rootId}
            selectedId={selectedId}
            onSelect={setSelectedId}
            showSiblings={showSiblings}
            showLeads={showLeads}
          />
        )}
        {view === 'river' && (
          <TimeRiver data={data} index={index} lives={lives} sides={sides} selectedId={selectedId} onSelect={setSelectedId} />
        )}
        {view === 'about' && <About data={data} index={index} lives={lives} sides={sides} onGo={(v) => { setView(v); if (v === 'journey') setJourneyList(true); if (v === 'tree') refit(); }} onSearch={() => setSearchOpen(true)} onWholeTree={showWholeTree} onPerson={showInTree} />}
        {view === 'religion' && <Religion people={data.people} selectedId={selectedId} onSelect={setSelectedId} />}
        {view === 'places' && <Places places={data.locations ?? []} index={index} selectedId={selectedId} onSelect={setSelectedId} onOpenSource={setLightbox} covered={!!lightbox} />}
        {view === 'professions' && <Professions index={index} lives={lives} sides={sides} selectedId={selectedId} onSelect={setSelectedId} onClearPerson={() => setSelectedId(null)} onOpenSource={setLightbox} />}
        {view === 'map' && <MapView lives={lives} sides={sides} routeSettings={data.views?.routes} onSelect={setSelectedId} />}
        {view === 'journey' && (
          <Journey index={index} sides={sides} lives={lives} personId={selectedId} onPick={(id) => { setSelectedId(id); setJourneyList(false); }} showList={journeyList} onShowList={() => setJourneyList(true)} onOpenSource={setLightbox} onOpenProfessions={() => { setSelectedId(null); setView('professions'); }} onLocate={locateInTree} />
        )}
        <div className="chart" style={view === 'tree' ? undefined : { display: 'none' }}>
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            nodesDraggable={false}
            nodesConnectable={false}
            elementsSelectable={false}
            minZoom={0.1}
            maxZoom={1.6}
            fitView
            fitViewOptions={{ padding: 0.12, maxZoom: 1 }}
            proOptions={{ hideAttribution: true }}
            onNodeClick={(_, node) => setSelectedId(node.id)}
            onPaneClick={() => setSelectedId(null)}
          >
            <Background gap={24} />
            <Controls showInteractive={false} />
            <MiniMap pannable zoomable nodeColor={(n) => (n.data as { color?: string }).color ?? LINE_COLORS[0]} />
          </ReactFlow>
          <div className="legend">
            <span><i style={{ background: LINE_COLORS[0] }} />paternal–paternal</span>
            <span><i style={{ background: LINE_COLORS[1] }} />paternal–maternal</span>
            <span><i style={{ background: LINE_COLORS[2] }} />maternal–paternal</span>
            <span><i style={{ background: LINE_COLORS[3] }} />maternal–maternal</span>
            <span><i style={{ background: 'var(--sib)' }} />sibling / relative</span>
            <span><i style={{ background: 'var(--warn)' }} />conflict (!)</span>
            <span><i style={{ background: 'var(--lead)' }} />possible lead (?)</span>
          </div>
        </div>

        {selected && view !== 'journey' && view !== 'about' && (
          <DetailPanel
            person={selected}
            data={data}
            index={index}
            onSelect={select}
            onFind={view !== 'tree' ? locateInTree : undefined}
            onJourney={lives.some((l) => l.person.id === selected.id && l.events.length >= 2) ? (id) => { setSelectedId(id); setJourneyList(false); setView('journey'); } : undefined}
            onOpenSource={setLightbox}
            onClose={() => setSelectedId(null)}
          />
        )}
      </main>
      {searchOpen && (
        <SiteSearch
          data={data}
          onClose={() => setSearchOpen(false)}
          onPerson={openPerson}
          onSource={setLightbox}
        />
      )}

      {lightbox && <Lightbox source={lightbox} index={index} onClose={() => setLightbox(null)} onPerson={openPerson} />}
    </div>
  );
}
