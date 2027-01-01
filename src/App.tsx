import { RouterProvider, createRouter } from '@tanstack/react-router';
import { routeTree } from './routeTree.gen';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ReactQueryDevtools } from '@tanstack/react-query-devtools';
import { ThemeProvider } from '@/components/theme-provider';
import { OfflineIndicator } from '@/components/OfflineIndicator';
import { useTranslation } from 'react-i18next';
import { useEffect } from 'react';
import './i18n';
import { useDailySpeciesRefresh } from '@/hooks/use-daily-species-refresh';
import { shouldShowOfflineFeatures } from '@/lib/feature-flags';
import { reloadIntoUpdate } from '@/lib/pwa';
import { pathLanguage } from '@/lib/seo-pages';

// Create a client
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5, // 5 minutes
    },
  },
});

// Create a new router instance
const router = createRouter({
  routeTree,
  context: {
    queryClient,
  },
  defaultPreload: 'intent',
  // Since we're using React Query, we don't want to call
  // your query loaders on the server. We'll let React Query
  // handle the data fetching on the client instead.
  defaultPreloadStaleTime: 0,
  basepath: import.meta.env.BASE_URL || '/',
  // A link keeps its address as written: the site's own pages end in a slash,
  // and without it a new tab or a search engine is redirected first.
  trailingSlash: 'preserve',
  // Pages scroll inside the root <main>, not in the window: a new one opens
  // at its top, and Back returns to where it was left.
  scrollRestoration: true,
  scrollToTopSelectors: ['[data-scroll-restoration-id="page"]'],
  defaultNotFoundComponent: NotFound,
});

function NotFound() {
  const { t } = useTranslation('common');
  useEffect(() => void reloadIntoUpdate(), []);
  return <p className='p-4'>{t('errors.notFound')}</p>;
}

function App() {
  const { i18n } = useTranslation('common');
  useDailySpeciesRefresh();

  useEffect(() => {
    // Set default language; a /de/… page is German (/fr/… French…), and
    // stays the choice.
    const fromPath = pathLanguage(window.location.pathname);
    if (fromPath) localStorage.setItem('language', fromPath);
    const savedLanguage = localStorage.getItem('language') || 'en';
    i18n.changeLanguage(savedLanguage);
  }, [i18n]);

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <RouterProvider router={router} />
        {shouldShowOfflineFeatures && <OfflineIndicator />}
        <ReactQueryDevtools initialIsOpen={false} />
      </ThemeProvider>
    </QueryClientProvider>
  );
}

export default App;
