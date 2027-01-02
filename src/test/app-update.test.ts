import { afterEach, beforeEach, expect, it, vi } from 'vitest';

/**
 * When a waiting version takes over by itself. The whole way, with a real
 * service worker and the production build, is in e2e/app-update.spec.ts.
 */

const shell = (hash: string) =>
  `<script type="module" src="/assets/index-${hash}.js"></script>`;
const OLD = 'AAAAAAAA';
const MINUTE = 60_000;

let cached: string[];
let waiting: { postMessage: () => void } | null;
const replace = vi.fn();
const postMessage = vi.fn();

/** Each opening is a new document: the one before stops listening. */
const listening: (() => void)[] = [];
const forget = () => listening.splice(0).forEach(stop => stop());

/** Opens the app under a worker of the old version. */
async function open(pathname = '/map') {
  const controller = {};
  const registration = Object.assign(new EventTarget(), {
    update: async () => {},
  });
  Object.defineProperty(registration, 'waiting', { get: () => waiting });
  const worker = Object.assign(new EventTarget(), {
    controller,
    register: async () => registration,
  });
  postMessage.mockImplementation(() =>
    worker.dispatchEvent(new Event('controllerchange'))
  );
  vi.stubGlobal('navigator', { serviceWorker: worker });
  vi.stubGlobal('location', { pathname, href: pathname, replace });
  forget();
  vi.resetModules();
  for (const target of [window, document]) {
    const add = vi.spyOn(target, 'addEventListener');
    listening.push(() => {
      for (const [type, listener, options] of add.mock.calls)
        target.removeEventListener(type, listener, options);
      add.mockRestore();
    });
  }
  await import('@/lib/pwa');
  window.dispatchEvent(new Event('load'));
  await vi.advanceTimersByTimeAsync(100);
}
const release = (hash: string) => {
  cached.push(shell(hash));
  waiting = { postMessage };
};
const turn = async (state: 'hidden' | 'visible') => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
  document.dispatchEvent(new Event('visibilitychange'));
  await vi.advanceTimersByTimeAsync(100);
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv('PROD', true);
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  sessionStorage.clear();
  replace.mockClear();
  document.head.innerHTML = '';
  document.head.append(
    Object.assign(document.createElement('link'), {
      href: `/assets/index-${OLD}.js`,
    })
  );
  document.body.innerHTML = '';
  cached = [shell(OLD)];
  waiting = null;
  vi.stubGlobal('caches', {
    keys: async () => ['workbox-precache-v2', 'images-cache'],
    open: async () => ({
      matchAll: async () => cached.map(text => ({ text: async () => text })),
    }),
  });
});
afterEach(() => {
  forget();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('takes over when the app opens, and not twice in a row', async () => {
  release('BBBBBBBB');
  await open();
  expect(replace).toHaveBeenCalledTimes(1);
  await open();
  expect(replace).toHaveBeenCalledTimes(1);
});

it('leaves the page alone when only the data is new', async () => {
  release(OLD);
  await open();
  expect(replace).not.toHaveBeenCalled();
});

it.each(['/identify/', '/de/pilze-bestimmen/', '/play', '/huerta/signin'])(
  'never interrupts %s',
  async path => {
    release('BBBBBBBB');
    await open(path);
    expect(replace).not.toHaveBeenCalled();
  }
);

it('waits after a touch, until the app is opened again', async () => {
  await open();
  window.dispatchEvent(new Event('pointerdown'));
  release('BBBBBBBB');
  await turn('hidden');
  await vi.advanceTimersByTimeAsync(5000);
  await turn('visible');
  expect(replace).not.toHaveBeenCalled();
  await turn('hidden');
  await vi.advanceTimersByTimeAsync(6 * MINUTE);
  await turn('visible');
  expect(replace).toHaveBeenCalledTimes(1);
});

it.each([
  ['an open dialog', '<div role="dialog"></div>'],
  ['something typed', '<input type="text" value="porcini">'],
])('leaves %s alone when the reader comes back', async (_, html) => {
  await open();
  document.body.innerHTML = html;
  release('BBBBBBBB');
  await turn('hidden');
  await vi.advanceTimersByTimeAsync(10 * MINUTE);
  await turn('visible');
  expect(replace).not.toHaveBeenCalled();
});
