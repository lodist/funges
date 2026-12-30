import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@/i18n';
import i18n from '@/i18n';
import { SpotDialog, type SpotTarget } from '@/components/SpotDialog';
import { reset, saveSpot, spots } from '@/lib/spots';

vi.mock('@/lib/spot-photos', () => ({
  shrinkPhoto: async (file: File) => {
    if (file.name === 'broken.jpg') throw new Error('unreadable');
    return new Blob(['small'], { type: 'image/jpeg' });
  },
  putPhoto: async () => {},
  readPhoto: async () => null,
  removePhotos: async () => {},
}));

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

const today = new Date().toLocaleDateString('sv');
const search = async (text: string) => {
  await userEvent.click(screen.getByRole('button', { name: /Add a species/ }));
  await userEvent.type(screen.getByRole('textbox', { name: /own name/ }), text);
};

describe('the spot form', () => {
  it('saves a place found today, before anyone knows what grows there', async () => {
    show({ lat: 46.2, lon: 9 });
    await userEvent.click(save());
    expect(spots()).toMatchObject([
      { lat: 46.2, lon: 9, species: null, found: today },
    ]);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('takes one listed species and another day', async () => {
    show({ lat: 46.2, lon: 9 });
    await search('boletus edulis');
    await userEvent.click(
      screen.getAllByRole('button', { name: /Boletus edulis/i })[0]
    );
    const day = screen.getByLabelText('Found on');
    expect(day).toHaveValue(today);
    fireEvent.change(day, { target: { value: '2026-10-03' } });
    await userEvent.click(save());
    expect(spots()).toMatchObject([
      { species: { id: 'mushroom' }, found: '2026-10-03' },
    ]);
  });

  it('keeps a typed name as a note, never as a species', async () => {
    show({ lat: 46.2, lon: 9 });
    await search('Orange thing{Enter}');
    expect(screen.getByText('Orange thing')).toBeInTheDocument();
    await userEvent.click(save());
    expect(spots()[0].species).toEqual({ name: 'Orange thing' });
  });

  it('keeps the note while the species is chosen, and Escape goes back', async () => {
    show({ lat: 46.2, lon: 9 });
    await userEvent.type(screen.getByLabelText('Note'), 'By the oak');
    await search('x');
    await userEvent.keyboard('{Escape}');
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Note')).toHaveValue('By the oak');
  });

  it('can go back to not knowing', async () => {
    const spot = await saveSpot({
      lat: 1,
      lon: 2,
      species: { id: 'mushroom' },
      found: '2026-10-03',
      note: '',
    });
    show({ spot });
    await userEvent.click(screen.getByRole('button', { name: /Change/ }));
    await userEvent.click(
      screen.getByRole('button', { name: "I don't know yet" })
    );
    await userEvent.click(save());
    expect(spots()).toMatchObject([{ species: null, found: '2026-10-03' }]);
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
    await userEvent.click(save());
    expect(spots()).toMatchObject([{ lat: 46.2, found: today }]);
  });

  it('takes a photo along, and says when it cannot be read', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:photo');
    URL.revokeObjectURL = vi.fn();
    show({ lat: 46.2, lon: 9 });
    const file = (name: string) =>
      new File(['x'], name, { type: 'image/jpeg' });
    const gallery = screen.getByTestId('spot-gallery');
    await userEvent.upload(gallery, file('broken.jpg'));
    expect(screen.getByRole('alert')).toHaveTextContent(/can't be read/);
    await userEvent.upload(gallery, file('good.jpg'));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(
      await screen.findByRole('button', { name: 'Remove this photo' })
    ).toBeInTheDocument();
    await userEvent.click(save());
    expect(spots()[0].photo).toEqual(expect.any(String));
  });

  it('asks before it deletes', async () => {
    const spot = await saveSpot({
      lat: 1,
      lon: 2,
      species: null,
      found: today,
      note: '',
    });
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
