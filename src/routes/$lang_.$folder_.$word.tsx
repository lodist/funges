import { createFileRoute, notFound } from '@tanstack/react-router';
import SpeciesDetailPage from '@/pages/SpeciesDetailPage';
import { pathLanguage, speciesOfPath } from '@/lib/seo-pages';

// A species page in another language, in its words (/de/arten/steinpilz/):
// the path sets the language. The old one under its id (/de/species/mushroom/)
// moves on in the root route.
export const Route = createFileRoute('/$lang_/$folder_/$word')({
  beforeLoad: ({ location }) => {
    if (!pathLanguage(location.pathname) || !speciesOfPath(location.pathname))
      throw notFound();
  },
  component: SpeciesDetailPage,
});
