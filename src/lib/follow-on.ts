/**
 * What follows each harvest: the crops planned to go into a spot one after
 * the other (Section.next), so a bed is not left empty once its first crop is
 * out. Only the crops are kept, chosen by Huerta or by the gardener; their
 * days are worked out from when the crop before leaves the bed, as the growth
 * model has it, so a late sowing or a warm summer moves them along.
 */
import { CROPS, type CropNeeds } from '@/lib/huerta';
import {
  fate,
  growAt,
  readyDay,
  type Grow,
  type Place,
} from '@/lib/garden-week';
import {
  adjacent,
  clash,
  COMMON,
  cropsOf,
  familyOf,
  goesInOn,
  nextYear,
  pastAt,
  PICKED,
  shades,
  sunNeed,
  wishes,
  type Grown,
  type Plan,
  type PlanStyle,
  type Section,
  type SunAt,
} from '@/lib/planner';
import { leafOf, season, sunlight } from '@/lib/sun';

const CROP = Object.fromEntries(CROPS.map(c => [c.id, c]));

/** A crop's time in a spot. */
export interface Round {
  crop: string;
  /** The day it goes in, or went in. */
  from: string;
  /** The day the spot is free again; null: it stays, or that is not known. */
  free: string | null;
}

/** What the days are worked out from. */
export interface Course {
  today: string;
  needs: Record<string, CropNeeds>;
  /** How crops grow in the garden (growIn). */
  grow: Grow;
  place: Place;
  /** Whether a crop put in on a day is ready before the cold ends it. */
  lives: (crop: string, day: string) => boolean;
}

/** Crops lifted or cut at once are out of the bed within three weeks of being
 *  ready, though they would keep in the ground for longer. */
// ponytail: a round figure, time to eat or store a bed's worth; not a fitted
// one. Crops picked over weeks, flowers and what stands through the winter
// (leeks, parsnips) keep their bed to their last day.
const LIFT_DAYS = 21;

const addDays = (day: string, n: number) =>
  new Date(Date.parse(`${day}T12:00:00Z`) + n * 864e5)
    .toISOString()
    .slice(0, 10);
const days = (from: string, to: string) =>
  Math.round((Date.parse(to) - Date.parse(from)) / 864e5);
const earliest = (...all: (string | undefined)[]) =>
  all.filter((day): day is string => Boolean(day)).sort()[0];

/** The day a crop that goes in on `from` leaves its spot free: its harvest
 *  over, or lost; null for one that stays, or when that is not known. */
export function freeOn(
  id: string,
  need: CropNeeds | undefined,
  grow: Grow,
  from: string,
  place: Place
): string | null {
  const crop = CROP[id];
  if (!crop || crop.note || !need?.days) return null;
  const dies = fate(id, need, from, place)?.day;
  const ready = readyDay(id, need, grow, from, dies);
  if (!ready) return dies ?? null;
  const last = grow.model?.(id, from)?.end;
  const stands =
    PICKED.has(id) ||
    crop.kind === 'flower' ||
    place.year?.bio?.[id]?.end === 'winter';
  const lifted = addDays(ready, LIFT_DAYS);
  return addDays(earliest(stands ? (last ?? lifted) : lifted, last!, dies), 1);
}

/** What is planned to follow a section's crop; none when it was planned for
 *  another crop here. */
export const nextOf = (s: Section) =>
  s.crop && s.next?.after === s.crop ? s.next : undefined;

/** The day a crop can go in from `from` on: the place's calendar holds the
 *  month, and it lives from then; null without the calendar. */
export const goesIn = (id: string, from: string, c: Course) =>
  goesInOn(id, 0, from, undefined, c.place.year, day => c.lives(id, day));

/** A spot's crops with their days: the one in it (or planned for it), then
 *  those that follow. */
export function rounds(s: Section, c: Course): Round[] {
  if (!s.crop) return [];
  const grow = growAt(c.grow, s);
  const round = (crop: string, from: string): Round => ({
    crop,
    from,
    free: freeOn(crop, c.needs[crop], grow, from, c.place),
  });
  const start = s.planted ?? (s.sow && s.sow > c.today ? s.sow : c.today);
  const out = [round(s.crop, start)];
  for (const crop of nextOf(s)?.crops ?? []) {
    const { free } = out[out.length - 1];
    const from = free && goesIn(crop, free > c.today ? free : c.today, c);
    if (!from) break;
    out.push(round(crop, from));
  }
  return out;
}

/** As many crops after the first, at most: a year of quick ones. */
const MAX_NEXT = 3;
// What is weighed against the days a spot would wait for a crop, in days.
// ponytail: round figures, set by reading a year of plans for Madrid and
// Munich (funges-lab qa/huerta-follow-on-2026-12-28), not fitted.
const AGAIN = 14; // the crop is planned elsewhere already, each time
const SMALL = 6; // in a garden of up to this many sections
const LIKED = 21; // the gardener likes it
const MISSING = 30; // and it has no place yet
const TURN = 7; // its family is the one to follow (nextYear)
const KIN = 6; // another of its family is planned, each time
const EVERYDAY = 10; // most kitchen gardens grow it
const BED = 10; // its family goes into the rest of the bed then

const LATE = 14; // it would go in in the last month it can
/** A crop that holds the spot for longer than this went in at the wrong end of
 *  its season: onions sown in May are lifted in August of the year after. */
const LONGEST = 330;
const common = new Set(COMMON);

/** What has to rest from its own ground: a crop's family; a herb or a flower
 *  only itself, as those are no one family. */
const kinOf = (id: string) => {
  const family = familyOf(id);
  return !family || family === 'herbs' || family === 'flowers' ? id : family;
};

/** The family that does best after a crop (nextYear). */
const AFTER: Partial<Record<string, string>> = {
  cabbage: 'brassicas',
  roots: 'leaves',
  alliums: 'alliums',
  legumes: 'legumes',
};

/** The sections `ids` with what follows them planned on, until `until`: after
 *  what is kept for them already, and unless the gardener wants no more. Each
 *  crop goes in as soon as the spot is free and the place allows, from another
 *  family than any that grew there in the year before, with the sun it needs,
 *  and beside none it is to be kept apart from while both are in the ground.
 *  As "Plan it for me", from the style's crops or those the gardener likes,
 *  and never a green manure or one that stays (unless it is liked), but for
 *  a flower garden's spring bulbs. */
export function followOn(
  sections: Section[],
  ids: number[],
  course: Course,
  {
    style,
    likes = [],
    north = 0,
    sun,
    past,
    until,
  }: {
    style?: PlanStyle;
    likes?: string[];
    north?: number;
    sun?: SunAt;
    past?: Grown[];
    until: string;
  }
): Section[] {
  const open = ids.filter(i => sections[i]?.crop && !nextOf(sections[i])?.stop);
  if (!open.length) return sections;
  const { today, needs, place, lives } = course;
  const all = sections.map(s => rounds(s, course));
  const near = new Map(
    open.map(i => [
      i,
      sections.flatMap((t, j) => (adjacent(sections[i], t) ? [j] : [])),
    ])
  );
  const used = new Map<string, number>();
  // Each crop, and each family, by how often it is planned.
  const count = (crop: string) => {
    for (const key of [crop, `family ${familyOf(crop)}`])
      used.set(key, (used.get(key) ?? 0) + 1);
  };
  all.flat().forEach(r => count(r.crop));
  const liked = new Set(likes);
  const pool = [...new Set([...likes, ...cropsOf(style)])].filter(id => {
    const crop = CROP[id];
    return (
      crop &&
      (liked.has(id) ||
        (crop.kind !== 'cover' &&
          (!crop.note ||
            (style === 'herbsFlowers' && crop.note === 'spring_flowers'))))
    );
  });

  // A big garden grows more of each crop.
  const size = Math.max(1, sections.length / SMALL);

  // The crop that goes into section `i` from `from` on.
  const choose = (i: number, from: string): Round | null => {
    const s = sections[i];
    const mine = all[i];
    const yearAgo = addDays(from, -365);
    const grew = new Set(
      [
        ...mine.map(r => r.crop),
        ...pastAt(past, s)
          .filter(g => g.ended >= yearAgo)
          .map(g => g.crop),
      ].map(kinOf)
    );
    const turn = AFTER[nextYear(mine[mine.length - 1].crop)];
    const beside = near.get(i)!.flatMap(j => all[j].map(r => ({ j, r })));
    // What goes into the rest of the bed after its first crops.
    const bed = new Set(
      all.flatMap((rs, j) =>
        j !== i && sections[j].bed === s.bed
          ? rs.slice(1).map(r => familyOf(r.crop))
          : []
      )
    );
    const late = (id: string, day: string) => {
      const sow = place.year?.crops[id]?.sow ?? 0;
      return !((sow >> (Number(day.slice(5, 7)) % 12)) & 1);
    };
    const cost = (id: string, day: string) =>
      days(from, day) +
      (late(id, day) ? LATE : 0) +
      (AGAIN * (used.get(id) ?? 0) +
        KIN * (used.get(`family ${familyOf(id)}`) ?? 0)) /
        size -
      (common.has(id) ? EVERYDAY : 0) -
      (liked.has(id) ? LIKED + (used.has(id) ? 0 : MISSING) : 0) -
      (turn && familyOf(id) === turn ? TURN : 0) -
      (bed.has(familyOf(id)) ? BED : 0);
    // Cheapest first by the calendar alone, which only the days a crop lives
    // from can add to: most are never grown.
    const order = pool
      .filter(id => !grew.has(kinOf(id)) && !(CROP[id].note && used.has(id)))
      .flatMap(id => {
        const day = goesInOn(id, 0, from, undefined, place.year);
        return day && day < until ? [{ id, least: cost(id, day) }] : [];
      })
      .sort((a, z) => a.least - z.least);
    let best: { round: Round; cost: number } | null = null;
    for (const { id, least } of order) {
      if (best && least >= best.cost) break;
      const day = goesIn(id, from, course);
      if (!day || day >= until || !lives(id, day)) continue;
      const now = cost(id, day);
      if (best && now >= best.cost) continue;
      const at = { ...s, crop: id, planted: undefined, sow: day };
      if (sun && sunNeed(id) > (sun(at) ?? Infinity) + 1e-9) continue;
      const free = freeOn(id, needs[id], growAt(course.grow, s), day, place);
      if (free && days(day, free) > LONGEST) continue;
      const apart = beside.some(
        ({ j, r }) =>
          (!r.free || r.free > day) &&
          (!free || r.from < free) &&
          (clash(id, r.crop) ||
            shades(at, { ...sections[j], crop: r.crop }, north))
      );
      if (!apart) best = { round: { crop: id, from: day, free }, cost: now };
    }
    return best?.round ?? null;
  };

  // A round at a time over the garden, so each spot knows what stands beside
  // it by then.
  for (let k = 1; k <= MAX_NEXT; k++)
    for (const i of open) {
      if (all[i].length !== k) continue;
      const { free } = all[i][k - 1];
      if (!free || free >= until) continue;
      const round = choose(i, free > today ? free : today);
      if (!round) continue;
      all[i].push(round);
      count(round.crop);
    }
  return sections.map((s, i) =>
    open.includes(i) && all[i].length > 1
      ? {
          ...s,
          next: { after: s.crop!, crops: all[i].slice(1).map(r => r.crop) },
        }
      : s
  );
}

/** The plan with what follows each crop planned for the year from its day:
 *  where nothing is yet, and on from what is there in the sections `again`.
 *  The same plan when there is nothing to add. */
export function followed(
  plan: Plan,
  course: Course,
  again: number[] = []
): Plan {
  const ids = plan.sections.flatMap((s, i) =>
    s.crop &&
    !nextOf(s)?.stop &&
    (!nextOf(s)?.crops.length || again.includes(i))
      ? [i]
      : []
  );
  if (!ids.length) return plan;
  const { garden } = plan;
  const { temps, lat } = course.place.year ?? {};
  const light = sunlight(garden, lat ?? 45, leafOf(temps));
  const grows = temps ? (m: number) => temps[m] > 5 : undefined;
  const from = plan.from && plan.from > course.today ? plan.from : course.today;
  return {
    ...plan,
    sections: followOn(plan.sections, ids, course, {
      ...wishes(garden),
      north: garden.north,
      sun: light ? s => season(light, s, s.sow ?? from, grows) : undefined,
      past: plan.past,
      until: addDays(from, 365),
    }),
  };
}

/** The gardener's own choice for the `k`th crop after a section's (0: the
 *  next one), those before it kept and those after it dropped; null: nothing
 *  goes in from there on. */
export const follow = (s: Section, k: number, crop: string | null): Section => {
  const crops = (nextOf(s)?.crops ?? []).slice(0, k);
  return {
    ...s,
    next: crop
      ? { after: s.crop!, crops: [...crops, crop] }
      : { after: s.crop!, crops, stop: true },
  };
};

/** A crop that goes in within this many days is worth holding a bed for. */
const HOLD_DAYS = 56;

/** The sections `ids`, just taken out or never put in, planned again: each
 *  that was in the ground takes the crop planned to follow it, on the `day`
 *  that goes in now. One that would have to wait too long (its time went by
 *  while the harvest took longer) lets what goes in now have the bed first,
 *  as `fill` plans it. A bed the gardener wants empty stays empty. `before`:
 *  the plan with the crops still in. */
export function takeOver(
  before: Plan,
  after: Plan,
  ids: number[],
  day: (crop: string) => string | null,
  fill: (sections: Section[], only: number[]) => Section[],
  today: string
): Section[] {
  const waiting = new Map(
    ids.flatMap(i => {
      const s = before.sections[i];
      const next = s.planted ? nextOf(s) : undefined;
      return next ? [[i, next] as const] : [];
    })
  );
  // The next crop into its bed, those after it still to follow.
  const enter = (s: Section, i: number, by?: string): Section | null => {
    const next = waiting.get(i);
    const crop = next?.crops[0];
    const sow = crop && day(crop);
    if (!sow || (by && sow > by)) return null;
    return {
      ...s,
      crop,
      sow,
      planted: undefined,
      next: { ...next, after: crop, crops: next.crops.slice(1) },
    };
  };
  const soon = addDays(today, HOLD_DAYS);
  const open = new Set(ids);
  const placed = after.sections.map((s, i) => {
    if (!open.has(i)) return s;
    const next = waiting.get(i);
    if (next?.stop && !next.crops.length) {
      open.delete(i);
      return s;
    }
    const taken = enter(s, i, soon);
    if (taken) open.delete(i);
    return taken ?? s;
  });
  return fill(placed, [...open]).map((s, i) => {
    const next = open.has(i) ? waiting.get(i) : undefined;
    if (!next?.crops.length) return s;
    return s.crop
      ? { ...s, next: { ...next, after: s.crop } }
      : (enter(s, i) ?? s);
  });
}
