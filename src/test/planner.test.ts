import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import type { CropNeeds, CropStatus } from '@/lib/huerta';
import type { PlaceYear } from '@/lib/huerta-wire';
import {
  adjacent,
  autoPlan,
  axisOf,
  endAs,
  finish,
  fit,
  fitSun,
  goesInOn,
  inMonth,
  joinSections,
  splitSections,
  withinLimits,
  MAX_LENGTH,
  MAX_WIDTH,
  layout,
  lengthen,
  merge,
  monthAhead,
  nextYear,
  northness,
  notes,
  partners,
  pastAt,
  ready,
  removeBed,
  reshape,
  restoreBed,
  shortOfSun,
  soonest,
  split,
  summary,
  tap,
  sunNeed,
  type Garden,
  type Plan,
  type PlanStyle,
  type Section,
} from '@/lib/planner';
import { CROPS } from '@/lib/huerta';
import { PLANT_LOOK } from '@/lib/planner-data';

const NOW = new Set([
  'broad_beans',
  'peas',
  'cabbage',
  'kale',
  'lettuce',
  'spinach',
  'garlic',
  'onion_sets',
]);
const status = (id: string): CropStatus => (NOW.has(id) ? 'now' : 'too_late');

describe('the garden planner', () => {
  it('lays out beds with paths, in sections of about 1.8 m', () => {
    const beds = layout({ width: 6, length: 4.5, shape: 'rect' });
    expect(new Set(beds.map(s => s.bed)).size).toBe(3);
    expect(beds.filter(s => s.bed === 0)).toHaveLength(2);
    expect(beds[0].x1 - beds[0].x0).toBeCloseTo(1.2);
    expect(adjacent(beds[0], beds[1])).toBe(true); // along the bed
    expect(adjacent(beds[0], beds[2])).toBe(true); // across the path
    expect(adjacent(beds[0], beds[5])).toBe(false); // two beds away
  });

  it('never plans onions beside beans, even in an L', () => {
    for (const shape of ['rect', 'L'] as const) {
      const plan = autoPlan(layout({ width: 6, length: 4.5, shape }), status);
      expect(plan.every(s => s.crop)).toBe(true);
      expect(
        summary(plan).bad.filter(n => n.key === 'alliumLegume')
      ).toHaveLength(0);
    }
  });

  it('keeps planted sections and puts tall crops at the north end', () => {
    const beds = layout({ width: 6, length: 4.5, shape: 'rect' });
    beds[0] = { ...beds[0], crop: 'garlic', planted: '2026-10-21' };
    const plan = autoPlan(beds, status);
    expect(plan[0].crop).toBe('garlic');
    const bed1 = plan.filter(s => s.bed === 1).sort((a, z) => a.y0 - z.y0);
    expect(['kale', 'cabbage']).toContain(bed1[0].crop);
    expect(bed1.map(s => s.crop)).not.toContain(undefined);
  });

  it('flags pairs to keep apart and tall crops that shade', () => {
    const beds = layout({ width: 2, length: 4.5, shape: 'rect' }); // one bed, two sections
    const pair = (north: string, south: string): Section[] => [
      { ...beds[0], crop: north },
      { ...beds[1], crop: south },
    ];
    expect(notes(pair('potato', 'tomato'), 0).map(n => n.key)).toEqual([
      'blight',
    ]);
    expect(notes(pair('lettuce', 'sweetcorn'), 0).map(n => n.key)).toEqual([
      'shade',
    ]);
    expect(notes(pair('sweetcorn', 'lettuce'), 0)).toEqual([]);
    expect(notes(pair('tomato', 'calendula'), 1)).toMatchObject([
      { bad: false, key: 'flowers' },
    ]);
    // Tomatoes south of the calendula: a good pair, but they shade it.
    expect(notes(pair('calendula', 'tomato'), 1).map(n => n.key)).toEqual([
      'flowers',
      'shade',
    ]);
  });

  it('counts what fits at the crop spacing', () => {
    const [s] = layout({ width: 2, length: 1.9, shape: 'rect' }); // a 1.2 x 1.5 m bed
    expect(fit({ ...s, crop: 'garlic' })?.count).toBe(8 * 10); // 15 cm each way
    expect(fit({ ...s, crop: 'pumpkin' })?.count).toBe(1);
    expect(fit({ ...s, crop: 'winter_rye' })).toBeNull(); // scattered
  });

  it('splits a section and renumbers its bed', () => {
    const beds = layout({ width: 2, length: 2.2, shape: 'rect' });
    const out = split([{ ...beds[0], crop: 'lettuce' }], 0);
    expect(out.map(s => [s.part, s.parts, s.crop])).toEqual([
      [0, 2, 'lettuce'],
      [1, 2, 'lettuce'],
    ]);
  });

  it('times the harvest and the crop to follow', () => {
    const october = new Date('2026-10-21T12:00:00');
    expect(ready('now', 100, october)).toEqual({ key: 'readyNextSpring' });
    expect(ready('now', 45, october)).toEqual({
      key: 'readyAround',
      month: 11,
    });
    expect(nextYear('broad_beans')).toBe('cabbage');
    expect(nextYear('asparagus')).toBe('stays');
    expect(nextYear('tulip')).toBe('any');
  });

  it('lays out a 1 m plot as one bed and a 60 m plot in many', () => {
    const tiny = layout({ width: 1, length: 1, shape: 'rect' });
    expect(tiny).toHaveLength(1);
    expect(tiny[0].x1 - tiny[0].x0).toBeCloseTo(0.8);
    const big = layout({ width: 60, length: 60, shape: 'rect' });
    expect(new Set(big.map(s => s.bed)).size).toBe(37); // (60 - 0.7 + 0.4) / 1.6
  });

  it('runs beds across the plot, or lays an open plot in strips of rows', () => {
    const across = layout({
      width: 4.5,
      length: 6,
      shape: 'rect',
      across: true,
    });
    expect(new Set(across.map(s => s.bed)).size).toBe(3);
    expect(across[0].y1 - across[0].y0).toBeCloseTo(1.2);
    const rowsGarden: Garden = {
      width: 6,
      length: 4.5,
      shape: 'rect',
      ground: 'rows',
    };
    const rows = layout(rowsGarden);
    // Strips across the plot, cut into blocks of about 3 m.
    expect(rows.every(s => s.parts === 2)).toBe(true);
    expect(rows[0].x1 - rows[0].x0).toBeCloseTo((6 - 0.7) / 2);
    expect(rows[0].y1 - rows[0].y0).toBeCloseTo(1.5);
    // Open rows keep the field's full row gap; a bed halves it.
    const onions = { ...rows[0], crop: 'onion_sets' };
    expect(fit(onions, true)?.across).toBeCloseTo(0.3);
    expect(fit(onions)?.across).toBeCloseTo(0.15);
    expect(axisOf(rowsGarden)).toBe('x');
    expect(axisOf({ ...rowsGarden, ground: 'raised', across: true })).toBe('x');
    expect(axisOf({ ...rowsGarden, ground: 'raised' })).toBe('y');
    expect(axisOf({ ...rowsGarden, across: true })).toBe('y');
  });

  it('puts the tallest crop at the true north end, whichever way the plot faces', () => {
    expect(northness({}, 0, 1)).toBeCloseTo(-1);
    expect(northness({ north: 90 }, 1, 0)).toBeCloseTo(-1); // top faces east: north is left
    expect(northness({ north: 180 }, 0, 1)).toBeCloseTo(1); // top faces south
    const g: Garden = { width: 2, length: 4.5, shape: 'rect', north: 180 };
    const plan = autoPlan(layout(g), status, { north: g.north });
    const [south, north] = plan.sort((a, z) => a.y0 - z.y0);
    expect(PLANT_LOOK[north.crop!].height).toBeGreaterThanOrEqual(
      PLANT_LOOK[south.crop!].height
    );
    // The shade note follows true north too: with the top facing south, the
    // sweetcorn at the top is on the sunny side of the lettuce, and shades it.
    const pair: Section[] = [
      { ...plan[0], crop: 'sweetcorn' },
      { ...plan[1], crop: 'lettuce' },
    ];
    expect(notes(pair, 1, 180).map(n => n.key)).toEqual(['shade']);
    expect(notes(pair, 1, 0).map(n => n.key)).toEqual([]);
  });

  it('merges a section with its neighbour and changes its length', () => {
    const g: Garden = { width: 2, length: 4.5, shape: 'rect' };
    const beds = layout(g).map((s, i) => ({
      ...s,
      crop: i ? 'kale' : 'lettuce',
    }));
    const one = merge(beds, 0, 1, 'y');
    expect(one).toHaveLength(1);
    expect(one[0]).toMatchObject({
      crop: 'lettuce',
      part: 0,
      parts: 1,
      y0: beds[0].y0,
      y1: beds[1].y1,
    });
    const longer = lengthen(beds, 0, 0.3, 'y');
    expect(longer[0].y1 - longer[0].y0).toBeCloseTo(
      beds[0].y1 - beds[0].y0 + 0.3
    );
    expect(longer[1].y0).toBeCloseTo(longer[0].y1);
    const most = lengthen(beds, 0, 5, 'y');
    expect(most[1].y1 - most[1].y0).toBeCloseTo(0.3); // never shorter than 30 cm
    const last = lengthen(beds, 1, 0.2, 'y'); // the last section takes from the one before
    expect(last[1].y0).toBeCloseTo(beds[1].y0 - 0.2);
    const across = layout({
      width: 4.5,
      length: 2,
      shape: 'rect',
      across: true,
    });
    const halves = split(across, 0, 'x');
    expect(halves[0].x1).toBeCloseTo((across[0].x0 + across[0].x1) / 2);
    expect(halves[0].y0).toBeCloseTo(across[0].y0);
  });

  it('deletes a bed to plain earth, puts it back, and keeps the plan through a resize', () => {
    const g: Garden = { width: 6, length: 4.5, shape: 'rect' };
    const plan = { garden: g, sections: autoPlan(layout(g), status) };
    const cut = removeBed(plan, 1);
    expect(new Set(cut.sections.map(s => s.bed))).toEqual(new Set([0, 1]));
    expect(cut.bare).toHaveLength(1);
    const back = restoreBed(cut, 0);
    expect(back.bare).toHaveLength(0);
    expect(new Set(back.sections.map(s => s.bed)).size).toBe(3);
    const planted = {
      ...plan,
      sections: plan.sections.map((s, i) =>
        i === 0 ? { ...s, crop: 'asparagus', planted: '2026-10-01' } : s
      ),
    };
    expect(autoPlan(planted.sections, status)[0].crop).toBe('asparagus');
    const wider = reshape(planted, { ...g, width: 7.5 }, status);
    expect(wider.sections.find(s => s.planted)?.crop).toBe('asparagus');
    expect(wider.sections.every(s => s.crop)).toBe(true);
    // A crop chosen by hand is planned again; with `only`, the rest stay.
    const hand = plan.sections.map((s, i) =>
      i === 0 || i === 1 ? { ...s, crop: 'zinnia' } : s
    );
    expect(autoPlan(hand, status)[0].crop).not.toBe('zinnia');
    const just = autoPlan(hand, status, { only: [1] });
    expect(just[0].crop).toBe('zinnia');
    expect(just[1].crop).not.toBe('zinnia');
    expect(just.slice(2).map(s => s.crop)).toEqual(
      hand.slice(2).map(s => s.crop)
    );
    // A deleted bed stays deleted through a resize.
    const after = reshape(cut, { ...g, length: 5 }, status);
    expect(after.bare).toHaveLength(1);
    expect(new Set(after.sections.map(s => s.bed)).size).toBe(2);
  });

  it('plans the kind of garden asked for', () => {
    const KIND = Object.fromEntries(CROPS.map(c => [c.id, c.kind]));
    const all = (_: string): CropStatus => 'now';
    const g: Garden = { width: 10, length: 6, shape: 'rect' };
    const plan = (style: PlanStyle) =>
      autoPlan(layout(g), all, { style }).map(s => s.crop!);
    expect(plan('veg').every(id => KIND[id] === 'vegetable')).toBe(true);
    expect(
      plan('herbsFlowers').every(id => ['herb', 'flower'].includes(KIND[id]))
    ).toBe(true);
    const FRUIT = new Set(
      'strawberry melon watermelon tomato pepper chilli aubergine courgette cucumber pumpkin winter_squash'.split(
        ' '
      )
    );
    expect(plan('fruit').every(id => FRUIT.has(id))).toBe(true);
    // Vegetables with flowers: each bed's south end in flower, the rest vegetables.
    const mixed = autoPlan(layout(g), all, { style: 'vegFlowers' });
    for (const bed of new Set(mixed.map(s => s.bed))) {
      const parts = mixed
        .filter(s => s.bed === bed)
        .sort((a, z) => z.y0 - a.y0);
      expect(KIND[parts[0].crop!]).toBe('flower');
      expect(parts[0].y1 - parts[0].y0).toBeCloseTo(0.4); // a strip, not a section
      expect(parts.slice(1).every(s => KIND[s.crop!] === 'vegetable')).toBe(
        true
      );
    }
    // Planned again, the strip stays a strip.
    const again = autoPlan(mixed, all, { style: 'vegFlowers' });
    expect(again).toHaveLength(mixed.length);
  });

  it('plans only what goes in this week', () => {
    const g: Garden = { width: 4, length: 3, shape: 'rect', ground: 'ground' };
    // Fruit first in autumn: strawberries go in, melons are too late.
    const autumn = (id: string): CropStatus =>
      id === 'strawberry' ? 'now' : 'too_late';
    const fruit = autoPlan(layout(g), autumn, { style: 'fruit' });
    expect(fruit.every(s => s.crop === 'strawberry')).toBe(true);
    // Nothing goes in: the beds stay empty, also where a crop was planned.
    const none = (_: string): CropStatus => 'wait_spring';
    expect(autoPlan(fruit, none).every(s => s.crop === null)).toBe(true);
  });
});

describe('the garden model', () => {
  it('has every crop photographed at each stage', () => {
    // The model draws only photographs now: a crop added without its five
    // stage images would draw nothing (style/integrate.py lists them in STAGED).
    const source = readFileSync('src/components/GardenModel.tsx', 'utf8');
    const block = source.match(/const STAGED[^{]*\{([^}]*)\}/)?.[1] ?? '';
    const staged = new Set([...block.matchAll(/^\s*(\w+):/gm)].map(m => m[1]));
    expect(CROPS.filter(c => !staged.has(c.id)).map(c => c.id)).toEqual([]);
  });
});

describe('Plan it for me dates what it plans', () => {
  const garden: Garden = { width: 6, length: 4.5, shape: 'rect' };

  it('stamps the day on the sections it fills and clears it on emptied ones', () => {
    const out = autoPlan(layout(garden), status, { sow: '2026-10-24' });
    expect(out.some(s => s.crop)).toBe(true);
    expect(out.filter(s => s.crop).every(s => s.sow === '2026-10-24')).toBe(
      true
    );
    const none = autoPlan(out, () => 'too_late', { sow: '2026-10-24' });
    expect(none.every(s => s.crop === null && s.sow === undefined)).toBe(true);
  });

  it("a new size keeps each bed's date", () => {
    const sections = autoPlan(layout(garden), status, { sow: '2026-10-20' });
    const next = reshape(
      { garden, sections },
      { ...garden, width: 6.5 },
      status,
      '2026-10-24'
    );
    const kept = next.sections.filter(s => s.crop);
    expect(kept.length).toBeGreaterThan(0);
    expect(kept.every(s => s.sow === '2026-10-20')).toBe(true);
  });
});

describe('planning for a later month', () => {
  it("names the month's 1st, into next year", () => {
    expect(monthAhead('2026-10-24', 0)).toBe('2026-10-01');
    expect(monthAhead('2026-10-24', 5)).toBe('2027-03-01');
    expect(monthAhead('2026-12-31', 1)).toBe('2027-01-01');
  });

  it("goes by the place's calendar for that month, and says why not", () => {
    // Near Valencia: melons go in May-August, tulips November-December.
    const year: PlaceYear = {
      place: 'Valencia',
      crops: {
        melon: { sow: 0b11110000, harvest: 0 },
        tulip: { sow: 0b110000000000, harvest: 0 },
      },
      temps: [
        11.2, 11.9, 13.3, 15.5, 18.8, 22.8, 25.4, 25.7, 23, 19.5, 15.1, 12.3,
      ],
      climate: {
        frost: null,
        hard: null,
        warm10: [94, 323],
        warm13: [126, 305],
        low: 2,
      },
    };
    const melon: CropNeeds = {
      frost: 'tender',
      soil: [18, null],
      night: 13,
      days: 80,
    };
    const tulip: CropNeeds = {
      frost: 'hardy',
      soil: [2, 15],
      night: null,
      days: 150,
    };
    expect(inMonth('melon', 4, year, melon)).toBe('now');
    expect(inMonth('melon', 2, year, melon)).toBe('wait_warm');
    expect(inMonth('melon', 9, year, melon)).toBe('too_late');
    expect(inMonth('tulip', 3, year, tulip)).toBe('wait_autumn');
    expect(inMonth('tulip', 9, year, tulip)).toBe('too_warm');
    expect(inMonth('tulip', 10, year, tulip)).toBe('now');
    // Spinach the calendar skips in June bolts in the long days.
    const spinach: CropNeeds = {
      frost: 'hardy',
      soil: [1.7, 29.4],
      night: null,
      days: 40,
    };
    expect(inMonth('spinach', 5, year, spinach)).toBe('wait_days');
  });

  it('Plan it for me for March plans what goes in in March, dated the 1st', () => {
    const year = { place: '', crops: { tomato: { sow: 0b100, harvest: 0 } } };
    const march = (id: string) => inMonth(id, 2, year);
    const out = autoPlan(
      layout({ width: 6, length: 4.5, shape: 'rect' }),
      march,
      { style: 'veg', sow: '2027-03-01' }
    );
    const planned = out.filter(s => s.crop);
    expect(planned.length).toBeGreaterThan(0);
    expect(
      planned.every(s => s.crop === 'tomato' && s.sow === '2027-03-01')
    ).toBe(true);
  });
});

describe('partners', () => {
  it("lists a crop's pairings from either side of a rule", () => {
    const tomato = partners('tomato');
    expect(tomato.find(p => p.key === 'blight')).toMatchObject({
      bad: true,
      with: ['potato'],
    });
    expect(tomato.find(p => p.key === 'basil')).toMatchObject({
      bad: false,
      with: ['basil'],
    });
    expect(partners('basil').find(p => p.key === 'basil')?.with).toEqual([
      'tomato',
      'pepper',
    ]);
  });

  it('takes a harvest out of its bed, keeps it, and plans the next family there', () => {
    const garden: Garden = { width: 6, length: 4.5, shape: 'rect' };
    const first = autoPlan(layout(garden), status, { sow: '2026-10-01' });
    const bed = first[2].bed;
    const grew = first.filter(s => s.bed === bed).map(s => s.crop);
    const plan: Plan = {
      garden,
      sections: first.map((s, i) =>
        i === 2 ? { ...s, planted: '2026-03-01' } : s
      ),
    };
    const done = finish(plan, [2, 3], '2026-09-20', 'harvested', s =>
      s.crop === grew[0] ? '2026-09-10' : null
    );
    // Only the planted section comes out; it keeps its place and the day
    // Huerta gave.
    expect(done.sections[2]).toMatchObject({ crop: null, planted: undefined });
    expect(done.sections[3].crop).toBe(first[3].crop);
    expect(done.past).toEqual([
      {
        crop: first[2].crop,
        x0: first[2].x0,
        x1: first[2].x1,
        y0: first[2].y0,
        y1: first[2].y1,
        planted: '2026-03-01',
        ended: '2026-09-20',
        end: 'harvested',
        said: first[2].crop === grew[0] ? '2026-09-10' : null,
      },
    ]);
    expect(pastAt(done.past, first[2])[0].crop).toBe(first[2].crop);
    expect(pastAt(done.past, first[0])).toEqual([]);
    // That bed gets another family in the year after; a year on, any.
    const again = (sow: string) =>
      autoPlan(done.sections, status, { sow, past: done.past })
        .filter(s => s.bed === bed)
        .map(s => s.crop);
    for (const crop of again('2026-10-01')) expect(grew).not.toContain(crop);
    expect(again('2028-10-01')).toEqual(
      autoPlan(done.sections, status, { sow: '2028-10-01' })
        .filter(s => s.bed === bed)
        .map(s => s.crop)
    );
    // A resize keeps what came out.
    expect(
      reshape(done, { ...garden, width: 7 }, status, '2026-10-01').past
    ).toEqual(done.past);
  });

  it('names the way each crop comes out', () => {
    expect(endAs('garlic')).toBe('harvested');
    expect(endAs('tomato')).toBe('allPicked');
    expect(endAs('sunflower')).toBe('finished');
    expect(endAs('phacelia')).toBe('dugIn');
    expect(endAs('asparagus')).toBeNull();
    expect(endAs('rhubarb')).toBeNull();
  });
});

describe("the planner's size", () => {
  it('cuts a bigger garden saved before down to 20 x 30 m, keeping the crops that fit', () => {
    const garden = { width: 60, length: 60, shape: 'rect' as const };
    const sections = layout(garden).map(x => ({ ...x, crop: 'potato' }));
    const plan = withinLimits({ garden, sections });
    expect([plan.garden.width, plan.garden.length]).toEqual([
      MAX_WIDTH,
      MAX_LENGTH,
    ]);
    expect(plan.sections.length).toBeLessThan(sections.length / 4);
    expect(plan.sections.every(x => x.crop === 'potato')).toBe(true);
    // Within the limits: the same plan.
    const small = {
      garden: { width: 6, length: 4.5, shape: 'rect' as const },
      sections: [],
    };
    expect(withinLimits(small)).toBe(small);
  });
});

describe('joining and splitting many sections', () => {
  const beds = layout({ width: 6, length: 4.5, shape: 'rect' });
  const bed0 = beds.flatMap((s, i) => (s.bed === 0 ? [i] : []));

  it("joins a bed's chosen sections that follow one another, keeping the first's crop", () => {
    const sections = beds.map((s, i) =>
      i === bed0[0] ? { ...s, crop: 'tomato' } : s
    );
    const { sections: out, ids } = joinSections(sections, bed0);
    expect(out.filter(s => s.bed === 0)).toHaveLength(1);
    expect(ids).toHaveLength(1);
    expect(out[ids[0]]).toMatchObject({ crop: 'tomato', part: 0, parts: 1 });
    expect(out[ids[0]].y0).toBe(beds[bed0[0]].y0);
    expect(out[ids[0]].y1).toBe(beds[bed0[bed0.length - 1]].y1);
    // Sections apart, or in other beds, stay as they are.
    const other = beds.findIndex(s => s.bed === 1);
    const apart = joinSections(beds, [bed0[0], other]);
    expect(apart.sections).toHaveLength(beds.length);
  });

  it('splits each chosen section in two, the halves chosen; none under 30 cm', () => {
    const { sections: out, ids } = splitSections(beds, bed0);
    expect(out.filter(s => s.bed === 0)).toHaveLength(bed0.length * 2);
    expect(ids).toHaveLength(bed0.length * 2);
    const again = splitSections(out, ids);
    const thrice = splitSections(again.sections, again.ids);
    const shortest = Math.min(
      ...thrice.sections.filter(s => s.bed === 0).map(s => s.y1 - s.y0)
    );
    expect(shortest).toBeGreaterThanOrEqual(0.3 - 1e-9);
  });
});

describe('Plan it for me and the sun', () => {
  // A plot whose west half gets 2 hours of sun, its east half 12.
  const g: Garden = { width: 6, length: 4, shape: 'rect' };
  const shady = (s: Section) => ((s.x0 + s.x1) / 2 < 3 ? 2 : 12);
  const everything = (): CropStatus => 'now';

  it('never plans a crop where it gets less sun than it needs', () => {
    const out = autoPlan(layout(g), everything, {
      sun: shady,
      sow: '2026-05-01',
    });
    for (const s of out)
      if (s.crop) expect(sunNeed(s.crop)).toBeLessThanOrEqual(shady(s));
    // The sunny half still grows what needs sun.
    expect(out.some(s => s.crop && sunNeed(s.crop) === 6)).toBe(true);
  });

  it('plans as before where every spot has the sun', () => {
    const plain = autoPlan(layout(g), everything, { sow: '2026-05-01' });
    const sunny = autoPlan(layout(g), everything, {
      sow: '2026-05-01',
      sun: () => 24,
    });
    expect(sunny).toEqual(plain);
  });

  it('swaps a crop into the sun with one that copes with shade', () => {
    // One bed, two sections: the first in shade, the second in the sun.
    const bed = layout({ width: 1.5, length: 4, shape: 'rect' }).map(
      (s, i) => ({ ...s, crop: i ? 'lettuce' : 'tomato' })
    );
    const sun = (s: Section) => (s.part === 0 ? 3 : 12);
    const out = fitSun(
      bed,
      sun,
      () => true,
      () => true
    );
    expect(out.map(s => s.crop)).toEqual(['lettuce', 'tomato']);
    // Planted, nothing moves.
    expect(
      fitSun(
        bed,
        sun,
        () => true,
        () => false
      )
    ).toEqual(bed);
  });

  it('else gives the spot to a crop that fits, or leaves it empty', () => {
    const [one] = layout({ width: 1.5, length: 2, shape: 'rect' });
    const tomato = { ...one, crop: 'tomato', sow: '2026-05-01' };
    const lettuce = (id: string) => id === 'lettuce' || id === 'tomato';
    expect(
      fitSun(
        [tomato],
        () => 3,
        lettuce,
        () => true
      )[0].crop
    ).toBe('lettuce');
    const none = fitSun(
      [tomato],
      () => 1,
      lettuce,
      () => true
    )[0];
    expect(none.crop).toBeNull();
    expect(none.sow).toBeUndefined();
  });

  it('says when a crop is short of sun', () => {
    const [one] = layout({ width: 1.5, length: 2, shape: 'rect' });
    expect(shortOfSun({ ...one, crop: 'tomato' }, () => 4)).toBe(true);
    expect(shortOfSun({ ...one, crop: 'lettuce' }, () => 4)).toBe(false);
    expect(shortOfSun({ ...one, crop: 'tomato' }, () => null)).toBe(false);
    expect(shortOfSun({ ...one, crop: 'tomato' })).toBe(false);
  });
});

describe('a tap on a section', () => {
  it('selects it alone, and nothing when it was alone already', () => {
    expect(tap([2, 5], 3, false)).toEqual([3]);
    expect(tap([2, 5], 5, false)).toEqual([5]);
    expect(tap([3], 3, false)).toEqual([]);
  });

  it('adds it to the others or takes it out with the Select tool', () => {
    expect(tap([2], 3, true)).toEqual([2, 3]);
    expect(tap([2, 3], 3, true)).toEqual([2]);
  });
});

describe('what the gardener likes to eat', () => {
  const garden: Garden = { width: 6, length: 4.5, shape: 'rect' }; // 3 beds of 2
  const all = (_: string): CropStatus => 'now';
  const crops = (sections: Section[]) => sections.map(s => s.crop);

  it('gives every liked crop a place, whatever its family', () => {
    const likes = [
      'tomato',
      'courgette',
      'lettuce',
      'carrot',
      'basil',
      'strawberry',
    ];
    const out = autoPlan(layout(garden), all, { likes });
    expect([...crops(out)].sort()).toEqual([...likes].sort());
  });

  it('fills the rest with a mixed garden, never with a green manure', () => {
    const KIND = Object.fromEntries(CROPS.map(c => [c.id, c.kind]));
    const big = layout({ width: 12, length: 10, shape: 'rect' });
    for (const likes of [undefined, ['tomato']]) {
      const out = autoPlan(big, all, { likes });
      expect(out.every(s => s.crop)).toBe(true);
      expect(out.some(s => KIND[s.crop!] === 'cover')).toBe(false);
    }
    expect(crops(autoPlan(big, all, { likes: ['tomato'] }))).toContain(
      'tomato'
    );
  });

  it('puts no liked crop beside one to keep it apart from', () => {
    const likes = ['tomato', 'potato', 'onion_sets', 'peas', 'green_beans'];
    for (const g of [
      garden,
      { ...garden, width: 10 },
      { ...garden, shape: 'L', width: 8, length: 8 } as Garden,
    ]) {
      const out = autoPlan(layout(g), all, { likes });
      const bad = out.flatMap((s, i) =>
        notes(out, i).filter(
          n => n.bad && likes.includes(s.crop!) && n.key !== 'shade'
        )
      );
      expect(bad).toEqual([]);
    }
  });

  it('keeps a place for one that goes in soon, on its own day', () => {
    const status = (id: string): CropStatus =>
      id === 'tomato' || id === 'melon' ? 'wait_frost' : 'now';
    const out = autoPlan(layout(garden), status, {
      likes: ['tomato', 'melon', 'lettuce'],
      later: id => (id === 'tomato' ? '2027-05-01' : undefined),
      sow: '2027-04-10',
    });
    expect(out.find(s => s.crop === 'tomato')?.sow).toBe('2027-05-01');
    expect(out.find(s => s.crop === 'lettuce')?.sow).toBe('2027-04-10');
    expect(crops(out)).not.toContain('melon');
  });

  it('leaves what is planted, and gives it no second place', () => {
    const beds = layout(garden).map((s, i) =>
      i === 0 ? { ...s, crop: 'tomato', planted: '2027-05-01' } : s
    );
    const out = autoPlan(beds, all, { likes: ['tomato', 'lettuce'] });
    expect(out[0]).toMatchObject({ crop: 'tomato', planted: '2027-05-01' });
    expect(crops(out).filter(c => c === 'tomato')).toHaveLength(1);
    expect(crops(out)).toContain('lettuce');
  });

  it('puts one where it gets the sun it needs, or not at all', () => {
    // The first bed in shade, the others in full sun.
    const sun = (s: Section) => (s.bed === 0 ? 3 : 8);
    const out = autoPlan(layout(garden), all, { likes: ['tomato'], sun });
    expect(out.filter(s => s.crop === 'tomato').every(s => s.bed > 0)).toBe(
      true
    );
    expect(crops(out)).toContain('tomato');
    expect(
      crops(autoPlan(layout(garden), all, { likes: ['tomato'], sun: () => 3 }))
    ).not.toContain('tomato');
  });
});

describe('when a crop goes in', () => {
  const MAY_JUNE = (1 << 4) | (1 << 5);
  const year: PlaceYear = {
    place: '',
    crops: {
      tomato: { sow: MAY_JUNE, harvest: 0 },
      melon: { sow: 0, harvest: 0 },
    },
  };

  it('on the day planned for, when it can go in then', () => {
    expect(goesInOn('tomato', 0, '2026-12-27', 'now', year)).toBe('2026-12-27');
    expect(goesInOn('tomato', 5, '2026-12-27', 'now', year)).toBe('2027-05-01');
  });

  it('else in the next month the calendar holds', () => {
    expect(goesInOn('tomato', 0, '2026-12-27', 'too_late', year)).toBe(
      '2027-05-01'
    );
    expect(goesInOn('tomato', 3, '2026-12-27', 'wait_frost', year)).toBe(
      '2027-05-01'
    );
  });

  it('this month, when only the weather holds it back; next year once over', () => {
    expect(goesInOn('tomato', 0, '2027-05-20', 'wait_warm', year)).toBe(
      '2027-05-20'
    );
    expect(goesInOn('tomato', 0, '2027-06-28', 'too_late', year)).toBe(
      '2028-05-01'
    );
  });

  it('on a day it lives from, where the month starts too cold for it', () => {
    const from = (first: string) => (day: string) => day >= first;
    const goes = (
      k: number,
      status: CropStatus,
      first: string,
      today: string
    ) => goesInOn('tomato', k, today, status, year, from(first));
    // Later that month, whether the calendar or the plan names it.
    expect(goes(0, 'too_late', '2027-05-14', '2026-12-27')).toBe('2027-05-15');
    expect(goes(5, 'now', '2027-05-14', '2026-12-27')).toBe('2027-05-15');
    // The next month, when none of that one will do.
    expect(goes(0, 'too_late', '2027-05-30', '2026-12-27')).toBe('2027-06-01');
    // From today on, in this month's last days too.
    expect(goes(0, 'wait_warm', '2027-05-14', '2027-05-05')).toBe('2027-05-19');
    expect(goes(0, 'wait_warm', '2027-05-14', '2027-05-30')).toBe('2027-05-30');
    // This week's advice is taken at its word.
    expect(goes(0, 'now', '2027-05-14', '2027-05-05')).toBe('2027-05-05');
    // Nowhere in the year: the first, for its panel to say why.
    expect(goes(0, 'too_late', '2099-01-01', '2026-12-27')).toBe('2027-05-01');
  });

  it('has no day without the calendar, or where it never goes in', () => {
    expect(goesInOn('melon', 0, '2027-05-20', 'not_here', year)).toBeNull();
    expect(goesInOn('tomato', 0, '2027-05-20', 'too_late')).toBeNull();
  });
});

describe('a garden planned in winter', () => {
  const garden: Garden = { width: 6, length: 4.5, shape: 'rect' };
  const today = '2026-12-27';
  // Garlic from February, the rest from March.
  const at = (k: number) =>
    autoPlan(
      layout(garden),
      id =>
        (k >= 3 && NOW.has(id)) || (k === 2 && id === 'garlic')
          ? 'now'
          : 'wait_soil',
      { sow: k ? monthAhead(today, k) : today }
    );

  it('is for the first month enough goes in, not left empty', () => {
    const { k, sections } = soonest(0, today, at, 3);
    expect(k).toBe(3);
    expect(sections.every(s => s.crop && s.sow === '2027-03-01')).toBe(true);
    // Asked for by hand, one crop is enough.
    expect(soonest(0, today, at).k).toBe(2);
  });

  it('stays on its month when that will do, or when none will', () => {
    expect(soonest(4, today, at, 3).k).toBe(4);
    const none = soonest(0, today, () =>
      autoPlan(layout(garden), () => 'too_late')
    );
    expect(none.k).toBe(0);
    expect(none.sections.every(s => s.crop === null)).toBe(true);
  });

  it('counts only the sections asked about', () => {
    const today = '2027-05-01';
    const make = (k: number) =>
      layout(garden).map((s, i) =>
        i === 0 && k < 2
          ? s
          : { ...s, crop: 'kale', sow: k ? monthAhead(today, k) : today }
      );
    expect(soonest(0, today, make).k).toBe(0);
    expect(soonest(0, today, make, 1, [0]).k).toBe(2);
  });

  it('waits for a crop the gardener likes, not for just any', () => {
    // Garlic goes in in February; what they asked for from March.
    const likes = [at(3).find(s => s.crop && s.crop !== 'garlic')!.crop!];
    expect(soonest(0, today, at, 1, undefined, likes).k).toBe(3);
    expect(soonest(0, today, at, 1, undefined, ['garlic']).k).toBe(2);
  });
});
