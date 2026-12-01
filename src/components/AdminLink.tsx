import { useEffect, useState } from 'react';

/** For the admin only, on the hosted site: a button to the admin page with the number of people waiting for approval. */
export function AdminLink() {
  const hosted = window.location.hostname.endsWith('.workers.dev');
  const [waiting, setWaiting] = useState<number | null>(null);
  useEffect(() => {
    if (!hosted) return;
    let live = true;
    (async () => {
      try {
        const me = await fetch('/api/me');
        if (!me.ok || (await me.json()).layer !== 'admin') return;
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
    <a className={`btn${waiting > 0 ? ' primary' : ''}`} href="/admin" title="Approve or remove people">
      Admin{waiting > 0 ? ` · ${waiting} waiting` : ''}
    </a>
  );
}
