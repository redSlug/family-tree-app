import { useEffect, useState } from 'react';

/** For the admin only, on the hosted site: a button to the admin page with the number of people waiting for approval. */
export function AdminLink() {
  const hosted = window.location.hostname.endsWith('.workers.dev');
  const [waiting, setWaiting] = useState<number | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  useEffect(() => {
    if (!hosted) return;
    let live = true;
    (async () => {
      try {
        const res = await fetch('/api/me');
        if (!res.ok) return;
        const me = (await res.json()) as { layer?: string; isAdmin?: boolean; preview?: string };
        if (!me.isAdmin && me.layer !== 'admin') return;
        if (live && me.preview) setPreview(me.preview);
        const state = await fetch('/api/admin/state');
        if (state.ok && live) setWaiting(((await state.json()).requests ?? []).length);
      } catch {
        /* no button if it cannot be checked */
      }
    })();
    return () => {
      live = false;
    };
  }, [hosted]);
  if (waiting === null) return null;
  return (
    <>
      {preview && (
        <a className="btn primary" href="/admin/preview?layer=admin" title="Return to your full admin view">
          Viewing as {preview} · Exit
        </a>
      )}
      <a className={`btn${waiting > 0 && !preview ? ' primary' : ''}`} href="/admin" title="Approve or remove people">
        Admin{waiting > 0 ? ` · ${waiting} waiting` : ''}
      </a>
    </>
  );
}
