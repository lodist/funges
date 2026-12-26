import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Listener = Parameters<typeof window.addEventListener>;

describe('counting active devices', () => {
  let answer: () => Promise<Response>;
  let sent: Array<{ url: string; body: { week: boolean; month: boolean } }>;
  let added: Listener[];

  /** A fresh page load. */
  const load = async () => {
    vi.resetModules();
    const { countActiveDays } = await import('@/lib/active-day');
    countActiveDays();
  };
  const gesture = async (type = 'pointerdown') => {
    window.dispatchEvent(new Event(type));
    await vi.advanceTimersByTimeAsync(0);
  };
  const at = (time: string) => vi.setSystemTime(new Date(time));

  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
    at('2026-12-26T10:00:00Z'); // a Saturday
    vi.stubEnv('VITE_HUERTA_API', 'https://w.test');
    answer = async () => new Response('{}');
    sent = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init: RequestInit) => {
        sent.push({ url, body: JSON.parse(String(init.body)) });
        return answer();
      })
    );
    added = [];
    const add = window.addEventListener.bind(window);
    vi.spyOn(window, 'addEventListener').mockImplementation(
      (...args: unknown[]) => {
        added.push(args as Listener);
        add(...(args as Listener));
      }
    );
  });

  afterEach(() => {
    for (const [type, listener, options] of added)
      window.removeEventListener(type, listener, options);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it('waits for a gesture, then sends once a day', async () => {
    await load();
    await vi.advanceTimersByTimeAsync(60_000);
    window.dispatchEvent(new Event('scroll'));
    expect(sent).toHaveLength(0);
    await gesture();
    await gesture('wheel');
    expect(sent).toHaveLength(1);
    // A new page load the same day stays quiet too.
    await load();
    at('2026-12-26T23:59:00Z');
    await gesture('keydown');
    expect(sent).toHaveLength(1);
  });

  it('says whether the device is new to the week and the month', async () => {
    await load();
    // One page left open throughout.
    for (const day of [
      '2026-12-26', // Saturday: the first message ever
      '2026-12-27', // Sunday, the same week
      '2026-12-28', // Monday
      '2027-01-01', // Friday, the same week in a new month and year
    ]) {
      at(`${day}T10:00:00Z`);
      await gesture();
    }
    expect(sent.map(message => message.body)).toEqual([
      { week: true, month: true },
      { week: false, month: false },
      { week: true, month: false },
      { week: false, month: true },
    ]);
  });

  it('never carries the account', async () => {
    localStorage.setItem(
      'huerta-session',
      JSON.stringify({ token: 'secret', email: 'a@b.c' })
    );
    await load();
    await gesture();
    expect(sent).toEqual([
      { url: 'https://w.test/v1/active', body: { week: true, month: true } },
    ]);
  });

  it('tries again later when a message fails, without a request per tap', async () => {
    await load();
    answer = async () => new Response('{}', { status: 401 });
    await gesture();
    await gesture();
    expect(sent).toHaveLength(1);
    answer = () => Promise.reject(new TypeError('Failed to fetch'));
    at('2026-12-26T10:06:00Z');
    await gesture();
    expect(sent).toHaveLength(2);
    answer = async () => new Response('{}');
    at('2026-12-26T10:12:00Z');
    await gesture();
    at('2026-12-26T10:18:00Z');
    await gesture();
    expect(sent).toHaveLength(3);
    // The failed ones were not taken for counted.
    expect(sent[2].body).toEqual({ week: true, month: true });
  });

  it('waits for a connection', async () => {
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await load();
    await gesture();
    expect(sent).toHaveLength(0);
    onLine.mockReturnValue(true);
    await gesture();
    expect(sent).toHaveLength(1);
  });

  it('does not count a device that cannot remember being counted', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    await load();
    await gesture();
    expect(sent).toHaveLength(0);
  });

  it('is off for an automated browser and in a build without a Worker', async () => {
    Object.defineProperty(navigator, 'webdriver', {
      value: true,
      configurable: true,
    });
    await load();
    await gesture();
    Reflect.deleteProperty(navigator, 'webdriver');
    vi.stubEnv('VITE_HUERTA_API', '');
    await load();
    await gesture();
    expect(sent).toHaveLength(0);
  });
});
