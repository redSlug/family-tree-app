import { useCallback, useEffect, useState } from 'react';
import type { Source } from '../types';

/** What the server says about the signed-in person (only the hosted site has /api/me; locally this stays null and nothing shows). */
interface Me {
  layer: string;
  contributions: 'off' | 'comments' | 'on';
  can: { comment: boolean; photo: boolean };
}
let mePromise: Promise<Me | null> | undefined;
const loadMe = () =>
  (mePromise ??= fetch('/api/me', { credentials: 'same-origin' })
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null) as Promise<Me | null>);

interface Comment { id: number; by: string; mine: boolean; body: string; created: string }
interface Photo { id: string; by: string; mine: boolean; title: string; date: string | null; place: string | null; description: string | null; living: boolean; created: string; src: string; thumb: string }

const when = (s: string) => {
  const d = new Date(s.replace(' ', 'T') + 'Z');
  return isNaN(+d) ? s : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
};

/** Shrinks a photo in the browser (the server cannot resize): longest side `max` pixels, as a JPEG every phone can make. */
async function shrink(file: File, max: number, quality: number): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('That file could not be read as a picture.'));
      i.src = url;
    });
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.naturalWidth * k);
    canvas.height = Math.round(img.naturalHeight * k);
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not make the picture smaller.'))), 'image/jpeg', quality));
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Comments and photos relatives have added to this person, and the boxes to add more (when the admin has turned that on for you). */
export function Contribute({ personId, personName, onOpenSource }: { personId: string; personName: string; onOpenSource: (s: Source) => void }) {
  const [me, setMe] = useState<Me | null>(null);
  const [comments, setComments] = useState<Comment[]>([]);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState<{ file: File; preview: string } | null>(null);
  const [meta, setMeta] = useState({ title: '', date: '', place: '', description: '', living: false });

  useEffect(() => {
    void loadMe().then(setMe);
  }, []);
  const refresh = useCallback(async () => {
    const get = async <T,>(path: string): Promise<T[]> => {
      const r = await fetch(`${path}?person=${encodeURIComponent(personId)}`).catch(() => null);
      return r?.ok ? ((await r.json()) as { items: T[] }).items : [];
    };
    const [c, p] = await Promise.all([get<Comment>('/api/comments'), get<Photo>('/api/photos')]);
    setComments(c);
    setPhotos(p);
  }, [personId]);
  useEffect(() => {
    if (!me) return;
    setText('');
    setDraft(null);
    setError('');
    void refresh();
  }, [me, refresh]);

  if (!me) return null;
  const isAdmin = me.layer === 'admin';
  if (!me.can.comment && !me.can.photo && comments.length === 0 && photos.length === 0) return null;

  const send = async (method: string, path: string, body?: BodyInit, json = false) => {
    setBusy(true);
    setError('');
    try {
      const r = await fetch(path, { method, body, headers: json ? { 'content-type': 'application/json' } : undefined });
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) throw new Error(j.error ?? 'Something went wrong. Try again.');
      await refresh();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const post = async () => {
    if (await send('POST', '/api/comments', JSON.stringify({ person: personId, body: text }), true)) setText('');
  };
  const upload = async () => {
    if (!draft) return;
    setBusy(true);
    try {
      const [big, small] = await Promise.all([shrink(draft.file, 1800, 0.85), shrink(draft.file, 420, 0.8)]);
      const f = new FormData();
      f.set('person', personId);
      f.set('title', meta.title || 'Photo');
      f.set('date', meta.date);
      f.set('place', meta.place);
      f.set('description', meta.description);
      if (meta.living) f.set('living', '1');
      f.set('file', new File([big], 'photo.jpg', { type: 'image/jpeg' }));
      f.set('thumb', new File([small], 'photo.thumb.jpg', { type: 'image/jpeg' }));
      if (await send('POST', '/api/photos', f)) {
        URL.revokeObjectURL(draft.preview);
        setDraft(null);
        setMeta({ title: '', date: '', place: '', description: '', living: false });
      }
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <section className="section ct">
      <h3>Photos from relatives{photos.length ? ` (${photos.length})` : ''}</h3>
      {photos.length > 0 && (
        <div className="thumbs">
          {photos.map((ph) => (
            <div key={ph.id} className="ct-photo">
              <button
                className="thumb"
                title={ph.title}
                onClick={() =>
                  onOpenSource({ id: `upload-${ph.id}`, title: ph.title, type: 'photo', image: '', src: ph.src, thumb: ph.thumb, people: [personId], date: ph.date ?? undefined, place: ph.place ?? undefined, summary: [ph.description, `Added by ${ph.by}, ${when(ph.created)}.`].filter(Boolean).join(' ') })
                }
              >
                <img src={`/${ph.thumb}`} alt="" loading="lazy" />
                <span>{ph.title}{ph.living ? ' (admin only)' : ''}</span>
              </button>
              {(ph.mine || isAdmin) && (
                <button className="link ct-remove" disabled={busy} onClick={() => confirm('Remove this photo for everyone?') && void send('DELETE', `/api/photos?id=${ph.id}`)}>
                  Remove
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      {me.can.photo && !draft && (
        <label className="btn ct-add">
          Add a photo
          <input
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) setDraft({ file, preview: URL.createObjectURL(file) });
            }}
          />
        </label>
      )}
      {draft && (
        <div className="ct-draft">
          <img src={draft.preview} alt="The photo you chose" />
          <input placeholder={`What is it? e.g. ${personName.split(' ')[0]} on the farm`} value={meta.title} onChange={(e) => setMeta({ ...meta, title: e.target.value })} />
          <div className="ct-two">
            <input placeholder="When (e.g. abt 1910)" value={meta.date} onChange={(e) => setMeta({ ...meta, date: e.target.value })} />
            <input placeholder="Where" value={meta.place} onChange={(e) => setMeta({ ...meta, place: e.target.value })} />
          </div>
          <textarea placeholder="Anything else you know about it (optional)" rows={2} value={meta.description} onChange={(e) => setMeta({ ...meta, description: e.target.value })} />
          <label className="ct-check">
            <input type="checkbox" checked={meta.living} onChange={(e) => setMeta({ ...meta, living: e.target.checked })} /> Shows someone alive today (only the admin will see it)
          </label>
          <div className="ct-row">
            <button className="btn primary" disabled={busy} onClick={() => void upload()}>{busy ? 'Adding…' : 'Add photo'}</button>
            <button className="btn" disabled={busy} onClick={() => { URL.revokeObjectURL(draft.preview); setDraft(null); }}>Cancel</button>
          </div>
        </div>
      )}

      <h3>Comments{comments.length ? ` (${comments.length})` : ''}</h3>
      {comments.length === 0 && <p className="muted small">No comments yet.</p>}
      <ul className="ct-comments">
        {comments.map((c) => (
          <li key={c.id}>
            <div className="ct-meta">
              <b>{c.by}</b> <span className="muted">{when(c.created)}</span>
              {(c.mine || isAdmin) && (
                <button className="link ct-remove" disabled={busy} onClick={() => confirm('Remove this comment?') && void send('DELETE', `/api/comments?id=${c.id}`)}>
                  Remove
                </button>
              )}
            </div>
            <p>{c.body}</p>
          </li>
        ))}
      </ul>
      {me.can.comment && (
        <div className="ct-new">
          <textarea placeholder={`Share a memory or a fact about ${personName.split(' ')[0]}`} rows={3} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} />
          <button className="btn primary" disabled={busy || !text.trim()} onClick={() => void post()}>Post comment</button>
        </div>
      )}
      {error && <p className="error small">{error}</p>}
    </section>
  );
}
