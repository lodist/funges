import { useEffect, useRef, useState } from 'react';
import { MapPin } from '@/lib/icons';
import { drawRelief } from '@/lib/relief';
import { cn } from '@/lib/utils';

/** The land around a spot, for one that has no photo and no species yet: its
 *  hills in the brand's greens, the spot above the name. Decorative. */
export function SpotTerrain({
  lat,
  lon,
  className,
}: {
  lat: number;
  lon: number;
  className?: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [drawn, setDrawn] = useState(false);

  useEffect(() => {
    let live = true;
    void drawRelief(canvas.current!, lat, lon)
      .then(done => live && setDrawn(done))
      .catch(() => {}); // the plain green stays
    return () => {
      live = false;
    };
  }, [lat, lon]);

  return (
    <span
      aria-hidden='true'
      className={cn('block overflow-hidden bg-happy-700', className)}
    >
      <canvas
        ref={canvas}
        width={960}
        height={720}
        className={cn(
          'size-full object-cover object-[50%_38%] opacity-0 transition-opacity duration-slow ease-standard',
          drawn && 'opacity-100'
        )}
      />
      <span className='absolute top-[38%] left-1/2 grid size-9 -translate-1/2 @xl:size-12 place-items-center rounded-full bg-happy-50 dark:bg-happy-50 text-happy-900 elevation-floating'>
        <MapPin className='size-5' />
      </span>
    </span>
  );
}
