import { createPortal } from 'react-dom';
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { MAX_SPEED, PALETTES, type Settings, type ShowPeople, type Theme } from '../settings';

interface Props {
  settings: Settings;
  set: (patch: Partial<Settings>) => void;
  /** Labels of the family sides in the full data (empty or one when there is nothing to choose) */
  sideLabels: string[];
  /** The data repo's commit the tree came from */
  dataBuild?: string;
}

const THEMES: Array<[Theme, string]> = [['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']];
const PEOPLE_MODES: Array<[ShowPeople, string]> = [
  ['direct', 'Direct only'],
  ['family', '+ Siblings'],
  ['all', 'Everyone'],
];

/** One Settings button: which side of the family to show, colour theme, colour palette, background and uncertain facts. */
export function SettingsMenu({ settings, set, sideLabels, dataBuild }: Props) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<CSSProperties>({});
  // Place the panel from the button's position, kept inside the visible window (and scrollable if the window is short), so it is never cropped.
  useLayoutEffect(() => {
    if (!open) return;
    const put = () => {
      const r = box.current?.getBoundingClientRect();
      if (!r) return;
      const width = Math.min(300, window.innerWidth - 16);
      const left = Math.max(8, Math.min(r.right - width, window.innerWidth - width - 8));
      const top = r.bottom + 6;
      setPlace({ left, top, width, maxHeight: Math.max(120, window.innerHeight - top - 8) });
    };
    put();
    window.addEventListener('resize', put);
    window.addEventListener('scroll', put, true);
    return () => {
      window.removeEventListener('resize', put);
      window.removeEventListener('scroll', put, true);
    };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => !box.current?.contains(e.target as Node) && !panel.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  const canPickSide = sideLabels.length > 1;
  const filtered = settings.side !== 'both' && canPickSide;
  const peopleBadge = settings.people === 'family' ? '+ siblings' : settings.people === 'all' ? 'everyone' : '';
  const badges = [
    filtered ? `${sideLabels[settings.side as number]?.split(' ')[0]} only` : '',
    peopleBadge,
    settings.uncertain ? '' : 'sure facts only',
  ].filter(Boolean);
  return (
    <div className="st" ref={box}>
      <button className="btn" aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen((v) => !v)}>
        <svg className="st-gear" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
        </svg>
        Settings
        {badges.length > 0 && <span className="st-badge">{badges.join(' · ')}</span>}
      </button>
      {open && createPortal(<div className="st-scrim" onClick={() => setOpen(false)} aria-hidden="true" />, document.body)}
      {open && createPortal(
        <div className="st-panel" ref={panel} role="dialog" aria-label="View settings" style={place}>
          <fieldset>
            <legend>Show</legend>
            {canPickSide && (
              <>
                <label>
                  <input type="radio" name="st-side" checked={settings.side === 'both'} onChange={() => set({ side: 'both' })} /> Both sides
                </label>
                {sideLabels.map((l, i) => (
                  <label key={l}>
                    <input type="radio" name="st-side" checked={settings.side === i} onChange={() => set({ side: i })} /> {l} only
                  </label>
                ))}
              </>
            )}
            <span className="st-sub">People on chart</span>
            <div className="st-seg st-seg-wide">
              {PEOPLE_MODES.map(([mode, label]) => (
                <button
                  key={mode}
                  className={settings.people === mode ? 'on' : ''}
                  aria-pressed={settings.people === mode}
                  onClick={() => set({ people: mode })}
                >
                  {label}
                </button>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend>Colour theme</legend>
            <div className="st-seg">
              {THEMES.map(([t, l]) => (
                <button key={t} className={settings.theme === t ? 'on' : ''} aria-pressed={settings.theme === t} onClick={() => set({ theme: t })}>
                  {l}
                </button>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend>Colour palette</legend>
            {PALETTES.map((p) => (
              <label key={p.id}>
                <input type="radio" name="st-pal" checked={settings.palette === p.id} onChange={() => set({ palette: p.id })} />
                <span className="st-sw">
                  {p.swatch.map((c) => (
                    <i key={c} style={{ background: c }} />
                  ))}
                </span>
                {p.label}
              </label>
            ))}
          </fieldset>
          <fieldset>
            <legend>Background</legend>
            <div className="st-seg">
              {([['plain', 'Plain'], ['funky', 'Funky']] as const).map(([b, l]) => (
                <button key={b} className={settings.background === b ? 'on' : ''} aria-pressed={settings.background === b} onClick={() => set({ background: b })}>
                  {l}
                </button>
              ))}
            </div>
            {settings.background === 'funky' && (
              <label>
                <input type="checkbox" checked={settings.stir} onChange={(e) => set({ stir: e.target.checked })} /> Mouse stirs the background
              </label>
            )}
            {settings.background === 'funky' && (
              <label className="st-dial">
                <span>Slow</span>
                <input type="range" min="0.01" max={MAX_SPEED} step="0.01" value={settings.speed} onChange={(e) => set({ speed: Number(e.target.value) })} aria-label="Background speed" />
                <span>Fast</span>
              </label>
            )}
          </fieldset>
          <fieldset>
            <legend>Uncertain facts</legend>
            <label>
              <input type="checkbox" checked={settings.uncertain} onChange={(e) => set({ uncertain: e.target.checked })} /> Show facts that were inferred, not stated in a record
            </label>
          </fieldset>
          <p className="build-id" title="The app repo commit this page was built from">App build {__BUILD__}</p>
          <p className="build-id build-data" title="The data repo commit the family data came from">Data build {dataBuild ?? 'unknown'}</p>
        </div>,
        document.body,
      )}
    </div>
  );
}
