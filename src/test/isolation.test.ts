import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  crossesIsolationBoundary,
  IDENTIFY_HREF,
  isIsolatedPath,
} from '@/lib/isolation';
import { TERRA_PAGES } from '@/lib/seo-pages';

const headers = fs.readFileSync('public/_headers', 'utf8');

/**
 * Only /identify is served cross-origin isolated, and isolation is fixed when
 * a document loads. A client-side route change across that line would either
 * run photo ID single-threaded, or carry the map into an isolated document —
 * the state that hung returning visitors on 18 Oct 2026.
 */
describe('isolation boundary', () => {
  it('recognises the identify route with and without its trailing slash', () => {
    expect(isIsolatedPath('/identify')).toBe(true);
    expect(isIsolatedPath('/identify/')).toBe(true);
    expect(isIsolatedPath(IDENTIFY_HREF)).toBe(true);
  });

  it.each(Object.values(TERRA_PAGES.identify))(
    'recognises it under its address in every language: %s',
    path => {
      expect(isIsolatedPath(path)).toBe(true);
      expect(isIsolatedPath(`${path}/`)).toBe(true);
      // Staging's headers name each address; the live rule is Cloudflare's.
      expect(headers).toContain(
        `${path}/*\n  Cross-Origin-Opener-Policy: same-origin\n  Cross-Origin-Embedder-Policy: require-corp`
      );
    }
  );

  it('does not mistake a route that merely starts with the same letters', () => {
    expect(isIsolatedPath('/identify-later')).toBe(false);
    expect(isIsolatedPath('/map')).toBe(false);
    expect(isIsolatedPath('/de/pilzkarte/')).toBe(false);
    expect(isIsolatedPath('/')).toBe(false);
  });

  it('reloads when crossing in either direction, never when staying put', () => {
    expect(crossesIsolationBoundary('/map', '/identify/')).toBe(true);
    expect(crossesIsolationBoundary('/identify/', '/map')).toBe(true);
    expect(crossesIsolationBoundary('/map', '/species')).toBe(false);
    // After the reload the document path and the route agree, so no loop.
    expect(crossesIsolationBoundary('/identify/', '/identify')).toBe(false);
  });
});
