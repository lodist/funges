import { createFileRoute } from '@tanstack/react-router';
import SpotsPage from '@/pages/SpotsPage';

export const Route = createFileRoute('/spots')({
  component: SpotsPage,
});
