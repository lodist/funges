import type { ReactNode } from 'react';
import { LocateButton } from '@/components/LocateButton';
import { MapPinned } from '@/lib/icons';

interface ScopeHeaderProps {
  title: string;
  /** Where the page's scores come from: "North Europe", "Within 100 km of you". */
  scopeLabel?: string;
  /** The page's own action in place of "Use my location" (Huerta: its place),
   *  null for none. */
  action?: ReactNode;
}

/**
 * A page title over the place its scores come from, with "Use my location"
 * until the reader has shared one. In Season, Species and Recipes share it, so the
 * three headers stay one header.
 */
export function ScopeHeader({ title, scopeLabel, action }: ScopeHeaderProps) {
  return (
    <div className='flex flex-wrap items-end justify-between gap-x-8 gap-y-4'>
      <div className='max-w-3xl min-w-0'>
        <h1 className='text-3xl leading-tight font-semibold text-balance text-foreground sm:text-4xl'>
          {title}
        </h1>
        {scopeLabel ? (
          <p className='mt-3 flex items-center gap-2 text-sm font-medium text-foreground'>
            <MapPinned className='size-4 shrink-0 text-primary-text' />
            {scopeLabel}
          </p>
        ) : null}
      </div>
      {action !== undefined ? action : <LocateButton />}
    </div>
  );
}
