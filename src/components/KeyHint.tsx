import { useState } from 'react';

interface Props {
  /** Remembers that the tip was seen (one key per view) */
  storageKey: string;
  /** What each key does, e.g. [['Back', '←'], ['Next chapter', '→']] */
  items: Array<[label: string, key: string]>;
  /** Which edge of the button the card lines up with */
  align?: 'left' | 'right';
}

/** A small keyboard button. Its card is open the first time, closes with "Got it" for good, and the button brings it back. Hidden on touch screens. */
export function KeyHint({ storageKey, items, align = 'right' }: Props) {
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(storageKey) !== '1';
    } catch {
      return true;
    }
  });
  const close = () => {
    setOpen(false);
    try {
      localStorage.setItem(storageKey, '1');
    } catch {
      /* not saved: it simply shows again next visit */
    }
  };
  return (
    <span className="kb">
      <button className="btn kb-btn" aria-expanded={open} aria-label="Keyboard shortcuts" title="Keyboard shortcuts" onClick={() => (open ? close() : setOpen(true))}>
        {'⌨'}
      </button>
      {open && (
        <div className={`kb-tip ${align}`} role="dialog" aria-label="Keyboard shortcuts">
          <h4>Keyboard</h4>
          {items.map(([label, key]) => (
            <div key={label}>
              <span>{label}</span>
              <kbd>{key}</kbd>
            </div>
          ))}
          <button className="btn" onClick={close}>
            Got it
          </button>
        </div>
      )}
    </span>
  );
}
