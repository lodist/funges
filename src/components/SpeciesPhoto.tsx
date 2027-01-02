import { useState } from 'react';
import { cn } from '@/lib/utils';

/**
 * A photo on the band. Until it arrives there is only the green: no chip and no
 * emoji that the photo then replaces. The emoji is for a photo that cannot load,
 * offline for one, so the button does not stay empty.
 *
 * Give it a `key` where the species can change, or a failed photo's emoji stays
 * for the next one.
 */
export function SpeciesPhoto({
  src,
  emoji,
  className,
}: {
  src: string | null;
  emoji?: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  return (
    <span
      aria-hidden='true'
      className={cn(
        'flex flex-shrink-0 items-center justify-center overflow-hidden rounded-lg',
        className
      )}
    >
      {failed ? (
        emoji
      ) : (
        <img
          src={src ?? undefined}
          alt=''
          className='size-full object-cover'
          onError={() => setFailed(true)}
        />
      )}
    </span>
  );
}
