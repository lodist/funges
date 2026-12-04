import { createFileRoute, notFound } from '@tanstack/react-router';
import SpeciesDetailPage from '@/pages/SpeciesDetailPage';
import { speciesOfPath } from '@/lib/seo-pages';

// A species page in English: /species/porcini/. The old one under its id
// (/species/mushroom/) moves on in the root route.
export const Route = createFileRoute('/species_/$id')({
  beforeLoad: ({ location }) => {
    if (!speciesOfPath(location.pathname)) throw notFound();
  },
  component: SpeciesDetailPage,
});
