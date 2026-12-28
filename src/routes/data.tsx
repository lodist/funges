import { createFileRoute, redirect } from '@tanstack/react-router';
import DataPage from '@/pages/DataPage';
// zod's mini build: the same checks, a fraction of the entry chunk.
import * as z from 'zod/mini';

export const Route = createFileRoute('/data')({
  component: DataPage,
  validateSearch: z.object({
    region: z.optional(z.enum(['NE', 'SE', 'USE', 'USW', 'ANZ', 'RU'])),
  }),
  beforeLoad: ({ location }) => {
    // The test stood here before it had a page: old links still find it.
    if (location.hash === 'scorecard')
      throw redirect({ to: '/data/forecast-test', replace: true });
  },
});
