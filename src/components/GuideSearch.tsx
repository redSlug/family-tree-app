import { useMemo, useRef, useState } from 'react';
import type { Life } from '../timeline';

const plain = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Best matches for what was typed: first name, last name, any part of the name, or a birth year, in any order. */
export function searchGuides(guides: Life[], query: string, limit = 8): Life[] {
  const tokens = plain(query).split(/[\s,.]+/).filter(Boolean);
  if (!tokens.length) return [];
  const scored: Array<{ l: Life; score: number }> = [];
  for (const l of guides) {
    const name = plain(l.person.name);
    const words = name.split(/[\s,.()"'-]+/).filter(Boolean);
    let score = 0;
    let ok = true;
    for (const t of tokens) {
      if (words.some((w) => w === t)) score += 4;
      else if (words.some((w) => w.startsWith(t))) score += 3;
      else if (name.includes(t)) score += 1;
      else if (/^\d+$/.test(t) && String(l.start).startsWith(t)) score += 2;
      else { ok = false; break; }
    }
    if (!ok) continue;
    if (name.startsWith(tokens.join(' '))) score += 3;
    scored.push({ l, score });
  }
  return scored
    .sort((a, b) => b.score - a.score || b.l.events.length - a.l.events.length || a.l.person.name.localeCompare(b.l.person.name))
    .slice(0, limit)
    .map((x) => x.l);
}

interface Props {
  guides: Life[];
  current: Life;
  onPick: (id: string) => void;
}

/** Replaces the long "Your guide" dropdown: type any part of a name to find someone to follow. */
export function GuideSearch({ guides, current, onPick }: Props) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const results = useMemo(() => searchGuides(guides, q), [guides, q]);
  const show = open && q.trim().length > 0;
  const choose = (l: Life) => {
    onPick(l.person.id);
    setQ('');
    setOpen(false);
    (document.activeElement as HTMLElement | null)?.blur();
  };
  return (
    <div
      className="search guide-search"
      ref={box}
      onBlur={(e) => { if (!box.current?.contains(e.relatedTarget as Node)) setOpen(false); }}
    >
      <input
        type="search"
        role="combobox"
        aria-expanded={show}
        aria-controls="guide-results"
        aria-autocomplete="list"
        autoComplete="off"
        placeholder={`${current.person.name} · search a name…`}
        aria-label="Find a person to follow"
        value={q}
        onChange={(e) => { setQ(e.target.value); setAt(0); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setAt((i) => Math.min(i + 1, results.length - 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setAt((i) => Math.max(i - 1, 0)); }
          else if (e.key === 'Enter' && results[at]) { e.preventDefault(); choose(results[at]); }
          else if (e.key === 'Escape') { setQ(''); setOpen(false); }
        }}
      />
      {show && (
        <ul className="results guide-results" id="guide-results" role="listbox">
          {results.length === 0 && <li className="muted guide-none">No one by that name has a story.</li>}
          {results.map((l, i) => (
            <li key={l.person.id} role="option" aria-selected={i === at}>
              <button className={i === at ? 'on' : ''} onMouseEnter={() => setAt(i)} onClick={() => choose(l)}>
                <b>{l.person.name}</b>
                <small className="muted"> {l.start}{'–'}{l.openEnd ? '' : l.end} {'·'} {l.events.length} chapters</small>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
