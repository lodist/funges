// PWA Installation and Update Handling
import { isIsolatedPath } from '@/lib/isolation';

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: 'accepted' | 'dismissed';
    platform: string;
  }>;
  prompt(): Promise<void>;
}

let deferredPrompt: BeforeInstallPromptEvent | null = null;

// Function to set up the beforeinstallprompt event listener
const setupInstallPromptListener = () => {
  // Only set up once
  if ('__pwaListenerSetup' in window) {
    return;
  }

  // Mark as set up
  (window as Window & { __pwaListenerSetup?: boolean }).__pwaListenerSetup =
    true;

  // Listen for the beforeinstallprompt event
  window.addEventListener('beforeinstallprompt', e => {
    // Prevent the mini-infobar from appearing on mobile
    e.preventDefault();
    // Stash the event so it can be triggered later
    deferredPrompt = e as BeforeInstallPromptEvent;
    console.debug('📱 PWA installation prompt ready', deferredPrompt);

    // Dispatch a custom event to notify components
    window.dispatchEvent(new CustomEvent('pwaInstallPromptReady'));
  });

  console.debug('🔧 PWA installation listener set up');
};

// Set up the listener immediately
if (typeof window !== 'undefined') {
  // Set up immediately if DOM is ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', setupInstallPromptListener);
  } else {
    setupInstallPromptListener();
  }
}

// Function to show installation prompt
export const showInstallPrompt = async (): Promise<boolean> => {
  if (!deferredPrompt) {
    console.debug('No installation prompt available');
    return false;
  }

  try {
    // Show the install prompt
    deferredPrompt.prompt();

    // Wait for the user to respond to the prompt
    const { outcome } = await deferredPrompt.userChoice;
    deferredPrompt = null;

    if (outcome === 'accepted') {
      console.debug('✅ User accepted the install prompt');
      return true;
    } else {
      console.debug('❌ User dismissed the install prompt');
      return false;
    }
  } catch (error) {
    console.error('Error showing install prompt:', error);
    return false;
  }
};

// Function to check if app can be installed
export const canInstallApp = (): boolean => {
  const canInstall = !!deferredPrompt;
  console.debug('🔍 Can install app:', canInstall, deferredPrompt);
  return canInstall;
};

// Updates. A new version installs in the background and waits, so a deploy
// never reloads the page someone is using. It takes over at the next page
// change (the root route), or by itself while the app is being opened
// (switchWhileOpening).
const sw =
  typeof navigator !== 'undefined' && 'serviceWorker' in navigator
    ? navigator.serviceWorker
    : undefined;
// The worker this document was loaded under; null on a first visit.
const loadedUnder = sw?.controller ?? null;
let registration: ServiceWorkerRegistration | undefined;

if (sw && import.meta.env.PROD) {
  // After load, so the precache download does not compete with the page.
  window.addEventListener('load', () => {
    // No worker (a private window, say): the site still works online.
    sw.register(`${import.meta.env.BASE_URL}sw.js`, {
      scope: import.meta.env.BASE_URL,
    })
      .then(r => {
        registration = r;
        const installing = () =>
          r.installing?.addEventListener('statechange', () => {
            void switchWhileOpening();
          });
        r.addEventListener('updatefound', installing);
        installing();
        void switchWhileOpening();
      })
      .catch(() => {});
  });
  // Only the visitor's languages are kept offline, each file once loaded. A
  // first visit loads its language before the worker runs: when the worker
  // takes over, fetch those files again through it so it keeps them.
  sw.addEventListener('controllerchange', () => {
    for (const entry of performance.getEntriesByType('resource'))
      if (entry.name.includes('/assets/locales/')) void fetch(entry.name);
  });
} else if (sw) {
  // ponytail: removes the empty-precache worker the dev server registered
  // until Oct 2026, which would keep serving cached images on localhost.
  void sw.getRegistrations().then(rs => rs.forEach(r => void r.unregister()));
}

/** The browser looks for a new version only when a page loads, and an app
 *  kept open never loads one (the Play app comes back from the background as
 *  it was). So look again when it comes back on screen and on a page change,
 *  at most every few minutes: a deploy then installs in the background and
 *  the next page change hands over to it. One ~5 KB sw.js per look. */
const CHECK_EVERY_MS = 5 * 60 * 1000;
let checkedAt = Date.now();
export const checkForUpdate = () => {
  if (!registration || Date.now() - checkedAt < CHECK_EVERY_MS) return;
  checkedAt = Date.now();
  registration.update().catch(() => {}); // offline: the next look
};

/** The app is being opened: it has just loaded, or come back on screen after
 *  as long as it takes to look for a new version again, and nobody has touched
 *  it yet. 0 once they have. Past the limit someone may be reading. */
const OPENING_MS = 20 * 1000;
let openedAt = Date.now();
let leftAt = Infinity;

if (sw && import.meta.env.PROD) {
  for (const touch of ['pointerdown', 'keydown', 'wheel'])
    window.addEventListener(touch, () => (openedAt = 0), {
      capture: true,
      passive: true,
    });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      leftAt = Date.now();
      return;
    }
    if (Date.now() - leftAt >= CHECK_EVERY_MS) openedAt = Date.now();
    checkForUpdate();
    void switchWhileOpening();
  });
}

/** True when a newer version than the one on screen is installed: waiting,
 *  or already activated by another tab (whose takeover left this page on
 *  code the new worker no longer caches). */
export const isOutdated = (): boolean =>
  !!registration?.waiting ||
  (loadedUnder !== null && sw?.controller !== loadedUnder);

/** Lets a waiting version take over. Resolves once it controls the page, so
 *  the load that follows is served by the new version. */
export const activateUpdate = (): Promise<void> => {
  const waiting = registration?.waiting;
  if (!sw || !waiting) return Promise.resolve();
  return new Promise(resolve => {
    sw.addEventListener('controllerchange', () => resolve(), { once: true });
    // ponytail: a worker that never answers must not swallow the click
    window.setTimeout(resolve, 3000);
    waiting.postMessage({ type: 'SKIP_WAITING' });
  });
};

/** Whether loading this page again would show anything new. Most versions bring
 *  only the day's data, which the app fetches anyway. The shell names the app's
 *  files by their content: new code is a shell with a file this page lacks. */
const hasNewCode = async (): Promise<boolean> => {
  const shells: string[] = [];
  for (const name of await caches.keys())
    if (name.includes('precache'))
      for (const shell of await (
        await caches.open(name)
      ).matchAll(`${import.meta.env.BASE_URL}app.html`, {
        ignoreSearch: true, // keys end in ?__WB_REVISION__=…
      }))
        shells.push(await shell.text());
  return shells.some(shell =>
    (shell.match(/[^"/]+\.(?:js|css)(?=")/g) ?? []).some(
      file =>
        /-[\w-]{8}\./.test(file) &&
        !document.querySelector(`[src$="/${file}"], [href$="/${file}"]`)
    )
  );
};

/** What loading the page again would cost: a photo being identified, a game,
 *  the sign-in token (it works once), an open dialog, something typed. */
const inUse = (): boolean =>
  isIsolatedPath(window.location.pathname) ||
  /\/(?:play|huerta\/signin)\/?$/.test(window.location.pathname) ||
  !!document.querySelector('[role="dialog"], [role="alertdialog"]') ||
  [
    ...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
      'textarea, input:not([type]), input:is([type="text"], [type="search"], [type="email"], [type="number"], [type="date"])'
    ),
  ].some(field => field.value !== '');

/** Loads this page again. A replace, not a reload: reloads never get a view
 *  transition. But with a '#' a same-URL replace would only scroll, and it
 *  forgets how far down the page was: those two reload. */
export const loadAgain = (scrolled = false) => {
  const { href } = window.location;
  if (scrolled || href.includes('#')) window.location.reload();
  else window.location.replace(href);
};

// How far down the page was when the app switched by itself. The router puts
// a reloaded page back too, but only once, before it has any height to scroll.
// Held for a moment: the page changes height while its texts arrive.
const PLACE = 'placeBeforeUpdate';
const page = () =>
  document.querySelector<HTMLElement>('[data-scroll-restoration-id="page"]');
const backToPlace = () => {
  const top = Number(sessionStorage.getItem(PLACE));
  sessionStorage.removeItem(PLACE);
  const until = Date.now() + 3000;
  const scroll = () => {
    const main = page();
    if (!openedAt || Date.now() > until) return; // touched, or settled
    if (main && main.scrollHeight - main.clientHeight >= top)
      main.scrollTop = top;
    requestAnimationFrame(scroll);
  };
  if (top) scroll();
};

/** Takes a waiting version over by itself while the app is being opened, when
 *  a reload interrupts nothing. Otherwise it waits for the next page change. */
const switchWhileOpening = async (): Promise<void> => {
  const opening = () =>
    Date.now() - openedAt < OPENING_MS &&
    document.visibilityState === 'visible' &&
    !inUse();
  if (!isOutdated() || !opening() || !(await hasNewCode()) || !opening())
    return;
  const switched = 'switchedToUpdateAt';
  const top = page()?.scrollTop ?? 0;
  try {
    // A version that fails to take over must not reload the page for ever.
    if (Date.now() - Number(sessionStorage.getItem(switched)) < CHECK_EVERY_MS)
      return;
    sessionStorage.setItem(switched, String(Date.now()));
  } catch {
    return; // no storage: no guard, so no reload
  }
  await activateUpdate();
  // Touched in the meantime: the next page change loads the new version.
  if (!opening()) return;
  sessionStorage.setItem(PLACE, String(top));
  loadAgain(top > 0);
};

if (sw && import.meta.env.PROD)
  try {
    backToPlace();
  } catch {
    // no storage: nothing was kept
  }

/** A page this version does not know may be one a newer version has: a link
 *  from search to a page added since the visitor's last visit, opened in the
 *  version their browser kept. Fetch the newer version, hand over to it and
 *  load the page again, once per address so a real 404 stays a 404. */
export const reloadIntoUpdate = async (): Promise<void> => {
  if (!sw || !import.meta.env.PROD) return;
  const tried = 'reloadedIntoUpdate';
  try {
    if (sessionStorage.getItem(tried) === location.pathname) return;
  } catch {
    return; // no storage: no guard against a reload loop, so no reload
  }
  const r = registration ?? (await sw.getRegistration());
  if (!r) return;
  const takenOver = loadedUnder !== null && sw.controller !== loadedUnder;
  if (!takenOver) {
    await r.update().catch(() => {});
    const next = r.installing ?? r.waiting;
    if (!next) return; // no newer version: a real 404
    while (next.state === 'installing')
      await new Promise(done =>
        next.addEventListener('statechange', done, { once: true })
      );
    if (r.waiting !== next) return;
    registration = r;
    await activateUpdate();
  }
  try {
    sessionStorage.setItem(tried, location.pathname);
  } catch {
    return;
  }
  location.reload();
};
