import { useMemo, useState } from 'react';
import { yearNum } from '../timeline';
import type { Person } from '../types';

interface Props {
  /** The people in view (Settings may have narrowed them to one side) */
  people: Person[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}

/** One colour per faith, given out in order of size, so the largest faiths get the most distinct colours. */
const COLORS = ['#c76b98', '#5a8fd6', '#d9a441', '#4fb3b3', '#4f9d69', '#8a79d1', '#e07a5f', '#7aa6a1'];

/** "Jewish (by birth)" is counted with "Jewish"; the qualifier stays on the person's line. */
const baseName = (name: string) => name.replace(/\s*\(.*\)\s*$/, '').trim();

/** A short region for a place: the last two parts of "Town, County, State, Country". */
const region = (place?: string) => {
  const parts = (place ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  return parts.length ? parts.slice(-2).join(', ') : '';
};

interface Group {
  name: string;
  color: string;
  people: Person[];
  records: number;
  places: string[];
  from?: number;
  to?: number;
}

/** The Religion view: a card per faith found in the records, with where and when, and the record behind each person. */
export function Religion({ people, selectedId, onSelect }: Props) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const real = useMemo(() => people.filter((p) => !p.generic && !p.redacted), [people]);

  const groups = useMemo<Group[]>(() => {
    const by = new Map<string, Person[]>();
    for (const p of real) {
      if (!p.religion) continue;
      const key = baseName(p.religion.name);
      by.set(key, [...(by.get(key) ?? []), p]);
    }
    return [...by.entries()]
      .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
      .map(([name, list], i) => {
        const years = list.map((p) => yearNum(p.birth?.date)).filter((y): y is number => y !== undefined);
        const counts = new Map<string, number>();
        for (const p of list) {
          const r = region(p.birth?.place);
          if (r) counts.set(r, (counts.get(r) ?? 0) + 1);
        }
        return {
          name,
          color: COLORS[i % COLORS.length],
          people: [...list].sort((a, b) => (yearNum(a.birth?.date) ?? 9999) - (yearNum(b.birth?.date) ?? 9999)),
          records: list.filter((p) => p.religion!.strength === 'record').length,
          places: [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([r]) => r),
          from: years.length ? Math.min(...years) : undefined,
          to: years.length ? Math.max(...years) : undefined,
        };
      });
  }, [real]);

  const known = groups.reduce((n, g) => n + g.people.length, 0);
  const toggle = (name: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  const years = (p: Person) => {
    const b = yearNum(p.birth?.date);
    const d = yearNum(p.death?.date);
    return b || d ? `${b ?? '?'}–${d ?? ''}` : '';
  };

  return (
    <div className="view rl">
      <h2 className="rl-title">Faith</h2>
      <p className="muted rl-lede">
        Faiths named in the records, for {known} of {real.length} people. Each person shows the record it rests on: <b>record</b> when a record about them says so, <b>likely</b> when it comes from a close relative's record.
      </p>
      <div className="rl-cards">
        <div className="rl-card rl-none">
          <h3>
            Not recorded yet <span className="rl-n">{real.length - known}</span>
          </h3>
          <p className="muted">A baptism, marriage or burial record usually names the church.</p>
        </div>
        {groups.map((g) => {
          const isOpen = open.has(g.name);
          return (
            <div key={g.name} className={`rl-card${isOpen ? ' open' : ''}`}>
              <button className="rl-head" aria-expanded={isOpen} onClick={() => toggle(g.name)}>
                <h3>
                  <i style={{ background: g.color }} />
                  {g.name}
                  <span className="rl-n">{g.people.length}</span>
                </h3>
                <span className="muted rl-where">
                  {[g.places.join(' · '), g.from !== undefined ? (g.from === g.to ? `born ${g.from}` : `born ${g.from}–${g.to}`) : ''].filter(Boolean).join(' · ')}
                </span>
                <span className="rl-meter" title={`${g.records} from a record about them, ${g.people.length - g.records} likely`}>
                  <i style={{ width: `${(g.records / g.people.length) * 100}%`, background: g.color }} />
                </span>
                <span className="muted rl-split">
                  {g.records} record{g.people.length - g.records ? `, ${g.people.length - g.records} likely` : ''} <span aria-hidden="true">{isOpen ? '▴' : '▾'}</span>
                </span>
              </button>
              {isOpen && (
                <ul className="rl-people">
                  {g.people.map((p) => (
                    <li key={p.id}>
                      <div className="rl-person-top">
                        <button className={`link${p.id === selectedId ? ' sel' : ''}`} onClick={() => onSelect(p.id)}>
                          {p.name}
                        </button>
                        <span className={`rl-tag${p.religion!.strength === 'record' ? ' rec' : ''}`}>{p.religion!.strength}</span>
                      </div>
                      <small className="muted">
                        {[years(p), region(p.birth?.place), p.religion!.name !== g.name ? p.religion!.name : ''].filter(Boolean).join(' · ')}
                      </small>
                      <p className="rl-basis">{p.religion!.basis}</p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
