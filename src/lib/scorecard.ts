import { useEffect, useState } from 'react';

/**
 * How today's forecast did on 2026 mushroom finds, built by
 * scripts/build_scorecard.py: per mushroom and for all of them, how often at
 * the same spot a day in its season scored above a day out of season (`auc`),
 * on how many finds and spots; and how often it rated the find's spot higher
 * that day than another spot where people found mushrooms (`place`).
 */
export interface SeasonTally {
  finds: number;
  auc: number;
}

export interface Tally {
  finds: number;
  place: number;
}

export interface AreaScorecard extends Tally {
  species: Record<string, Tally>;
}

export type Continent = 'EU' | 'US';

export interface Scorecard {
  updated_at: string;
  season: {
    since: string;
    until: string;
    spots: number;
    all: SeasonTally;
    species: Record<string, SeasonTally>;
  } | null;
  place?: {
    since: string;
    until: string;
    /** Every region together. */
    all: AreaScorecard | null;
    continents: Partial<Record<Continent, AreaScorecard>>;
    /** The finds after everything the forecast learned from. */
    unseen: (Tally & { since: string }) | null;
    /** Season atlas places (country or US state id) with enough finds. */
    places?: Record<string, Tally>;
  };
}

/** A coin toss: one of two days (or spots) picked blindly is the right one
 *  half the time. */
export const CHANCE = 0.5;

const SCORECARD_URL = `${import.meta.env.BASE_URL}data/scorecard.json`;

let request: Promise<Scorecard | null> | null = null;

// ponytail: fetched once per session; a missing or broken file hides the lines.
export function loadScorecard(): Promise<Scorecard | null> {
  request ??= fetch(SCORECARD_URL)
    .then(response => (response.ok ? response.json() : null))
    .then((card: Scorecard | null) => (card?.season ? card : null))
    .catch(() => null);
  return request;
}

/** undefined while it loads, null when it could not be read. */
export function useScorecard(): Scorecard | null | undefined {
  const [card, setCard] = useState<Scorecard | null>();
  useEffect(() => {
    let live = true;
    loadScorecard().then(loaded => {
      if (live) setCard(loaded);
    });
    return () => {
      live = false;
    };
  }, []);
  return card;
}

/** A share as "times in 10", the way the landing and the sheet say it. At most
 *  9: "10 times in 10" reads as always, and 98.7% is not always. */
export const timesInTen = (share: number): number =>
  Math.min(9, Math.round(share * 10));

export function formatShare(share: number, language: string): string {
  return new Intl.NumberFormat(language, {
    style: 'percent',
    maximumFractionDigits: 0,
  }).format(share);
}

/** "October 5", never split across lines; `short` for tight labels. */
export function formatDay(
  iso: string,
  language: string,
  month: 'long' | 'short' = 'long'
): string {
  return new Intl.DateTimeFormat(language, { day: 'numeric', month })
    .format(new Date(`${iso}T12:00:00`))
    .replace(/ /g, ' ');
}
