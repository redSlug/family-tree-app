import { KeyHint } from '../components/KeyHint';
import { useEffect, useMemo, useRef, useState } from 'react';
import { placeLabel, type Loc } from '../geo';
import { activeEvents, visibleFor } from '../history';
import { locationAt, sideColor, type Life, type LifeEvent, type Side } from '../timeline';
import { LINE_COLORS } from '../layout';
import { INDIAN_TERRITORY, NATIONS, ROUTES as BUILT_IN_ROUTES, type MapRoute } from '../routes';
import { RAILS } from '../railroads';
import { PLANES, shipArrivals } from '../crossings';
import type { TreeData } from '../types';
import { ASPECT, boatNames, clampBox, mapBox, MILES_NEAR, mx, my, PAD, Y_END, W, type Box, type Here } from './map/geometry';
import { TrekLayer } from './map/TrekLayer';
import { WorldColumns } from './map/WorldColumns';

interface Props {
  lives: Life[];
  sides: Side[];
  /** The family's settings for each historic route (from the data): its side, and relatives shown travelling it */
  routeSettings?: NonNullable<NonNullable<TreeData['views']>['routes']>;
  onSelect: (id: string) => void;
}


export function MapView({ lives, sides, routeSettings, onSelect }: Props) {
  // The built-in historic routes, plus any the family's data defines in full (a route that belongs to the family's own story lives there).
  const ROUTES = useMemo<MapRoute[]>(
    () => [
      ...BUILT_IN_ROUTES,
      ...(routeSettings ?? [])
        .filter((r) => r.points && r.points.length > 1 && r.start !== undefined && r.end !== undefined && !BUILT_IN_ROUTES.some((b) => b.name === r.name))
        .map((r) => ({ ...r, color: r.color ?? '#16a34a' }) as MapRoute),
    ],
    [routeSettings],
  );
  const [side, setSide] = useState(-1); // -1 = both sides
  const routeVisible = (r: MapRoute, labels?: string[]) => {
    const sideIndex = routeSettings?.find((x) => x.name === r.name)?.sideIndex ?? r.sideIndex;
    if (sideIndex === undefined) return true;
    const s = sides.find((x) => x.index === sideIndex);
    return s ? visibleFor({ side: s.label }, labels) : sides.length === 0; // the other side's routes stay hidden in a scoped tree
  };
  const [geo, setGeo] = useState<typeof import('../geoData') | null>(null);
  useEffect(() => {
    let live = true;
    void import('../geoData').then((m) => live && setGeo(m));
    return () => {
      live = false;
    };
  }, []);
  const [box, setBox] = useState<Box>(() => mapBox(typeof window !== 'undefined' && window.innerWidth < 700 ? 'United States' : 'US and Europe')); // phones open on the US: Europe would be a few pixels
  // Glide the map to a new view (used when Play reaches a route, and for the route buttons) instead of jumping.
  const boxNow = useRef(box);
  boxNow.current = box;
  const gliding = useRef<number | null>(null);
  const glideTo = (target: Box, ms = 1200) => {
    if (gliding.current) cancelAnimationFrame(gliding.current);
    if (typeof window === 'undefined' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return setBox(target);
    const from = boxNow.current;
    const t0 = performance.now();
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / ms);
      const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2; // ease in and out
      setBox({ x: from.x + (target.x - from.x) * e, y: from.y + (target.y - from.y) * e, w: from.w + (target.w - from.w) * e, h: from.h + (target.h - from.h) * e });
      gliding.current = k < 1 ? requestAnimationFrame(step) : null;
    };
    gliding.current = requestAnimationFrame(step);
  };
  const stopGlide = () => { if (gliding.current) cancelAnimationFrame(gliding.current); gliding.current = null; };
  const svgRef = useRef<SVGSVGElement>(null);
  const [mapW, setMapW] = useState(720); // the map's width on screen, in pixels, so pins keep the same size on a phone as on a desktop
  const drag = useRef<{ sx: number; sy: number; box: Box } | null>(null);
  const touches = useRef(new Map<number, { x: number; y: number }>()); // fingers on the map, for pinch zoom
  const pinch = useRef<{ dist: number; mx: number; my: number; box: Box } | null>(null);
  const moved = useRef(false);
  const [selLoc, setSelLoc] = useState<string | null>(null);
  const [showRoutes, setShowRoutes] = useState(true);
  const [showTerritory, setShowTerritory] = useState(true);
  const [showNations, setShowNations] = useState(true); // Native nations, labelled roughly where each lived
  const [worldOpen, setWorldOpen] = useState(false); // phones: "In the world" is a bottom sheet that peeks until opened
  const [famOpen, setFamOpen] = useState(false); // phones: the "Who was where" accordion under the map
  const [layersOpen, setLayersOpen] = useState(false); // phones: the map options are folded behind one button
  const [terrInfo, setTerrInfo] = useState(false); // the Indian Territory explanation, opened from the map button
  const [showRails, setShowRails] = useState(true);
  const [showCross, setShowCross] = useState(true);
  const [playing, setPlaying] = useState(false);  const [spot, setSpot] = useState<string | null>(null); // place being pointed out from the list
  const [trek, setTrek] = useState<number | null>(null); // key of the running route animation
  const [trekName, setTrekName] = useState<string | null>(null);
  // Play runs a removal animation by itself when it reaches one, then carries on. While it does, the normal 3-second stepping waits.
  const [playTrek, setPlayTrek] = useState(false);
  const playTrekRef = useRef(false);
  playTrekRef.current = playTrek;
  const playedTreks = useRef(new Set<string>());
  useEffect(() => {
    if (trek === null) setPlayTrek(false);
  }, [trek]);
  const [nearby, setNearby] = useState<Array<{ name: string; place: string; miles: number; coarse: boolean }>>([]);
  const trekRoute = ROUTES.find((r) => r.name === trekName && r.animate);
  // The animation moves the year itself (first year to last). Any other change of year (slider, Next, Play, a route button) ends it.
  const trekMovedYear = useRef(false);
  const yearNow = useRef(0);
  const [openEv, setOpenEv] = useState<Set<string>>(new Set()); // 'still going on' items opened to full text
  const toggleEv = (name: string) =>
    setOpenEv((cur) => {
      const n = new Set(cur);
      if (!n.delete(name)) n.add(name);
      return n;
    });

  const filtered = useMemo(
    () => lives.filter((l) => l.events.some((e) => e.loc) && (side < 0 || sides[side]?.ids.has(l.person.id))),
    [lives, sides, side],
  );
  const arrivals = useMemo(() => shipArrivals(filtered), [filtered]);
  const firstYear = useMemo(() => Math.min(...filtered.map((l) => l.start), 1900), [filtered]);
  // Opens at the beginning: the earliest year anyone has a recorded place.
  const [year, setYear] = useState(() => Math.min(...lives.filter((l) => l.events.some((e) => e.loc)).map((l) => l.start), 1906));
  yearNow.current = year;
  useEffect(() => setSpot(null), [year, side]);

  // Every place any shown person has a dated record in, for the pin list.
  const places = useMemo(() => {
    const m = new Map<string, { loc: Loc; people: Map<string, { life: Life; events: LifeEvent[] }> }>();
    for (const l of filtered) {
      for (const e of l.events) {
        if (!e.loc) continue;
        const slot = m.get(e.loc.id) ?? { loc: e.loc, people: new Map() };
        const entry = slot.people.get(l.person.id) ?? { life: l, events: [] };
        entry.events.push(e);
        slot.people.set(l.person.id, entry);
        m.set(e.loc.id, slot);
      }
    }
    return m;
  }, [filtered]);

  const atYear = useMemo(() => {
    const m = new Map<string, Here[]>();
    for (const l of filtered) {
      const at = locationAt(l, year);
      if (!at) continue;
      const list = m.get(at.loc.id) ?? [];
      list.push({ life: l, event: at.event });
      m.set(at.loc.id, list);
    }
    return m;
  }, [filtered, year]);

  // Years in which something dated happened to someone shown; the step buttons jump between them.
  const changes = useMemo(() => {
    const m = new Map<number, string[]>();
    for (const l of filtered) for (const e of l.events) m.set(e.year, [...(m.get(e.year) ?? []), `${l.person.name}: ${e.title.toLowerCase()}`]);
    return m;
  }, [filtered]);
  const years = useMemo(() => [...changes.keys()].sort((x, y) => x - y), [changes]);
  const prevYear = [...years].reverse().find((y) => y < year);
  const nextYear = years.find((y) => y > year);
  const nextNote = nextYear !== undefined ? changes.get(nextYear)! : [];

  // Play all: jump to the next change every 3 seconds, stopping at the last one.
  useEffect(() => {
    if (!playing || playTrek) return;
    if (nextYear === undefined) {
      setPlaying(false);
      return;
    }
    const t = window.setTimeout(() => setYear(nextYear), 3000);
    return () => window.clearTimeout(t);
  }, [playing, nextYear, playTrek]);

  // While playing: zoom in on a route's area when its years begin, and back out when they end.
  const zoomedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!playing) {
      zoomedFor.current = null;
      playedTreks.current.clear();
      return;
    }
    const sl = side >= 0 ? [sides[side].label] : undefined;
    // Reaching a removal (Trail of Tears, Choctaw): run its whole animation, five years either side, then carry on.
    if (trek === null && showRoutes) {
      const t = ROUTES.find((x) => x.animate && year >= x.start - PAD && year <= x.end + PAD && !playedTreks.current.has(x.name) && routeVisible(x, sl));
      if (t) {
        playedTreks.current.add(t.name);
        zoomedFor.current = t.name;
        glideTo(mapBox(t.view ?? 'United States'));
        setTrekName(t.name);
        setPlayTrek(true);
        setYear(t.start - PAD);
        setTrek(Date.now());
        return;
      }
    }
    if (trek !== null) return; // an animation is running: stay zoomed in on it
    const r = showRoutes ? ROUTES.find((x) => x.start <= year && year <= x.end && routeVisible(x, sl)) : undefined;
    if (r && zoomedFor.current !== r.name) {
      zoomedFor.current = r.name;
      glideTo(mapBox(r.view ?? 'United States'));
    } else if (!r && zoomedFor.current) {
      zoomedFor.current = null;
      glideTo(mapBox('US and Europe'));
    }
  }, [playing, year, showRoutes, side, sides, trek]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.tagName === 'INPUT' || t.tagName === 'SELECT') return;
      if (e.key === 'ArrowRight' && nextYear !== undefined) setYear(nextYear);
      if (e.key === 'ArrowLeft' && prevYear !== undefined) setYear(prevYear);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [nextYear, prevYear]);

  const chooseSide = (i: number) => {
    setSide(i);
    setSelLoc(null);
    setPlaying(false);
    setBox(mapBox('US and Europe')); // back out far enough to see the United States and Europe together
    const pool = lives.filter((l) => l.events.some((e) => e.loc) && (i < 0 || sides[i]?.ids.has(l.person.id)));
    setYear(Math.min(...pool.map((l) => l.start), 1906));
  };

  const reduceMotion = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const sideLabels = side >= 0 ? [sides[side].label] : undefined;
  // Click a place in the list: zoom the map in a little on it and ring its pin.
  const focusPlace = (loc: Loc) => {
    setSpot(loc.id);
    setBox((v) => {
      const w = Math.min(v.w, 100);
      const h = w * ASPECT;
      return clampBox({ x: (loc.lon + 180) * 2 - w / 2, y: (90 - loc.lat) * 2 - h / 2, w, h });
    });
  };
  useEffect(() => {
    if (trek === null) return;
    if (trekMovedYear.current) {
      trekMovedYear.current = false;
      return;
    }
    if (year !== (trekRoute ? trekRoute.start - PAD : undefined)) setTrek(null); // not the animation's own start: it ends
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [year]);

  // Each historical item is shown in full once, at the first slider step inside its dates (for the side being viewed);
  // after that it is only listed by title under "Still going on". One-year items with no step in their year show in that year.
  const firstShown = useMemo(() => {
    const labels = side >= 0 ? [sides[side].label] : undefined;
    const first = new Map<string, number>();
    for (const y of years) for (const e of activeEvents(y, labels)) if (!first.has(e.name)) first.set(e.name, y);
    return { first, labels };
  }, [years, side, sides]);
  const stepYear = [...years].reverse().find((y) => y <= year) ?? year;
  const worldNow = activeEvents(year, sideLabels);
  const worldNew = worldNow.filter((e) => {
    const f = firstShown.first.get(e.name) ?? e.start;
    return f === year || f === stepYear;
  });
  const worldOngoing = worldNow.filter((e) => !worldNew.includes(e));
  const vb = [box.x, box.y, box.w, box.h] as const;
  const scale = 720 / vb[2];

  useEffect(() => {
    const el = svgRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setMapW(el.getBoundingClientRect().width || 720));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const pinUnit = (vb[2] / mapW) * (mapW < 500 ? 1.6 : 1); // map units per screen pixel, with pins a little larger on a phone

  const zoomAt = (factor: number, px: number, py: number) =>
    setBox((v) => {
      const w = Math.min(Math.max(v.w / factor, 6), W);
      const f = w / v.w;
      return clampBox({ x: px - (px - v.x) * f, y: py - (py - v.y) * f, w, h: w * ASPECT });
    });
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      setBox((v) => {
        const px = v.x + ((e.clientX - r.left) / r.width) * v.w;
        const py = v.y + ((e.clientY - r.top) / r.height) * v.h;
        const w = Math.min(Math.max(v.w * (e.deltaY > 0 ? 1.18 : 1 / 1.18), 6), W);
        const f = w / v.w;
        return clampBox({ x: px - (px - v.x) * f, y: py - (py - v.y) * f, w, h: w * ASPECT });
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);
  const pinColor = (here: Here[]) => {
    if (side >= 0) return sides[side].color;
    const colors = new Set(here.map((h) => sideColor(h.life.person.id, sides)));
    return colors.size === 1 ? [...colors][0] : LINE_COLORS[1];
  };

  // The routes on the map this year. A route that has just ended fades out instead of vanishing.
  const shownRoutes = showRoutes ? ROUTES.filter((r) => ((r.start <= year && year <= r.end) || (trek !== null && r === trekRoute)) && routeVisible(r, sideLabels)) : [];
  const shownKey = shownRoutes.map((r) => r.name).join('|');
  const lastShown = useRef<MapRoute[]>([]);
  const [leaving, setLeaving] = useState<MapRoute[]>([]);
  useEffect(() => {
    const gone = lastShown.current.filter((r) => !shownRoutes.includes(r));
    lastShown.current = shownRoutes;
    if (!gone.length || reduceMotion) return;
    setLeaving((l) => [...l.filter((r) => !gone.includes(r)), ...gone]);
    const t = window.setTimeout(() => setLeaving((l) => l.filter((r) => !gone.includes(r))), 1300);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shownKey]);

  const selPlace = selLoc ? places.get(selLoc) : undefined;
  const people = [...atYear.entries()];

  // Who was where in this year. Shown beside the map, and on phones as the fourth tab of the bottom sheet.
  const famList = (
      <div className="mv-fam">
      <h3>Who in the family was where in {year}</h3>
      {people.length ? (
        <ul className="mv-people">
          {people
            .slice().sort((a, b) => b[1].length - a[1].length)
            .map(([locId, here]) => (
              <li key={locId}>
                <button className="where where-btn" title="Show this place on the map" onClick={() => here[0].event.loc && focusPlace(here[0].event.loc)}>
                  {here[0].event.loc && placeLabel(here[0].event.loc)}
                </button>
                {here.map((h) => (
                  <div key={h.life.person.id}>
                    <button className="link" onClick={() => onSelect(h.life.person.id)}>
                      {h.life.person.name}
                    </button>
                    <small className="where-line" role="button" tabIndex={0} title="Show this place on the map" onClick={() => h.event.loc && focusPlace(h.event.loc)}>
                      last place on record: {h.event.title.toLowerCase()}, {h.event.year}
                    </small>
                  </div>
                ))}
              </li>
            ))}
        </ul>
      ) : (
        <p className="muted">Nobody in the tree is placed anywhere in this year.</p>
      )}
      </div>
  );

  return (
    <div className="view mv">
      <div className="view-head">
        <div className="view-controls">
          <span className="mv-year">{year}</span>
          <input
            className="mv-slider"
            type="range"
            min={Math.floor(firstYear / 10) * 10}
            max={Y_END}
            value={year}
            aria-label="Year"
            onChange={(e) => setYear(Number(e.target.value))}
          />
          <button
            className="btn primary"
            disabled={!years.length}
            onClick={() => {
              setPlaying(false);
              setBox(mapBox('US and Europe'));
              if (years.length) setYear(years[0]);
            }}
          >
            {'\u23ee'}<span className="lbl"> Start</span>
          </button>
          <button className="btn primary" disabled={prevYear === undefined} onClick={() => prevYear !== undefined && setYear(prevYear)}>
            {'\u25c0'}<span className="lbl"> Previous change</span>
          </button>
          <button className="btn primary" disabled={nextYear === undefined} onClick={() => nextYear !== undefined && setYear(nextYear)}>
            <span className="lbl">Next change </span>{'\u25b6'}
          </button>
          <button
            className="btn"
            onClick={() => {
              if (!playing && nextYear === undefined && years.length) setYear(years[0]);
              setPlaying((v) => !v);
            }}
          >
            {playing ? 'Pause' : 'Play'}
          </button>
          <button className="btn mv-layers-btn" aria-expanded={layersOpen} onClick={() => setLayersOpen((v) => !v)}>
            Layers {layersOpen ? '\u25b4' : '\u25be'}
          </button>
          <KeyHint storageKey="mv-keys-seen" items={[['Previous change', '\u2190'], ['Next change', '\u2192']]} />
        </div>
        {nextYear !== undefined && (
          <p className="muted mv-next">
            Next: <b>{nextYear}</b>, {nextNote.slice(0, 2).join('; ')}
            {nextNote.length > 2 ? ` and ${nextNote.length - 2} more` : ''}
          </p>
        )}
        <div className={`view-controls mv-layers${layersOpen ? ' open' : ''}`}>
          {sides.length > 1 && (
            <>
              <button className={`chip${side < 0 ? ' on' : ''}`} onClick={() => chooseSide(-1)}>
                Both sides
              </button>
              {sides.map((s, i) => (
                <button key={s.label} className={`chip${side === i ? ' on' : ''}`} onClick={() => chooseSide(i)}>
                  {s.label}
                </button>
              ))}
              <span className="vw-sep" />
            </>
          )}
          <button className={`chip${showRoutes ? ' on' : ''}`} onClick={() => {
              if (!showRoutes) setBox(mapBox('United States'));
              setShowRoutes((v) => !v);
            }} title="Show historic routes, such as the Trail of Tears, while the slider is in their years">
            Historic routes
          </button>
          <button
            className={`chip${showRails ? ' on' : ''}`}
            onClick={() => {
              if (!showRails && !showCross) setBox(mapBox('United States'));
              setShowRails((v) => !v);
            }}
            title="Draw railroads and the first New York subway as they opened, with the total miles of railroad in the box below the map"
          >
            Railroads &amp; subway
          </button>
          <button
            className={`chip${showCross ? ' on' : ''}`}
            onClick={() => {
              if (!showCross) setBox(mapBox('US and Europe'));
              setShowCross((v) => !v);
            }}
            title="A ship crosses the Atlantic in the year a relative born abroad first appears in the United States, and a plane for Amelia Earhart's 1932 flight"
          >
            Ships &amp; planes
          </button>
          <button
            className={`chip${showTerritory ? ' on' : ''}`}
            style={showTerritory ? undefined : { color: '#2b7fd6', borderColor: '#2b7fd6' }}
            onClick={() => {
              if (!showTerritory) setBox(mapBox('United States'));
              setShowTerritory((v) => !v);
            }}
            title="Shade Indian Territory (1834\u20131907, roughly Oklahoma) on the map, so you can see who was in it"
          >
            Indian Territory
          </button>
          <button
            className={`chip${showNations ? ' on' : ''}`}
            onClick={() => setShowNations((v) => !v)}
            title="Label Native nations roughly where each lived in the 1800s (approximate), with homelands in the Southeast until removal and nations in Indian Territory after it. The star is the Cherokee Nation's capital, Tahlequah."
          >
            Native nations
          </button>
          <button className={`chip mv-info${terrInfo ? ' on' : ''}`} onClick={() => setTerrInfo((v) => !v)} aria-expanded={terrInfo} aria-label="What was Indian Territory?" title="What was Indian Territory?">
            {'\u24D8'}
          </button>
          {terrInfo && (
            <p className="mv-terr-info">
              The name the US government used for land west of the Mississippi set aside for Native nations, mostly those it removed from the East (the Indian Removal Act, 1830). It came to mean what is now Oklahoma. The Cherokee, Choctaw, Chickasaw, Creek and Seminole ran their own governments there under treaties. The 1890 Oklahoma Organic Act gave the name a formal, smaller meaning, and it ended with Oklahoma statehood in 1907. The shaded outline is approximate.
            </p>
          )}
          {showRoutes &&
            ROUTES.filter((r) => routeVisible(r, sideLabels)).map((r) => (
              <button
                key={r.name}
                className="chip route-jump"
                style={{ color: r.color, borderColor: r.color }}
                title={`Jump to ${r.start}\u2013${r.end} and show this route on the United States map`}
                onClick={() => {
                  setPlaying(false);
                  glideTo(mapBox(r.view ?? 'United States'));
                  setYear(r.animate ? r.start - PAD : r.start);
                  setTrek(r.animate ? Date.now() : null);
                  setTrekName(r.animate ? r.name : null);
                }}
              >
                {r.name} {r.start}
              </button>
            ))}
          <span className="vw-legend">
            {sides.map((s) => (
              <span key={s.label}>
                <i style={{ background: s.color }} />
                {s.label}
              </span>
            ))}
            <span>
              <i style={{ background: LINE_COLORS[1] }} />
              both
            </span>
          </span>
        </div>
      </div>

      {trek !== null && trekRoute && (
        <div className="muted mv-trek-note">
          <p>
            Each dot is an ancestor, shown where the records place them, from {trekRoute.start - PAD} to {trekRoute.end + PAD}: five years before the route and five after (hover for a name). They glide when the records say they moved, and tremble in place only during {trekRoute.start}{'\u2013'}{trekRoute.end}. Solid dots have a dated record within five years of then; hollow ones are placed from their nearest record, earlier or later. The red line is the route, approximate.
          </p>
          <p>
            <b>Near the route</b> (within about {MILES_NEAR} miles, straight-line, for people placed to a county or town):{' '}
            {nearby.filter((q) => !q.coarse).length
              ? nearby
                  .filter((q) => !q.coarse)
                  .map((q, i) => (
                    <span key={q.name + i}>
                      {i ? '; ' : ''}
                      {q.name} ({q.place}, ~{q.miles} mi)
                    </span>
                  ))
              : 'nobody in the tree is placed that close.'}
          </p>
          {nearby.some((q) => q.coarse) && (
            <p>
              <b>Only known to the state</b> (too vague to measure, and shown at the middle of the state): {nearby.filter((q) => q.coarse).map((q) => `${q.name} (${q.place})`).join('; ')}.
            </p>
          )}
        </div>
      )}
      <div className="mv-grid">
        <div className="mv-left">
        <div className="mv-mapwrap">
        <svg
          ref={svgRef}
          className="mv-map"
          viewBox={vb.join(' ')}
          role="img"
          aria-label="Map of where relatives were"
          onPointerDown={(e) => {
            stopGlide();
            touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
            if (touches.current.size === 2) {
              // Two fingers: pinch to zoom, and the midpoint pans.
              const [a, b] = [...touches.current.values()];
              pinch.current = { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, box };
              drag.current = null;
              moved.current = true;
              return;
            }
            drag.current = { sx: e.clientX, sy: e.clientY, box };
            moved.current = false;
          }}
          onPointerMove={(e) => {
            if (touches.current.has(e.pointerId)) touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
            const pz = pinch.current;
            if (pz && touches.current.size === 2) {
              const [a, b] = [...touches.current.values()];
              const r = e.currentTarget.getBoundingClientRect();
              const w = Math.min(Math.max(pz.box.w * (pz.dist / (Math.hypot(a.x - b.x, a.y - b.y) || 1)), 6), W);
              const h = w * ASPECT;
              const px = pz.box.x + ((pz.mx - r.left) / r.width) * pz.box.w; // the map point under the fingers when the pinch began
              const py = pz.box.y + ((pz.my - r.top) / r.height) * pz.box.h;
              const cx = ((a.x + b.x) / 2 - r.left) / r.width; // where the fingers are now
              const cy = ((a.y + b.y) / 2 - r.top) / r.height;
              setBox(clampBox({ x: px - cx * w, y: py - cy * h, w, h }));
              return;
            }
            const d = drag.current;
            if (!d) return;
            if (!moved.current && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 5) return;
            moved.current = true;
            const r = e.currentTarget.getBoundingClientRect();
            setBox(clampBox({ ...d.box, x: d.box.x - ((e.clientX - d.sx) / r.width) * d.box.w, y: d.box.y - ((e.clientY - d.sy) / r.height) * d.box.h }));
          }}
          onPointerUp={(e) => { touches.current.delete(e.pointerId); pinch.current = null; drag.current = null; }}
          onPointerCancel={(e) => { touches.current.delete(e.pointerId); pinch.current = null; drag.current = null; }}
          onPointerLeave={(e) => { touches.current.delete(e.pointerId); pinch.current = null; drag.current = null; }}
          onClickCapture={(e) => {
            if (moved.current) {
              e.stopPropagation(); // that was a drag, not a click on a pin
              moved.current = false;
            }
          }}
        >
          {Array.from({ length: 13 }, (_, i) => -180 + i * 30).map((lon) => (
            <line key={`x${lon}`} className="mv-grat" x1={mx(lon)} x2={mx(lon)} y1={0} y2={360} />
          ))}
          {[-60, -30, 0, 30, 60].map((lat) => (
            <line key={`y${lat}`} className="mv-grat" y1={my(lat)} y2={my(lat)} x1={0} x2={720} />
          ))}
          {geo && (
            <>
              <path className="mv-land" d={geo.LAND_PATH} />
              <path className="mv-border" d={geo.COUNTRY_BORDERS} />
              {scale >= 2 && <path className="mv-border mv-state" d={geo.STATE_BORDERS} />}
            </>
          )}
          {showTerritory &&
            INDIAN_TERRITORY.filter((a) => a.start <= year && year <= a.end).map((a) => {
              const pts = a.points.map(([lat, lon]) => `${mx(lon)},${my(lat)}`).join(' ');
              return (
                <g key={a.name} className="mv-area">
                  <polygon points={pts} />
                  <text x={mx(a.labelAt[1])} y={my(a.labelAt[0])} fontSize={8 / scale} textAnchor="middle" className="mv-area-label">
                    {a.name}
                  </text>
                </g>
              );
            })}
          {showNations &&
            (() => {
              const shown = NATIONS.filter((n) => (n.from === undefined || year >= n.from) && (n.to === undefined || year <= n.to));
              // Zoomed out, the nations in Indian Territory would sit on top of each other: one label for them, keeping the capital's star.
              const territory = shown.filter((n) => n.from !== undefined);
              if (scale >= 4 || territory.length < 2) return shown;
              const star = territory.find((n) => n.capital);
              return [...shown.filter((n) => n.from === undefined), { name: 'Five Nations', lat: 36.6, lon: -96.2, capital: star?.capital }];
            })().map((n) => (
              <g key={n.name} className="mv-nation">
                <text x={mx(n.lon)} y={my(n.lat)} fontSize={7 / scale} textAnchor="middle" className="mv-nation-label">
                  {n.name}
                </text>
                {n.capital && (
                  <g className="mv-dest">
                    <polygon
                      points={Array.from({ length: 10 }, (_, i) => {
                        const rad = (i % 2 ? 2.4 : 5.5) / scale;
                        const ang = -Math.PI / 2 + (i * Math.PI) / 5;
                        return `${mx(n.capital!.lon) + rad * Math.cos(ang)},${my(n.capital!.lat) + rad * Math.sin(ang)}`;
                      }).join(' ')}
                      style={{ fill: '#ffd34d', stroke: '#b45309' }}
                    />
                    <text x={mx(n.capital.lon)} y={my(n.capital.lat) + 11 / scale} fontSize={6 / scale} textAnchor="middle" className="mv-nation-label mv-nation-capital">
                      {n.capital.name}
                    </text>
                  </g>
                )}
              </g>
            ))}
          {trek === null && [...places.values()].map(({ loc }) => {
            const here = atYear.get(loc.id) ?? [];
            const n = here.length;
            const r = (n ? 4 + 1.5 * Math.min(n, 6) : 3.5) * pinUnit;
            const x = mx(loc.lon);
            const y = my(loc.lat);
            return (
              <g key={loc.id} className={`mv-pin${n ? '' : ' off'}${selLoc === loc.id ? ' sel' : ''}`} onClick={() => setSelLoc(selLoc === loc.id ? null : loc.id)}>
                <circle cx={x} cy={y} r={r} style={n ? { fill: pinColor(here) } : undefined} />
                {spot === loc.id && <circle cx={x} cy={y} r={r + 5 * pinUnit} className="mv-pin-hl" />}
                {n > 0 && (
                  <text x={x} y={y + 3.5 * pinUnit} textAnchor="middle" fontSize={10 * pinUnit} className="mv-count">
                    {n}
                  </text>
                )}
                <title>{`${placeLabel(loc)}${n ? ` (${n})` : ''}`}</title>
              </g>
            );
          })}
          {showCross &&
            (() => {
              const all = [...arrivals, ...PLANES].filter((c) => c.year === year);
              // Ships that arrive in the same year all land at New York: draw one boat carrying everyone, with all their names.
              const ships = all.filter((c) => c.kind === 'ship');
              const boat = ships.length ? [{ ...ships[0], who: boatNames(ships.map((c) => c.who)) }] : [];
              const crossings = [...boat, ...all.filter((c) => c.kind !== 'ship')];
              return crossings.map((c, i) => {
                const x1 = mx(c.from[1]);
                const y1 = my(c.from[0]);
                const x2 = mx(c.to[1]);
                const y2 = my(c.to[0]);
                const d = `M${x1},${y1} Q${(x1 + x2) / 2},${Math.min(y1, y2) - 14 - i * 16} ${x2},${y2}`;
                // Several crossings in one year: separate the arcs, stagger the start so boats do not sit on each other, and alternate label sides.
                const dur = c.kind === 'plane' ? 6 : 12;
                const begin = `${-((i * dur) / Math.max(crossings.length, 1)).toFixed(2)}s`;
                const labelY = 16;
                const k = 1 / scale;
                return (
                  <g key={c.id} className={`mv-cross ${c.kind}`}>
                    <path d={d} className="mv-cross-path" />
                    <g transform={reduceMotion ? `translate(${x2},${y2})` : undefined}>
                      {!reduceMotion && <animateMotion dur={`${dur}s`} begin={begin} repeatCount="indefinite" path={d} />}
                      {c.kind === 'ship' ? (
                        <g transform={`scale(${k})`}>
                          <path d="M-9 0h18l-3 5h-12z" className="mv-ship-hull" />
                          <path d="M0 -9v9M0 -9l6 7h-6z" className="mv-ship-sail" />
                        </g>
                      ) : (
                        <g transform={`scale(${k})`}>
                          <path d="M9 0l-6 -2l-3 -7l-2 0l1 7l-6 0l-1 -3l-2 0l1 5l-1 5l2 0l1 -3l6 0l-1 7l2 0l3 -7z" className="mv-plane" />
                        </g>
                      )}
                      <text y={labelY * k} fontSize={8 * k} textAnchor="middle" className="mv-cross-name">
                        {c.who}
                      </text>
                    </g>
                  </g>
                );
              });
            })()}
          {showRails &&
            RAILS.filter((r) => r.year <= year).map((r) => {
              const pts = r.points.map(([lat, lon]) => `${mx(lon)},${my(lat)}`);
              const mid = r.points[Math.floor(r.points.length / 2)];
              return (
                <g key={r.name} className="mv-rail">
                  <polyline points={pts.join(' ')} style={{ stroke: r.color }} />
                  {scale >= 9 && (
                    <text x={mx(mid[1]) + 4 / scale} y={my(mid[0]) - 5 / scale} fontSize={9 / scale} className="mv-label" style={{ fill: r.color }}>
                      {r.name} {r.year}
                    </text>
                  )}
                  <title>{`${r.name}, ${r.year}`}</title>
                </g>
              );
            })}
          {showRoutes &&
            [...shownRoutes.map((r) => ({ r, out: false })), ...leaving.filter((r) => !shownRoutes.includes(r)).map((r) => ({ r, out: true }))].map(({ r, out }) => {
              const pts = r.points.map(([lat, lon]) => `${mx(lon)},${my(lat)}`);
              const last = r.points[r.points.length - 1];
              return (
                <g key={r.name} className={`mv-route${out ? ' leaving' : ''}`}>
                  <polyline points={pts.join(' ')} style={{ stroke: r.color }} />
                  {r.destination && (
                    <g className="mv-dest">
                      <polygon
                        points={Array.from({ length: 10 }, (_, i) => {
                          const rad = (i % 2 ? 3 : 7) / scale;
                          const ang = -Math.PI / 2 + (i * Math.PI) / 5;
                          return `${mx(r.destination!.lon) + rad * Math.cos(ang)},${my(r.destination!.lat) + rad * Math.sin(ang)}`;
                        }).join(' ')}
                        style={{ fill: '#ffd34d', stroke: r.color }}
                      />
                      <text x={mx(r.destination.lon)} y={my(r.destination.lat) + 28 / scale} fontSize={9 / scale} textAnchor="middle" className="mv-label" style={{ fill: r.color }}>
                        {r.destination.name}
                      </text>
                    </g>
                  )}
                  {(() => {
                    // Relatives shown travelling this route (from the data): the last letter leads, the others follow just behind.
                    const t = routeSettings?.find((x) => x.name === r.name)?.travellers;
                    if (!t || t.year !== year || reduceMotion) return null;
                    return (
                      <g className="mv-trekker">
                        {t.letters.map((letter, n) => {
                          const big = n === t.letters.length - 1;
                          return (
                            <g key={letter + n}>
                              <animateMotion dur="10s" begin={`${-0.9 * (t.letters.length - 1 - n)}s`} repeatCount="indefinite" path={'M' + pts.join(' L')} />
                              <circle r={(big ? 7 : 5.5) / scale} className="mv-trek-dot" style={{ fill: r.color }} />
                              <text fontSize={(big ? 9 : 7) / scale} textAnchor="middle" dominantBaseline="central" className="mv-trek-letter">
                                {letter}
                              </text>
                              {big && (
                                <text y={17 / scale} fontSize={9 / scale} textAnchor="middle" className="mv-label mv-trek-caption" style={{ fill: r.color }}>
                                  {t.caption}
                                </text>
                              )}
                            </g>
                          );
                        })}
                      </g>
                    );
                  })()}
                  {(
                    <text x={mx(last[1]) + (r.destination ? 0 : 3) / scale} y={my(last[0]) + (r.destination ? 44 : -12) / scale} fontSize={10 / scale} textAnchor={r.destination ? 'middle' : 'start'} className="mv-label" style={{ fill: r.color }}>
                      {r.name}
                    </text>
                  )}
                </g>
              );
            })}
          {trek !== null && trekRoute && (
            <TrekLayer key={trek} lives={filtered} sides={sides} route={trekRoute} scale={scale} still={reduceMotion} onYear={(y) => { if (y !== yearNow.current) trekMovedYear.current = true; setYear(y); }} onPick={onSelect} onNearby={setNearby} onDone={() => { if (playTrekRef.current) setTrek(null); }} />
          )}
        </svg>
        <div className="mv-float">
          <input className="mv-slider" type="range" min={Math.floor(firstYear / 10) * 10} max={Y_END} value={year} aria-label="Year" onChange={(e) => setYear(Number(e.target.value))} />
          <button className="chip" aria-expanded={layersOpen} onClick={() => setLayersOpen((v) => !v)}>
            Layers {layersOpen ? '\u25b4' : '\u25be'}
          </button>
        </div>
        <div className="mv-zoom" role="group" aria-label="Zoom">
          <button className="chip mv-zoom-btn" onClick={() => zoomAt(1.5, box.x + box.w / 2, box.y + box.h / 2)} aria-label="Zoom in">+</button>
          <button className="chip mv-zoom-btn" onClick={() => zoomAt(1 / 1.5, box.x + box.w / 2, box.y + box.h / 2)} aria-label="Zoom out">{'\u2212'}</button>
          <button className="chip" onClick={() => setBox(mapBox('US and Europe'))}>Reset</button>
        </div>
        </div>

      {!selPlace && (
        <div className={`mv-world${worldOpen ? ' open' : ''}${famOpen ? ' fam-open' : ''}`}>
          <header><h3>In the world in {year}</h3></header>
          <button className="mv-world-peek" aria-expanded={worldOpen} onClick={() => setWorldOpen((v) => !v)}>
            <span><b>In the world in {year}</b> <span className="muted">{'\u00b7'} {worldNew.length} {worldNew.length === 1 ? 'headline' : 'headlines'}</span></span>
            <span aria-hidden="true">{worldOpen ? '\u2304' : '\u2303'}</span>
          </button>
          <WorldColumns year={year} showRails={showRails} showCross={showCross} arrivals={arrivals} worldNew={worldNew} worldOngoing={worldOngoing} openEv={openEv} toggleEv={toggleEv} />
          <button className="mv-world-peek mv-fam-peek" aria-expanded={famOpen} onClick={() => setFamOpen((v) => !v)}>
            <span><b>Who was where in {year}</b> <span className="muted">{'\u00b7'} {people.length} {people.length === 1 ? 'place' : 'places'}</span></span>
            <span aria-hidden="true">{famOpen ? '\u2304' : '\u2303'}</span>
          </button>
          <div className="mv-wfam">{famList}</div>
        </div>
      )}
        </div>
        <div className={`mv-sidecell${selPlace ? ' has-place' : ''}`}>
        <div className="mv-side">
          {selPlace ? (
            <>
              <h3>{placeLabel(selPlace.loc)}</h3>
              <p className="muted">
                Everyone with a record here, with {year} highlighted.{' '}
                <button className="chip" onClick={() => setSelLoc(null)}>
                  Back to {year}
                </button>
              </p>
              <ul>
                {[...selPlace.people.values()]
                  .sort((a, b) => a.events[0].year - b.events[0].year)
                  .map(({ life, events }) => {
                    const on = atYear.get(selPlace.loc.id)?.some((h) => h.life === life);
                    return (
                      <li key={life.person.id} className={on ? '' : 'dim'}>
                        <button className="link" onClick={() => onSelect(life.person.id)}>
                          {life.person.name}
                        </button>
                        <small>
                          {events.map((e) => `${e.year} ${e.title.toLowerCase()}`).join(' · ')}
                        </small>
                      </li>
                    );
                  })}
              </ul>
            </>
          ) : (
            <>
              {famList}
            </>
          )}
        </div>
        </div>
      </div>
      <div className="mv-dock">
        <button className="btn primary" disabled={prevYear === undefined} onClick={() => prevYear !== undefined && setYear(prevYear)}>{'\u25c0'} Previous</button>
        <div className="mv-dock-mid">
          <span className="mv-dock-year">{year}</span>
          <button
            className="mv-dock-play"
            onClick={() => {
              if (!playing && nextYear === undefined && years.length) setYear(years[0]);
              setPlaying((v) => !v);
            }}
          >
            {playing ? '\u23f8 Pause' : '\u25b6 Play'}
          </button>
        </div>
        <button className="btn primary" disabled={nextYear === undefined} onClick={() => nextYear !== undefined && setYear(nextYear)}>Next {'\u25b6'}</button>
      </div>
    </div>
  );
}
