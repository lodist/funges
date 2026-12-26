/**
 * Counting the people who use Funges: one anonymous message a day from each
 * device in use. (Cloudflare's visitor count is IP addresses, bots included.)
 *
 * The Huerta Worker (its src/active.js) adds one to the day's total, and to the
 * week's and the month's when this is the device's first message in them. The
 * device keeps the day of its last message and works that out itself, so
 * nothing sent says who it is. For the same reason this must not use
 * huerta-session's apiUrl, which adds the account's token.
 */
const API = import.meta.env.VITE_HUERTA_API as string | undefined;
const KEY = 'active-day';
/** Bots load pages; people touch them. (Not `scroll`: scripts scroll too.) */
const GESTURES = ['pointerdown', 'keydown', 'wheel', 'touchmove'];
/** After a message that failed, and while one is on its way. */
const WAIT = 5 * 60_000;

/** Weeks since 1970, from Monday to Sunday (1 January 1970 was a Thursday). */
const weekOf = (day: string) => Math.floor((Date.parse(day) / 864e5 + 3) / 7);

/** Counts this device on every day it is used, from its first gesture. */
export function countActiveDays() {
  if (!API || navigator.webdriver) return;
  let counted = '';
  let waitUntil = 0;

  const count = async () => {
    // UTC, as the Worker's totals are.
    const day = new Date().toISOString().slice(0, 10);
    if (day === counted || Date.now() < waitUntil || !navigator.onLine) return;
    waitUntil = Date.now() + WAIT;
    try {
      const last = localStorage.getItem(KEY) ?? '';
      if (last !== day) {
        // Throws where storage is blocked: a device that cannot remember would
        // be counted at every page load, so it is not counted at all.
        localStorage.setItem(KEY, last);
        const response = await fetch(`${API}/v1/active`, {
          method: 'POST',
          // Plain text, so the browser asks no CORS preflight first.
          headers: { 'content-type': 'text/plain' },
          body: JSON.stringify({
            week: weekOf(last) !== weekOf(day),
            month: last.slice(0, 7) !== day.slice(0, 7),
          }),
        });
        if (!response.ok) return;
        localStorage.setItem(KEY, day);
      }
      counted = day;
    } catch {
      // Offline after all, or storage blocked: a later gesture tries again.
    }
  };
  // Kept on: an app left open overnight counts again the next day.
  for (const gesture of GESTURES)
    window.addEventListener(gesture, count, { capture: true, passive: true });
}
