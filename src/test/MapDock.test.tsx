import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '@/i18n';
import MapDock from '@/components/MapDock';

afterEach(cleanup);

const days = () => screen.queryByRole('group', { name: 'Forecast' });

describe('MapDock', () => {
  it('is the forecast’s dock, without a switch, where there is no habitat map', () => {
    render(<MapDock />);
    expect(days()).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Map view' })).toBeNull();
  });

  it('switches to the habitat', () => {
    const onViewChange = vi.fn();
    render(<MapDock view='forecast' onViewChange={onViewChange} />);
    expect(screen.getByRole('button', { name: 'Forecast' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    fireEvent.click(screen.getByRole('button', { name: 'Habitat' }));
    expect(onViewChange).toHaveBeenCalledWith('habitat');
  });

  it('has no days in the habitat view, and says how to read it', () => {
    render(<MapDock view='habitat' note={'How to read it'} />);
    expect(days()).toBeNull();
    expect(screen.queryByRole('slider')).toBeNull();
    expect(screen.getByText('How to read it')).toBeInTheDocument();
  });
});
