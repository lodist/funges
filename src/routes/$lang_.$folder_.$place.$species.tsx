import { createFileRoute, notFound } from '@tanstack/react-router';
import SeasonAtlasPage from '@/pages/SeasonAtlasPage';
import { pathLanguage, seasonOfPath } from '@/lib/seo-pages';

// A country's season page in its own language, in its words
// (/de/saison/deutschland/steinpilz/): the path sets the language.
export const Route = createFileRoute('/$lang_/$folder_/$place/$species')({
  beforeLoad: ({ location }) => {
    if (!pathLanguage(location.pathname) || !seasonOfPath(location.pathname))
      throw notFound();
  },
  component: SeasonAtlasPage,
});
