import { useEffect } from 'react';
import { Pic } from './Pic';
import { asset, type Index } from '../lib';
import type { Source } from '../types';

interface Props {
  source: Source;
  index: Index;
  onClose: () => void;
  onPerson: (id: string) => void;
}

export function Lightbox({ source, index, onClose, onPerson }: Props) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const people = source.people.map((id) => index.byId.get(id)).filter((p) => p && !p.redacted);

  return (
    <div className="lightbox" role="dialog" aria-modal="true" aria-label={source.title} onClick={onClose}>
      <div className="lb-card" onClick={(e) => e.stopPropagation()}>
        <div className="lb-head">
          <div>
            <h2>{source.title}</h2>
            <p className="muted">
              {[source.type, source.date, source.place].filter(Boolean).join(' · ')}
            </p>
          </div>
          <button className="btn" onClick={onClose}>
            Close
          </button>
        </div>
        <div className="lb-body">
          <div className="lb-image">
            {source.src ? (
              <a href={asset(source.src)} target="_blank" rel="noreferrer" title="Open full size">
                <Pic path={source.src} source={source} alt={source.title} />
              </a>
            ) : (
              <p className="muted">Image not available.</p>
            )}
          </div>
          <aside className="lb-side">
            {source.summary && <p>{source.summary}</p>}
            {people.length > 0 && (
              <>
                <h3>People in this record</h3>
                <div className="chips">
                  {people.map((p) => (
                    <button
                      key={p!.id}
                      className="chip"
                      onClick={() => {
                        onPerson(p!.id);
                        onClose();
                      }}
                    >
                      {p!.name}
                    </button>
                  ))}
                </div>
                {source.type === 'photo' && <p className="muted lb-ask">Know who else is in this photo, or when it was taken? Open a person above and add a comment.</p>}
              </>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
}
