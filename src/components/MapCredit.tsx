import { cn } from '@/lib/utils';

/** The basemap's source, a name in every language. */
const OSM = '© OpenStreetMap';

/** The credit OpenStreetMap's licence (ODbL) asks for wherever its data is
 *  drawn, also from our own servers. As small as it can be and still be read
 *  on any map theme. */
export const MapCredit = ({ className }: { className?: string }) => (
  <a
    href='https://www.openstreetmap.org/copyright'
    target='_blank'
    rel='noopener noreferrer'
    className={cn(
      // The larger press area grows away from the dock.
      'focus-ring absolute rounded-sm bg-background/70 px-1 text-[0.625rem] leading-4 font-normal whitespace-nowrap text-foreground before:absolute before:-inset-x-2 before:-top-4 before:bottom-0 hover:text-foreground hover:underline',
      className
    )}
  >
    {OSM}
  </a>
);
