import { createFileRoute } from '@tanstack/react-router';
// zod's mini build: the same checks, a fraction of the entry chunk.
import * as z from 'zod/mini';
import LifetimePage from '@/pages/LifetimePage';

// Outside /data (the trailing underscore): DataPage renders no outlet. A
// result is a link: the town as the town list gave it, and the year.
export const Route = createFileRoute('/data_/since-you-were-born')({
  component: LifetimePage,
  validateSearch: z.object({
    town: z.optional(z.string()),
    lat: z.optional(z.number()),
    lon: z.optional(z.number()),
    year: z.optional(z.number()),
  }),
});
