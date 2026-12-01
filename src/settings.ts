import { createContext, useCallback, useEffect, useState } from 'react';
import { ancestorSet } from './timeline';
import { buildIndex } from './lib';
import type { TreeData } from './types';

export type Theme = 'auto' | 'light' | 'dark';
export type Palette = 'navy' | 'ocean' | 'harbor' | 'forest' | 'crimson' | 'ember' | 'plain';

export const PALETTES: Array<{ id: Palette; label: string; swatch: [string, string, string] }> = [
  { id: 'navy', label: 'Navy, red and gold', swatch: ['#003049', '#d62828', '#fcbf49'] },
  { id: 'ocean', label: 'Ocean and amber', swatch: ['#001d4a', '#006992', '#eca400'] },
  { id: 'harbor', label: 'Harbor and plum', swatch: ['#2e5077', '#611c35', '#ffa630'] },
  { id: 'forest', label: 'Teal forest', swatch: ['#041b15', '#136f63', '#4ce0d2'] },
  { id: 'crimson', label: 'Cool blue and crimson', swatch: ['#0b2545', '#b3202e', '#8fb3d9'] },
  { id: 'ember', label: 'Ember on midnight', swatch: ['#14213d', '#c1272d', '#fbe9e4'] },
  { id: 'plain', label: 'Plain (black, white and grey)', swatch: ['#ffffff', '#767676', '#111111'] },
];

/** The fastest the background may go (2.5 times the slow Fan pace). A saved value above this is thrown away. */
export const MAX_SPEED = 0.3;
export const DEFAULT_SPEED = 0.12;

export interface Settings {
  /** 'both', or the position of one family side in the data's list of sides */
  side: 'both' | number;
  theme: Theme;
  palette: Palette;
  /** Show facts that were read into the records rather than stated in one */
  uncertain: boolean;
  /** 'funky' = the flowing background on the Fan and Professions bubbles; 'plain' = a flat colour */
  background: 'funky' | 'plain';
  /** Background pace: from almost still up to MAX_SPEED, never faster */
  speed: number;
  /** Moving the mouse over the background stirs it */
  stir: boolean;
}

export const SettingsContext = createContext<Settings>({ side: 'both', theme: 'auto', palette: 'navy', uncertain: true, background: 'funky', speed: DEFAULT_SPEED, stir: false });

const KEY = 'family-tree-settings';
const DEFAULTS: Settings = { side: 'both', theme: 'auto', palette: 'navy', uncertain: true, background: 'funky', speed: DEFAULT_SPEED, stir: false };

function load(): Settings {
  try {
    const o = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>;
    return {
      side: typeof o.side === 'number' ? o.side : 'both',
      theme: o.theme === 'light' || o.theme === 'dark' ? o.theme : 'auto',
      palette: PALETTES.some((p) => p.id === o.palette) ? (o.palette as Palette) : 'navy',
      uncertain: o.uncertain !== false,
      background: o.background === 'plain' ? 'plain' : 'funky',
      stir: o.stir === true,
      speed: typeof o.speed === 'number' && o.speed >= 0.01 && o.speed <= MAX_SPEED ? o.speed : DEFAULT_SPEED,
    };
  } catch {
    return DEFAULTS;
  }
}

/** The viewer's choices, remembered in this browser. Theme and palette are applied to the page here. */
export function useSettings() {
  const [settings, setAll] = useState<Settings>(load);
  const set = useCallback((patch: Partial<Settings>) => setAll((s) => ({ ...s, ...patch })), []);
  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === 'auto') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', settings.theme);
    if (settings.palette === 'navy') root.removeAttribute('data-palette');
    else root.setAttribute('data-palette', settings.palette);
    try {
      localStorage.setItem(KEY, JSON.stringify(settings));
    } catch {
      /* private window: the choices just last for this visit */
    }
  }, [settings]);
  return { settings, set };
}

/** The tree as the viewer wants to see it: one side only and/or without inferred facts. Every view reads this, so the choice applies everywhere. */
export function applySettings(data: TreeData, s: Settings): TreeData {
  let out = data;
  const sides = data.views?.sides ?? [];
  const side = s.side === 'both' ? undefined : sides[s.side];
  if (side) {
    // Start from the side's own "Offspring (side)" box, which joins both parents, so both lines show.
    const box = data.people.find((p) => p.generic && [p.fatherId, p.motherId].some((x) => x && side.roots.includes(x)));
    const keep = ancestorSet(buildIndex(data), box ? [box.id] : side.roots);
    const people = data.people.filter((p) => keep.has(p.id));
    const ids = new Set(people.map((p) => p.id));
    out = {
      ...out,
      title: side.title ?? out.title,
      people,
      unions: data.unions.filter((u) => u.partners.every((x) => ids.has(x))),
      sources: data.sources.filter((src) => src.people.some((x) => ids.has(x))),
      defaultRoot: box ? box.id : ids.has(side.roots[0]) ? side.roots[0] : (people[0]?.id ?? data.defaultRoot),
      views: { ...data.views, sides: [side] },
    };
  }
  if (!s.uncertain) {
    out = { ...out, people: out.people.map((p) => (p.facts?.some((f) => f.inferred) ? { ...p, facts: p.facts.filter((f) => !f.inferred) } : p)) };
  }
  return out;
}
