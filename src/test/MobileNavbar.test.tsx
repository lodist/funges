import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
// Huerta's bar words its paths in the app language.
import '@/i18n';
import MobileNavbar, {
  ACTIVE_ACCENT_CLASS,
} from '@/components/Mobile/MobileNavbar';
import { NAV_SURFACE_CLASS, NAV_SURFACE_CLASS_LIQUID } from '@/lib/nav-surface';

/**
 * The mobile bar's contract is a small, fixed item set plus one visibly active
 * entry, so that's what's asserted here — which hrefs render, and which one
 * carries the active marker for a given route. Router hooks and `useIsMobile`
 * are mocked directly rather than wrapped in real providers, following
 * FeatureInfoModal.test.tsx / IdentifyPage.test.tsx.
 */

const { pathname } = vi.hoisted(() => ({ pathname: { current: '/' } }));

vi.mock('@tanstack/react-router', () => ({
  useLocation: () => ({ pathname: pathname.current }),
  Link: ({
    to,
    children,
    // A router option, not an attribute: kept off the anchor.
    reloadDocument: _reloadDocument,
    ...props
  }: {
    to: string;
    children: React.ReactNode;
    reloadDocument?: boolean;
  }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
}));

// The space button in the first slot is the space menu's own (SpaceSwitcher),
// with its router hooks; the bar's contract here is its links.
vi.mock('@/components/SpaceSwitcher', () => ({ SpaceNavButton: () => null }));

const { isMobile } = vi.hoisted(() => ({ isMobile: { current: true } }));
vi.mock('@/hooks/use-mobile', () => ({
  useIsMobile: () => isMobile.current,
}));

const { isAppleMobile } = vi.hoisted(() => ({
  isAppleMobile: { current: false },
}));
vi.mock('@/hooks/use-apple-mobile', () => ({
  useIsAppleMobile: () => isAppleMobile.current,
}));

const { offlineEnabled } = vi.hoisted(() => ({
  offlineEnabled: { current: true },
}));
vi.mock('@/lib/feature-flags', () => ({
  get shouldShowOfflineFeatures() {
    return offlineEnabled.current;
  },
}));

const navLinks = () =>
  screen.getAllByRole('link').map(link => link.getAttribute('href') ?? '');

const activeLink = () => document.querySelector('a[aria-current="page"]');

beforeEach(() => {
  pathname.current = '/';
  isMobile.current = true;
  isAppleMobile.current = false;
  offlineEnabled.current = true;
});

describe('MobileNavbar', () => {
  it('renders nothing on desktop', () => {
    isMobile.current = false;
    render(<MobileNavbar hidden={false} />);

    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  });

  it('renders only the six entries that fit a small screen', () => {
    render(<MobileNavbar hidden={false} />);

    // Everything else (species, instructions, offline maps, legal pages) is
    // reachable through Settings rather than crowding the bar. Identify holds
    // the thumb's slot: it is the field action.
    expect(navLinks()).toEqual([
      '/map',
      '/worth-foraging-now',
      '/identify',
      '/recipes',
      '/data',
      '/settings',
    ]);
  });

  it('marks Identify active with or without the trailing slash', () => {
    // GitHub Pages serves the route as a folder, so a fresh load lands on
    // /identify/ while links point at /identify.
    pathname.current = '/identify/';
    render(<MobileNavbar hidden={false} />);

    expect(activeLink()).toHaveAttribute('href', '/identify');
  });

  it.each([
    ['/de/pilzkarte/', '/map'],
    ['/it/riconoscere-funghi/', '/identify'],
  ])('knows %s as %s in another language', (path, entry) => {
    pathname.current = path;
    render(<MobileNavbar hidden={false} />);

    expect(activeLink()).toHaveAttribute('href', entry);
  });

  it('marks the entry for the current route as active', () => {
    pathname.current = '/data';
    render(<MobileNavbar hidden={false} />);

    expect(activeLink()).toHaveAttribute('href', '/data');
  });

  it('keeps an entry active on the pages below its own', () => {
    pathname.current = '/data/seasons/germany/porcini';
    render(<MobileNavbar hidden={false} />);

    expect(activeLink()).toHaveAttribute('href', '/data');
  });

  it("knows a country's season page in its own language as Data", () => {
    pathname.current = '/de/saison/deutschland/steinpilz/';
    render(<MobileNavbar hidden={false} />);

    expect(activeLink()).toHaveAttribute('href', '/data');
  });

  it('gives the active entry the accent tint and no other entry', () => {
    pathname.current = '/recipes';
    render(<MobileNavbar hidden={false} />);

    for (const link of screen.getAllByRole('link')) {
      const isTarget = link.getAttribute('href') === '/recipes';
      for (const className of ACTIVE_ACCENT_CLASS.split(' ')) {
        // A dark-mode variant is part of the accent, so the light-mode class
        // alone passing would hide a regression in the other theme.
        if (isTarget) {
          expect(link).toHaveClass(className);
        } else {
          expect(link).not.toHaveClass(className);
        }
      }
    }
  });

  it('marks only one entry active at a time', () => {
    pathname.current = '/recipes';
    render(<MobileNavbar hidden={false} />);

    expect(document.querySelectorAll('a[aria-current="page"]')).toHaveLength(1);
  });

  it('keeps Settings active for the sections it rolls up', () => {
    // The bar has no entry of its own for these, so Settings has to stand in
    // for them or the user loses their place entirely.
    for (const route of [
      '/settings',
      '/species',
      '/species/porcini',
      '/instructions',
      '/support',
      '/impressum',
      '/privacy-policy',
      '/termsuse',
      '/offline',
    ]) {
      pathname.current = route;
      const { unmount } = render(<MobileNavbar hidden={false} />);

      expect(activeLink(), route).toHaveAttribute('href', '/settings');
      unmount();
    }
  });

  it("gives each space's bar its own Settings", () => {
    // Terra last: the space a shared page shows is the one seen before it.
    for (const [route, settings] of [
      ['/huerta/settings', '/huerta/settings'],
      ['/huerta/instructions', '/huerta/settings'],
      ['/settings', '/settings'],
    ]) {
      pathname.current = route;
      const { unmount } = render(<MobileNavbar hidden={false} />);

      expect(activeLink(), route).toHaveAttribute('href', settings);
      unmount();
    }
  });

  it('stops rolling Offline Maps up into Settings when the flag is off', () => {
    // With the flag off the route is unreachable, so Settings claiming it would
    // be claiming a section that isn't there.
    offlineEnabled.current = false;
    pathname.current = '/offline';
    render(<MobileNavbar hidden={false} />);

    expect(activeLink()).toBeNull();
  });

  it('carries the shared nav surface treatment on non-Apple devices', () => {
    render(<MobileNavbar hidden={false} />);

    const nav = screen.getByRole('navigation');
    for (const className of NAV_SURFACE_CLASS.split(' ')) {
      expect(nav).toHaveClass(className);
    }
    expect(nav).toHaveClass('rounded-card');
    expect(nav).not.toHaveClass('glass-liquid');
    expect(nav).not.toHaveClass('rounded-full');
  });

  it('swaps to the Liquid Glass surface on Apple mobile devices', () => {
    isAppleMobile.current = true;
    render(<MobileNavbar hidden={false} />);

    const nav = screen.getByRole('navigation');
    for (const className of NAV_SURFACE_CLASS_LIQUID.split(' ')) {
      expect(nav).toHaveClass(className);
    }
    expect(nav).toHaveClass('rounded-full');
    expect(nav).not.toHaveClass('glass-regular');
    expect(nav).not.toHaveClass('rounded-card');
  });
});
