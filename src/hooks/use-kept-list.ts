import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
} from 'react';
import { useLocation } from '@tanstack/react-router';
import { navHistory } from '@/lib/nav-history';

/** The link a reader left by: which of the list's links to that page, and how
 *  far down the screen it stood. */
interface Left {
  href: string;
  nth: number;
  top: number;
}
interface Kept<T> {
  /** The history entry the list was open in. */
  entry: string | undefined;
  filters: T;
  left?: Left;
}

/** How long the list may still fill in (today's scores, the garden's year)
 *  while the link is held where it stood. */
const SETTLE = 2000;
const TAKES_OVER = ['wheel', 'touchstart', 'pointerdown', 'keydown'];

// In sessionStorage, not in memory: a page change loads the site afresh while
// a new version of it is waiting (__root).
const key = (name: string) => `kept-list:${name}`;
function read<T>(name: string): Kept<T> | null {
  try {
    return JSON.parse(sessionStorage.getItem(key(name)) ?? 'null');
  } catch {
    return null;
  }
}
function write<T>(name: string, kept: Kept<T>) {
  try {
    sessionStorage.setItem(key(name), JSON.stringify(kept));
  } catch {
    // Blocked storage: the list starts afresh.
  }
}

const linksTo = (root: Element, href: string) =>
  [...root.querySelectorAll('a')].filter(a => a.getAttribute('href') === href);

/**
 * A list whose entries open pages of their own, as the reader left it: Back,
 * or the link above one of its pages, returns to the same filters and to the
 * entry they opened, at the same height on the screen. Reached any other way
 * it starts afresh.
 */
export function useKeptList<T extends object>(
  name: string,
  /** Whether a path is the page of one of its entries. */
  isEntry: (path: string) => boolean,
  initial: T
) {
  const now = useLocation({ select: location => location.state.__TSR_key });
  const [entry] = useState(now);
  const [kept] = useState(() => {
    const last = read<T>(name);
    return last && (last.entry === entry || isEntry(navHistory.previous ?? '/'))
      ? last
      : null;
  });
  const [filters, setFilters] = useState<T>({ ...initial, ...kept?.filters });
  const root = useRef<HTMLDivElement>(null);

  // Written without the link it was left by: that one leads back once.
  useEffect(() => write(name, { entry, filters }), [name, entry, filters]);

  useLayoutEffect(() => {
    const left = kept?.left;
    const list = root.current;
    const scroller = list?.closest('main');
    if (!left || !list || !scroller) return;
    const until = performance.now() + SETTLE;
    let frame = 0;
    let focused = false;
    const hold = () => {
      const links = linksTo(list, left.href);
      const link = links[left.nth] ?? links[0];
      if (link) {
        const top =
          link.getBoundingClientRect().top -
          scroller.getBoundingClientRect().top;
        if (Math.abs(top - left.top) > 1) scroller.scrollTop += top - left.top;
        if (!focused) link.focus({ preventScroll: true });
        focused = true;
      }
      frame =
        performance.now() < until ? window.requestAnimationFrame(hold) : 0;
    };
    hold();
    const stop = () => window.cancelAnimationFrame(frame);
    for (const type of TAKES_OVER)
      window.addEventListener(type, stop, { once: true, passive: true });
    return () => {
      stop();
      for (const type of TAKES_OVER) window.removeEventListener(type, stop);
    };
  }, [kept]);

  return {
    filters,
    filter: (change: Partial<T>) => setFilters(old => ({ ...old, ...change })),
    /** For the element around the list. */
    list: {
      ref: root,
      onClickCapture: (event: MouseEvent<HTMLElement>) => {
        const link = (event.target as Element).closest('a');
        const scroller = link?.closest('main');
        const href = link?.getAttribute('href');
        if (!link || !scroller || !href || !root.current) return;
        write(name, {
          entry,
          filters,
          left: {
            href,
            nth: linksTo(root.current, href).indexOf(link),
            top:
              link.getBoundingClientRect().top -
              scroller.getBoundingClientRect().top,
          },
        });
      },
    },
  };
}
