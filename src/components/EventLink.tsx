import type { HistoryEvent } from '../history';
import { webUrl } from '../lib';

/** A "Read more" link for a history event that has a page behind it. Nothing if it has none. */
export function EventLink({ e }: { e: HistoryEvent }) {
  const url = webUrl(e.url);
  if (!url) return null;
  return (
    <>
      {' '}
      <a href={url} target="_blank" rel="noopener noreferrer">
        Read more {'\u2197'}
      </a>
    </>
  );
}
