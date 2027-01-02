import { useTranslation } from 'react-i18next';
import { windowsLabel } from '@/lib/season-atlas';
import type { SpeciesSeason } from '@/lib/species-season';

/** A season in a few characters, in the page's language: "Apr–Jul". */
export function useSeasonLabel() {
  const { t, i18n } = useTranslation('common');
  return ({ windows }: SpeciesSeason): string =>
    windowsLabel(windows, i18n.language, (key, vars) => t(`data.${key}`, vars));
}
