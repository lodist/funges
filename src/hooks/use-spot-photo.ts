import { useEffect, useState } from 'react';
import { readPhoto } from '@/lib/spot-photos';

/** A photo's address for an <img>, by its id or from the photo itself.
 *  Undefined while it is read, null when there is none. */
export function useSpotPhoto(
  photo: string | Blob | undefined
): string | null | undefined {
  const [shown, setShown] = useState<{
    photo: string | Blob;
    url: string | null;
  }>();

  useEffect(() => {
    if (!photo) return;
    let live = true;
    let url: string | null = null;
    void (async () => {
      const blob =
        typeof photo === 'string'
          ? await readPhoto(photo).catch(() => null)
          : photo;
      if (!live) return;
      url = blob && URL.createObjectURL(blob);
      setShown({ photo, url });
    })();
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [photo]);

  if (!photo) return null;
  // Not the previous photo's: that address is already gone.
  return shown?.photo === photo ? shown.url : undefined;
}
