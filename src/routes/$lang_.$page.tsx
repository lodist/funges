import { lazy, Suspense } from 'react';
import { createFileRoute, notFound, useLocation } from '@tanstack/react-router';
import { terraPageOf } from '@/lib/seo-pages';
import { Route as MapRoute } from '@/routes/map';

// Terra's map and photo ID in another language, in its words (/de/pilzkarte,
// /it/riconoscere-funghi): the path sets the language. Each page loads on its
// own, as under its English route.
const PAGES = {
  map: lazy(() => import('@/pages/MapPage')),
  identify: lazy(() => import('@/pages/IdentifyPage')),
};

export const Route = createFileRoute('/$lang_/$page')({
  validateSearch: MapRoute.options.validateSearch,
  beforeLoad: ({ location }) => {
    if (!terraPageOf(location.pathname)) throw notFound();
  },
  component: function LocalTerraPage() {
    const Page = PAGES[terraPageOf(useLocation().pathname) ?? 'map'];
    return (
      <Suspense>
        <Page />
      </Suspense>
    );
  },
});
