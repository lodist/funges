const CYRILLIC: Record<string, string> = { mm: 'мм', 'm/s': 'м/с', hPa: 'гПа' };

/** A unit as it stands after a figure, in the reader's own script. */
export const unitIn = (unit: string, language: string): string =>
  language.startsWith('ru')
    ? unit.replace(/mm|m\/s|hPa/, latin => CYRILLIC[latin])
    : unit;
