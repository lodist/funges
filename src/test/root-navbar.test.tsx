import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/react';
import type { ComponentType, ReactNode } from 'react';
import '@/i18n';
import {
  HUERTA_PAGES,
  INDEXED_LANGUAGES,
  localizedPath,
  TERRA_PAGES,
} from '@/lib/seo-pages';

/**
 * The phone bar steps aside while a page scrolls down. The map never scrolls,
 * so a bar hidden on the page before it has to come back on arrival: with it
 * gone there is no way off the map (Worth Foraging Now → "On map").
 */

const { pathname } = vi.hoisted(() => ({ pathname: { current: '' } }));

vi.mock('@tanstack/react-router', () => ({
  createRootRoute: (options: unknown) => ({ options }),
  Outlet: () => null,
  redirect: vi.fn(),
  useLocation: () => ({ pathname: pathname.current }),
  useNavigate: () => vi.fn(),
  Link: ({
    to,
    children,
    reloadDocument: _reloadDocument,
    ...props
  }: {
    to: string;
    children: ReactNode;
    reloadDocument?: boolean;
  }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
}));
vi.mock('@/components/SpaceSwitcher', () => ({ SpaceNavButton: () => null }));
vi.mock('@/hooks/use-mobile', () => ({ useIsMobile: () => true }));

const { Route } = await import('@/routes/__root');
const Root = (Route as unknown as { options: { component: ComponentType } })
  .options.component;

const HIDDEN = 'translate-y-[120px]';
const base = import.meta.env.BASE_URL;

describe('the phone nav bar', () => {
  it('comes back on the map after a scrolled page hid it', () => {
    pathname.current = `${base}worth-foraging-now`;
    const { container, rerender } = render(<Root />);
    const nav = container.querySelector('nav')!;
    // The page scrolls the inner <main>; the outer one is the sidebar inset.
    const page = container.querySelector('main main')!;

    Object.defineProperty(page, 'scrollTop', { value: 900 });
    fireEvent.scroll(page);
    expect(nav.className).toContain(HIDDEN);

    pathname.current = `${base}map`;
    rerender(<Root />);
    expect(nav.className).not.toContain(HIDDEN);
  });
});

/**
 * A map fills the page's height, so on a phone its page has to have one. With
 * the map's address unknown to the root (it knew only the English and German
 * ones), the garden map loaded into a box 0 px tall: a blank screen.
 */
describe('the page frame, in every language', () => {
  const frame = (path: string) => {
    pathname.current = base + path.slice(1);
    const { container, unmount } = render(<Root />);
    const main = container.querySelector('main main')!;
    const classes = [main.className, main.firstElementChild!.className];
    unmount();
    return classes.map(c => c.split(' '));
  };

  it.each(INDEXED_LANGUAGES)('gives the maps the whole screen: %s', lang => {
    const garden = HUERTA_PAGES.map[lang];
    const map = TERRA_PAGES.map[lang];
    for (const path of [map, `${map}/`, garden, `${garden}/`]) {
      const [main, page] = frame(path);
      expect(main, path).toContain('overflow-hidden');
      expect(page, path).toContain('h-full');
    }
  });

  it.each(INDEXED_LANGUAGES)('puts no padding on front pages: %s', lang => {
    for (const front of ['/', '/terra/', '/huerta/']) {
      const path = localizedPath(front, lang);
      expect(frame(path)[1], path).not.toContain('p-4');
      expect(frame(path.replace(/(.)\/$/, '$1'))[1], path).not.toContain('p-4');
    }
  });

  it.each(INDEXED_LANGUAGES)('leaves the other pages scrolling: %s', lang => {
    for (const path of [HUERTA_PAGES.crops[lang], '/species/']) {
      const [main, page] = frame(path);
      expect(main, path).toContain('overflow-y-auto');
      expect(page, path).toContain('p-4');
    }
  });
});
