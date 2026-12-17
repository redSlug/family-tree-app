import { useCallback, useEffect, useRef, useState } from 'react';
import { Pic } from './Pic';
import type { Source } from '../types';

/** What the server says about the signed-in person (hosted site reads /api/me; Vite dev falls back to a local preview stub). */
export interface ContribMe {
  layer: string;
  /** The handle shown with what they add, if they have chosen one */
  name?: string | null;
  contributions: 'off' | 'comments' | 'on';
  can: { comment: boolean; photo: boolean };
  /** True only in local Vite dev when no Worker backend is serving /api/me */
  localPreview?: boolean;
}

const LOCAL_PREVIEW_ME: ContribMe = {
  layer: 'admin',
  contributions: 'on',
  can: { comment: true, photo: true },
  localPreview: true,
};

let mePromise: Promise<ContribMe | null> | undefined;
export const loadContribMe = () =>
  (mePromise ??= fetch('/api/me', { credentials: 'same-origin' })
    .then((r) => (r.ok ? (r.json() as Promise<ContribMe>) : null))
    .catch(() => null)
    .then((me) => me ?? (import.meta.env.DEV ? LOCAL_PREVIEW_ME : null)));

export function useContribMe(): ContribMe | null {
  const [me, setMe] = useState<ContribMe | null>(null);
  useEffect(() => {
    let live = true;
    void loadContribMe().then((v) => {
      if (live) setMe(v);
    });
    return () => {
      live = false;
    };
  }, []);
  return me;
}

interface Comment { id: number; by: string; mine: boolean; body: string; private: boolean; created: string }
interface Photo { id: string; by: string; mine: boolean; title: string; date: string | null; place: string | null; description: string | null; private: boolean; created: string; src: string; thumb: string }

interface Recording { id: string; by: string; mine: boolean; title: string; description: string | null; private: boolean; seconds: number | null; created: string; src: string }
const MAX_SECONDS = 600;
const clock = (n: number) => `${Math.floor(n / 60)}:${String(Math.round(n % 60)).padStart(2, '0')}`;
/** The sound format this browser can record: WebM on Chrome and Android, MP4 on Safari and iPhone. Empty when it cannot record at all. */
const recorderType = () =>
  typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia
    ? ''
    : ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find((t) => MediaRecorder.isTypeSupported(t)) ?? '';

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

interface ContributeProps {
  personId: string;
  personName: string;
  onOpenSource: (s: Source) => void;
  /** Increment to scroll to the photo picker and trigger it */
  photoSignal?: number;
  /** Increment to scroll to the comment box and focus it */
  commentSignal?: number;
  /** Increment to scroll here and start a voice recording */
  voiceSignal?: number;
  /** Report live comment/photo counts back to a parent header bar */
  onCounts?: (counts: { photos: number; comments: number }) => void;
}

/** Comments and photos relatives have added to this person, and the boxes to add more (when the admin has turned that on for you). */
export function Contribute({ personId, personName, onOpenSource, photoSignal = 0, commentSignal = 0, voiceSignal = 0, onCounts }: ContributeProps) {
  const me = useContribMe();
  const [comments, setComments] = useState<Comment[]>([]);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [text, setText] = useState('');
  const [textPrivate, setTextPrivate] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [edit, setEdit] = useState({ body: '', title: '', date: '', place: '', description: '', private: false });
  const [typedName, setName] = useState<string | null>(null); // the handle being typed; null until they type
  const [savedOverride, setSavedName] = useState<string | null>(null); // the handle saved during this visit
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [draft, setDraft] = useState<{ file: File; preview: string } | null>(null);
  const [meta, setMeta] = useState({ title: '', date: '', place: '', description: '', private: false });
  const [recordings, setRecordings] = useState<Recording[]>([]);
  const [recorder, setRecorder] = useState<MediaRecorder | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [clip, setClip] = useState<{ blob: Blob; url: string; seconds: number } | null>(null);
  const [clipMeta, setClipMeta] = useState({ title: '', private: false });
  const soundFileRef = useRef<HTMLInputElement>(null);

  const sectionRef = useRef<HTMLElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const commentBoxRef = useRef<HTMLTextAreaElement>(null);
  const lastPhotoSig = useRef(photoSignal);
  const lastCommentSig = useRef(commentSignal);
  const lastVoiceSig = useRef(voiceSignal);
  const startRef = useRef<() => void>(() => {});

  const refresh = useCallback(async () => {
    if (me?.localPreview) return;
    const get = async <T,>(path: string): Promise<T[]> => {
      const r = await fetch(`${path}?person=${encodeURIComponent(personId)}`).catch(() => null);
      return r?.ok ? ((await r.json()) as { items: T[] }).items : [];
    };
    const [c, p, r] = await Promise.all([get<Comment>('/api/comments'), get<Photo>('/api/photos'), get<Recording>('/api/recordings')]);
    setComments(c);
    setPhotos(p);
    setRecordings(r);
  }, [personId, me?.localPreview]);

  useEffect(() => {
    if (!me) return;
    setText('');
    setDraft(null);
    setClip(null);
    setError('');
    setNotice('');
    void refresh();
  }, [me, refresh]);

  useEffect(() => {
    onCounts?.({ photos: photos.length, comments: comments.length });
  }, [photos.length, comments.length, onCounts]);

  useEffect(() => {
    if (photoSignal === lastPhotoSig.current) return;
    lastPhotoSig.current = photoSignal;
    sectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    window.setTimeout(() => fileRef.current?.click(), 180);
  }, [photoSignal]);

  useEffect(() => {
    if (commentSignal === lastCommentSig.current) return;
    lastCommentSig.current = commentSignal;
    commentBoxRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    window.setTimeout(() => commentBoxRef.current?.focus(), 200);
  }, [commentSignal]);

  useEffect(() => {
    if (voiceSignal === lastVoiceSig.current) return;
    lastVoiceSig.current = voiceSignal;
    sectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    window.setTimeout(() => startRef.current(), 180);
  }, [voiceSignal]);

  // After something is added: find the new item, scroll to it and keep it outlined for a few seconds.
  const [pending, setPending] = useState<{ kind: 'photo' | 'voice' | 'comment'; before: string[] } | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  useEffect(() => {
    if (!pending) return;
    const list: Array<{ id: string | number; mine: boolean }> = pending.kind === 'photo' ? photos : pending.kind === 'voice' ? recordings : comments;
    const fresh = list.find((x) => x.mine && !pending.before.includes(String(x.id)));
    if (!fresh) return;
    setFlash(`${pending.kind}:${fresh.id}`);
    setPending(null);
    setNotice('Added. Thank you!');
  }, [pending, photos, recordings, comments]);
  useEffect(() => {
    if (!flash) return;
    document.getElementById(`ct-${flash}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const t = window.setTimeout(() => { setFlash(null); setNotice(''); }, 6000);
    return () => window.clearTimeout(t);
  }, [flash]);

  // Stop the microphone if the person leaves while recording.
  useEffect(() => () => { if (recorder?.state === 'recording') recorder.stop(); }, [recorder]);
  useEffect(() => {
    if (!recorder) return;
    const t = window.setInterval(() => setElapsed((n) => n + 1), 1000);
    return () => window.clearInterval(t);
  }, [recorder]);
  useEffect(() => {
    if (recorder && elapsed >= MAX_SECONDS) recorder.stop();
  }, [elapsed, recorder]);

  if (!me) return null;
  const savedName = savedOverride ?? me.name ?? '';
  const name = typedName ?? savedName;
  const isAdmin = me.layer === 'admin';
  if (!me.can.comment && !me.can.photo && comments.length === 0 && photos.length === 0 && recordings.length === 0) return null;

  const send = async (method: string, path: string, body?: BodyInit, json = false) => {
    setBusy(true);
    setError('');
    try {
      // The name stays until they change it: save it first when it was edited.
      const wanted = name.trim();
      if (method === 'POST' && !me.localPreview && wanted !== savedName) {
        const n = await fetch('/api/name', { method: 'POST', body: JSON.stringify({ name: wanted }), headers: { 'content-type': 'application/json' } });
        const nj = (await n.json().catch(() => ({}))) as { error?: string };
        if (!n.ok) throw new Error(nj.error ?? 'Could not save your name.');
        setSavedName(wanted);
      }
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
    const before = comments.map((c) => String(c.id));
    if (me.localPreview) {
      const body = text.trim();
      if (!body) return;
      setComments((prev) => [
        ...prev,
        { id: Date.now(), by: 'you (preview)', mine: true, body, private: textPrivate, created: new Date().toISOString().slice(0, 19).replace('T', ' ') },
      ]);
      setText('');
      setTextPrivate(false);
      setPending({ kind: 'comment', before });
      return;
    }
    if (await send('POST', '/api/comments', JSON.stringify({ person: personId, body: text, private: textPrivate }), true)) {
      setText('');
      setTextPrivate(false);
      setPending({ kind: 'comment', before });
    }
  };

  const upload = async () => {
    if (!draft) return;
    const before = photos.map((x) => String(x.id));
    if (me.localPreview) {
      const url = draft.preview;
      setPhotos((prev) => [
        ...prev,
        {
          id: `local-${Date.now()}`,
          by: 'you (preview)',
          mine: true,
          title: meta.title || 'Photo',
          date: meta.date || null,
          place: meta.place || null,
          description: meta.description || null,
          private: meta.private,
          created: new Date().toISOString().slice(0, 19).replace('T', ' '),
          src: url,
          thumb: url,
        },
      ]);
      setDraft(null);
      setMeta({ title: '', date: '', place: '', description: '', private: false });
      setPending({ kind: 'photo', before });
      return;
    }
    setBusy(true);
    try {
      const [big, small] = await Promise.all([shrink(draft.file, 1800, 0.85), shrink(draft.file, 420, 0.8)]);
      const f = new FormData();
      f.set('person', personId);
      f.set('title', meta.title || 'Photo');
      f.set('date', meta.date);
      f.set('place', meta.place);
      f.set('description', meta.description);
      if (meta.private) f.set('private', '1');
      f.set('file', new File([big], 'photo.jpg', { type: 'image/jpeg' }));
      f.set('thumb', new File([small], 'photo.thumb.jpg', { type: 'image/jpeg' }));
      if (await send('POST', '/api/photos', f)) {
        URL.revokeObjectURL(draft.preview);
        setDraft(null);
        setMeta({ title: '', date: '', place: '', description: '', private: false });
        setPending({ kind: 'photo', before });
      }
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  const startRecording = async () => {
    setError('');
    const type = recorderType();
    if (!type) {
      soundFileRef.current?.click();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream, { mimeType: type });
      const chunks: BlobPart[] = [];
      const t0 = Date.now();
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks, { type: rec.mimeType || type });
        setClip({ blob, url: URL.createObjectURL(blob), seconds: Math.round((Date.now() - t0) / 1000) });
        setRecorder(null);
      };
      setElapsed(0);
      rec.start();
      setRecorder(rec);
    } catch {
      setError('The microphone could not be used. Allow microphone access for this site and try again.');
    }
  };

  startRef.current = () => void startRecording();

  const saveClip = async () => {
    if (!clip) return;
    const title = clipMeta.title || 'Recording';
    const before = recordings.map((x) => String(x.id));
    if (me.localPreview) {
      setRecordings((prev) => [...prev, { id: `local-${Date.now()}`, by: 'you (preview)', mine: true, title, description: null, private: clipMeta.private, seconds: clip.seconds, created: new Date().toISOString().slice(0, 19).replace('T', ' '), src: clip.url }]);
      setClip(null);
      setClipMeta({ title: '', private: false });
      setPending({ kind: 'voice', before });
      return;
    }
    const f = new FormData();
    f.set('person', personId);
    f.set('title', title);
    if (clipMeta.private) f.set('private', '1');
    f.set('seconds', String(clip.seconds));
    f.set('file', new File([clip.blob], 'recording', { type: clip.blob.type }));
    if (await send('POST', '/api/recordings', f)) {
      URL.revokeObjectURL(clip.url);
      setClip(null);
      setClipMeta({ title: '', private: false });
      setPending({ kind: 'voice', before });
    }
  };

  const photoHref = (url: string) => (url.startsWith('blob:') || url.startsWith('http') || url.startsWith('/') ? url : `/${url}`);
  const first = personName.split(' ')[0];
  const canRecord = me.can.photo;
  const empty = comments.length === 0 && photos.length === 0 && recordings.length === 0;
  const remove = (label: string, path: string, local: () => void) => (
    <button
      className="link ct-remove"
      disabled={busy}
      onClick={() => {
        if (me.localPreview) local();
        else if (confirm(label)) void send('DELETE', path);
      }}
    >
      Remove
    </button>
  );

  const privateBox = (checked: boolean, onChange: (v: boolean) => void) => (
    <span className="ct-private">
      <label className="ct-check">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /> Private
      </label>
      <span
        className="ct-info"
        role="img"
        tabIndex={0}
        aria-label="Private means only you and the admin can see this."
        title="Private means only you and the admin can see this."
        onClick={() => setNotice('Private means only you and the admin can see this.')}
      >
        {'\u{1F441}\uFE0F'}
      </span>
    </span>
  );
  const startEdit = (key: string, v: Partial<typeof edit>) => {
    setEdit({ body: '', title: '', date: '', place: '', description: '', private: false, ...v });
    setEditing(key);
  };
  const saveEdit = async (path: string, id: string | number, change: (prev: any) => any, list: 'c' | 'p' | 'r') => {
    if (me.localPreview) {
      const up = <T extends { id: string | number }>(prev: T[]) => prev.map((x) => (x.id === id ? { ...x, ...change(x) } : x));
      if (list === 'c') setComments(up);
      else if (list === 'p') setPhotos(up);
      else setRecordings(up);
      setEditing(null);
      return;
    }
    const body = list === 'c' ? { body: edit.body, private: edit.private } : list === 'p' ? { title: edit.title, date: edit.date, place: edit.place, description: edit.description, private: edit.private } : { title: edit.title, private: edit.private };
    if (await send('PATCH', `${path}?id=${id}`, JSON.stringify(body), true)) setEditing(null);
  };
  const editButtons = (save: () => void) => (
    <div className="ct-row">
      <button className="btn primary" disabled={busy} onClick={save}>Save</button>
      <button className="btn" disabled={busy} onClick={() => setEditing(null)}>Cancel</button>
    </div>
  );
  const lock = (priv: boolean) => (priv ? <span className="muted" title="Only you and the admin can see this"> {'\u{1F512}'} Private</span> : null);

  return (
    <section className="section ct" ref={sectionRef}>
      <h3 className="ct-title">From the family</h3>

      {(me.can.comment || canRecord) && (
        <div className="ct-new">
          <label className="ct-name">
            <span className="muted">Your name (shown with everything you add)</span>
            <input value={name} maxLength={40} placeholder="Any name or handle you like" onChange={(e) => setName(e.target.value)} />
          </label>
          {me.can.comment && (
            <textarea
              ref={commentBoxRef}
              aria-label={`Share a memory or a fact about ${first}`}
              placeholder={`Share a memory or a fact about ${first}…`}
              rows={2}
              maxLength={2000}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          )}
          <div className="ct-bar">
            {canRecord && !draft && (
              <label className="btn ct-add ct-add-photo">
                <span aria-hidden="true">{'\u{1F4F7}'}</span> Photo
                <input
                  ref={fileRef}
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
            {canRecord && !clip && !recorder && (
              <>
                <button className="btn ct-add" disabled={busy} onClick={() => void startRecording()}>
                  <span aria-hidden="true">{'\u{1F399}\uFE0F'}</span> Voice
                </button>
                <input
                  ref={soundFileRef}
                  type="file"
                  accept="audio/*"
                  capture
                  hidden
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file) setClip({ blob: file, url: URL.createObjectURL(file), seconds: 0 });
                  }}
                />
              </>
            )}
            {me.can.comment && privateBox(textPrivate, setTextPrivate)}
            {me.can.comment && (
              <button className="btn primary ct-post" disabled={busy || !text.trim()} onClick={() => void post()}>
                Post
              </button>
            )}
          </div>
        </div>
      )}

      {draft && (
        <div className="ct-draft">
          <img src={draft.preview} alt="The photo you chose" />
          <input placeholder={`What is it? e.g. ${first} on the farm`} value={meta.title} onChange={(e) => setMeta({ ...meta, title: e.target.value })} />
          <div className="ct-two">
            <input placeholder="When (e.g. abt 1910)" value={meta.date} onChange={(e) => setMeta({ ...meta, date: e.target.value })} />
            <input placeholder="Where" value={meta.place} onChange={(e) => setMeta({ ...meta, place: e.target.value })} />
          </div>
          <textarea placeholder="Anything else you know about it (optional)" rows={2} value={meta.description} onChange={(e) => setMeta({ ...meta, description: e.target.value })} />
          {privateBox(meta.private, (v) => setMeta({ ...meta, private: v }))}
          <div className="ct-row">
            <button className="btn primary" disabled={busy} onClick={() => void upload()}>{busy ? 'Adding…' : 'Add photo'}</button>
            <button className="btn" disabled={busy} onClick={() => { URL.revokeObjectURL(draft.preview); setDraft(null); }}>Cancel</button>
          </div>
        </div>
      )}
      {recorder && (
        <div className="ct-draft">
          <p><span className="ct-rec-dot" aria-hidden="true" /> <b>Recording… {clock(elapsed)}</b> <span className="muted small">(stops by itself at {clock(MAX_SECONDS)})</span></p>
          <button className="btn primary" onClick={() => recorder.stop()}>Stop</button>
        </div>
      )}
      {clip && (
        <div className="ct-draft">
          <audio controls src={clip.url} style={{ width: '100%' }} />
          <input placeholder={`Who is speaking, or what is it? e.g. ${first} tells the farm story`} value={clipMeta.title} onChange={(e) => setClipMeta({ ...clipMeta, title: e.target.value })} />
          {privateBox(clipMeta.private, (v) => setClipMeta({ ...clipMeta, private: v }))}
          <div className="ct-row">
            <button className="btn primary" disabled={busy} onClick={() => void saveClip()}>{busy ? 'Adding…' : 'Add recording'}</button>
            <button className="btn" disabled={busy} onClick={() => { URL.revokeObjectURL(clip.url); setClip(null); }}>Discard</button>
          </div>
        </div>
      )}
      {notice && <p className="muted small">{notice}</p>}
      {error && <p className="error small">{error}</p>}

      {empty && <p className="muted ct-empty">Nothing here yet. Be the first to share a photo, a voice memory or a story about {first}.</p>}

      {(photos.length > 0 || canRecord) && (
        <>
          <h4 className="ct-sub">Photos ({photos.length})</h4>
          <div className="ct-strip">
            {canRecord && (
              <button className="ct-addtile" onClick={() => fileRef.current?.click()} aria-label="Add a photo">
                <span aria-hidden="true">{'\u{1F4F7}'}</span>
                Your photo
              </button>
            )}
            {photos.map((ph) => (
              <figure key={ph.id} id={`ct-photo:${ph.id}`} className={flash === `photo:${ph.id}` ? 'ct-photo ct-flash' : 'ct-photo'}>
                {flash === `photo:${ph.id}` && <span className="ct-flash-badge">Yours, just now</span>}
                <button
                  className="ct-pic"
                  title={ph.title}
                  onClick={() =>
                    onOpenSource({ id: `upload-${ph.id}`, title: ph.title, type: 'photo', image: '', src: ph.src, thumb: ph.thumb, people: [personId], date: ph.date ?? undefined, place: ph.place ?? undefined, summary: [ph.description, `Added by ${ph.by}, ${when(ph.created)}.`].filter(Boolean).join(' ') })
                  }
                >
                  <Pic path={photoHref(ph.thumb)} alt={ph.title} loading="lazy" />
                </button>
                <figcaption>
                  <b>{ph.title}</b>
                  <span className="muted">{ph.by}</span>
                  {lock(ph.private)}
                  {ph.mine && <button className="link" disabled={busy} onClick={() => startEdit(`photo:${ph.id}`, { title: ph.title, date: ph.date ?? '', place: ph.place ?? '', description: ph.description ?? '', private: ph.private })}>Edit</button>}
                  {(ph.mine || isAdmin) && remove('Remove this photo for everyone?', `/api/photos?id=${ph.id}`, () => setPhotos((prev) => prev.filter((x) => x.id !== ph.id)))}
                </figcaption>
                {editing === `photo:${ph.id}` && (
                  <div className="ct-draft">
                    <input aria-label="Title" value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} />
                    <div className="ct-two">
                      <input placeholder="When" value={edit.date} onChange={(e) => setEdit({ ...edit, date: e.target.value })} />
                      <input placeholder="Where" value={edit.place} onChange={(e) => setEdit({ ...edit, place: e.target.value })} />
                    </div>
                    <textarea rows={2} placeholder="Anything else you know about it" value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} />
                    {privateBox(edit.private, (v) => setEdit({ ...edit, private: v }))}
                    {editButtons(() => void saveEdit('/api/photos', ph.id, () => ({ title: edit.title || 'Photo', date: edit.date || null, place: edit.place || null, description: edit.description || null, private: edit.private }), 'p'))}
                  </div>
                )}
              </figure>
            ))}
          </div>
        </>
      )}

      {(recordings.length > 0 || canRecord) && (
        <>
          <h4 className="ct-sub">Voice memories ({recordings.length})</h4>
          {canRecord && !recorder && !clip && (
            <button className="ct-addrow" disabled={busy} onClick={() => void startRecording()}>
              <span aria-hidden="true">{'\u{1F399}\uFE0F'}</span>
              <span>
                <b>Record a voice memory</b>
                <small>{recordings.length === 0 ? `No recordings yet. Tell a story about ${first} in your own voice.` : `Add another story about ${first}.`}</small>
              </span>
            </button>
          )}
          <ul className="ct-cards">
            {recordings.map((r) => (
              <li key={r.id} id={`ct-voice:${r.id}`} className={flash === `voice:${r.id}` ? 'ct-flash' : undefined}>
                <div className="ct-meta">
                  <b>{r.title}</b> <span className="muted">{r.by}, {when(r.created)}{r.seconds ? `, ${clock(r.seconds)}` : ''}</span>
                  {lock(r.private)}
                  {r.mine && <button className="link" disabled={busy} onClick={() => startEdit(`voice:${r.id}`, { title: r.title, private: r.private })}>Edit</button>}
                  {(r.mine || isAdmin) && remove('Remove this recording for everyone?', `/api/recordings?id=${r.id}`, () => setRecordings((prev) => prev.filter((x) => x.id !== r.id)))}
                </div>
                {editing === `voice:${r.id}` && (
                  <div className="ct-draft">
                    <input aria-label="Title" value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} />
                    {privateBox(edit.private, (v) => setEdit({ ...edit, private: v }))}
                    {editButtons(() => void saveEdit('/api/recordings', r.id, () => ({ title: edit.title || 'Recording', private: edit.private }), 'r'))}
                  </div>
                )}
                <audio controls preload="none" src={photoHref(r.src)} style={{ width: '100%' }} />
              </li>
            ))}
          </ul>
        </>
      )}

      {comments.length > 0 && (
        <>
          <h4 className="ct-sub">Comments ({comments.length})</h4>
          <ul className="ct-cards ct-comments">
            {comments.map((c) => (
              <li key={c.id} id={`ct-comment:${c.id}`} className={flash === `comment:${c.id}` ? 'ct-flash' : undefined}>
                <div className="ct-meta">
                  <b>{c.by}</b> <span className="muted">{when(c.created)}</span>
                  {lock(c.private)}
                  {c.mine && <button className="link" disabled={busy} onClick={() => startEdit(`comment:${c.id}`, { body: c.body, private: c.private })}>Edit</button>}
                  {(c.mine || isAdmin) && remove('Remove this comment?', `/api/comments?id=${c.id}`, () => setComments((prev) => prev.filter((x) => x.id !== c.id)))}
                </div>
                {editing === `comment:${c.id}` ? (
                  <div className="ct-draft">
                    <textarea aria-label="Comment" rows={3} maxLength={2000} value={edit.body} onChange={(e) => setEdit({ ...edit, body: e.target.value })} />
                    {privateBox(edit.private, (v) => setEdit({ ...edit, private: v }))}
                    {editButtons(() => void saveEdit('/api/comments', c.id, () => ({ body: edit.body.trim(), private: edit.private }), 'c'))}
                  </div>
                ) : (
                  <p>{c.body}</p>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/** Pinned nav buttons + expandable drawer for the Journey story view: sits right beside Back / Next chapter so it never jumps. */
export function useJourneyContribute() {
  const me = useContribMe();
  const [open, setOpen] = useState(false);
  const [photoSig, setPhotoSig] = useState(0);
  const [commentSig, setCommentSig] = useState(0);
  const [voiceSig, setVoiceSig] = useState(0);
  const openVoice = useCallback(() => {
    setOpen(true);
    window.setTimeout(() => setVoiceSig((n) => n + 1), 40);
  }, []);
  const openPhoto = useCallback(() => {
    setOpen(true);
    window.setTimeout(() => setPhotoSig((n) => n + 1), 40);
  }, []);
  const openComment = useCallback(() => {
    setOpen(true);
    window.setTimeout(() => setCommentSig((n) => n + 1), 40);
  }, []);
  const close = useCallback(() => setOpen(false), []);
  return { me, open, photoSig, commentSig, voiceSig, openVoice, openPhoto, openComment, close };
}

/** A banner that asks the question and offers the three ways to add: photo, voice memory, comment. In the page flow, so zooming in only wraps the buttons. */
export function ContributeBanner({ me, name, onPhoto, onVoice, onComment }: { me: ContribMe | null; name: string; onPhoto: () => void; onVoice: () => void; onComment: () => void }) {
  if (!me || (!me.can.photo && !me.can.comment)) return null;
  const first = name.split(' ')[0];
  return (
    <section className="ct-banner" aria-label={`Add to ${name}`}>
      <div className="ct-banner-text">
        <b>Have a photo, a voice or a story about {first}?</b>
        <span>Add it here.</span>
      </div>
      <div className="ct-banner-btns">
        {me.can.photo && <button onClick={onPhoto}>{'\u{1F4F7}'} Add a photo</button>}
        {me.can.photo && <button onClick={onVoice}>{'\u{1F399}\uFE0F'} Record a voice memory</button>}
        {me.can.comment && <button onClick={onComment}>{'\u{1F4AC}'} Write a comment</button>}
      </div>
    </section>
  );
}
