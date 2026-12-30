import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@/i18n';
import i18n from '@/i18n';
import { SpotDialog, type SpotTarget } from '@/components/SpotDialog';
import { reset, saveSpot, spots } from '@/lib/spots';

const onClose = vi.fn();
const show = (target: SpotTarget) =>
  render(<SpotDialog target={target} onClose={onClose} />);
const save = () => screen.getByRole('button', { name: 'Save spot' });

beforeEach(async () => {
  localStorage.clear();
  reset();
  onClose.mockClear();
  await i18n.changeLanguage('en');
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('the spot form', () => {
  it('saves a place before anyone knows what grows there', async () => {
    show({ lat: 46.2, lon: 9 });
    await userEvent.click(save());
    expect(spots()).toMatchObject([{ lat: 46.2, lon: 9, species: [] }]);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('takes a listed species, without a date for a place marked from afar', async () => {
    show({ lat: 46.2, lon: 9 });
    await userEvent.click(
      screen.getByRole('button', { name: 'Add a species' })
    );
    await userEvent.type(
      screen.getByRole('textbox', { name: /own name/ }),
      'boletus edulis'
    );
    await userEvent.click(
      screen.getAllByRole('button', { name: /Boletus edulis/i })[0]
    );
    await userEvent.click(save());
    expect(spots()[0].species).toEqual([{ id: expect.any(String), found: [] }]);
  });

  it('keeps a typed name as a note, never as a species', async () => {
    show({ lat: 46.2, lon: 9 });
    await userEvent.click(
      screen.getByRole('button', { name: 'Add a species' })
    );
    await userEvent.type(
      screen.getByRole('textbox', { name: /own name/ }),
      'Orange thing{Enter}'
    );
    expect(screen.getByText('Orange thing')).toBeInTheDocument();
    expect(spots()).toEqual([]); // Enter picked the name, not the whole form
    await userEvent.click(save());
    expect(spots()[0].species).toEqual([{ name: 'Orange thing', found: [] }]);
  });

  it('waits for the position, then takes the best one as found today', async () => {
    let answer: PositionCallback = () => {};
    const clearWatch = vi.fn();
    vi.stubGlobal('navigator', {
      ...navigator,
      language: 'en',
      geolocation: {
        watchPosition: (success: PositionCallback) => {
          answer = success;
          return 7;
        },
        clearWatch,
      },
    });
    const at = (latitude: number, accuracy: number) =>
      act(() =>
        answer({
          coords: { latitude, longitude: 9, accuracy },
        } as GeolocationPosition)
      );
    show({ here: true });
    expect(save()).toBeDisabled();
    at(46.1, 80);
    at(46.2, 8);
    expect(clearWatch).toHaveBeenCalledWith(7);
    at(46.9, 5); // too late, already good
    expect(screen.getByText('Accurate to about 8 m')).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', { name: 'Add a species' })
    );
    await userEvent.type(
      screen.getByRole('textbox', { name: /own name/ }),
      'Mine{Enter}'
    );
    await userEvent.click(save());
    const today = new Date().toLocaleDateString('sv');
    expect(spots()).toMatchObject([
      { lat: 46.2, species: [{ name: 'Mine', found: [today] }] },
    ]);
  });

  it('asks before it deletes', async () => {
    const spot = saveSpot({ lat: 1, lon: 2, name: 'A', note: '', species: [] });
    show({ spot });
    await userEvent.click(screen.getByRole('button', { name: 'Delete spot' }));
    expect(spots()).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: 'Delete spot' }));
    expect(spots()).toEqual([]);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('stays open and says so when the browser cannot keep it', async () => {
    show({ lat: 46.2, lon: 9 });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    await userEvent.click(save());
    expect(screen.getByRole('alert')).toHaveTextContent(/couldn't keep/);
    expect(onClose).not.toHaveBeenCalled();
  });
});
