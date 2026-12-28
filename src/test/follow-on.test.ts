import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { arrange } from '@/lib/crop-plan';
import {
  follow,
  followed,
  freeOn,
  nextOf,
  rounds,
  takeOver,
  type Course,
} from '@/lib/follow-on';
import { comingUp, growIn, lostOn } from '@/lib/garden-week';
import type { CropNeeds, PlaceAdvice } from '@/lib/huerta';
import { decodeYear, type YearResponse } from '@/lib/huerta-wire';
import {
  adjacent,
  clash,
  familyOf,
  finish,
  layout,
  reshape,
  type Garden,
  type Plan,
  type Section,
} from '@/lib/planner';

// Munich's own calendar, for a few crops.
const year = decodeYear(
  JSON.parse(
    readFileSync(join(__dirname, 'fixtures', 'huerta-year-munich.json'), 'utf8')
  ) as YearResponse
)!;
const need = (id: string): CropNeeds => {
  const hardy = year.hardy![id];
  return {
    frost: hardy === null ? 'tender' : hardy > -9 ? 'half_hardy' : 'hardy',
    soil: [null, null],
    night: hardy === null ? 10 : null,
    days: year.bio![id]?.days ?? null,
  } as CropNeeds;
};
const needs = Object.fromEntries(
  Object.keys(year.crops).map(id => [id, need(id)])
);
const courseOn = (today: string): Course => {
  const grow = growIn(year, 'loam')!;
  const place = { year };
  return {
    today,
    needs,
    grow,
    place,
    lives: (id, day) => !lostOn(id, needs[id], grow, day, place),
  };
};
const garden: Garden = { width: 6, length: 4.5, shape: 'rect' };
const planOf = (
  crops: (string | null)[],
  more: Partial<Section> = {}
): Plan => ({
  garden,
  sections: layout(garden).map((s, i) => ({
    ...s,
    crop: crops[i] ?? null,
    ...(crops[i] ? more : {}),
  })),
});
const SPRING = '2027-04-10';
const course = courseOn(SPRING);
const START = ['peas', 'peas', 'kale', 'cabbage', 'onion_sets', 'lettuce'];

describe('what follows each harvest', () => {
  it('goes in once the crop before is out, and moves with it', () => {
    const first = {
      ...planOf(['peas'], { planted: SPRING }).sections[0],
      next: { after: 'peas', crops: ['lettuce', 'garlic'] },
    };
    const [peas, lettuce, garlic] = rounds(first, course);
    expect(peas.from).toBe(SPRING);
    expect(lettuce.from).toBe(peas.free);
    expect(garlic.from >= lettuce.free!).toBe(true);
    // Sown a month later, everything after it is later too.
    const late = rounds({ ...first, planted: '2027-05-10' }, course);
    expect(late[1].from > lettuce.from).toBe(true);
    // Never planned for a day gone by: still in the bed long after.
    const slow = rounds(first, courseOn('2027-09-01'));
    expect(slow[1].from >= '2027-09-01').toBe(true);
  });

  it('frees a bed of crops lifted at once within weeks, one picked for months at its end', () => {
    const { grow, place } = course;
    const at = (id: string) => freeOn(id, needs[id], grow, SPRING, place);
    const ready = (id: string) => grow.model!(id, SPRING)!;
    expect(at('cabbage')! < ready('cabbage').end!).toBe(true);
    expect(at('peas')! > ready('peas').end!).toBe(true);
    // Kale stands through the winter; strawberries stay.
    expect(at('kale')! >= '2028-02-01').toBe(true);
    expect(at('strawberry')).toBeNull();
  });

  it('plans a year of other families, and none beside one to keep it apart from', () => {
    const plan = followed(planOf(START), course);
    const all = plan.sections.map(s => rounds(s, course));
    expect(all.every(rs => rs.length > 1 || rs[0].free! > '2028-03-01')).toBe(
      true
    );
    all.forEach((rs, i) => {
      const families = rs.map(r => familyOf(r.crop));
      expect(new Set(families).size).toBe(families.length);
      for (const r of rs.slice(1)) {
        expect(r.from < '2028-04-10').toBe(true);
        expect(
          (year.crops[r.crop].sow >> (Number(r.from.slice(5, 7)) - 1)) & 1
        ).toBe(1);
        expect(['field_beans', 'strawberry']).not.toContain(r.crop);
        all.forEach((others, j) => {
          if (!adjacent(plan.sections[i], plan.sections[j])) return;
          for (const o of others)
            if (o.from < (r.free ?? '9') && r.from < (o.free ?? '9'))
              expect(clash(r.crop, o.crop)).toBe(false);
        });
      }
    });
    // Nothing more to plan: the very same plan.
    expect(followed(plan, course)).toBe(plan);
  });

  it('keeps off what grew there in the last year', () => {
    const plan = planOf(['cabbage']);
    const s = plan.sections[0];
    const past = ['lettuce', 'onion_sets', 'tomato'].map(crop => ({
      crop,
      x0: s.x0,
      x1: s.x1,
      y0: s.y0,
      y1: s.y1,
      planted: '2026-06-01',
      ended: '2027-04-01',
      end: 'harvested' as const,
    }));
    const next = nextOf(followed({ ...plan, past }, course).sections[0]);
    expect(next?.crops.length).toBeGreaterThan(0);
    const soon = rounds({ ...s, next }, course).filter(
      r => r.from < '2028-04-01'
    );
    for (const r of soon.slice(1))
      expect(['leaves', 'alliums', 'fruiting']).not.toContain(familyOf(r.crop));
  });

  it("is the gardener's to choose, or to leave empty", () => {
    const plan = followed(planOf(['peas']), course);
    const mine = follow(plan.sections[0], 0, 'kale');
    expect(nextOf(mine)?.crops).toEqual(['kale']);
    // Planned on after the choice, which stays.
    const on = followed({ ...plan, sections: [mine] }, course, [0]);
    expect(nextOf(on.sections[0])?.crops[0]).toBe('kale');
    const none = follow(plan.sections[0], 0, null);
    const kept = { ...plan, sections: [none] };
    expect(followed(kept, course, [0])).toBe(kept);
    expect(rounds(none, course)).toHaveLength(1);
  });

  it('no longer counts once another crop is there', () => {
    const plan = followed(planOf(['peas']), course);
    const other = { ...plan.sections[0], crop: 'garlic' };
    expect(nextOf(other)).toBeUndefined();
    const again = followed({ ...plan, sections: [other] }, course).sections[0];
    expect(nextOf(again)?.after).toBe('garlic');
  });

  it('stays with its crop when the garden is arranged or made bigger', () => {
    const plan = followed(planOf(START), course);
    const laid = arrange(plan.sections, { today: SPRING });
    const nexts = (all: Section[]) =>
      all.map(s => `${s.crop}>${nextOf(s)?.crops.join('>')}`).sort();
    expect(nexts(laid)).toEqual(nexts(plan.sections));
    const wide = reshape(plan, { ...garden, width: 7.6 }, () => undefined);
    expect(nexts(wide.sections)).toEqual(
      expect.arrayContaining(nexts(plan.sections))
    );
  });

  it('is coming up while the crop before is still in', () => {
    const plan = followed(planOf(['peas'], { planted: SPRING }), course);
    const next = rounds(plan.sections[0], course)[1];
    const today = '2027-07-12';
    const coming = comingUp(
      plan,
      { crops: {} } as unknown as PlaceAdvice,
      needs,
      today,
      year,
      () => next
    );
    expect(coming).toContainEqual({
      kind: 'sow',
      crop: next.crop,
      day: next.from,
      at: [0],
      after: 'peas',
    });
  });
});

describe('a harvest', () => {
  const today = '2027-07-20';
  const plan = (next: Section['next']): Plan => ({
    ...planOf(['peas'], { planted: SPRING, next }),
  });
  const out = (p: Plan, day: (crop: string) => string | null) => {
    const filled: number[][] = [];
    const after = finish(p, [0], today, 'harvested', () => null);
    expect(after.sections[0].next).toBeUndefined();
    const s = takeOver(
      p,
      after,
      [0],
      day,
      (sections, only) => {
        filled.push(only);
        return sections.map((x, i) =>
          only.includes(i) ? { ...x, crop: 'radish', sow: today } : x
        );
      },
      today
    )[0];
    return { s, filled: filled[0] };
  };

  it('gives the bed to the crop planned to follow, those after it still to come', () => {
    const { s, filled } = out(
      plan({ after: 'peas', crops: ['lettuce', 'garlic'] }),
      () => '2027-08-01'
    );
    expect(filled).toEqual([]);
    expect(s).toMatchObject({
      crop: 'lettuce',
      sow: '2027-08-01',
      next: { after: 'lettuce', crops: ['garlic'] },
    });
    expect(s.planted).toBeUndefined();
  });

  it('lets what goes in now have the bed first where the next crop has long to wait', () => {
    const { s } = out(
      plan({ after: 'peas', crops: ['onion_sets'] }),
      () => '2028-03-01'
    );
    expect(s).toMatchObject({
      crop: 'radish',
      next: { after: 'radish', crops: ['onion_sets'] },
    });
  });

  it('leaves the bed empty where the gardener wants that', () => {
    const { s, filled } = out(
      plan({ after: 'peas', crops: [], stop: true }),
      () => today
    );
    expect(filled).toEqual([]);
    expect(s.crop).toBeNull();
  });

  it('plans what goes in now where nothing was to follow', () => {
    expect(out(plan(undefined), () => today).s.crop).toBe('radish');
  });
});
