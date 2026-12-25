import { createFileRoute } from '@tanstack/react-router';
import ForecastTestPage from '@/pages/ForecastTestPage';

// Outside /data (the trailing underscore): DataPage renders no outlet.
export const Route = createFileRoute('/data_/forecast-test')({
  component: ForecastTestPage,
});
