import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import '@/i18n';
import { PlanDialog } from '@/components/PlanDialog';

const LIKES = 'Pick what you like';

function Plan({ likes: first, onReset }: { likes: string[]; onReset(): void }) {
  const [likes, setLikes] = useState(first);
  return (
    <PlanDialog
      open
      onClose={() => {}}
      ahead={0}
      months={[]}
      onAhead={() => {}}
      style={likes.length ? 'likes' : 'mixed'}
      onLikes={() => {}}
      onReset={
        likes.length
          ? () => {
              setLikes([]);
              onReset();
            }
          : undefined
      }
      onStyle={() => {}}
    />
  );
}

describe('"Plan it for me"', () => {
  it('resets what they like, and stays open on that row', async () => {
    const onReset = vi.fn();
    render(<Plan likes={['tomato']} onReset={onReset} />);
    const reset = await screen.findByRole('button', {
      name: `Reset ${LIKES}`,
    });
    await userEvent.click(reset);
    expect(onReset).toHaveBeenCalledOnce();
    expect(screen.queryByRole('button', { name: /^Reset/ })).toBeNull();
    const row = screen.getByRole('button', { name: LIKES });
    expect(document.activeElement).toBe(row);
    expect(row.getAttribute('aria-current')).toBeNull();
  });

  it('has nothing to reset before anything is picked', async () => {
    render(<Plan likes={[]} onReset={() => {}} />);
    await screen.findByRole('button', { name: LIKES });
    expect(screen.queryByRole('button', { name: /^Reset/ })).toBeNull();
  });
});
