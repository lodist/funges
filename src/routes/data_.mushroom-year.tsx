import { createFileRoute } from '@tanstack/react-router';
// zod's mini build: the same checks, a fraction of the entry chunk.
import * as z from 'zod/mini';
import MushroomYearPage from '@/pages/MushroomYearPage';

// Outside /data (the trailing underscore): DataPage renders no outlet.
export const Route = createFileRoute('/data_/mushroom-year')({
  component: MushroomYearPage,
  validateSearch: z.object({ place: z.optional(z.string()) }),
});
