import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { activeEvents, headlineEntry, type HistoryEvent, type HistoryPicture } from '../history';
import { Contribute, useJourneyContribute } from '../components/Contribute';
import { EventLink } from '../components/EventLink';
import { GuideSearch } from '../components/GuideSearch';
import { KeyHint } from '../components/KeyHint';
import { Pic } from '../components/Pic';
import { asset, webUrl, type Index } from '../lib';
import { ageAt, STORY_MIN_CHAPTERS, sideLabelsOf, yearNum, type Life, type LifeEvent, type Side } from '../timeline';
import type { NearbyItem, Source } from '../types';

interface Props {
  index: Index;
  sides: Side[];
  lives: Life[];
  personId: string | null;
  onPick: (id: string) => void;
  onOpenSource: (s: Source) => void;
  /** Switch to the Professions view */
  onOpenProfessions: () => void;
  onLocate: (id: string) => void;
  /** Open this person's page, full screen */
  onOpenPage: (id: string) => void;
  /** True when the Journey tab was just opened: show the list of stories first */
  showList: boolean;
  /** Go back to the list of stories */
  onShowList: () => void;
}

/** A life needs at least this many dated records to be offered as a "rich story". */
const RICH_MIN = 5;
/** Five people are in the pool; the richest story and two others are shown at the end of a journey, then a Professions button. */
const POOL = 5;
const SHOWN_AT_END = 3; // two family picks plus the richest story

/** A picture for an "In the world" entry: its record (a 'place' picture), a caption, and the page it comes from. Nothing if this viewer may not see the record. */
function WorldPic({ pic, index, onOpen }: { pic?: HistoryPicture; index: Index; onOpen: (s: Source) => void }) {
  const src = pic && index.sourceById.get(pic.source);
  if (!pic || !src?.src) return null;
  return (
    <span className="jr-wpic">
      <button onClick={() => onOpen(src)} aria-label={`Open ${pic.caption}`}>
        <Pic path={src.src} source={src} alt={pic.caption} loading="lazy" />
      </button>
      <span className="jr-wpic-cap">
        {pic.caption}
        {src.credit && <>{' \u00b7 '}{src.link ? <a href={webUrl(src.link)} target="_blank" rel="noopener noreferrer">{src.credit}</a> : src.credit}</>}
        {pic.url && <>{' \u00b7 '}<a href={webUrl(pic.url)} target="_blank" rel="noopener noreferrer">Wikipedia</a></>}
      </span>
    </span>
  );
}

const nearbyTag = (k: NonNullable<NearbyItem['kind']>) => (k === 'then' ? 'Then' : k === 'today' ? 'Today' : 'Still there');

/** The closing page stays short and cheerful: no graves, nothing already settled, at most three open questions, each trimmed to a sentence or two. */
const SKIP_FLAG = /tombstone|headstone|gravestone|grave\b|cemetery|inscription|buried|\bsettled\b|^update:|^cross-reference|differ by a day|a day (later|earlier)/i;
function brief(text: string, max: number): string {
  const t = text.trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const stop = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('; '), cut.lastIndexOf(': '));
  return (stop > max * 0.5 ? cut.slice(0, stop) : cut.replace(/\s+\S*$/, '')).replace(/[.;:,]$/, '') + '…';
}

export function Journey({ index, sides, lives: allLives, personId, onPick, onOpenSource, onOpenProfessions, onLocate, onOpenPage, showList, onShowList }: Props) {
  // Journeys tell the story of a life, so graves and burials are left out of the chapters (they stay on the map and in each person's details).
  const lives = useMemo(() => allLives.map((l) => ({ ...l, events: l.events.filter((e) => e.kind !== 'burial') })), [allLives]);
  const guides = useMemo(
    () => lives.filter((l) => l.events.length >= STORY_MIN_CHAPTERS).sort((a, b) => a.person.name.localeCompare(b.person.name)),
    [lives],
  );
  // The ten fullest stories among the people in view. The chosen side in Settings has already narrowed `lives`, so these are that side's.
  const topStories = useMemo(
    () => [...guides].sort((a, b) => b.events.length - a.events.length || a.person.name.localeCompare(b.person.name)).slice(0, 10),
    [guides],
  );
  // Landing page: a strip of highlights (the six fullest stories), then every story with a sort.
  const highlights = useMemo(() => topStories.slice(0, 6), [topStories]);
  const [sort, setSort] = useState<'oldest' | 'chapters' | 'name'>('chapters');
  const everyone = useMemo(() => {
    const l = [...guides];
    if (sort === 'oldest') l.sort((a, b) => a.start - b.start || a.person.name.localeCompare(b.person.name));
    else if (sort === 'chapters') l.sort((a, b) => b.events.length - a.events.length || a.person.name.localeCompare(b.person.name));
    return l; // 'name' is the order guides already has
  }, [guides, sort]);
  const stripRef = useRef<HTMLDivElement>(null);
  const allRef = useRef<HTMLDivElement>(null);
  // Sorted by most chapters, the list's first row repeats the Highlights above it, so it opens scrolled just past that row.
  // (On phones the list is not a scroll box, so this does nothing there.)
  useLayoutEffect(() => {
    const el = allRef.current;
    if (!showList || !el) return;
    const items = [...el.children] as HTMLElement[];
    const nextRow = items.find((c) => c.offsetTop > items[0].offsetTop);
    el.scrollTop = sort === 'chapters' && nextRow ? nextRow.offsetTop - items[0].offsetTop : 0;
  }, [showList, sort]);
  const contrib = useJourneyContribute();
  const canAdd = !!(contrib.me?.can.photo || contrib.me?.can.comment);
  const [addMenu, setAddMenu] = useState(false);
  useEffect(() => {
    if (!addMenu) return;
    const close = (e: Event) => {
      if (e.type === 'keydown' && (e as KeyboardEvent).key !== 'Escape') return;
      if (e.type === 'click' && (e.target as Element).closest('.jr-addmenu')) return;
      setAddMenu(false);
    };
    document.addEventListener('click', close);
    document.addEventListener('keydown', close);
    return () => { document.removeEventListener('click', close); document.removeEventListener('keydown', close); };
  }, [addMenu]);
  useEffect(() => {
    contrib.close();
  }, [personId, contrib.close]);
  const swipe = useRef<{ x: number; y: number } | null>(null);
  // Soft fade on the edges of the two scrolling lists, only on a side that still has more to scroll to (so the first and last cards are never washed out).
  useEffect(() => {
    const els: Array<[HTMLElement | null, 'x' | 'y']> = [[stripRef.current, 'x'], [allRef.current, 'y']];
    const cleanups = els.map(([el, axis]) => {
      if (!el) return () => {};
      const update = () => {
        const pos = axis === 'x' ? el.scrollLeft : el.scrollTop;
        const max = (axis === 'x' ? el.scrollWidth - el.clientWidth : el.scrollHeight - el.clientHeight);
        el.style.setProperty('--fade-start', pos > 2 ? '28px' : '0px');
        el.style.setProperty('--fade-end', max - pos > 2 ? '28px' : '0px');
      };
      update();
      el.addEventListener('scroll', update, { passive: true });
      window.addEventListener('resize', update);
      return () => { el.removeEventListener('scroll', update); window.removeEventListener('resize', update); };
    });
    return () => cleanups.forEach((c) => c());
  }, [showList, everyone.length]);
  const life =
    guides.find((l) => l.person.id === personId) ??
    [...guides].sort((a, b) => b.events.length - a.events.length)[0];

  const [i, setI] = useState(0);
  const [page, setPage] = useState<'story' | 'world' | 'add'>('story'); // phones: three fixed pages, the story, In the world and Add
  useEffect(() => setI(0), [life?.person.id]);
  // People already followed in this visit, so the "rich story" suggestion does not bounce between two people.
  const [seen, setSeen] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    const id = life?.person.id;
    if (id) setSeen((s) => (s.has(id) ? s : new Set(s).add(id)));
  }, [life?.person.id]);
  // Left and right arrow keys move between chapters, like Back and Next (not while typing or using a dropdown).
  const totalRef = useRef(0);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      const last = Math.max(totalRef.current - 1, 0);
      setI((c) => Math.max(0, Math.min(Math.min(c, last) + (e.key === 'ArrowRight' ? 1 : -1), last)));
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // "Going on at the time": at most three per chapter, never repeating one already shown earlier in this person's story.
  // The ones that started closest to the chapter's year come first.
  const eraPlan = useMemo(() => {
    if (!life) return [] as HistoryEvent[][];
    const labels = sideLabelsOf(life.person.id, sides);
    const used = new Set<string>();
    return life.events.map((ev) => {
      const picks = activeEvents(ev.year, labels)
        .filter((e) => e.start !== e.end && !used.has(e.name))
        .sort((x, y) => Math.abs(ev.year - x.start) - Math.abs(ev.year - y.start) || x.end - x.start - (y.end - y.start))
        .slice(0, 3);
      picks.forEach((e) => used.add(e.name));
      return picks;
    });
  }, [life, sides]);

  const suggestions = useMemo(() => {
    if (!life) return [];
    const me = life.person;
    const eligible = new Map(guides.map((l) => [l.person.id, l]));
    const best = (ids: Array<string | undefined>) =>
      ids
        .filter((id): id is string => !!id && id !== me.id && eligible.has(id))
        .sort((a, b) => eligible.get(b)!.events.length - eligible.get(a)!.events.length)[0];
    const parents = [me.fatherId, me.motherId].filter((id): id is string => !!id && id !== me.id && eligible.has(id));
    const child = best((index.childrenOf.get(me.id) ?? []).map((c) => c.id));
    // Every spouse with a journey, oldest marriage first (marriages with no date go last).
    const unions = [...(index.unionsOf.get(me.id) ?? [])].sort((a, b) => (yearNum(a.date) ?? 9999) - (yearNum(b.date) ?? 9999));
    const spouseIds = unions.map((u) => u.partners.find((x) => x !== me.id)).filter((id): id is string => !!id);
    const sibling = best(
      [me.fatherId, me.motherId].flatMap((par) => (par ? (index.childrenOf.get(par) ?? []).map((c) => c.id) : [])),
    );
    const out: Array<{ label: string; id: string; records?: number }> = [];
    // Every parent who has a journey is offered, not just one.
    parents.forEach((id) => {
      const both = parents.length > 1;
      out.push({ label: both ? (id === me.fatherId ? 'Father' : 'Mother') + ' (one generation up)' : 'Parent (one generation up)', id });
    });
    if (child) out.push({ label: 'Child (one generation down)', id: child });
    const ordinal = ['First', 'Second', 'Third', 'Fourth'];
    spouseIds.forEach((id, n) => {
      if (eligible.has(id)) out.push({ label: spouseIds.length > 1 ? `${ordinal[n] ?? `#${n + 1}`} spouse` : 'Spouse', id });
    });
    if (!spouseIds.some((id) => eligible.has(id)) && sibling) out.push({ label: 'Sibling', id: sibling });
    // Many lives are just a birth and a death. Offer the person with the fullest story (not yet followed) first.
    const rich = guides
      .filter((l) => l.person.id !== me.id && !seen.has(l.person.id) && l.events.length >= RICH_MIN)
      .sort((a, b) => b.events.length - a.events.length || a.person.name.localeCompare(b.person.name))[0];
    let pool = out;
    if (rich) {
      const kin = out.find((o) => o.id === rich.person.id);
      const rest = out.filter((o) => o.id !== rich.person.id);
      pool = [{ label: kin ? `Rich story \u00b7 ${kin.label}` : 'Rich story', id: rich.person.id, records: rich.events.length }, ...rest];
    }
    // The pool is five people: the best candidates first, then topped up with the next fullest stories not yet followed.
    pool = pool.slice(0, POOL);
    for (const l of [...guides].sort((a, b) => b.events.length - a.events.length || a.person.name.localeCompare(b.person.name))) {
      if (pool.length >= POOL) break;
      if (l.person.id === me.id || seen.has(l.person.id) || l.events.length < RICH_MIN || pool.some((o) => o.id === l.person.id)) continue;
      pool.push({ label: 'Another story', id: l.person.id, records: l.events.length });
    }
    return pool;
  }, [life, guides, index, seen]);
  // The last page offers family members to follow (two, picked at random from the pool), then the one person with the most going on, always. Chosen once per person, so the box does not change while it is on screen.
  const offered = useMemo(() => {
    const rich = suggestions.find((s) => s.label.startsWith('Rich story'));
    const others = suggestions.filter((s) => s !== rich);
    for (let k = others.length - 1; k > 0; k--) {
      const j = Math.floor(Math.random() * (k + 1)); // eslint-disable-line react/purity -- deliberate: shuffled once per person (memoised)
      [others[k], others[j]] = [others[j], others[k]];
    }
    return [...others.slice(0, rich ? SHOWN_AT_END - 1 : SHOWN_AT_END), ...(rich ? [rich] : [])];
  }, [suggestions]);

  if (!life) return <div className="view message">No one has enough dated records for a journey yet.</div>;

  if (showList) {
    const years = (l: Life) => `${l.start}${'\u2013'}${l.openEnd ? '' : l.end}`;
    const portrait = (l: Life, cls: string) =>
      l.person.portraitSrc ? <Pic className={cls} path={l.person.portraitSrc} quiet alt="" loading="lazy" /> : <span className={`${cls} jr-ph`} aria-hidden="true">{l.person.name.charAt(0)}</span>;
    const slide = (dir: number) => stripRef.current?.scrollBy({ left: dir * stripRef.current.clientWidth * 0.8, behavior: 'smooth' });
    return (
      <div className="view jr jr-list">
        <div className="jr-list-wrap">
          <h2 className="jr-list-title">Stories{sides.length === 1 ? ` \u00b7 ${sides[0].label}` : ''}</h2>
          <p className="muted jr-list-lead">Pick a life to follow, chapter by chapter.</p>

          <div className="jr-sec-head">
            <h3>Highlights</h3>
            <span className="jr-arrows">
              <button className="chip" aria-label="Previous highlights" onClick={() => slide(-1)}>{'\u2190'}</button>
              <button className="chip" aria-label="More highlights" onClick={() => slide(1)}>{'\u2192'}</button>
            </span>
          </div>
          <div className="jr-strip fade-x" ref={stripRef}>
            {highlights.map((l) => {
              const first = l.events.find((e) => e.kind !== 'birth') ?? l.events[0];
              return (
                <button key={l.person.id} className="jr-hl" onClick={() => onPick(l.person.id)}>
                  {portrait(l, 'jr-hl-img')}
                  <span className="jr-hl-body">
                    <b>{l.person.name}</b>
                    <span className="muted">{years(l)} {'\u00b7'} {l.events.length} chapters</span>
                    {first && <span className="jr-hl-tease">{first.year}: {first.title}</span>}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="jr-sec-head">
            <h3>All stories <span className="muted">({everyone.length})</span></h3>
            <label className="jr-sort">
              <span className="muted">Sort</span>
              <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
                <option value="oldest">Oldest first</option>
                <option value="chapters">Most chapters</option>
                <option value="name">A to Z</option>
              </select>
            </label>
          </div>
          <div className="jr-all fade-y" ref={allRef}>
            {everyone.map((l) => (
              <button key={l.person.id} className="jr-story" onClick={() => onPick(l.person.id)}>
                {portrait(l, 'jr-story-img')}
                <span className="jr-story-body">
                  <b>{l.person.name}</b>
                  <span className="muted">{years(l)} {'\u00b7'} {l.events.length} chapters</span>
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  const p = life.person;
  const flags = (p.storyQuestions?.length ? p.storyQuestions : (p.flags ?? []).filter((f) => !SKIP_FLAG.test(f))).slice(0, 3);
  const chapters = life.events.length;
  const total = chapters + (flags.length || p.notes ? 1 : 0);
  totalRef.current = total;
  const idx = Math.min(i, total - 1);
  const isLast = idx === chapters;
  const ev: LifeEvent | undefined = life.events[idx];

  const headline = ev ? headlineEntry(ev.year, sideLabelsOf(p.id, sides)) : undefined;
  const world = headline?.label;
  const happened = ev ? activeEvents(ev.year, sideLabelsOf(p.id, sides)).filter((e) => e.start === e.end) : [];
  const eras = eraPlan[idx] ?? [];
  const worldCount = (world ? 1 : 0) + happened.length + eras.length;
  const age = ev ? ageAt(p, ev.year) : undefined;
  // "Nearby": a picture of the place and its time, on the first chapter of its year, if this viewer may see the picture.
  const nearItem: NearbyItem | undefined = ev && life.events.findIndex((e) => e.year === ev.year) === idx ? p.nearby?.find((n) => n.year === ev.year) : undefined;
  const nearSrc = nearItem && index.sourceById.get(nearItem.source);
  const near = nearItem && nearSrc?.src ? { ...nearItem, pic: nearSrc } : undefined;

  // Wide screens: the three Add buttons sit on the year's row, right-aligned, so they stay in one place from chapter to chapter. (Phones use the Add tab.)
  const choose = (open: () => void) => () => { setAddMenu(false); open(); };
  const addInline = (
    <div className="jr-addinline">
      <button className="btn" onClick={() => onOpenPage(life.person.id)} title="Open their page">{life.person.name.split(' ')[0]}{'\u2019'}s page {'\u203a'}</button>
      {canAdd && (
        <div className="jr-addmenu">
          <button className="btn primary" aria-haspopup="menu" aria-expanded={addMenu} onClick={() => setAddMenu((v) => !v)}>+ Add {'\u25BE'}</button>
          {addMenu && (
            <div className="jr-addmenu-list" role="menu" aria-label={`Add to ${life.person.name}`}>
              {contrib.me?.can.photo && <button role="menuitem" onClick={choose(contrib.openPhoto)}>{'\u{1F4F7}'} Add a photo</button>}
              {contrib.me?.can.photo && <button role="menuitem" onClick={choose(contrib.openVoice)}>{'\u{1F399}\uFE0F'} Add a voice memory</button>}
              {contrib.me?.can.comment && <button role="menuitem" onClick={choose(contrib.openComment)}>{'\u{1F4AC}'} Add a comment</button>}
            </div>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div className="view jr">
      <div className="view-head">
        <div className="view-controls">
          <GuideSearch guides={guides} current={life} onPick={onPick} />
          <button className="chip" onClick={onShowList}>← All stories</button>
          <KeyHint storageKey="jr-keys-seen" align="left" items={[['Back', '\u2190'], ['Next chapter', '\u2192']]} />
        </div>
      </div>

      <div
        className="jr-body"
        data-page={page}
        onTouchStart={(e) => { swipe.current = e.target instanceof Element && e.target.closest('.jr-rail') ? null : { x: e.touches[0].clientX, y: e.touches[0].clientY }; }}
        onTouchEnd={(e) => {
          const a = swipe.current;
          swipe.current = null;
          if (!a || window.innerWidth > 700) return;
          const dx = e.changedTouches[0].clientX - a.x;
          const dy = e.changedTouches[0].clientY - a.y;
          if (Math.abs(dx) > 70 && Math.abs(dy) < 40 && page !== 'add') setPage(dx < 0 ? 'world' : 'story'); // swipe left for In the world, right for the story
        }}
      >
        <div className="jr-rail" role="tablist" aria-label="Chapters">
          {life.events.map((e, n) => (
            <button
              key={n}
              role="tab"
              aria-selected={n === idx}
              className={n < idx ? 'done' : n === idx ? 'cur' : ''}
              onClick={() => setI(n)}
            >
              <i />
              {e.year}
            </button>
          ))}
          {total > chapters && (
            <button role="tab" aria-selected={isLast} className={isLast ? 'cur' : ''} onClick={() => setI(chapters)}>
              <i />
              Open questions
            </button>
          )}
        </div>

        <div className="jr-pages" role="tablist" aria-label="Story or history">
          <button role="tab" aria-selected={page === 'story'} className={page === 'story' ? 'on' : ''} onClick={() => setPage('story')}>Story</button>
          <button role="tab" aria-selected={page === 'world'} className={page === 'world' ? 'on' : ''} onClick={() => setPage('world')}>
            <span>In the<br />world</span>{!isLast && worldCount > 0 ? <span className="jr-pages-n">{worldCount}</span> : null}
          </button>
          {canAdd && (
            <button role="tab" aria-selected={page === 'add'} className={page === 'add' ? 'on add' : 'add'} onClick={() => setPage('add')}>+ Add</button>
          )}
          <button className="jr-pagelink" onClick={() => onOpenPage(life.person.id)} title="Open their page">
            <span>{life.person.name.split(' ')[0]}{'\u2019'}s<br />page {'\u203a'}</span>
          </button>
        </div>

        <div className="jr-chapter" aria-live="polite">
          <div className="jr-scroll">
          {isLast ? (
            <>
              <div className="jr-yearline"><h2>Still to find out</h2>{addInline}</div>
              {p.notes && <p>{brief(p.notes, 260)}</p>}
              {flags.length > 0 && (
                <ul className="jr-flags">
                  {flags.map((f, n) => (
                    <li key={n}>{brief(f, 170)}</li>
                  ))}
                </ul>
              )}
            </>
          ) : (
            ev && (
              <>
                {ev.picture && (
                  <figure className="jr-hero">
                    <button className="jr-hero-pic" onClick={() => onOpenSource(ev.picture!.source)} aria-label={`Open ${ev.picture.source.title}`}>
                      <img className="jr-hero-bg" src={asset(ev.picture.source.thumb ?? ev.picture.source.src ?? '')} alt="" aria-hidden="true" />
                      <Pic className="jr-hero-img" path={ev.picture.source.src ?? ''} source={ev.picture.source} alt={ev.picture.caption} />
                      <span className={`jr-hero-tag${ev.picture.source.type === 'place' ? '' : ' fam'}`}>{ev.picture.source.type === 'place' ? 'The place' : ev.picture.source.type === 'photo' ? 'Family photo' : 'The record'}</span>
                    </button>
                    <figcaption>
                      {ev.picture.caption}
                      {ev.picture.source.credit && (
                        <span className="jr-hero-credit">
                          {' '}
                          {ev.picture.source.link ? <a href={webUrl(ev.picture.source.link)} target="_blank" rel="noopener noreferrer">{ev.picture.source.credit}</a> : ev.picture.source.credit}
                        </span>
                      )}
                    </figcaption>
                  </figure>
                )}
                <div className="jr-yearline">
                  {idx === 0 && p.portraitSrc && <Pic className="jr-portrait" path={p.portraitSrc} quiet alt="" />}
                  <span className="jr-year">{ev.year}</span>
                  <span className="muted">{age !== undefined && age >= 0 ? (age === 0 ? 'birth year' : `age ${age}`) : ''}</span>
                  {addInline}
                </div>
                {ev.context && <span className="jr-bg">Background: what was happening around them, not a record about them</span>}
                <h2>{ev.title}</h2>
                {ev.place && <p className="jr-place">{ev.place}</p>}
                {ev.text && <p>{ev.text}</p>}
                {ev.picture?.background && (
                  <p className="jr-then">
                    <b>What it was like</b>
                    {ev.picture.background}
                  </p>
                )}
                {ev.links && ev.links.length > 0 && (
                  <p className="jr-links">
                    Source{ev.links.length > 1 ? 's' : ''}:{' '}
                    {ev.links.map((l, n) => (
                      <span key={l.url}>
                        {n > 0 ? ' \u00b7 ' : ''}
                        <a href={webUrl(l.url)} target="_blank" rel="noopener noreferrer">{l.label}</a>
                      </span>
                    ))}
                  </p>
                )}
                {ev.sources.some((s) => s.id !== ev.picture?.source.id) && (
                  <div className="jr-pics">
                    {ev.sources.filter((s) => s.id !== ev.picture?.source.id).map((s) => (
                      <figure key={s.id}>
                        <button onClick={() => onOpenSource(s)} aria-label={`Open ${s.title}`}>
                          <Pic path={s.thumb ?? s.src ?? ''} source={s} alt={s.title} loading="lazy" />
                        </button>
                        <figcaption>{s.title}</figcaption>
                      </figure>
                    ))}
                  </div>
                )}
              </>
            )
          )}
          {idx === total - 1 && (
            <div className="jr-next-guides">
              <h4>Follow someone else</h4>
              {offered.map((sg) => {
                const g = guides.find((l) => l.person.id === sg.id)!;
                return (
                  <button key={sg.id} className="chip" onClick={() => onPick(sg.id)}>
                    {sg.label}: {g.person.name} ({g.start}){sg.records ? ` \u00b7 ${sg.records} records` : ''}
                  </button>
                );
              })}
              <button className="chip" onClick={onOpenProfessions}>
                Learn about their occupations {'\u2192'}
              </button>
            </div>
          )}
          </div>
          {!isLast && (
            <button className="jr-teaser" onClick={() => setPage('world')}>
              <span className="jr-teaser-text"><b>{ev?.year}</b> {world ?? 'In the world this year'}</span>
              <span aria-hidden="true">{'\u203a'}</span>
            </button>
          )}
          {(contrib.open || page === 'add') && (
            <div className="jr-cta-drawer">
              <div className="jr-drawer-head">
                <b>Photos, voice &amp; comments · {p.name}</b>
                <button className="icon-btn jr-drawer-x" aria-label="Close photos, voice and comments" onClick={contrib.close}>×</button>
              </div>
              <div className="jr-add-tiles">
                {contrib.me?.can.photo && <button className="btn" onClick={contrib.openPhoto}>{'\u{1F4F7}'}<span>Photo</span></button>}
                {contrib.me?.can.photo && <button className="btn" onClick={contrib.openVoice}>{'\u{1F399}\uFE0F'}<span>Voice</span></button>}
                {contrib.me?.can.comment && <button className="btn" onClick={contrib.openComment}>{'\u{1F4AC}'}<span>Comment</span></button>}
              </div>
              <Contribute
                key={p.id}
                personId={p.id}
                personName={p.name}
                onOpenSource={onOpenSource}
                photoSignal={contrib.photoSig}
                commentSignal={contrib.commentSig}
                voiceSignal={contrib.voiceSig}
              />
            </div>
          )}
          <div className="jr-nav">
            <button className="btn" disabled={idx === 0} onClick={() => setI(idx - 1)}>
              {'←'} Back
            </button>
            <button className="btn primary" disabled={idx >= total - 1} onClick={() => setI(idx + 1)}>
              {idx >= total - 1 ? 'End' : <>Next chapter {'\u2192'}</>}
            </button>
            {idx >= total - 1 && (
              <button className="btn" onClick={() => onLocate(life.person.id)} title="Show this person on the Tree page, highlighted and zoomed in">
                Locate in tree
              </button>
            )}
            <span className="muted jr-count">
              {idx + 1} of {total}
            </span>
          </div>
        </div>
        <aside className="jr-history" aria-label="History">
          {isLast ? (
            <p className="muted">History for each chapter shows here.</p>
          ) : (
            <>
            {near && (
              <div className="jr-card jr-near">
                <h4>Nearby in {near.year}</h4>
                <figure>
                  <button className="jr-near-pic" onClick={() => onOpenSource(near.pic)} aria-label={`Open ${near.pic.title}`}>
                    <Pic path={near.pic.src!} source={near.pic} alt={near.pic.title} loading="lazy" />
                    {near.kind && <span className="jr-near-tag">{nearbyTag(near.kind)}</span>}
                  </button>
                  <figcaption>
                    {near.pic.title}
                    {near.pic.credit && <>{' \u00b7 '}{near.pic.link ? <a href={webUrl(near.pic.link)} target="_blank" rel="noopener noreferrer">{near.pic.credit}</a> : near.pic.credit}</>}
                  </figcaption>
                </figure>
                <b className="jr-near-title">{near.title}</b>
                <p>{near.text}</p>
                {near.links && near.links.length > 0 && (
                  <p className="jr-near-links">
                    {near.links.map((l, n) => (
                      <span key={l.url}>{n > 0 ? ' \u00b7 ' : ''}<a href={webUrl(l.url)} target="_blank" rel="noopener noreferrer">{l.label}</a></span>
                    ))}
                  </p>
                )}
              </div>
            )}
            <div className="jr-card world">
              <h4>In the world {ev ? `in ${ev.year}` : ''}</h4>
                    <div className="jr-slot jr-slot-head">
                      {world && <p className="jr-lead">{world}</p>}
                      <WorldPic pic={headline?.picture} index={index} onOpen={onOpenSource} />
                      {!world && !eras.length && !happened.length && <p className="muted">Nothing listed for this year yet.</p>}
                    </div>
                    <div className="jr-slot jr-slot-year">
                    {happened.length > 0 && (
                      <>
                        <h5>This year</h5>
                        <ul className="jr-bullets">
                          {happened.slice(0, 10).map((e) => (
                            <li key={e.name}>
                              <b>{e.kind}:</b> {e.long ?? e.name}
                              <EventLink e={e} />
                              <WorldPic pic={e.picture} index={index} onOpen={onOpenSource} />
                            </li>
                          ))}
                        </ul>
                        {happened.length > 10 && <p className="muted jr-more">+{happened.length - 10} more</p>}
                      </>
                    )}
                    </div>
                    <div className="jr-slot jr-slot-going">
                    {eras.length > 0 && (
                      <>
                        <h5>Going on at the time</h5>
                        <ul className="jr-bullets">
                          {eras.map((e) => (
                            <li key={e.name}>
                              <b>{e.name}</b>
                              <span className="muted"> ({e.start}{'\u2013'}{e.end})</span>
                              <WorldPic pic={e.picture} index={index} onOpen={onOpenSource} />
                            </li>
                          ))}
                        </ul>
                      </>
                    )}
                    </div>
            </div>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
