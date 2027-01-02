import { createServer, type Server } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

// A server of our own, so a new version can go live in the middle of a test.
// `code` is a release with new code: the entry file has another name, as its
// content hash would give it. `data` is the nightly one: the app's files are
// the same, one data file is not.
type Release = 'first' | 'code' | 'data';
const DIST = 'dist';
const PORT = 4174;
const SITE = `http://127.0.0.1:${PORT}`;
const NEW = 'index-NEWENTRY.js';
const TYPES: Record<string, string> = {
  '.css': 'text/css',
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
};

let live: Release = 'first';
let server: Server;

test.beforeAll(async () => {
  const shell = readFileSync(join(DIST, 'app.html'), 'utf8');
  const entry = shell.match(/index-[\w-]{8}\.js/)![0];
  const otherRevision = (worker: string, file: string) =>
    worker.replace(
      new RegExp(`(url:"${file.replace('.', '\\.')}",revision:")[0-9a-f]{8}`),
      '$1ffffffff'
    );
  server = createServer((request, response) => {
    let path = decodeURIComponent(request.url!.split('?')[0]);
    if (live === 'code') path = path.replace(NEW, entry);
    let file = join(DIST, path);
    if (existsSync(file) && statSync(file).isDirectory())
      file = join(file, 'index.html');
    if (!existsSync(file)) {
      if (extname(path)) return void response.writeHead(404).end();
      file = join(DIST, 'app.html');
    }
    let body: Buffer | string = readFileSync(file);
    if (live === 'code' && /\.(?:js|html)$/.test(file)) {
      body = body.toString().replaceAll(entry, NEW);
      if (path === '/sw.js') body = otherRevision(body, 'app.html');
    }
    if (live === 'data' && path === '/sw.js')
      body = otherRevision(body.toString(), 'offline-packages.json');
    response.writeHead(200, {
      'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
      'cache-control': 'max-age=0',
    });
    response.end(body);
  });
  await new Promise<void>(done => server.listen(PORT, '127.0.0.1', done));
});
test.afterAll(() => server.close());

const isNew = (page: Page) =>
  page.evaluate(
    file => !!document.querySelector(`script[src$="${file}"]`),
    NEW
  );
const isWaiting = (page: Page) =>
  page.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration();
    return !!registration?.waiting;
  });
const settled = (page: Page) => page.waitForTimeout(1500);

/** Leave the app, and come back to it after some minutes. */
const away = (page: Page, minutes: number) =>
  page.evaluate(ms => {
    const w = window as unknown as { shift: number; seen: string };
    const turn = (seen: string) => {
      w.seen = seen;
      document.dispatchEvent(new Event('visibilitychange'));
    };
    turn('hidden');
    w.shift += ms;
    turn('visible');
  }, minutes * 60_000);

test.beforeEach(async ({ context }) => {
  live = 'first';
  await context.route(
    url => url.origin !== SITE,
    route => route.abort()
  );
  await context.addInitScript(() => {
    const now = Date.now.bind(Date);
    const w = window as unknown as { shift: number; seen: string };
    w.shift = Number(sessionStorage.getItem('shift'));
    w.seen = 'visible';
    Date.now = () => now() + w.shift;
    Object.defineProperty(document, 'visibilityState', { get: () => w.seen });
    addEventListener('pagehide', () =>
      sessionStorage.setItem('shift', String(w.shift))
    );
  });
  // A visitor who has been here before, and has closed the map's welcome.
  const page = await context.newPage();
  await page.goto(`${SITE}/species`);
  await page.evaluate(() =>
    localStorage.setItem('onboardingDismissed', 'true')
  );
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await page.close();
});

async function open(page: Page, path = '/species') {
  const loads: string[] = [];
  page.on('load', () => loads.push(page.url()));
  await page.goto(`${SITE}${path}`);
  // The app itself, not the page's text as the build wrote it.
  await page.locator('[data-scroll-restoration-id="page"]').waitFor();
  return loads;
}

// The Play app opens on the map.
for (const path of ['/species', '/map'])
  test(`opening the app on ${path} brings its new version, once`, async ({
    page,
  }) => {
    live = 'code';
    const loads = await open(page, path);
    await expect
      .poll(() => isNew(page).catch(() => false), { timeout: 15_000 })
      .toBe(true);
    await page.waitForTimeout(4000);
    expect(loads).toHaveLength(2);
    expect(new URL(page.url()).pathname).toBe(path);
  });

test('a version with only new data reloads nothing', async ({ page }) => {
  live = 'data';
  const loads = await open(page);
  await expect.poll(() => isWaiting(page)).toBe(true);
  await settled(page);
  expect(loads).toHaveLength(1);
});

test('once touched, the page stays until the visitor changes page', async ({
  page,
}) => {
  live = 'code';
  const loads = await open(page);
  await page.mouse.wheel(0, 300);
  await expect.poll(() => isWaiting(page)).toBe(true);
  await settled(page);
  expect(loads).toHaveLength(1);
  await page.locator('main a[href*="/species/"]').first().click();
  await expect.poll(() => isNew(page).catch(() => false)).toBe(true);
});

test('coming back after a while brings it too, at the same place', async ({
  page,
}) => {
  const loads = await open(page);
  const place = page.locator('[data-scroll-restoration-id="page"]');
  await settled(page);
  // Over the page: on a desktop the sidebar is on the left.
  await page.mouse.move(page.viewportSize()!.width / 2, 400);
  await page.mouse.wheel(0, 900);
  await settled(page);
  const before = await place.evaluate(main => main.scrollTop);
  expect(before).toBeGreaterThan(300);
  live = 'code';
  await away(page, 2); // a short look elsewhere
  await settled(page);
  expect(loads).toHaveLength(1);
  await away(page, 10);
  await expect.poll(() => isNew(page).catch(() => false)).toBe(true);
  await expect
    .poll(() => place.evaluate(main => main.scrollTop))
    .toBeCloseTo(before, -2);
});

test('something typed, and the game, are left alone', async ({ page }) => {
  const loads = await open(page);
  await page.getByPlaceholder(/search/i).fill('porcini');
  live = 'code';
  await away(page, 10);
  await expect.poll(() => isWaiting(page)).toBe(true);
  await settled(page);
  expect(loads).toHaveLength(1);

  await open(page, '/play');
  await settled(page);
  expect(await isNew(page)).toBe(false);
});
