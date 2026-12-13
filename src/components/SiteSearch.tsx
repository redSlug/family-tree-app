import { useEffect, useMemo, useRef, useState } from 'react';
import { asset } from '../lib';
import { yearNum } from '../timeline';
import type { Source, TreeData } from '../types';

const plain = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

interface Item {
  kind: 'person' | 'doc';
  id: string;
  title: string;
  sub: string;
  /** Everything searchable, already lower-cased and without accents */
  text: string;
  /** Words of the title, for ranking */
  words: string[];
  thumb?: string;
  source?: Source;
}

/**
 * Builds the search index from the tree this viewer was sent. The Worker has already cut it to the viewer's family side and
 * blanked out living people, so search can never show anything the rest of the app would not.
 */
export function buildIndex(data: TreeData): Item[] {
  const name = new Map(data.people.map((p) => [p.id, p.name]));
  const people: Item[] = data.people
    .filter((p) => !p.generic && !p.redacted)
    .map((p) => {
      const b = yearNum(p.birth?.date);
      const d = yearNum(p.death?.date);
      const parts = [p.name, ...(p.aka ?? []), p.birth?.date, p.birth?.place, p.death?.date, p.death?.place, p.religion?.name, p.notes, ...(p.facts ?? []).map((f) => `${f.type} ${f.date ?? ''} ${f.place ?? ''} ${f.text}`)];
      return {
        kind: 'person' as const,
        id: p.id,
        title: p.name,
        sub: [b || d ? `${b ?? '?'}–${d ?? ''}` : '', p.birth?.place].filter(Boolean).join(' · '),
        text: plain(parts.filter(Boolean).join(' ')),
        words: plain(p.name).split(/[\s,.()"'-]+/).filter(Boolean),
        thumb: p.portraitSrc,
      };
    });
  const docs: Item[] = data.sources.map((s) => ({
    kind: 'doc' as const,
    id: s.id,
    title: s.title,
    sub: [s.type, s.date, s.place].filter(Boolean).join(' · '),
    text: plain([s.title, s.summary, s.type, s.date, s.place, ...s.people.map((id) => name.get(id) ?? '')].filter(Boolean).join(' ')),
    words: plain(s.title).split(/[\s,.()"'-]+/).filter(Boolean),
    thumb: s.thumb,
    source: s,
  }));
  return [...people, ...docs];
}

/** Every word typed must appear somewhere; matches in the name or title rank first. */
export function search(index: Item[], query: string, kind: 'all' | 'person' | 'doc', limit = 60): Item[] {
  const tokens = plain(query).split(/[\s,.]+/).filter(Boolean);
  if (!tokens.length) return [];
  const out: Array<{ it: Item; score: number }> = [];
  for (const it of index) {
    if (kind !== 'all' && it.kind !== kind) continue;
    let score = 0;
    let ok = true;
    for (const t of tokens) {
      if (it.words.includes(t)) score += 5;
      else if (it.words.some((w) => w.startsWith(t))) score += 3;
      else if (it.text.includes(t)) score += 1;
      else { ok = false; break; }
    }
    if (ok) out.push({ it, score: score + (it.kind === 'person' ? 0.5 : 0) });
  }
  return out.sort((a, b) => b.score - a.score || a.it.title.localeCompare(b.it.title)).slice(0, limit).map((x) => x.it);
}

interface Props {
  data: TreeData;
  onClose: () => void;
  onPerson: (id: string) => void;
  onSource: (s: Source) => void;
}

/** Search people and documents from anywhere: full screen on a phone, a panel on a wide screen. */
export function SiteSearch({ data, onClose, onPerson, onSource }: Props) {
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<'all' | 'person' | 'doc'>('all');
  const input = useRef<HTMLInputElement>(null);
  const index = useMemo(() => buildIndex(data), [data]);
  const results = useMemo(() => search(index, q, kind), [index, q, kind]);
  const counts = useMemo(() => ({ person: index.filter((i) => i.kind === 'person').length, doc: index.filter((i) => i.kind === 'doc').length }), [index]);
  useEffect(() => {
    input.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [onClose]);

  return (
    <div className="ss-scrim" onClick={onClose}>
      <div className="ss" role="dialog" aria-label="Search people and documents" onClick={(e) => e.stopPropagation()}>
        <div className="ss-top">
          <input ref={input} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search people and documents" aria-label="Search people and documents" />
          <button className="chip" onClick={onClose}>Close</button>
        </div>
        <div className="ss-kinds" role="tablist">
          {([['all', 'All'], ['person', `People (${counts.person})`], ['doc', `Documents (${counts.doc})`]] as const).map(([k, label]) => (
            <button key={k} role="tab" aria-selected={kind === k} className={`chip${kind === k ? ' on' : ''}`} onClick={() => setKind(k)}>
              {label}
            </button>
          ))}
        </div>
        <div className="ss-results">
          {!q.trim() && <p className="muted">Type a name, place, year, or a word from a record, such as "census 1880" or "Kentucky".</p>}
          {q.trim() && results.length === 0 && <p className="muted">Nothing matches "{q}".</p>}
          {results.map((r) => (
            <button
              key={r.kind + r.id}
              className="ss-hit"
              onClick={() => {
                if (r.kind === 'person') onPerson(r.id);
                else if (r.source) onSource(r.source);
                onClose();
              }}
            >
              {r.thumb ? <img src={asset(r.thumb)} alt="" loading="lazy" /> : <span className="ss-ph" aria-hidden="true">{r.kind === 'person' ? r.title.charAt(0) : '☰'}</span>}
              <span className="ss-body">
                <b>{r.title}</b>
                <small className="muted">{r.kind === 'person' ? 'Person' : 'Document'}{r.sub ? ` · ${r.sub}` : ''}</small>
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
