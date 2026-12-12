/**
 * Ties the app's screens to the browser's history, so the phone's Back button and the back / forward swipes on
 * Android and iOS move between screens instead of leaving the site. The address never changes, so no ids show in it.
 */
import { useEffect, useRef, useState } from 'react';

export interface Screen {
  view: string;
  journeyList: boolean;
  selectedId: string | null;
  rootId: string;
  search: boolean;
  /** Id of the record or photo open full screen */
  lightbox: string | null;
}

interface Entry {
  screen: Screen;
  /** Position in this visit's history, counted from the first screen */
  at: number;
}

const same = (a: Screen, b: Screen) => (Object.keys(a) as Array<keyof Screen>).every((k) => a[k] === b[k]);
const saved = (): Entry | undefined => (window.history.state as { tree?: Entry } | null)?.tree;

/** The screen this history entry was showing, if the page was reloaded. */
export const savedScreen = (): Screen | undefined => saved()?.screen;

type Step = 'none' | 'push' | 'replace' | 'back';

/** What a change of screen should do to the history. */
export function historyStep(from: Screen, to: Screen, previous: Screen | undefined): Step {
  if (same(from, to)) return 'none';
  const returning = !!previous && same(previous, to);
  // Search or a full-screen record was open and is now gone: it never stays behind to be reopened by Back.
  if ((from.search && !to.search) || (from.lightbox && !to.lightbox)) return returning ? 'back' : 'replace';
  const sameView = from.view === to.view && from.rootId === to.rootId;
  // Closing a person's panel, or going back to the list of stories, with the app's own buttons.
  const closed = sameView && ((!!from.selectedId && !to.selectedId) || (!from.journeyList && to.journeyList));
  if (closed && returning) return 'back';
  // Tapping from one person to another with the panel open does not pile up entries.
  if (sameView && to.view !== 'journey' && from.selectedId && to.selectedId && from.selectedId !== to.selectedId && from.lightbox === to.lightbox && from.search === to.search) return 'replace';
  return 'push';
}

/** Records each screen in the history, and calls `restore` when Back or Forward lands on one. */
export function useScreenHistory(screen: Screen, restore: (s: Screen) => void) {
  const entries = useRef<Screen[]>([]);
  const at = useRef(saved()?.at ?? 0);
  const returning = useRef(false); // waiting for our own history.back() to arrive
  const restoreRef = useRef(restore);
  useEffect(() => {
    restoreRef.current = restore;
  });
  const [, setArrived] = useState(0); // only to re-run the check below

  useEffect(() => {
    const onPop = () => {
      const e = saved();
      if (!e) return;
      at.current = e.at;
      if (returning.current) {
        returning.current = false;
        setArrived((n) => n + 1); // check again: the screen may have changed while we waited
        return;
      }
      entries.current[e.at] = e.screen;
      restoreRef.current(e.screen);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    if (returning.current) return;
    const write = (how: 'pushState' | 'replaceState') => {
      entries.current[at.current] = screen;
      window.history[how]({ tree: { screen, at: at.current } satisfies Entry }, '');
    };
    const current = saved();
    if (!current) return write('replaceState');
    const step = historyStep(current.screen, screen, entries.current[current.at - 1]);
    if (step === 'push') {
      at.current = current.at + 1;
      entries.current.length = at.current;
      write('pushState');
    } else if (step === 'replace') write('replaceState');
    else if (step === 'back') {
      returning.current = true;
      window.history.back();
    }
  });
}
