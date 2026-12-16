import { useEffect, useState } from 'react';
import { asset } from '../lib';
import type { Source } from '../types';

/** A transparent picture of the right shape, shown in place of one that would not load (so no broken-image icon appears). */
const BLANK = 'data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 width=%274%27 height=%273%27/%3E';

/**
 * A record's picture that holds its place on a slow connection: a solid box in the picture's main colour (and its shape) until it arrives.
 * If it fails, the box says so and a tap tries again; it also tries again by itself when the phone comes back online.
 */
export function Pic({ path, source, quiet, ...rest }: { path: string; source?: Pick<Source, 'color' | 'ratio'>; quiet?: boolean } & Omit<React.ImgHTMLAttributes<HTMLImageElement>, 'src'>) {
  const [tries, setTries] = useState(0);
  const [failed, setFailed] = useState(false);
  const retry = () => {
    setFailed(false);
    setTries((n) => n + 1);
  };
  useEffect(() => {
    if (!failed) return;
    window.addEventListener('online', retry);
    return () => window.removeEventListener('online', retry);
  }, [failed]);
  const href = /^(blob:|https?:|\/)/.test(path) ? path : asset(path);
  const style: React.CSSProperties = { ...rest.style, backgroundColor: source?.color ?? rest.style?.backgroundColor, aspectRatio: source?.ratio };
  if (failed) {
    return (
      <img
        {...rest}
        src={BLANK}
        className={`${rest.className ?? ''} pic-failed${quiet ? ' quiet' : ''}`}
        style={style}
        role="button"
        tabIndex={0}
        alt="Picture didn’t load. Tap to retry."
        onClick={(e) => {
          e.stopPropagation();
          e.preventDefault();
          retry();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.stopPropagation();
            e.preventDefault();
            retry();
          }
        }}
      />
    );
  }
  return (
    <img
      {...rest}
      src={href + (tries && !href.startsWith('blob:') ? `${href.includes('?') ? '&' : '?'}retry=${tries}` : '')}
      style={style}
      onError={() => setFailed(true)}
      // A picture that already failed before this was attached has no error left to report.
      ref={(el) => {
        if (el?.complete && el.naturalWidth === 0 && el.currentSrc) setFailed(true);
      }}
    />
  );
}
