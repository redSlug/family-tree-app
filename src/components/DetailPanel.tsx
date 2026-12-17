import { Contribute } from './Contribute';
import { Pic } from './Pic';
import { useEffect, useRef, useState } from 'react';
import { lifespan, webUrl, type Index } from '../lib';
import type { DatePlace, Person, Source, TreeData } from '../types';

interface Props {
  person: Person;
  data: TreeData;
  index: Index;
  onSelect: (id: string) => void;
  /** On the Professions page: jump to this person on the Tree page instead of re-centering anything */
  onFind?: (id: string) => void;
  /** Set when this person has a journey to follow (two or more dated records) */
  onJourney?: (id: string) => void;
  onOpenSource: (s: Source) => void;
  onClose: () => void;
  /** Open as a full page (a person's link was followed) */
  startFull?: boolean;
  /** This person's link, to copy and send to a relative */
  link?: string;
}


function placeLine(dp?: DatePlace): string {
  return [dp?.date, dp?.place].filter(Boolean).join(' · ');
}

export function DetailPanel({ person: p, index, onSelect, onFind, onJourney, onOpenSource, onClose, startFull = false, link: pageLink }: Props) {
  const panelRef = useRef<HTMLElement>(null);
  const [full, setFull] = useState(startFull); // the page filling the screen instead of the side panel
  useEffect(() => {
    if (panelRef.current) panelRef.current.scrollTop = 0;
  }, [p.id]); // a newly picked person starts at the top, not wherever the last one was scrolled to
  useEffect(() => {
    if (!full) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setFull(false);
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [full]);
  const panelClass = full ? 'panel full' : 'panel';
  const expand = () => setFull((v) => !v);

  if (p.redacted) {
    return (
      <aside className={panelClass} ref={panelRef}>
        <PanelHeader onClose={onClose} title="Living relative" sub="" full={full} onExpand={expand} />
        <p className="muted">Details about living people are hidden on the shared tree.</p>
        {onFind && (
          <button className="btn" onClick={() => onFind(p.id)}>
            Find in tree
          </button>
        )}
      </aside>
    );
  }

  const person = (id?: string) => (id ? index.byId.get(id) : undefined);
  const father = person(p.fatherId);
  const mother = person(p.motherId);
  const unions = index.unionsOf.get(p.id) ?? [];
  const kids = index.childrenOf.get(p.id) ?? [];
  const spouseIds = new Set<string>();
  unions.forEach((u) => u.partners.filter((x) => x !== p.id).forEach((x) => spouseIds.add(x)));
  kids.forEach((k) => [k.fatherId, k.motherId].forEach((x) => x && x !== p.id && spouseIds.add(x)));
  const sources = index.sourcesOf.get(p.id) ?? [];

  const link = (q?: Person) =>
    q ? (
      <button className="link" onClick={() => onSelect(q.id)}>
        {q.name}
        {q.confidence === 'potential' ? ' (potential)' : ''}
      </button>
    ) : null;

  // Everyone else attached to this person through the parents/children and unions in the tree.
  const uniq = (list: Array<Person | undefined>) => {
    const seen = new Set<string>([p.id]);
    return list.filter((q): q is Person => !!q && !seen.has(q.id) && !!seen.add(q.id));
  };
  const parentsOf = (q: Person) => [person(q.fatherId), person(q.motherId)];
  const childrenOfP = (q: Person) => index.childrenOf.get(q.id) ?? [];
  const spousesOf = (q: Person) => {
    const ids = new Set<string>();
    (index.unionsOf.get(q.id) ?? []).forEach((u) => u.partners.filter((x) => x !== q.id).forEach((x) => ids.add(x)));
    childrenOfP(q).forEach((k) => [k.fatherId, k.motherId].forEach((x) => x && x !== q.id && ids.add(x)));
    return [...ids].map((x) => person(x));
  };
  const siblingsOf = (q: Person) => parentsOf(q).flatMap((par) => (par ? childrenOfP(par) : [])).filter((x) => x.id !== q.id);
  const myParents = parentsOf(p).filter((x): x is Person => !!x);
  const siblings = uniq(siblingsOf(p));
  const grandparents = uniq(myParents.flatMap(parentsOf));
  const grandchildren = uniq(kids.flatMap(childrenOfP));
  const auntsUncles = uniq(myParents.flatMap(siblingsOf));
  const niblings = uniq(siblings.flatMap(childrenOfP));
  const cousins = uniq(auntsUncles.flatMap(childrenOfP));
  const inLaws = uniq([
    ...[...spouseIds].flatMap((id) => { const sp = person(id); return sp ? [...parentsOf(sp), ...siblingsOf(sp)] : []; }),
    ...kids.flatMap(spousesOf),
  ]);
  const extra: Array<[string, Person[]]> = [
    ['Siblings', siblings],
    ['Grandparents', grandparents],
    ['Grandchildren', grandchildren],
    ['Aunts & uncles', auntsUncles],
    ['Nieces & nephews', niblings],
    ['Cousins', cousins],
    ['In-laws', inLaws],
  ];
  const alone = !father && !mother && spouseIds.size === 0 && kids.length === 0 && extra.every(([, l]) => l.length === 0);

  return (
    <aside className={panelClass} ref={panelRef}>
      <PanelHeader onClose={onClose} title={p.name} sub={lifespan(p)} full={full} onExpand={expand} />

      <div className="badges">
        {p.living && <span className="pn-badge">living</span>}
        {p.confidence === 'potential' && <span className="pn-badge pn-potential">potential – unconfirmed</span>}
      </div>

      <div className="actions">
        {onJourney && (
          <button className="btn primary" onClick={() => onJourney(p.id)}>
            Follow their journey {'\u2192'}
          </button>
        )}
        {onFind && (
          <button className="btn" onClick={() => onFind(p.id)} title="Open the Tree page with this person highlighted">
            Find in tree
          </button>
        )}
        {pageLink && <CopyLink link={pageLink} />}
      </div>

      <>
      {p.portraitSrc && (
        <button
          className="panel-photo"
          title="View photo"
          onClick={() => {
            const full = p.portrait && index.sourceById.get(p.portrait.source);
            onOpenSource(
              full?.src
                ? full
                : { id: `portrait-${p.id}`, title: p.name, type: 'photo', image: '', src: p.portraitSrc, people: [p.id] },
            );
          }}
        >
          <Pic path={p.portraitSrc} quiet alt={p.name} />
        </button>
      )}
      {p.aka && p.aka.length > 0 && <p className="muted small">Also written: {p.aka.join(' · ')}</p>}

      <Contribute key={p.id} personId={p.id} personName={p.name} onOpenSource={onOpenSource} />

      <Section title="Life">
        <Row label="Born" value={placeLine(p.birth)} note={p.birth?.note} />
        <div className="row">
          <span className="row-label">Country</span>
          <span className={p.birth?.country ? '' : 'muted'}>{p.birth?.country ?? 'Country of birth not recorded'}</span>
        </div>
        {p.birth?.state && (
          <div className="row">
            <span className="row-label">State</span>
            <span>{p.birth.state}</span>
          </div>
        )}
        <Row label="Died" value={placeLine(p.death)} note={p.death?.note} />
        {p.religion && <Row label="Religion" value={`${p.religion.name}${p.religion.strength === 'likely' ? ' (likely)' : ''}`} note={p.religion.basis} />}
      </Section>

      {(p.facts?.length ?? 0) > 0 && (
        <Section title="Facts">
          <ul className="facts">
            {p.facts!.map((f, i) => (
              <li key={i}>
                <span className="fact-type">{f.context ? 'background' : f.type}</span>
                {f.inferred && <span className="fact-inferred">inferred{f.strength ? `, ${f.strength}` : ''}</span>}
                {(f.date || f.place) && <span className="muted"> {[f.date, f.place].filter(Boolean).join(' · ')}</span>}
                <div>{f.text}</div>
                {f.links && f.links.length > 0 && (
                  <div className="fact-links">
                    {f.links.map((l) => (
                      <a key={l.url} href={webUrl(l.url)} target="_blank" rel="noopener noreferrer">{l.label}</a>
                    ))}
                  </div>
                )}
                {f.inferred && f.basis && (
                  <div className="fact-basis">
                    <b>How we know:</b> {f.basis}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section title="Family">
        {(father || mother) && (
          <Row label="Parents" node={<>{link(father)}{father && mother ? ' & ' : ''}{link(mother)}</>} />
        )}
        {spouseIds.size > 0 && (
          <Row label="Spouse" node={<>{[...spouseIds].map((id, i) => (<span key={id}>{i > 0 && ', '}{link(person(id))}</span>))}</>} />
        )}
        {kids.length > 0 && (
          <Row label="Children" node={<>{kids.map((k, i) => (<span key={k.id}>{i > 0 && ', '}{link(k)}</span>))}</>} />
        )}
        {extra.filter(([, l]) => l.length > 0).map(([label, list]) => (
          <Row key={label} label={label} node={<>{list.map((q, i) => (<span key={q.id}>{i > 0 && ', '}{link(q)}</span>))}</>} />
        ))}
        {alone && <p className="muted small">No relatives are recorded for this person in the tree yet.</p>}
        {unions.filter((u) => u.date || u.place || u.note).map((u) => {
          const other = person(u.partners.find((x) => x !== p.id));
          return (
            <div className="union" key={u.id}>
              <strong>Married{other ? ` ${other.name}` : ''}</strong>
              <div className="muted">{[u.date, u.place].filter(Boolean).join(' · ')}</div>
              {u.note && <div className="small">{u.note}</div>}
            </div>
          );
        })}
      </Section>

      {(p.flags?.length ?? 0) > 0 && (
        <Section title="To verify">
          <ul className="flags">
            {p.flags!.map((f, i) => (<li key={i}>{f}</li>))}
          </ul>
        </Section>
      )}

      {p.notes && (
        <Section title="Notes">
          <p>{p.notes}</p>
        </Section>
      )}
      {(p.links?.length ?? 0) > 0 && (
        <Section title="Links">
          <ul className="links">
            {p.links!.map((l) => (
              <li key={l.url}>
                <a href={webUrl(l.url)} target="_blank" rel="noreferrer noopener">{l.label}</a>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {p.privateNotes && (
        <Section title="Private notes (never shared)">
          <p>{p.privateNotes}</p>
        </Section>
      )}
      </>

      <Section title={`Sources (${sources.length})`}>
        {sources.length === 0 && <p className="muted small">No source images yet.</p>}
        <div className="thumbs">
          {sources.map((s) => (
            <button key={s.id} className="thumb" onClick={() => onOpenSource(s)} title={s.title}>
              {s.thumb && <Pic path={s.thumb} source={s} alt="" loading="lazy" />}
              <span>{s.title}</span>
            </button>
          ))}
        </div>
      </Section>
    </aside>
  );
}

/** Copies a link that opens this person's page; only relatives who can see them can open it. */
function CopyLink({ link }: { link: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className="btn"
      title="Copy a link to this page to send to a relative"
      onClick={() => {
        void navigator.clipboard?.writeText(link).then(() => {
          setDone(true);
          window.setTimeout(() => setDone(false), 2000);
        });
      }}
    >
      {done ? 'Link copied' : 'Copy link'}
    </button>
  );
}

function PanelHeader({ title, sub, onClose, full, onExpand }: { title: string; sub: string; onClose: () => void; full: boolean; onExpand: () => void }) {
  return (
    <div className="panel-head">
      <div>
        <h2>{title}</h2>
        {sub && <div className="muted">{sub}</div>}
      </div>
      <div className="panel-btns">
        <button className="icon-btn" aria-label={full ? 'Back to the small view' : 'Expand to full screen'} title={full ? 'Back to the small view (Esc)' : 'Expand to full screen'} aria-pressed={full} onClick={onExpand}>
          {full ? '\u2921' : '\u2922'}
        </button>
        <button className="icon-btn" aria-label="Close details" onClick={onClose}>
          ×
        </button>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3>{title}</h3>
      {children}
    </section>
  );
}

function Row({ label, value, note, node }: { label: string; value?: string; note?: string; node?: React.ReactNode }) {
  if (!value && !node) return null;
  return (
    <div className="row">
      <span className="row-label">{label}</span>
      <span>
        {node ?? value}
        {note && <div className="small muted">{note}</div>}
      </span>
    </div>
  );
}

