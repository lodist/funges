/**
 * What the last days' weather means for foraging in a region, in words: the
 * "Right now" report's verdict, its sentences and its one number. Pure, so the
 * page only draws; the strings are the common namespace's `data.narrative.*`.
 */
import type {
  ForagingRow,
  PlaceName,
  RainHotspot,
  ZoneSpread,
} from '@/lib/data';

/** The headline the weather earns; `reports:now.verdict.<verdict>`. */
export type Verdict =
  | 'freezing'
  | 'tooWarm'
  | 'flush'
  | 'aligned'
  | 'rainScarce'
  | 'tooCool'
  | 'tooHot'
  | 'dryAir'
  | 'good'
  | 'slow';

/** `data.narrative.<key>` in the reader's language. */
export type Say = (key: string, vars?: Record<string, unknown>) => string;

export interface TopSpecies {
  id: string;
  name: string;
  category?: string;
  score: number;
}

export interface Conditions {
  verdict: Verdict;
  /** The verdict in a sentence, with its figures. */
  lead: string;
  sentences: string[];
  /** Days since at least a tenth of the area got a soaking rain; null when
   *  none is on record. */
  soakedDaysAgo: number | null;
  /** The window's mean rain, mm, and the days it covers. */
  rain: number;
  days: number;
  wettest: { mm: number; place?: string } | null;
}

/** A day this wet soaks the ground, mm. */
export const SOAKING_MM = 8;
/** Mushrooms tend to follow a soaking rain by this many days: the forecast's
 *  own rain-first window. */
export const FLUSH_DAYS: readonly [number, number] = [7, 10];
const MIN_PRECIP = 1.5;

const mean = (values: (number | undefined)[]): number | null => {
  const known = values.filter((v): v is number => v != null);
  return known.length ? known.reduce((a, b) => a + b, 0) / known.length : null;
};

/** The rain that reached at least a tenth of the area: a wide area's mean
 *  rarely shows a soaking rain. */
const reached = (row: ForagingRow) => row.precip_p90 ?? row.precip_mm ?? 0;

export function daysSinceSoaking(history: ForagingRow[]): number | null {
  const ago = [...history].reverse().findIndex(r => reached(r) >= SOAKING_MM);
  return ago === -1 ? null : ago;
}

/** The species with the best scores that day, group layers left out: they take
 *  their score from their members, so both would list one find twice. */
export function topSpecies(
  row: ForagingRow | undefined,
  species: {
    id: string;
    name: string;
    category?: string;
    compositeOf?: unknown;
  }[],
  count: number
): TopSpecies[] {
  const known = new Map(species.map(s => [s.id, s]));
  return Object.entries(row?.scores ?? {})
    .filter(([id, score]) => score > 0 && !known.get(id)?.compositeOf)
    .map(([id, score]) => ({
      id,
      name: known.get(id)?.name ?? id,
      category: known.get(id)?.category,
      score,
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, count);
}

export function describeConditions({
  history,
  forecast,
  days,
  spread,
  location,
  language,
  top,
  scores,
  say,
}: {
  /** The area's days up to today, oldest first. */
  history: ForagingRow[];
  forecast: ForagingRow[];
  /** The window the averages cover. The verdict always reads the last two
   *  weeks: a year's average would make "now" a season. */
  days: number;
  spread?: Record<string, ZoneSpread>;
  location: string;
  language: string;
  top: TopSpecies[];
  /** Today's scores of every species, group layers left out. */
  scores: number[];
  say: Say;
}): Conditions | null {
  const window = history.slice(-days);
  if (!window.length) return null;
  const lang = language.split('-')[0];

  // The window.
  const rain = window.reduce((sum, r) => sum + (r.precip_mm ?? 0), 0);
  // A wide area's mean over 1 mm needs rain almost everywhere; a day counts as
  // rainy when at least a tenth of the area got over 1 mm instead.
  const rainyDays = window.filter(r => reached(r) > 1).length;
  const temp = mean(window.map(r => r.temp_avg));
  const humidity = mean(window.map(r => r.humidity));
  const wind = mean(window.map(r => r.wind_ms));
  const win = spread?.[String(days)];
  // Only a spread wide enough to change what a forager would do.
  const range = (low?: number, high?: number, width = 0) =>
    low != null && high != null && high - low >= width
      ? { low: low.toFixed(0), high: high.toFixed(0) }
      : null;
  const tempRange = range(win?.temp_avg_p10, win?.temp_avg_p90, 3);
  const humidRange = range(win?.humidity_p10, win?.humidity_p90, 10);
  const windRange = range(win?.wind_ms_p10, win?.wind_ms_p90, 2);

  // Now: the last week's temperature and humidity, the last two weeks' rain.
  const last7 = history.slice(-7);
  const recentTemps = last7
    .map(r => r.temp_avg)
    .filter((v): v is number => v != null);
  const recentTemp = mean(recentTemps);
  const recentHumidity = mean(last7.map(r => r.humidity));
  const half = Math.max(1, Math.floor(recentTemps.length / 2));
  const drift =
    recentTemps.length >= 4
      ? (mean(recentTemps.slice(half)) ?? 0) -
        (mean(recentTemps.slice(0, half)) ?? 0)
      : 0;
  const trend = drift > 1.5 ? 'Warming' : drift < -1.5 ? 'Cooling' : null;
  const rain14 = history
    .slice(-14)
    .reduce((sum, r) => sum + (r.precip_mm ?? 0), 0);

  // The scoring's rain-first pattern: wet days 7-10 ago, the last four dry.
  const share = (rows: ForagingRow[], test: (mm: number) => boolean) =>
    rows.length
      ? rows.filter(r => test(r.precip_mm ?? 0)).length / rows.length
      : 0;
  const rainFirst =
    share(
      history.length >= 10 ? history.slice(-11, -7) : [],
      mm => mm >= MIN_PRECIP
    ) >= 0.5 &&
    share(
      history.length >= 5 ? history.slice(-5, -1) : [],
      mm => mm < MIN_PRECIP
    ) >= 0.75;

  const enoughRain = rain14 >= 20;
  const scarceRain = rain14 < 8;
  const tempOk = recentTemp != null && recentTemp >= 6 && recentTemp <= 22;
  const humidOk = recentHumidity != null && recentHumidity >= 65;

  // Words.
  const capitalise = (text: string) =>
    text.charAt(0).toLocaleUpperCase(lang) + text.slice(1);
  const placeName = (p: PlaceName) => p[lang] ?? p.en ?? p.name;
  const list = new Intl.ListFormat(lang, { type: 'conjunction' });
  const whereOf = (h: RainHotspot) =>
    h.places?.length
      ? say('whereAround', { places: list.format(h.places.map(placeName)) })
      : say(`where${(h.dir ?? 'c').toUpperCase()}`);
  const agoWords = (ago: number) =>
    ago <= 0
      ? say('today')
      : ago === 1
        ? say('yesterday')
        : say('daysAgo', { count: ago });
  const lastDate = history[history.length - 1].date;
  const hotspotVars = (h: RainHotspot) => ({
    where: whereOf(h),
    amount: h.rain_mm.toFixed(0),
    peakSuffix:
      h.rain_high >= 1.5 * h.rain_mm
        ? say('peakSuffix', { peak: h.rain_high.toFixed(0) })
        : '',
    when: agoWords(
      Math.round((Date.parse(lastDate) - Date.parse(h.peak_date)) / 864e5)
    ),
  });
  const byRain = (hotspots: RainHotspot[] = []) =>
    [...hotspots].sort((a, b) => b.rain_mm - a.rain_mm);

  const counts = new Map<string, number>();
  for (const s of top.slice(0, 5))
    counts.set(
      s.category ?? 'other',
      (counts.get(s.category ?? 'other') ?? 0) + 1
    );
  const lead = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
  const catLabel = lead ? say(`cat${capitalise(lead)}`) : null;
  const cat = (key: string) => (catLabel ? say(key, { catLabel }) : '');

  // The verdict.
  const wetSpot = byRain(spread?.['14']?.hotspots).find(h => h.rain_mm >= 20);
  const now = {
    location,
    cumRain: rain14.toFixed(0),
    temp: recentTemp?.toFixed(0),
    humidity: recentHumidity?.toFixed(0),
  };
  let verdict: Verdict;
  const sentences: string[] = [];
  let named: RainHotspot | undefined;
  if (recentTemp != null && recentTemp < 3) {
    verdict = 'freezing';
    sentences.push(say('freezing', now));
  } else if (recentTemp != null && recentTemp > 25) {
    verdict = 'tooWarm';
    sentences.push(say('tooWarm', now));
  } else if (tempOk && rainFirst && humidOk) {
    verdict = 'flush';
    sentences.push(
      say('flushPattern', { ...now, catSuffix: cat('catSuffixEspecially') })
    );
  } else if (tempOk && enoughRain && humidOk) {
    verdict = 'aligned';
    sentences.push(
      say('wellAligned', { ...now, catSuffix: cat('catSuffixLeading') })
    );
  } else if (tempOk && scarceRain) {
    verdict = 'rainScarce';
    named = wetSpot;
    sentences.push(
      wetSpot
        ? say('rainScarceHotspot', {
            ...now,
            where: capitalise(whereOf(wetSpot)),
            amount: wetSpot.rain_mm.toFixed(0),
          })
        : say('rainScarce', now)
    );
    if (wetSpot?.flush) sentences.push(say('hotspotFlush'));
  } else if (!tempOk && enoughRain && recentTemp != null) {
    verdict = recentTemp < 6 ? 'tooCool' : 'tooHot';
    sentences.push(say('rainOkTempWrong', now));
  } else if (tempOk && enoughRain) {
    verdict = 'dryAir';
    sentences.push(say('rainOkHumidLow', now));
  } else if ((top[0]?.score ?? 0) >= 7) {
    verdict = 'good';
    sentences.push(
      say('goodConditions', {
        location,
        catSuffix: cat('catSuffixLeading'),
        topSpecies: top[0].name,
        topScore: top[0].score.toFixed(1),
      })
    );
  } else {
    verdict = 'slow';
    const missing = [
      scarceRain ? say('missingRain', now) : null,
      recentTemp != null && !tempOk ? say('missingTemp', now) : null,
      recentHumidity != null && !humidOk ? say('missingHumidity', now) : null,
    ].filter(Boolean);
    sentences.push(
      missing.length
        ? say('slowMissing', { location, missing: missing.join(', ') })
        : say('slowSeasonal', { location })
    );
  }
  const verdictSentences = sentences.splice(0);

  // The rain: where it fell, not only how much on average. The hotspot the
  // verdict already named is not repeated.
  // 1y covers fewer days while less than a year of history is stored.
  const daysLabel =
    window.length >= 365
      ? say('yearLabel')
      : say('daysLabel', { count: window.length });
  const [spot, nextSpot] = byRain(win?.hotspots).filter(h => h !== named);
  const median = win?.rain_p50 ?? 0;
  const perWeek = (rain * 7) / window.length;
  if (spot && median < 5) {
    sentences.push(
      // A median of 0 means at least half the area stayed dry.
      say(median < 0.5 ? 'rainPatchyDry' : 'rainPatchy', {
        daysLabel,
        location,
        p50: median.toFixed(1),
        ...hotspotVars(spot),
      })
    );
  } else {
    sentences.push(
      rain > 3
        ? say('rainGood', {
            totalRain: rain.toFixed(1),
            rainDesc: say(
              perWeek > 50
                ? 'rainHeavy'
                : perWeek > 15
                  ? 'rainModerate'
                  : 'rainLight'
            ),
            rainyDaysStr: say('rainyDays', { count: rainyDays }),
            daysLabel,
          })
        : say('rainBare', { daysLabel, totalRain: rain.toFixed(1) })
    );
    if (spot) sentences.push(say('rainWettest', hotspotVars(spot)));
  }
  if (nextSpot)
    sentences.push(
      say('rainHotspotMore', {
        where: whereOf(nextSpot),
        amount: nextSpot.rain_mm.toFixed(0),
      })
    );

  if (temp != null)
    sentences.push(
      say('tempContext', {
        temp: temp.toFixed(1),
        tempDesc: say(
          temp > 22
            ? 'tempWarm'
            : temp > 12
              ? 'tempMild'
              : temp > 3
                ? 'tempCool'
                : 'tempCold'
        ),
        trendSuffix: trend
          ? say('trendSuffix', { trend: say(`trend${trend}`) })
          : '',
        tempRange: tempRange ? say('tempRange', tempRange) : '',
        humidSuffix:
          humidity != null
            ? say('humidSuffix', { humidity: humidity.toFixed(0) }) +
              (humidRange ? say('humidRange', humidRange) : '')
            : '',
      })
    );
  if (wind != null && wind > 4)
    sentences.push(
      say(wind > 8 ? 'windStrong' : 'windModerate', {
        wind: wind.toFixed(1),
        windRange: windRange ? say('windRange', windRange) : '',
      })
    );

  // What comes next: the forecast rows themselves.
  const ahead = forecast.filter(r => r.precip_mm != null);
  if (ahead.length) {
    const mm = ahead.reduce((sum, r) => sum + (r.precip_mm ?? 0), 0);
    const nextDays = say('nextDays', { count: ahead.length });
    sentences.push(
      mm > 3
        ? say('forecastRain', { rain: mm.toFixed(1), nextDays })
        : say('forecastDry', { nextDays })
    );
  }
  if (top.length) {
    const above = (level: number) => scores.filter(s => s >= level).length;
    sentences.push(
      say(
        above(5) >= 6
          ? 'diversityWide'
          : above(5) >= 3
            ? 'diversityGood'
            : above(3) >= 2
              ? 'diversityFew'
              : 'diversitySlim',
        { catSuffix: cat('catSuffixLeadingWay') }
      )
    );
  }

  const wettest = byRain(win?.hotspots)[0];
  return {
    verdict,
    lead: verdictSentences.join(' '),
    sentences,
    soakedDaysAgo: daysSinceSoaking(history),
    rain,
    days: window.length,
    wettest: wettest
      ? {
          mm: wettest.rain_mm,
          place: wettest.places?.[0] && placeName(wettest.places[0]),
        }
      : null,
  };
}
