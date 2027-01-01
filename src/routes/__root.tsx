import {
  createRootRoute,
  Outlet,
  redirect,
  useLocation,
  useNavigate,
} from '@tanstack/react-router';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { MotionConfig } from 'framer-motion';
import { SidebarProvider, SidebarInset } from '@/components/ui/sidebar';
import { TooltipProvider } from '@/components/ui/tooltip';
import { AppSidebar } from '@/components/Sidebar/AppSidebar';
import MobileNavbar from '@/components/Mobile/MobileNavbar';
import FloatingLanguageSwitcher from '@/components/FloatingLanguageSwitcher';
import { useIsMobile } from '@/hooks/use-mobile';
import { recordPath } from '@/lib/nav-history';
import { crossesIsolationBoundary } from '@/lib/isolation';
import { activateUpdate, checkForUpdate, isOutdated } from '@/lib/pwa';
import { currentSpace, rememberPath, renamedPath } from '@/lib/spaces';
import {
  huertaPageOf,
  localizedPath,
  pathLanguage,
  stripLanguage,
} from '@/lib/seo-pages';
import i18n from '@/i18n';

// Evaluated once per document load: the route this document was served for.
const DOCUMENT_PATH =
  typeof window === 'undefined' ? '/' : window.location.pathname;
// The page on screen, so a change of search params alone is not a page change.
let shownPath = DOCUMENT_PATH;

export const Route = createRootRoute({
  // Two kinds of client-side move become a fresh load of the same URL:
  // - across the isolation line. Photo ID is served cross-origin isolated and
  //   nothing else is, and a page's isolation is fixed when it loads.
  // - to another page while a new version of the site is waiting. The update
  //   lands on a page change the visitor asked for, not mid-task.
  // Decided before the route renders, so the page being left stays up
  // (blurred, by index.html's view transition) until the new one has drawn.
  beforeLoad: ({ location, preload }) => {
    if (preload) return;
    // A Huerta page's old path: on to its new one.
    const renamed = renamedPath(location.pathname);
    if (renamed !== location.pathname)
      throw redirect({ href: renamed + location.searchStr, replace: true });
    const pageChanged = location.pathname !== shownPath;
    shownPath = location.pathname;
    if (pageChanged) checkForUpdate();
    if (
      !(pageChanged && isOutdated()) &&
      !crossesIsolationBoundary(DOCUMENT_PATH, location.pathname)
    )
      return;
    // The router has already pushed the URL. A replace, not a reload: reloads
    // never get a view transition. With a '#' a same-URL replace would only
    // scroll, so that case reloads.
    const href = window.location.href;
    void activateUpdate().then(() => {
      if (href.includes('#')) window.location.reload();
      else window.location.replace(href);
    });
    return new Promise<never>(() => {}); // this document never renders the route
  },
  component: RootComponent,
});

function RootComponent() {
  const isMobile = useIsMobile();
  const location = useLocation();
  recordPath(location.pathname);

  // The space's colours hang off <html>, so dialogs and menus portalled out of
  // the page wear them too; set before paint, so a page never flashes green.
  const space = currentSpace(stripLanguage(location.pathname));
  useLayoutEffect(() => {
    document.documentElement.dataset.space = space;
  }, [space]);
  useEffect(() => rememberPath(location.pathname), [location.pathname]);

  // A /de/… page is German; choosing another language there moves to the same
  // page without the prefix, which then shows the language just chosen.
  const navigate = useNavigate();
  useEffect(() => {
    const moved = (language: string) => {
      const prefix = pathLanguage(window.location.pathname);
      if (prefix && !language.startsWith(prefix))
        void navigate({ to: localizedPath(window.location.pathname, 'en') });
    };
    i18n.on('languageChanged', moved);
    return () => i18n.off('languageChanged', moved);
  }, [navigate]);

  // The page's path within the site, ending in a slash.
  const page =
    `/${location.pathname.slice(import.meta.env.BASE_URL.length)}/`.replace(
      /\/+$/,
      '/'
    );
  // The maps (Terra's, and Huerta's garden map in every language's words) own
  // the viewport (no document scroll).
  const isMapPage = page === '/map/' || huertaPageOf(page) === 'map';
  // The front pages (the shared one, Terra's and Huerta's, in every language)
  // are the other full-bleed routes: no sidebar, no padding.
  const isLandingPage = ['/', '/terra/', '/huerta/'].includes(
    stripLanguage(page)
  );
  // The game fills the screen: its menu stands in for the sidebar and nav bar.
  const isGamePage =
    location.pathname.replace(/\/+$/, '') ===
    `${import.meta.env.BASE_URL}play`.replace(/\/+$/, '');
  const mainRef = useRef<HTMLDivElement>(null);
  const [hideNavbar, setHideNavbar] = useState(false);
  const lastScrollYRef = useRef(0);

  // On a phone the nav bar steps aside while scrolling down and comes back on
  // the way up. A plain listener: motion's useScroll put its animation engine
  // in the entry chunk for this alone. The map page scrolls the window.
  useEffect(() => {
    if (!isMobile) return;
    const main = mainRef.current;
    const target: Window | HTMLElement | null = isMapPage ? window : main;
    if (!target) return;
    // A new scroll target starts with the bar showing. The map never scrolls,
    // so a bar hidden on the page before it stayed hidden there for good.
    setHideNavbar(false);
    lastScrollYRef.current = 0;
    const onScroll = () => {
      const latest = isMapPage ? window.scrollY : (main?.scrollTop ?? 0);
      if (latest > lastScrollYRef.current && latest > 100) {
        setHideNavbar(true);
      } else if (latest < lastScrollYRef.current) {
        setHideNavbar(false);
      }
      lastScrollYRef.current = latest;
    };
    target.addEventListener('scroll', onScroll, { passive: true });
    return () => target.removeEventListener('scroll', onScroll);
  }, [isMobile, isMapPage]);

  return (
    // Motion (#225): the global CSS reduced-motion rule collapses CSS
    // transitions, but it cannot touch the inline transforms framer-motion
    // writes from JS — its own default is `reducedMotion: 'never'`. Measured
    // before this wrapper: with prefers-reduced-motion: reduce, MobileNavbar
    // still travelled 0→120px through 39 distinct transform values. One
    // provider covers every motion component, present and future.
    <MotionConfig reducedMotion='user'>
      {/* The delay and the skip-delay window live on the atom; a subtree that
          needs a different one nests its own provider. */}
      <TooltipProvider>
        <div className='app-root h-screen flex flex-col'>
          <SidebarProvider defaultOpen={!isMobile}>
            {!isMobile && !isLandingPage && !isGamePage && <AppSidebar />}
            <SidebarInset>
              <main
                ref={mainRef}
                // What the router scrolls (App.tsx).
                data-scroll-restoration-id='page'
                className={`flex-1 bg-background ${isMobile && isMapPage ? 'overflow-hidden' : 'overflow-y-auto'}`}
              >
                <div
                  className={
                    isMobile && isMapPage
                      ? 'h-full bg-background'
                      : `bg-background ${isLandingPage || isGamePage ? '' : 'p-4'} ${isMobile && !isGamePage ? 'mobile-navbar-spacing' : ''}`
                  }
                >
                  {/* Mobile pages get extra bottom padding to account for fixed navbar */}
                  <Outlet />
                </div>
              </main>
            </SidebarInset>
          </SidebarProvider>
          {isMobile && !isGamePage && <MobileNavbar hidden={hideNavbar} />}
          {!isMobile && !isGamePage && (
            <FloatingLanguageSwitcher onBand={isMapPage} />
          )}
        </div>
      </TooltipProvider>
    </MotionConfig>
  );
}
