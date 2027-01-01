import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { CategoryChips } from '@/components/CategoryChips';
import { CROP_DRAG, GardenModel, type Stage } from '@/components/GardenModel';
import { GardenGuide } from '@/components/GardenGuide';
import { GardenPicker } from '@/components/GardenPicker';
import { CropDialog, LikesDialog, type When } from '@/components/CropDialog';
import { PlanDialog } from '@/components/PlanDialog';
import { CropList } from '@/components/CropList';
import { FollowOn } from '@/components/FollowOn';
import { arrange } from '@/lib/crop-plan';
import {
  follow,
  followed,
  goesIn as goesInAfter,
  nextOf,
  rounds,
  takeOver,
  type Course,
  type Round,
} from '@/lib/follow-on';
import { GardenThisWeek } from '@/components/GardenThisWeek';
import { PlacePicker } from '@/components/PlacePicker';
import { ScopeHeader } from '@/components/ScopeHeader';
import SEO from '@/components/SEO';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import { DialogFooter } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Skeleton, SkeletonGroup } from '@/components/ui/skeleton';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  CROPS,
  huertaImage,
  KINDS,
  SAMPLE_ADVICE,
  type CropNeeds,
  type PlaceAdvice,
  offlineDay,
} from '@/lib/huerta';
import {
  fetchAdvice,
  fetchNeeds,
  huertaApiConfigured,
  savedPlace,
  savePlace,
} from '@/lib/huerta-api';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  MapPinned,
  Minus,
  Plus,
  Search,
  SlidersHorizontal,
  Sun,
  Trash2,
  Undo2,
} from '@/lib/icons';
import {
  ACIDITIES,
  forSoil,
  gardenSoil,
  TEXTURES,
  textureOf,
} from '@/lib/soil';
import {
  allows,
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
  layout,
  lengthen,
  loadPlan,
  MAX_SIDE,
  merge,
  MIN_SIDE,
  monthAhead,
  nextYear,
  notes,
  pastAt,
  ready,
  removeBed,
  reshape,
  restoreBed,
  savePlan,
  shortOfSun,
  soonest,
  split,
  summary,
  tap,
  UNIT,
  wishes,
  WONT_GROW,
  type Axis,
  type Garden,
  type Grown,
  type Ground,
  type LostTo,
  type Plan,
  type Section,
  type Side,
  type SunAt,
} from '@/lib/planner';
import {
  leafOf,
  level,
  season,
  sunlight,
  when as sunWhen,
  type Light,
} from '@/lib/sun';
import {
  growAt,
  lostOn,
  growth,
  growIn,
  coverUntil,
  due,
  fate,
  firstCrop,
  pruneDone,
  readyDay,
  stageHarvest,
  stageOn,
  type Fate,
  type Grow,
  type GrowthStage,
} from '@/lib/garden-week';
import type { PlaceYear } from '@/lib/huerta-wire';
import { prefersReducedMotion } from '@/lib/motion';
import { localizedPath, pathLanguage } from '@/lib/seo-pages';
import { shownPlace } from '@/lib/place-names';
import { cn } from '@/lib/utils';
import { useIsMobile } from '@/hooks/use-mobile';
import { nextMonth, useHuertaYearLoad } from '@/hooks/use-huerta-year';

const START: Garden = { width: 6, length: 4.5, shape: 'rect' };
const CROP = Object.fromEntries(CROPS.map(crop => [crop.id, crop]));
const photo = (id: string) =>
  `${import.meta.env.BASE_URL}huerta/crops/${id}.webp`;
const today = () => new Date().toLocaleDateString('sv');
// One action, named for how the crops go in: seed sown in place, or plants,
// sets and tubers planted.
const goesIn = (crops: (string | null | undefined)[]) => {
  const how = new Set(crops.flatMap(c => (c && CROP[c] ? [CROP[c].how] : [])));
  return how.size > 1
    ? 'planner.sownOrPlantedToday'
    : how.has('sow')
      ? 'planner.sownToday'
      : 'planner.plantedToday';
};
const GROUNDS: Ground[] = ['raised', 'ground', 'rows'];
const LOST_TO: LostTo[] = ['cold', 'pests', 'sprout', 'dry', 'other'];
/** The timeline's reach: a year ahead, a week a step. */
const TIMELINE_WEEKS = 52;
const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T12:00:00`);
  d.setDate(d.getDate() + n);
  return d.toLocaleDateString('sv');
};
/** How many months ahead the plan is for, 0 today. One kept from before it
 *  said so: the month of its latest planned day. */
function plannedFor(plan: Plan | null) {
  const day =
    plan?.from ??
    (plan?.sections ?? []).reduce(
      (d, x) => (x.crop && !x.planted && x.sow && x.sow > d ? x.sow : d),
      today()
    );
  const [y, m] = day.split('-').map(Number);
  const [y0, m0] = today().split('-').map(Number);
  return Math.max(0, Math.min(12, (y - y0) * 12 + m - m0));
}
/** The day `k` months ahead: today, or that month's 1st. */
const dayAt = (k: number) => (k ? monthAhead(today(), k) : today());
/** A first plan holds this many different crops, else it is for the next
 *  month that has them. */
const FIRST_CROPS = 3;
/** The crops that follow named in a line of the list, at most. */
const THEN_NAMED = 4;
/** A liked crop that goes in within this many months keeps a place. */
const LIKED_AHEAD = 3;
/** A stage on the timeline as the drawing's plants show it. */
const drawnAs = (g: GrowthStage): Stage =>
  g === 'seedling' || g === 'young' || g === 'fading' ? g : 'grown';
/** The tick for the guide's second step: the plan kept or changed. */
const KEPT = 'guide:plan';
/** Sown or planted at once up to this many, their plants come up on the
 *  drawing. */
const FRESH_MAX = 24;
/** Selected sections listed one by one up to this many; past it, by crop. */
const SHORT_LIST = 6;

/** Sections by their crop ('' for none), in the order first met. */
const byCrop = (ids: number[], sections: Section[]) => {
  const groups = new Map<string, number[]>();
  for (const i of ids) {
    const crop = sections[i].crop ?? '';
    groups.set(crop, [...(groups.get(crop) ?? []), i]);
  }
  return [...groups];
};
const UNDO_STEPS = 20;

/** The chips' look (CategoryChips), for the planner's own choices. */
const chip = (on: boolean) =>
  cn(
    'h-9 px-3 text-foreground hover:text-foreground max-sm:text-sm dark:hover:text-foreground',
    'bg-muted hover:bg-muted/80 dark:hover:bg-muted/80',
    on ? 'font-semibold shadow-[0_1px_4px_rgba(0,0,0,0.08)]' : 'font-medium'
  );

/** Huerta's garden planner: your plot in beds, filled for this season at your
 *  place, drawn as a model, and what you planted when. */
export default function HuertaPlannerPage() {
  // Another place: the page starts afresh, as for another garden (HuertaGate).
  const [moves, setMoves] = useState(0);
  return <Planner key={moves} onMoved={() => setMoves(n => n + 1)} />;
}

function Planner({ onMoved }: { onMoved: () => void }) {
  const { t, i18n } = useTranslation('huerta');
  const [placeAdvice, setAdvice] = useState<PlaceAdvice>(SAMPLE_ADVICE);
  const [sample, setSample] = useState(true);
  const [needs, setNeeds] = useState<Record<string, CropNeeds>>({});
  // They are here, or won't come: a first plan's dates need them.
  const [needed, setNeeded] = useState(!huertaApiConfigured);
  // The plan as it is kept; `plan`, below, has what follows each crop too.
  const [kept, setPlan] = useState<Plan | null>(() => loadPlan());
  // The sections just planted, while their plants come up.
  const [fresh, setFresh] = useState<number[]>([]);
  // The sections selected: a tap picks one alone (again: none), the Select
  // tool or a held key adds to them.
  const [sel, setSel] = useState<number[]>([]);
  // A deleted bed's patch of earth, when one is picked instead of a section.
  const [patch, setPatch] = useState<number | null>(null);
  // A crop tapped with no bed selected: the next bed tapped takes it.
  const [carried, setCarried] = useState<string | null>(null);
  // Choosing a crop for the sections selected, or the crops liked.
  const [choosing, setChoosing] = useState<'crop' | 'plan' | 'likes' | null>(
    null
  );
  // Choosing what follows in the section selected: the which-th after it.
  const [following, setFollowing] = useState<number | null>(null);
  // The months ahead "Plan it for me" is asked to plan for.
  const [ahead, setAhead] = useState(0);
  // The drawing's Select tool is on: a phone's sheet waits until it is done.
  const [area, setArea] = useState(false);
  const isMobile = useIsMobile();
  // Choosing the garden's place, open under the header.
  const [picking, setPicking] = useState(false);
  // The garden's size, sun and soil: folded until opened, so the garden
  // comes first.
  const [setupOpen, setSetupOpen] = useState(false);
  // Earlier plans, for Undo; kept while the page is open.
  const [past, setPast] = useState<Plan[]>([]);
  // The drawing's column, brought into view when a job is tapped.
  const modelRef = useRef<HTMLDivElement>(null);
  // When the crops not yet in go in: today (0), or the 1st of a month ahead
  // (1-12). It opens on the month the plan was left planned for.
  const forMonths = plannedFor(kept);
  // The timeline: how many weeks ahead the drawing shows (0: today).
  const [weeks, setWeeks] = useState(0);
  const later = useDeferredValue(weeks);
  // On a phone the page is three views, the garden, its crops as a list or
  // this week's jobs, not one long scroll; the garden first, a field (an
  // open plot in rows, planned by crop) its list.
  const [tab, setTab] = useState<'garden' | 'list' | 'week'>(() =>
    kept?.garden.ground === 'rows' ? 'list' : 'garden'
  );
  const { year, state: yearState } = useHuertaYearLoad();
  // This week's statuses for the garden's own soil (lib/soil).
  const soil = gardenSoil(kept?.garden, year?.soil);
  const advice = forSoil(placeAdvice, needs, soil.texture, today());
  // How crops grow here: the calendar's model, fed by the warmth they have
  // had, with the garden's soil (lib/garden-week growIn).
  const grow = useMemo(
    () => growIn(year, soil.texture, placeAdvice.warm, kept?.garden),
    [year, soil.texture, placeAdvice.warm, kept?.garden]
  );
  // Where the simulator reads what kills a crop at the place.
  const site = useMemo(
    () => ({ year, frost: placeAdvice }),
    [year, placeAdvice]
  );
  // Whether a crop put in on a day is ready before the place's cold ends it.
  // Asked for every crop as the page draws, so each day is worked out once.
  const lives = useMemo(() => {
    const known = new Map<string, boolean>();
    return (id: string, day: string) => {
      const key = `${id} ${day}`;
      const was = known.get(key);
      if (was !== undefined) return was;
      const is = !lostOn(id, needs[id], grow, day, site);
      known.set(key, is);
      return is;
    };
  }, [needs, grow, site]);
  // What follows each crop, and when: worked out from the crops' growth, so
  // none before the place's year is known.
  const now = today();
  const course = useMemo<Course | null>(
    () =>
      grow && year?.crops && Object.keys(needs).length
        ? { today: now, needs, grow, place: site, lives }
        : null,
    [now, needs, grow, year, site, lives]
  );
  const plan = useMemo(
    () => (kept && course ? followed(kept, course) : kept),
    [kept, course]
  );
  const spots = useMemo(
    () => (plan && course ? plan.sections.map(x => rounds(x, course)) : null),
    [plan, course]
  );
  // The visitor's own advice, when they chose a place; else the sample at once.
  const [settled, setSettled] = useState(
    () => !(huertaApiConfigured && savedPlace())
  );

  useEffect(() => {
    if (!huertaApiConfigured) return;
    let live = true;
    const place = savedPlace();
    if (place)
      fetchAdvice(place)
        .then(a => {
          if (live && a) {
            setAdvice(a);
            setSample(false);
          }
        })
        .catch(() => {})
        .finally(() => live && setSettled(true));
    fetchNeeds()
      .then(n => live && setNeeds(n))
      .catch(() => {})
      .finally(() => live && setNeeded(true));
    return () => {
      live = false;
    };
  }, []);

  // The drawing brought to the top of the screen, once it is drawn.
  const toDrawing = () =>
    requestAnimationFrame(() =>
      modelRef.current?.scrollIntoView({
        behavior: prefersReducedMotion() ? 'auto' : 'smooth',
        block: 'start',
      })
    );
  // On a phone what is selected opens in a sheet over the screen's lower
  // half; the drawing moves up clear of it.
  const sheetOpen =
    isMobile &&
    !area &&
    (sample || tab === 'garden') &&
    (sel.length > 0 || patch !== null);
  useEffect(() => {
    const box = modelRef.current?.getBoundingClientRect();
    if (sheetOpen && box && (box.top < 0 || box.top > 80)) toDrawing();
  }, [sheetOpen]);

  const status = (id: string) => advice.crops[id];
  // A crop's status `k` months ahead: this week's, or the place's calendar
  // for a later month; and the month planned for.
  const statusAt = (k: number) => (id: string) =>
    k
      ? inMonth(id, Number(dayAt(k).slice(5, 7)) - 1, year, needs[id])
      : status(id);
  const target = dayAt(forMonths);
  const planStatus = statusAt(forMonths);
  // The day a crop goes in, planned for `k` months ahead: then, or the next
  // time it can and lives from.
  const goesOn = (id: string, k = forMonths) =>
    goesInOn(id, k, today(), statusAt(k)(id), year, day => lives(id, day));
  const dayOf = (id: string, k = forMonths) => goesOn(id, k) ?? dayAt(k);
  // The sun each spot gets from what stands along the plot's sides
  // (lib/sun): in the month planned for, and over the months a crop grows
  // from the day it goes in.
  const lat = year?.lat ?? 45;
  const garden = plan?.garden;
  // How far trees are in leaf each month there, for the sun through them.
  const leaf = useMemo(() => leafOf(year?.temps), [year?.temps]);
  const light = useMemo(
    () => (garden ? sunlight(garden, lat, leaf) : null),
    [garden, lat, leaf]
  );
  const planDay = target;
  // The day the drawing shows: the timeline's when it is moved, else the
  // one planned for. The shade, the tones and each spot's sun are that day's.
  const shownDay = later ? addDays(today(), 7 * later) : planDay;
  const shownMonth = Number(shownDay.slice(5, 7)) - 1;
  // The months crops grow through at the place: a mean above 5 °C.
  const temps = year?.temps;
  const grows = temps ? (m: number) => temps[m] > 5 : undefined;
  const sunOf = (l: Light | null, day: string): SunAt | undefined =>
    l ? x => season(l, x, x.planted ?? x.sow ?? day, grows) : undefined;
  const sun = sunOf(light, planDay);
  const monthName = (day: string, withYear = false) =>
    new Intl.DateTimeFormat(i18n.language, {
      month: 'long',
      ...(withYear ? { year: 'numeric' } : {}),
    }).format(new Date(`${day}T12:00:00`));
  // When a crop goes in, planned for `k` months ahead, in words: "Sow now",
  // "Plant in May", or why not.
  const whenFor = (k: number) => (id: string) => {
    const st = statusAt(k)(id);
    const how = CROP[id].how;
    const inMonthOf = (day: string) =>
      t(how === 'sow' ? 'planner.sowIn' : 'planner.plantIn', {
        month: monthName(day),
      });
    const day = goesOn(id, k);
    if (st === 'now')
      return { now: true, text: k ? inMonthOf(day!) : t(`sheet.${how}Now`) };
    return {
      now: false,
      text:
        day && day > dayAt(k)
          ? inMonthOf(day)
          : st
            ? t(`status.${st}`)
            : t('planner.later'),
    };
  };
  const when: When = whenFor(forMonths);
  const choose = (what: 'plan' | 'likes') => {
    setAhead(forMonths);
    setChoosing(what);
  };
  // Plan it for me, `k` months ahead: what goes in then, by the garden's
  // style or from the crops its gardener likes, which may wait a little.
  const fill = (
    g: Garden,
    sections: Section[],
    k: number,
    { past: grown, only: some }: { past?: Grown[]; only?: number[] } = {}
  ) =>
    autoPlan(sections, statusAt(k), {
      ...wishes(g),
      north: g.north,
      axis: axisOf(g),
      only: some,
      sow: dayAt(k),
      past: grown,
      sun: sunOf(sunlight(g, lat, leaf), dayAt(k)),
      later: likedDay(k),
    });
  const likedDay = (k: number) => (id: string) => {
    const day = goesOn(id, k);
    return day && day <= monthAhead(today(), k + LIKED_AHEAD) ? day : undefined;
  };
  // A first plan, once this week's statuses and the place's calendar are
  // known. In winter it is for the month the garden starts again.
  const waiting =
    huertaApiConfigured &&
    Boolean(savedPlace()) &&
    ((!year && yearState === 'loading') || !needed);
  useEffect(() => {
    if (plan || !settled || waiting) return;
    const { k, sections } = soonest(
      0,
      today(),
      ahead => fill(START, layout(START), ahead),
      FIRST_CROPS
    );
    const first = { garden: START, sections, from: dayAt(k) };
    const fresh = course ? followed(first, course) : first;
    setPlan(fresh);
    // The sample's plan is not kept: the visitor's own place may follow.
    if (!sample) savePlan(fresh);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settled, waiting]);

  // `again`: sections whose crops to come are planned on for the year.
  const update = (next: Plan, from = planDay, again?: number[]) => {
    if (plan) setPast(p => [...p.slice(1 - UNDO_STEPS), plan]);
    // A change of the gardener's own: the plan has been looked at (the
    // guide's second step).
    const own = { ...next, from, done: { [KEPT]: today(), ...next.done } };
    const seen = course ? followed(own, course, again) : own;
    setPlan(seen);
    savePlan(seen);
  };
  const undo = () => {
    const last = past[past.length - 1];
    if (!last) return;
    setPast(p => p.slice(0, -1));
    setPlan(last);
    savePlan(last);
    setPatch(null);
  };
  // A new size, shape, direction or way of growing keeps what it can.
  const resize = (garden: Garden) => {
    if (!plan) return;
    update(
      reshape(
        plan,
        garden,
        planStatus,
        planDay,
        sunOf(sunlight(garden, lat, leaf), planDay),
        likedDay(forMonths)
      )
    );
    // Nothing chosen: "Plan it for me" would plan only that, and a phone's
    // sheet would cover the settings.
    clear();
  };
  // What stands along a side: the crops stay where they are; the shade and
  // the crops short of sun show at once.
  const setSide = (edge: Edge, kind: Side | 'open') => {
    if (!plan) return;
    const sides = { ...plan.garden.sides };
    if (kind === 'open') delete sides[edge];
    else sides[edge] = kind;
    update({ ...plan, garden: { ...plan.garden, sides } });
  };
  // "Plan it for me", for the month asked for: everything not planted, or only
  // the sections chosen. A time when nothing (of what they like) goes in gives
  // way to the next when something does.
  const planIt = (g: Garden) => {
    if (!plan) return;
    const some = patch === null && sel.length ? sel : undefined;
    // What follows is planned anew with them.
    const bare = plan.sections.map((x, i) =>
      !some || some.includes(i) ? { ...x, next: undefined } : x
    );
    const { k, sections } = soonest(
      ahead,
      today(),
      n => fill(g, bare, n, { past: plan.past, only: some }),
      1,
      some,
      g.fromLikes ? g.likes : undefined
    );
    if (some) return update({ ...plan, garden: g, sections });
    if (k !== forMonths) setWeeks(0);
    update(
      {
        ...plan,
        garden: g,
        // A field (open rows) comes out arranged: each crop in one piece, not
        // a patchwork of blocks.
        sections: g.ground === 'rows' ? inPieces(g, sections, k) : sections,
      },
      dayAt(k)
    );
  };
  // Crop by crop, each moved out of a spot too shady for it.
  const inPieces = (g: Garden, sections: Section[], k: number) => {
    const out = arrange(sections, {
      north: g.north,
      past: plan?.past,
      today: today(),
    });
    const shade = sunOf(sunlight(g, lat, leaf), dayAt(k));
    return shade
      ? fitSun(
          out,
          shade,
          id => allows(wishes(g).style, id) && statusAt(k)(id) === 'now',
          x => !x.planted
        )
      : out;
  };
  const pick = (i: number, add = false) => {
    setPatch(null);
    if (carried) {
      place([i], carried);
      setCarried(null);
      setSel([i]);
    } else setSel(cur => tap(cur, i, add));
  };
  const only = (i: number) => {
    setSel(i >= 0 ? [i] : []);
    setPatch(null);
  };
  // Sections changed together: `change` maps each chosen one.
  const edit = (ids: number[], change: (s: Section) => Section) => {
    if (!plan || !ids.length) return;
    update({
      ...plan,
      sections: plan.sections.map((x, i) => (ids.includes(i) ? change(x) : x)),
    });
  };
  // A crop put into sections: chosen, not yet planted, going in at the time
  // planned for, or the next time it can.
  const place = (ids: number[], crop: string) =>
    edit(ids, x => ({
      ...x,
      crop,
      planted: undefined,
      sow: dayOf(crop),
    }));
  // Marked planted today, or not.
  const plantOn = (ids: number[], planted: string | undefined) => {
    const withCrop = ids.filter(i => plan?.sections[i]?.crop);
    edit(withCrop, x => ({ ...x, planted }));
    // Plants coming up out of the soil, for a few sections: hundreds at once
    // froze a big garden's drawing for seconds.
    if (planted && withCrop.length <= FRESH_MAX) {
      setFresh(withCrop);
      setTimeout(() => setFresh([]), 2500);
    }
  };
  // A job on This week ticked off.
  const tick = (key: string) =>
    plan &&
    update({
      ...plan,
      done: pruneDone({ ...plan.done, [key]: today() }, today()),
    });
  // The ready day Huerta gives a planted section now: kept with it when it
  // comes out, to set against the day it really was.
  const said = (x: Section) => {
    const need = x.crop ? needs[x.crop] : undefined;
    if (!x.crop || !x.planted || !grow || !need?.days || CROP[x.crop]?.note)
      return null;
    const dies = fate(x.crop, need, x.planted, site);
    return readyDay(x.crop, need, growAt(grow, x), x.planted, dies?.day);
  };
  // Sections taken out today, and what was planned to follow in their place,
  // else what goes in now (not a family that grew there in the last year).
  const takeOut = (ids: number[], how: Grown['end'], why?: LostTo) => {
    if (!plan) return;
    const next = finish(plan, ids, today(), how, said, why);
    update(
      {
        ...next,
        sections: takeOver(
          plan,
          next,
          ids,
          id => goesOn(id, 0),
          (sections, only) =>
            fill(plan.garden, sections, 0, { past: next.past, only }),
          today()
        ),
      },
      planDay,
      ids
    );
  };
  // A harvest takes out only the sowings that are ready, or over.
  const end = (ids: number[], how: Grown['end'], why?: LostTo) => {
    if (!plan) return;
    const ripe =
      how === 'harvested' && grow
        ? ids.filter(i => {
            const x = plan.sections[i];
            return (
              !CROP[x.crop ?? '']?.note &&
              ['ready', 'bare'].includes(
                stageOn(
                  x,
                  needs,
                  grow,
                  stageHarvest(year, x.crop ?? ''),
                  today(),
                  today(),
                  site
                )
              )
            );
          })
        : [];
    takeOut(ripe.length ? ripe : ids, how, why);
  };
  const clear = () => {
    setSel([]);
    setPatch(null);
  };
  // The sections a job is about, selected and brought into view.
  const show = (ids: number[]) => {
    setSel(ids);
    setPatch(null);
    setTab('garden');
    toDrawing();
  };
  const name = (id: string) => t(`crops.${id}`);
  // What follows in these sections, by name, in turn: "Then: Kale, Garlic".
  // Over many sections, the ones that follow most.
  const thenOf = (ids: number[]) => {
    const times = new Map<string, number>();
    for (const i of ids)
      for (const r of spots?.[i]?.slice(1) ?? [])
        times.set(r.crop, (times.get(r.crop) ?? 0) + 1);
    const most = [...times].sort((a, z) => z[1] - a[1]).slice(0, THEN_NAMED);
    return most.length
      ? t('planner.then.list', {
          crops:
            most.map(([id]) => name(id)).join(', ') +
            (times.size > THEN_NAMED ? ' …' : ''),
        })
      : null;
  };
  // The day a section's crop is ready, as its panel says it (none where it
  // goes in when it comes to nothing).
  const readyOf = (i: number) => {
    const x = plan?.sections[i];
    if (!x?.crop) return null;
    const start = x.planted ?? (x.sow && x.sow > today() ? x.sow : today());
    if (CROP[x.crop]?.note) return firstCrop(x.crop, year, start);
    const need = needs[x.crop];
    if (!grow || !need?.days) return null;
    if (
      !x.planted &&
      x.sow &&
      x.sow > today() &&
      WONT_GROW.includes(
        inMonth(x.crop, Number(x.sow.slice(5, 7)) - 1, year, need)
      )
    )
      return null;
    return readyDay(
      x.crop,
      need,
      growAt(grow, x),
      start,
      fate(x.crop, need, start, site)?.day
    );
  };
  // A planted crop's stage, from the warmth it has had at the place since.
  const stageOf = (s: Section): Stage => {
    const need = s.crop ? needs[s.crop] : undefined;
    if (!s.crop || !s.planted || !need?.days || !grow) return 'grown';
    const done = growth(s.crop, need, growAt(grow, s), s.planted, today());
    return done < 0.3 ? 'seedling' : done < 0.75 ? 'young' : 'grown';
  };
  const count = (s: Section) => {
    const f = fit(s, plan?.garden.ground === 'rows');
    return f
      ? t(`planner.unit.${(s.crop && UNIT[s.crop]) ?? 'plants'}`, {
          count: f.count,
        })
      : t('planner.scattered');
  };

  if (!plan)
    return (
      <div className='container mx-auto max-w-7xl px-4 py-8'>
        <SkeletonGroup>
          <Skeleton className='h-10 w-72' />
          <Skeleton className='mt-6 h-[28rem] w-full rounded-card' />
        </SkeletonGroup>
      </div>
    );
  const chosen = sel.filter(i => plan.sections[i]);
  const s =
    patch === null && chosen.length === 1
      ? plan.sections[chosen[0]]
      : undefined;
  const north = plan.garden.north ?? 0;
  const axis = axisOf(plan.garden);
  const totals = summary(plan.sections, north);
  // Crops in spots with less sun than they need.
  const shady = plan.sections.flatMap((x, i) =>
    shortOfSun(x, sun) ? [i] : []
  );
  // A spot's sun in the month planned for, said plainly.
  const sunHere = (x: Section) => {
    if (!light) return undefined;
    const m = light.months(x)[shownMonth];
    const w = sunWhen(light, m, shownMonth);
    const month = monthName(shownDay);
    return w === 'none'
      ? t('planner.sun.none', { month })
      : t('planner.sun.here', {
          month,
          count: Math.max(1, Math.round(m.hours)),
          when: t(`planner.sun.when.${w}`),
        });
  };
  const open = plan.garden.ground === 'rows';
  const plants = plan.sections.reduce(
    (n, x) => n + (fit(x, open)?.count ?? 0),
    0
  );
  // The sections in a good pair, and in a pair to keep apart.
  const pairs = (bad: boolean) =>
    plan.sections
      .map((_, i) => i)
      .filter(i => notes(plan.sections, i, north).some(n => n.bad === bad));
  const allPlanted = chosen.every(i => plan.sections[i].planted);
  const tabs = isMobile && !sample;
  const view = tabs ? tab : null;
  // The timeline's day: what grows in each section then (its crop, or by then
  // one that follows it), its stage, and the drawing that day.
  const then = plan.sections.map((x, i): Section => {
    const round =
      later &&
      spots?.[i]
        .slice(1)
        .filter(r => r.from <= shownDay)
        .pop();
    return round
      ? { ...x, crop: round.crop, planted: undefined, sow: round.from }
      : x;
  });
  const stages =
    later && grow
      ? then.map(x =>
          // Planned, but going in when it comes to nothing (soil too warm
          // for its seed, days long enough to bolt it, none outdoors here):
          // it won't go in. (One put in too late grows until the place's
          // climate ends it.)
          !x.planted &&
          x.crop &&
          WONT_GROW.includes(
            due(x, today())
              ? status(x.crop)
              : inMonth(
                  x.crop,
                  Number(x.sow!.slice(5, 7)) - 1,
                  year,
                  needs[x.crop]
                )
          )
            ? 'bare'
            : stageOn(
                x,
                needs,
                grow,
                stageHarvest(year, x.crop ?? ''),
                addDays(today(), 7 * later),
                today(),
                site
              )
        )
      : null;
  // Today, a planted crop already lost or over shows bare too.
  const gone = (x: Section, i: number) =>
    stages
      ? stages[i] === 'bare' || stages[i] === 'lost' || stages[i] === 'resting'
      : Boolean(
          x.crop &&
          x.planted &&
          grow &&
          ['bare', 'lost'].includes(
            stageOn(
              x,
              needs,
              grow,
              stageHarvest(year, x.crop),
              today(),
              today(),
              site
            )
          )
        );
  const drawn = then.map((x, i) => (gone(x, i) ? { ...x, crop: null } : x));
  const cropsAt = (want: GrowthStage[]) =>
    [
      ...new Set(
        then
          .filter((x, i) => x.crop && stages && want.includes(stages[i]))
          .map(x => name(x.crop!))
      ),
    ].join(', ');
  const readyThen = cropsAt(['ready']);
  const growingThen = cropsAt(['seedling', 'young', 'grown']);
  const lostThen = cropsAt(['lost']);
  const restingThen = cropsAt(['fading', 'resting']);
  const beds = new Set(plan.sections.map(x => x.bed)).size;
  // Liked crops that "Plan it for me" found no place for.
  const left = plan.garden.fromLikes
    ? (plan.garden.likes ?? []).filter(
        id =>
          !plan.sections.some(
            x => x.crop === id || nextOf(x)?.crops.includes(id)
          ) && !plan.past?.some(g => g.crop === id)
      )
    : [];
  // What is selected: beside the drawing on a computer, in a sheet over the
  // page's foot on a phone, where it would open out of sight.
  const heading =
    patch !== null
      ? t('planner.bare')
      : s
        ? placeName(t, s, plan.garden)
        : chosen.length
          ? t('planner.selected', { count: chosen.length })
          : null;
  const details = heading && (
    <>
      {patch === null && chosen.length > 1 ? (
        <div className='flex flex-col gap-3'>
          {chosen.length > SHORT_LIST ? (
            <ul className='flex flex-col text-sm'>
              {byCrop(chosen, plan.sections).map(([crop, ids]) => (
                <li key={crop}>
                  <button
                    type='button'
                    onClick={() => setSel(ids)}
                    className='focus-ring flex min-h-11 w-full items-center justify-between gap-3 rounded-md text-left hover:text-primary-text'
                  >
                    <span className='text-foreground'>
                      {crop ? name(crop) : t('planner.mix.empty')}
                    </span>
                    <span className='text-muted-foreground tabular-nums'>
                      {ids.length}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          <ul
            className={cn(
              'flex flex-col gap-1 text-sm',
              chosen.length > SHORT_LIST && 'hidden'
            )}
          >
            {chosen.map(i => (
              <li
                key={`${plan.sections[i].x0}-${plan.sections[i].y0}`}
                className='flex justify-between gap-3'
              >
                <span className='text-foreground'>
                  {plan.sections[i].crop ? name(plan.sections[i].crop!) : '–'}
                </span>
                <span className='text-right text-muted-foreground'>
                  {placeName(t, plan.sections[i], plan.garden)}
                </span>
              </li>
            ))}
          </ul>
          <div className='flex flex-wrap gap-2'>
            <Button variant='outline' onClick={() => setChoosing('crop')}>
              {t('planner.choose')}
            </Button>
            {/* All in the ground already: the way back instead. */}
            {allPlanted ? (
              <Button
                variant='outline'
                onClick={() => plantOn(chosen, undefined)}
              >
                {t('planner.notPlanted')}
              </Button>
            ) : (
              <Button onClick={() => plantOn(chosen, today())}>
                {t(goesIn(chosen.map(i => plan.sections[i].crop)))}
              </Button>
            )}
            {/* Many sections reshaped at once: those that follow
                              one another in a bed joined, or each cut in two. */}
            <Button
              variant='outline'
              disabled={
                !chosen.some(i =>
                  chosen.some(
                    j =>
                      plan.sections[j].bed === plan.sections[i].bed &&
                      plan.sections[j].part === plan.sections[i].part + 1
                  )
                )
              }
              onClick={() => {
                const next = joinSections(plan.sections, chosen, axis);
                update({ ...plan, sections: next.sections });
                setSel(next.ids);
              }}
            >
              {t('planner.many.join')}
            </Button>
            <Button
              variant='outline'
              onClick={() => {
                const next = splitSections(plan.sections, chosen, axis);
                update({ ...plan, sections: next.sections });
                setSel(next.ids);
              }}
            >
              {t('planner.many.split')}
            </Button>
            <Button variant='ghost' onClick={clear}>
              {t('planner.clearSelection')}
            </Button>
          </div>
        </div>
      ) : null}
      {patch !== null ? (
        <div className='flex flex-col gap-3'>
          <p className='text-sm text-muted-foreground'>
            {t('planner.bareText')}
          </p>
          <Button
            className='self-start'
            onClick={() => {
              const first = plan.sections.length;
              const back = restoreBed(plan, patch);
              update({
                ...back,
                sections: fill(plan.garden, back.sections, forMonths, {
                  past: plan.past,
                  only: back.sections.flatMap((x, k) => (x.crop ? [] : [k])),
                }),
              });
              only(first);
            }}
          >
            {t('planner.putBed')}
          </Button>
        </div>
      ) : null}
      {s ? (
        <SectionPanel
          // Another section starts with its own panel.
          key={plan.sections.indexOf(s)}
          section={s}
          index={plan.sections.indexOf(s)}
          sections={plan.sections}
          garden={plan.garden}
          advice={advice}
          harvest={s.crop ? year?.crops[s.crop]?.harvest : undefined}
          grow={grow}
          year={year}
          need={s.crop ? needs[s.crop] : undefined}
          count={count}
          sunHere={sunHere(s)}
          short={shortOfSun(s, sun)}
          onChoose={() => setChoosing('crop')}
          rounds={spots?.[plan.sections.indexOf(s)]}
          onFollow={setFollowing}
          onPlanted={planted => plantOn(chosen, planted)}
          past={plan.past}
          onEnd={(how, why) => end(chosen, how, why)}
          onPick={ids => {
            setSel(ids);
            setPatch(null);
          }}
          onDay={day =>
            edit(
              chosen.filter(i => plan.sections[i]?.crop),
              x => ({ ...x, planted: day })
            )
          }
          onSplit={() =>
            update({
              ...plan,
              sections: split(plan.sections, plan.sections.indexOf(s), axis),
            })
          }
          onMerge={dir => {
            const i = plan.sections.indexOf(s);
            const next = merge(plan.sections, i, dir, axis);
            update({ ...plan, sections: next });
            only(
              next.findIndex(
                x =>
                  x.bed === s.bed &&
                  x.part === Math.max(0, s.part + Math.min(0, dir))
              )
            );
          }}
          onLength={delta =>
            update({
              ...plan,
              sections: lengthen(
                plan.sections,
                plan.sections.indexOf(s),
                delta,
                axis
              ),
            })
          }
          onDeleteBed={() => {
            update(removeBed(plan, s.bed));
            // What was chosen is gone: nothing is chosen now.
            only(-1);
          }}
        />
      ) : null}
    </>
  );
  // Choosing what follows: the crop before it, when each goes in once that is
  // out, and the choice kept, with what comes after it planned on.
  const before =
    following !== null && s
      ? (spots?.[plan.sections.indexOf(s)][following] ?? null)
      : null;
  const longDay = (day: string) =>
    new Intl.DateTimeFormat(i18n.language, {
      day: 'numeric',
      month: 'long',
    }).format(new Date(`${day}T12:00:00`));
  const freeAfter = before?.free && before.free > now ? before.free : now;
  const dayAfter = (id: string) => course && goesInAfter(id, freeAfter, course);
  const whenAfter: When = id => {
    const day = dayAfter(id);
    return day
      ? {
          now: day <= addDays(freeAfter, 14),
          text: t(
            CROP[id].how === 'sow' ? 'planner.sowIn' : 'planner.plantIn',
            { month: monthName(day) }
          ),
        }
      : { now: false, text: t('status.not_here') };
  };
  const goOn = (crop: string | null) => {
    if (!s || following === null) return;
    const i = plan.sections.indexOf(s);
    update(
      {
        ...plan,
        sections: plan.sections.map(x =>
          x === s ? follow(x, following, crop) : x
        ),
      },
      planDay,
      [i]
    );
    setFollowing(null);
  };
  const tools = (
    <div
      className={cn(
        'flex flex-wrap items-center gap-x-3 gap-y-2 border-border p-3 max-sm:text-sm sm:gap-x-4 sm:gap-y-3 sm:p-4',
        isMobile ? 'border-t' : 'border-b'
      )}
    >
      {/* The setup folds into one line that says what it is, so the
                garden comes first. */}
      <Button
        variant='ghost'
        aria-expanded={setupOpen}
        onClick={() => setSetupOpen(open => !open)}
        className={cn(
          chip(setupOpen),
          'max-w-full max-sm:-order-2 max-sm:max-w-[calc(100%-4rem)]'
        )}
      >
        <SlidersHorizontal className='size-4' />
        <span className='truncate'>
          <span className='max-sm:sr-only'>{t('planner.setupLabel')} </span>
          {t('planner.setup', {
            width: plan.garden.width,
            length: plan.garden.length,
            ground: t(`planner.ground.${plan.garden.ground ?? 'raised'}`),
          })}
        </span>
        <ChevronDown
          className={cn(
            'size-4 transition-transform duration-base',
            setupOpen && 'rotate-180'
          )}
        />
      </Button>
      <Button
        aria-haspopup='dialog'
        className='max-sm:px-4 max-sm:text-sm'
        onClick={() => choose('plan')}
      >
        {t('planner.auto')}
      </Button>
      <Button
        variant='outline'
        onClick={undo}
        disabled={!past.length}
        // Beside the setup on a phone, where it would take a row.
        className='max-sm:-order-1 max-sm:ml-auto max-sm:px-4 max-sm:text-sm'
        aria-label={t('planner.undo')}
      >
        <Undo2 className='size-4' />
        <span className='max-sm:sr-only'>{t('planner.undo')}</span>
      </Button>
      {/* Liked, but with no room or season for it in this plan. */}
      {left.length ? (
        <p className='basis-full text-xs text-muted-foreground'>
          {t('planner.likes.left', {
            crops: left.map(name).join(', '),
          })}
        </p>
      ) : null}
      {setupOpen ? (
        <div className='flex basis-full flex-wrap items-center gap-x-3 gap-y-2 border-t border-border pt-3 sm:gap-x-4 sm:gap-y-3'>
          {(['width', 'length'] as const).map(key => (
            <label
              key={key}
              className='flex items-center gap-2 text-sm text-muted-foreground'
            >
              {t(`planner.${key}`)}
              <Input
                id={`planner-${key}`}
                type='number'
                min={MIN_SIDE}
                max={MAX_SIDE[key]}
                step={0.5}
                defaultValue={plan.garden[key]}
                key={`${key}-${plan.garden[key]}`}
                className='h-9 w-18 max-sm:text-sm sm:w-20'
                // Past the limit, back to it as it is typed.
                onChange={e => {
                  if (Number(e.target.value) > MAX_SIDE[key])
                    e.target.value = String(MAX_SIDE[key]);
                }}
                onKeyDown={e => {
                  if (e.key === 'Enter') e.currentTarget.blur();
                }}
                onBlur={e => {
                  const v = Math.min(
                    MAX_SIDE[key],
                    Math.max(
                      MIN_SIDE,
                      Number(e.target.value) || plan.garden[key]
                    )
                  );
                  // What is in use, even where it did not change.
                  e.target.value = String(v);
                  if (v !== plan.garden[key])
                    resize({ ...plan.garden, [key]: v });
                }}
              />
              {t('planner.metres')}
            </label>
          ))}
          <div
            className='flex gap-2'
            role='group'
            aria-label={t('planner.shapeLabel')}
          >
            {(['rect', 'L'] as const).map(shape => (
              <Button
                key={shape}
                variant='ghost'
                aria-pressed={plan.garden.shape === shape}
                className={chip(plan.garden.shape === shape)}
                onClick={() => resize({ ...plan.garden, shape })}
              >
                {t(`planner.shape.${shape}`)}
              </Button>
            ))}
          </div>
          <Select
            value={plan.garden.ground ?? 'raised'}
            onValueChange={v => resize({ ...plan.garden, ground: v as Ground })}
          >
            <SelectTrigger
              aria-label={t('planner.groundLabel')}
              className='h-9 w-auto max-sm:text-sm'
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {GROUNDS.map(g => (
                <SelectItem key={g} value={g}>
                  {t(`planner.ground.${g}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div
            className='flex items-center gap-2'
            role='group'
            aria-label={t('planner.runLabel')}
          >
            <span className='text-sm text-muted-foreground'>
              {t('planner.runLabel')}
            </span>
            {([false, true] as const).map(across => (
              <Button
                key={String(across)}
                variant='ghost'
                aria-pressed={Boolean(plan.garden.across) === across}
                className={chip(Boolean(plan.garden.across) === across)}
                onClick={() => resize({ ...plan.garden, across })}
              >
                {t(`planner.run.${across ? 'across' : 'along'}`)}
              </Button>
            ))}
          </div>
          <div
            className='flex flex-wrap items-center gap-2'
            role='group'
            aria-label={t('planner.aroundLabel')}
          >
            <span className='text-sm text-muted-foreground'>
              {t('planner.aroundLabel')}
            </span>
            {EDGES.map(edge => (
              <Select
                key={edge}
                value={plan.garden.sides?.[edge] ?? 'open'}
                onValueChange={v => setSide(edge, v as Side | 'open')}
              >
                <SelectTrigger
                  aria-label={t(`planner.side.${facing(plan.garden, edge)}`)}
                  className='h-9 w-auto max-sm:text-sm'
                >
                  <span className='text-muted-foreground'>
                    {t(`planner.side.${facing(plan.garden, edge)}`)}
                  </span>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SIDE_KINDS.map(kind => (
                    <SelectItem key={kind} value={kind}>
                      {t(`planner.sideKind.${kind}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ))}
            <p className='basis-full text-xs text-muted-foreground'>
              {t('planner.aroundHint')}
            </p>
          </div>
          {(
            [
              ['soil', TEXTURES, soil.texture],
              ['acidity', ACIDITIES, soil.acidity],
            ] as const
          ).map(([key, values, value]) => (
            <Select
              key={key}
              value={value}
              onValueChange={v =>
                update({
                  ...plan,
                  garden: { ...plan.garden, [key]: v },
                })
              }
            >
              <SelectTrigger
                aria-label={t(`planner.${key}Label`)}
                className='h-9 w-auto max-sm:text-sm'
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {values.map(v => (
                  <SelectItem key={v} value={v}>
                    {t(`planner.${key}.${v}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ))}
          {year?.soil ? (
            <p className='basis-full text-xs text-muted-foreground'>
              {t('planner.soilHint', {
                place: shownPlace(year),
                texture: t(`planner.soilWord.${textureOf(year.soil)}`),
                ph: year.soil.ph.toLocaleString(i18n.language),
              })}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
  return (
    <>
      <SEO
        title={t('planner.seoTitle')}
        description={t('planner.description')}
        canonicalUrl={localizedPath(
          '/huerta/garden-planner/',
          pathLanguage(window.location.pathname) ?? 'en'
        )}
      />
      <div className='container mx-auto max-w-7xl px-4 py-8'>
        <header className='mb-4 flex flex-col gap-4 sm:mb-8 sm:gap-6'>
          <ScopeHeader
            title={t('planner.title')}
            scopeLabel={
              sample
                ? t('planner.sample', { place: shownPlace(advice) })
                : (forMonths
                    ? t('planner.forMonth', {
                        month: monthName(target),
                        place: shownPlace(advice),
                      })
                    : t('planner.for', { place: shownPlace(advice) })) +
                  (offlineDay(advice, i18n.language)
                    ? ` · ${t('offline', { day: offlineDay(advice, i18n.language) })}`
                    : '')
            }
            action={
              <div className='flex flex-wrap gap-2'>
                {huertaApiConfigured ? <GardenPicker /> : null}
                {huertaApiConfigured ? (
                  <Button variant='outline' onClick={() => setPicking(p => !p)}>
                    <MapPinned />
                    {sample ? t('planner.choosePlace') : t('change')}
                  </Button>
                ) : null}
              </div>
            }
          />
          {picking ? (
            <PlacePicker
              onPick={chosen => {
                savePlace(chosen);
                onMoved();
              }}
            />
          ) : null}
        </header>

        <div className='mb-4 flex flex-col gap-4 empty:hidden sm:mb-8 sm:gap-6'>
          {plan.sections.some(x => x.planted) ? null : (
            <GardenGuide
              done={[Boolean(savedPlace()), Boolean(plan.done?.[KEPT])]}
              empty={!plan.sections.some(x => x.crop)}
              month={forMonths ? monthName(target) : undefined}
              onLikes={() => choose('likes')}
              onKeep={() => tick(KEPT)}
              onPlace={chosen => {
                savePlace(chosen);
                onMoved();
              }}
            />
          )}
          {tabs ? (
            <CategoryChips
              chips={(['garden', 'list', 'week'] as const).map(value => ({
                value,
                label: t(`planner.tab.${value}`),
              }))}
              value={tab}
              onChange={value => setTab(value as 'garden' | 'list' | 'week')}
              className='justify-start'
            />
          ) : null}
          {sample || view === 'garden' || view === 'list' ? null : (
            <GardenThisWeek
              plan={plan}
              advice={placeAdvice}
              needs={needs}
              year={year}
              today={today()}
              where={i => placeName(t, plan.sections[i], plan.garden)}
              onSow={ids => plantOn(ids, today())}
              onUnsow={ids => plantOn(ids, undefined)}
              onDone={tick}
              onUndo={key => {
                const done = { ...plan.done };
                delete done[key];
                update({ ...plan, done });
              }}
              onShow={show}
              folded={!isMobile}
              follows={i => spots?.[i][1]}
              // A crop the climate ends before it is ready is kept as lost to
              // the cold.
              onReplan={ids => takeOut(ids, 'lost', 'cold')}
              onEnd={ids => end(ids, 'harvested')}
              onRate={(at, rating) =>
                update({
                  ...plan,
                  past: plan.past?.map((g, i) =>
                    at.includes(i) ? { ...g, rating } : g
                  ),
                })
              }
              onForget={at =>
                update({
                  ...plan,
                  past: plan.past?.filter((_, i) => !at.includes(i)),
                })
              }
            />
          )}
        </div>

        {view === 'list' ? (
          <section className='rounded-card bg-card p-4 elevation-raised'>
            <CropList
              plan={plan}
              when={when}
              dayOf={dayOf}
              today={today()}
              readyOf={readyOf}
              thenOf={thenOf}
              onSections={sections => update({ ...plan, sections })}
              onShow={show}
            />
          </section>
        ) : null}
        {view === 'week' || view === 'list' ? null : (
          <section className='overflow-hidden rounded-card bg-card elevation-raised'>
            {isMobile ? null : tools}
            <div className='grid lg:grid-cols-[minmax(0,1fr)_22rem]'>
              <div ref={modelRef} className='min-w-0 bg-background/40'>
                {carried ? (
                  <div
                    role='status'
                    className='flex items-center justify-between gap-3 bg-band px-4 py-1 text-sm font-medium text-band-foreground'
                  >
                    {t('planner.carry', { crop: name(carried) })}
                    <Button
                      variant='ghost'
                      className='text-band-foreground hover:bg-transparent hover:text-band-foreground hover:underline dark:hover:bg-transparent dark:hover:text-band-foreground'
                      onClick={() => setCarried(null)}
                    >
                      {t('gardens.cancel')}
                    </Button>
                  </div>
                ) : null}
                {/* Every bed deleted: still the ground, to put one back. */}
                {plan.sections.length > 0 || plan.bare?.length ? (
                  <GardenModel
                    garden={plan.garden}
                    sunAt={light ? x => level(light, x, shownMonth) : undefined}
                    lat={lat}
                    day={shownDay}
                    leaf={leaf}
                    sections={drawn}
                    selected={patch === null ? chosen : []}
                    onSelect={pick}
                    onSelectArea={ids => {
                      setSel(cur => [...new Set([...cur, ...ids])]);
                      setPatch(null);
                    }}
                    onBeds={beds => {
                      setSel(
                        plan.sections.flatMap((x, k) =>
                          beds.includes(x.bed) ? [k] : []
                        )
                      );
                      setPatch(null);
                    }}
                    onBed={i =>
                      setSel(
                        plan.sections.flatMap((x, k) =>
                          x.bed === plan.sections[i].bed ? [k] : []
                        )
                      )
                    }
                    onDropCrop={(i, crop) =>
                      place(chosen.includes(i) ? chosen : [i], crop)
                    }
                    onClear={clear}
                    onArea={setArea}
                    stage={
                      stages ? x => drawnAs(stages[drawn.indexOf(x)]) : stageOf
                    }
                    fresh={fresh}
                    bare={plan.bare}
                    onBare={setPatch}
                    onTurnNorth={delta =>
                      update({
                        ...plan,
                        garden: {
                          ...plan.garden,
                          north:
                            ((((plan.garden.north ?? 0) + delta) % 360) + 360) %
                            360,
                        },
                      })
                    }
                    label={
                      s?.crop
                        ? {
                            name: name(then[chosen[0]].crop!),
                            count: count(then[chosen[0]]),
                          }
                        : undefined
                    }
                    title={t('planner.model')}
                  />
                ) : (
                  <p className='p-8 text-muted-foreground'>
                    {t('planner.noRoom')}
                  </p>
                )}
                {/* Under the drawing on a phone, so the garden is on the first
                    screen. */}
                {isMobile ? tools : null}
                {grow ? (
                  <Timeline
                    weeks={weeks}
                    onWeeks={setWeeks}
                    line={
                      [
                        readyThen &&
                          t('planner.timeline.ready', { crops: readyThen }),
                        growingThen &&
                          t('planner.timeline.growing', { crops: growingThen }),
                        lostThen &&
                          t('planner.timeline.lost', { crops: lostThen }),
                        restingThen &&
                          t('planner.timeline.resting', {
                            crops: restingThen,
                          }),
                      ]
                        .filter(Boolean)
                        .join(' · ') || t('planner.timeline.empty')
                    }
                  />
                ) : null}
                <Palette
                  when={when}
                  count={patch === null ? chosen.length : 0}
                  carried={carried}
                  onPick={crop => {
                    if (patch === null && chosen.length)
                      return place(chosen, crop);
                    // No bed yet: the drawing asks for one.
                    setPatch(null);
                    setCarried(crop === carried ? null : crop);
                    if (crop !== carried) toDrawing();
                  }}
                  onDrop={(i, crop) =>
                    place(chosen.includes(i) ? chosen : [i], crop)
                  }
                />
                <div className='flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-border px-4 py-2 text-sm text-muted-foreground'>
                  <span>
                    {t(open ? 'planner.strips' : 'planner.beds', {
                      count: beds,
                    })}{' '}
                    · {t('planner.plants', { count: plants })}
                  </span>
                  <Button
                    variant='link'
                    className='h-auto p-0 text-muted-foreground'
                    title={t('planner.goodHint')}
                    disabled={!totals.good}
                    onClick={() => setSel(pairs(false))}
                  >
                    {t('planner.goodPairs', { count: totals.good })}
                  </Button>
                  <Button
                    variant='link'
                    className={cn(
                      'h-auto p-0',
                      totals.bad.length
                        ? 'text-destructive-text'
                        : 'text-muted-foreground'
                    )}
                    title={t('planner.badHint')}
                    disabled={!totals.bad.length}
                    onClick={() => setSel(pairs(true))}
                  >
                    {totals.bad.length
                      ? t('planner.badPairs', { count: totals.bad.length })
                      : t('planner.noBadPairs')}
                  </Button>
                  {shady.length ? (
                    <Button
                      variant='link'
                      className='h-auto p-0 text-destructive-text'
                      title={t('planner.sun.shortHint')}
                      onClick={() => setSel(shady)}
                    >
                      {t('planner.sun.shortCount', { count: shady.length })}
                    </Button>
                  ) : null}
                  <span>{t('planner.faded')}</span>
                </div>
              </div>

              {
                <aside className='border-t border-border lg:relative lg:border-t-0 lg:border-l'>
                  {/* On a computer it scrolls on its own, as tall as the
                      drawing's column: a field's long list no longer stretches
                      the card far below its drawing. */}
                  <div className='flex flex-col gap-5 p-4 lg:absolute lg:inset-0 lg:overflow-y-auto'>
                    {isMobile || !heading ? (
                      isMobile ? (
                        <p className='text-sm text-muted-foreground'>
                          {t('planner.noneSelected')}
                        </p>
                      ) : (
                        <CropList
                          plan={plan}
                          when={when}
                          dayOf={dayOf}
                          today={today()}
                          readyOf={readyOf}
                          thenOf={thenOf}
                          onSections={sections => update({ ...plan, sections })}
                          onShow={show}
                        />
                      )
                    ) : null}
                    {details && !isMobile ? (
                      <div className='flex flex-col gap-3'>
                        <h2 className='type-micro text-muted-foreground'>
                          {heading}
                        </h2>
                        {details}
                      </div>
                    ) : null}
                    <div>
                      <h2 className='type-micro mb-2 text-muted-foreground'>
                        {t('planner.allBeds')}
                      </h2>
                      <ul className='flex flex-col gap-1'>
                        {plan.sections.map((x, i) =>
                          x.crop ? (
                            <li key={`${x.bed}-${x.x0}-${x.y0}`}>
                              <button
                                type='button'
                                aria-current={
                                  patch === null && chosen.includes(i)
                                }
                                onClick={() => pick(i)}
                                className='focus-ring grid w-full grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-3 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-muted aria-[current=true]:bg-muted'
                              >
                                <img
                                  src={photo(x.crop)}
                                  alt=''
                                  className='size-8 rounded-md object-cover'
                                />
                                <span className='min-w-0'>
                                  <span className='block truncate font-medium text-foreground'>
                                    {name(x.crop)}
                                    {notes(plan.sections, i, north).some(
                                      n => n.bad
                                    ) ? (
                                      <span className='ml-1 font-bold text-destructive-text'>
                                        !
                                      </span>
                                    ) : null}
                                  </span>
                                  <span className='block text-xs text-muted-foreground'>
                                    {placeName(t, x, plan.garden)}
                                  </span>
                                  {thenOf([i]) ? (
                                    <span className='block text-xs text-muted-foreground'>
                                      {thenOf([i])}
                                    </span>
                                  ) : null}
                                </span>
                                <span className='flex items-center gap-1 text-xs text-muted-foreground tabular-nums'>
                                  {x.planted ? (
                                    <Check className='size-3.5 text-primary-text' />
                                  ) : null}
                                  {count(x)}
                                </span>
                              </button>
                            </li>
                          ) : null
                        )}
                      </ul>
                    </div>
                  </div>
                </aside>
              }
            </div>
          </section>
        )}
        <p className='mt-4 text-sm text-muted-foreground'>
          {t('planner.footnote', {
            date: new Intl.DateTimeFormat(i18n.language, {
              day: 'numeric',
              month: 'long',
            }).format(new Date(`${advice.day}T12:00:00`)),
          })}
        </p>
      </div>
      {/* Not modal: the drawing above it stays in use, another bed a tap
          away. While Select is on it waits, so it is not in a drag's way. */}
      <Sheet
        modal={false}
        open={sheetOpen}
        onOpenChange={next => {
          if (!next) clear();
        }}
      >
        <SheetContent
          side='bottom'
          aria-describedby={undefined}
          className='max-h-[55dvh] outline-none'
          onInteractOutside={e => e.preventDefault()}
          // Focus goes to the sheet, not to its first link, which showed a ring.
          onOpenAutoFocus={e => {
            e.preventDefault();
            (e.currentTarget as HTMLElement).focus();
          }}
        >
          <SheetHeader>
            <SheetTitle className='type-micro text-muted-foreground'>
              {heading}
            </SheetTitle>
          </SheetHeader>
          {details}
        </SheetContent>
      </Sheet>
      <CropDialog
        open={choosing === 'crop'}
        onClose={() => setChoosing(null)}
        title={t('planner.choose')}
        when={when}
        onPick={crop => {
          place(chosen, crop);
          setChoosing(null);
        }}
      />
      <CropDialog
        open={before !== null}
        onClose={() => setFollowing(null)}
        title={before ? t('planner.then.ask', { crop: name(before.crop) }) : ''}
        text={
          before?.free
            ? t('planner.then.free', { date: longDay(before.free) })
            : undefined
        }
        // Not those that go in nowhere here.
        crops={before ? CROPS.filter(c => dayAfter(c.id)) : []}
        when={whenAfter}
        onPick={goOn}
      >
        <DialogFooter>
          <Button variant='outline' onClick={() => goOn(null)}>
            {t('planner.then.leave')}
          </Button>
        </DialogFooter>
      </CropDialog>
      <PlanDialog
        open={choosing === 'plan'}
        onClose={() => setChoosing(null)}
        ahead={ahead}
        months={
          year
            ? Array.from({ length: 12 }, (_, i) => {
                const first = monthAhead(today(), i + 1);
                const label = monthName(
                  first,
                  first.slice(0, 4) !== today().slice(0, 4)
                );
                return (
                  label.charAt(0).toLocaleUpperCase(i18n.language) +
                  label.slice(1)
                );
              })
            : []
        }
        onAhead={setAhead}
        style={plan.garden.fromLikes ? 'likes' : (plan.garden.style ?? 'mixed')}
        onLikes={() => setChoosing('likes')}
        // The beds stay as they are; Undo brings the likes back.
        onReset={
          plan.garden.likes?.length
            ? () =>
                update({
                  ...plan,
                  garden: {
                    ...plan.garden,
                    likes: undefined,
                    fromLikes: false,
                  },
                })
            : undefined
        }
        onStyle={style => {
          setChoosing(null);
          planIt({ ...plan.garden, style, fromLikes: false });
        }}
      />
      <LikesDialog
        open={choosing === 'likes'}
        likes={plan.garden.likes ?? []}
        when={whenFor(ahead)}
        onClose={() => setChoosing(null)}
        onPlan={likes => {
          setChoosing(null);
          planIt({ ...plan.garden, likes, fromLikes: true });
        }}
      />
    </>
  );
}

type T = ReturnType<typeof useTranslation>['t'];

/** The crops, to drag onto a bed or tap into the selected sections (with none
 *  selected, a tapped one asks for its bed); those that go in now come
 *  first. */
function Palette({
  when,
  count,
  carried,
  onPick,
  onDrop,
}: {
  /** When a crop goes in: "Sow now", "Plant in March". */
  when: When;
  /** Sections selected: a tapped crop goes into them. */
  count: number;
  /** The crop tapped with none selected, waiting for its bed. */
  carried: string | null;
  onPick: (crop: string) => void;
  /** A crop dropped on section `index` by touch (a mouse drops on the model). */
  onDrop: (index: number, crop: string) => void;
}) {
  const { t } = useTranslation('huerta');
  const [kind, setKind] = useState<string>('all');
  const [term, setTerm] = useState('');
  const lifted = useTouchDrag(onDrop);
  const crops = useMemo(() => {
    const text = term.trim().toLowerCase();
    return CROPS.filter(
      c =>
        (kind === 'all' || c.kind === kind) &&
        (t(`crops.${c.id}`).toLowerCase().includes(text) ||
          c.scientific.toLowerCase().includes(text))
    )
      .map(c => ({ ...c, when: when(c.id) }))
      .sort(
        (a, z) =>
          Number(z.when.now) - Number(a.when.now) ||
          t(`crops.${a.id}`).localeCompare(t(`crops.${z.id}`))
      );
  }, [kind, term, when, t]);
  return (
    <div className='border-t border-border p-4'>
      {/* The hint drops under the title and search on a phone. */}
      <div className='mb-3 flex flex-wrap items-center gap-x-4 gap-y-1'>
        <h2 className='text-base font-semibold text-foreground'>
          {t('planner.palette.title')}
        </h2>
        <p className='order-last basis-full text-sm text-muted-foreground sm:order-none sm:flex-1 sm:basis-auto sm:text-right'>
          {count
            ? t('planner.palette.toSelected', { count })
            : t('planner.palette.hint')}
        </p>
        <label className='relative ml-auto sm:ml-0'>
          <Search className='pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground' />
          <Input
            type='search'
            value={term}
            onChange={e => setTerm(e.target.value)}
            placeholder={t('map.search')}
            aria-label={t('map.search')}
            className='h-9 w-40 rounded-full pl-8 text-sm sm:w-48'
          />
        </label>
      </div>
      <CategoryChips
        chips={KINDS.map(value => ({
          value,
          label: t(`kinds.${value}`),
          icon: huertaImage(`kinds/${value}`),
        }))}
        value={kind}
        onChange={setKind}
        // One row on a phone, scrolled sideways, narrower chips and no bar, so
        // the crops stay near the garden.
        className='flex-nowrap justify-start gap-1.5 overflow-x-auto sm:flex-wrap sm:gap-2 [&>*]:shrink-0 max-sm:[&>button]:px-3 max-sm:[&_img]:size-5 max-sm:[scrollbar-width:none] max-sm:[&::-webkit-scrollbar]:hidden'
      />
      <ul
        ref={lifted.list}
        // Two rows scrolled sideways on a phone; a grid that scrolls down above.
        className='mt-3 grid auto-cols-[9.5rem] grid-flow-col grid-rows-2 gap-2 overflow-x-auto p-0.5 max-sm:[scrollbar-width:none] max-sm:[&::-webkit-scrollbar]:hidden sm:max-h-[22rem] sm:auto-cols-auto sm:grid-flow-row sm:grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] sm:grid-rows-none sm:overflow-x-visible sm:overflow-y-auto'
      >
        {crops.map(c => (
          <li key={c.id} className='min-w-0'>
            <button
              type='button'
              data-crop={c.id}
              draggable
              onDragStart={e => {
                e.dataTransfer.setData(CROP_DRAG, c.id);
                e.dataTransfer.effectAllowed = 'copy';
              }}
              aria-pressed={c.id === carried}
              onClick={() => onPick(c.id)}
              className='focus-ring flex w-full cursor-grab touch-manipulation items-center gap-2 rounded-lg bg-card p-1.5 text-left text-sm elevation-raised select-none hover:bg-muted active:cursor-grabbing aria-pressed:ring-2 aria-pressed:ring-primary [-webkit-touch-callout:none]'
            >
              <img
                src={photo(c.id)}
                alt=''
                draggable={false}
                // Not the long press's target: a held photo opens the
                // browser's image menu, which cancels the touch.
                className='pointer-events-none size-9 rounded-md object-cover'
              />
              <span className='min-w-0'>
                <span className='block truncate font-medium text-foreground'>
                  {t(`crops.${c.id}`)}
                </span>
                <span
                  className={cn(
                    'block truncate text-xs',
                    c.when.now
                      ? 'font-medium text-primary-text'
                      : 'text-muted-foreground'
                  )}
                >
                  {c.when.text}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {crops.length ? null : (
        <p className='py-4 text-sm text-muted-foreground'>
          {t('map.noResults')}
        </p>
      )}
      {lifted.lifted
        ? createPortal(
            // Placed by transform from its corner; the inner offsets keep it
            // above the finger, where the bed under it stays in sight.
            <img
              ref={lifted.ghost}
              src={photo(lifted.lifted)}
              alt=''
              className='pointer-events-none fixed top-0 left-0 z-50 -mt-17 -ml-7 size-14 rounded-lg object-cover shadow-lg ring-2 ring-primary will-change-transform'
              style={{
                transform: `translate(${lifted.at.current[0]}px, ${lifted.at.current[1]}px)`,
              }}
            />,
            document.body
          )
        : null}
    </div>
  );
}

/** How long a finger holds a crop before it lifts: shorter is a scroll. */
const LIFT_MS = 280;

/** Drag by touch, which HTML drag and drop does not do on phones: hold a crop
 *  tile until it lifts (a buzz, where the phone has one), move it over a bed,
 *  let go. A finger that moves before it lifts scrolls the strip as before.
 *  Returns the list's ref and where the lifted crop is. */
function useTouchDrag(onDrop: (index: number, crop: string) => void) {
  const list = useRef<HTMLUListElement>(null);
  const drop = useRef(onDrop);
  drop.current = onDrop;
  // The crop lifted (one render when it lifts, one when it drops); the
  // finger's moves go straight to the lifted image's style, so a move costs
  // no render: a render of the garden per move (up to 1,500 plants) took
  // ~140 ms on a phone, and the browser then took the gesture as a scroll.
  const [lifted, setLifted] = useState<string | null>(null);
  const ghost = useRef<HTMLImageElement>(null);
  const at = useRef<[number, number]>([0, 0]);
  useEffect(() => {
    const ul = list.current;
    if (!ul) return;
    let hold = 0;
    let start: { crop: string; x: number; y: number } | null = null;
    let dragging = false;
    let over: number | null = null;
    // The model's outline for the bed under the finger (GardenModel), moved
    // by its attributes: a render of the garden per new bed took half a
    // second on a phone.
    const outline = (bed: number | null) => {
      over = bed;
      const mark = document.querySelector('[data-touch-over]');
      const poly =
        bed === null
          ? null
          : document.querySelector(`polygon[data-sec="${bed}"]`);
      if (!mark) return;
      mark.setAttribute('points', poly?.getAttribute('points') ?? '');
      mark.setAttribute('visibility', poly ? 'visible' : 'hidden');
    };
    const follow = (x: number, y: number) => {
      at.current = [x, y];
      if (ghost.current)
        ghost.current.style.transform = `translate(${x}px, ${y}px)`;
    };
    const bedAt = (x: number, y: number) => {
      const bed = document.elementFromPoint(x, y)?.closest('[data-sec]');
      return bed ? Number(bed.getAttribute('data-sec')) : null;
    };
    const end = () => {
      window.clearTimeout(hold);
      start = null;
      dragging = false;
      setLifted(null);
      if (over !== null) outline(null);
    };
    // A long press on a tile is ours: no image or text menu.
    const menu = (e: Event) => {
      if ((e.target as Element).closest('[data-crop]')) e.preventDefault();
    };
    const down = (e: TouchEvent) => {
      const tile = (e.target as Element).closest<HTMLElement>('[data-crop]');
      if (!tile || e.touches.length > 1) return;
      const f = e.touches[0];
      start = { crop: tile.dataset.crop!, x: f.clientX, y: f.clientY };
      hold = window.setTimeout(() => {
        if (!start) return;
        dragging = true;
        navigator.vibrate?.(15);
        follow(start.x, start.y);
        setLifted(start.crop);
      }, LIFT_MS);
    };
    const move = (e: TouchEvent) => {
      if (!start) return;
      const f = e.touches[0];
      if (dragging) {
        e.preventDefault(); // the page holds still under the lifted crop
        follow(f.clientX, f.clientY);
        const bed = bedAt(f.clientX, f.clientY);
        if (bed !== over) outline(bed);
      } else if (Math.hypot(f.clientX - start.x, f.clientY - start.y) > 8)
        end();
    };
    const up = (e: TouchEvent) => {
      if (dragging && start) {
        e.preventDefault(); // no tap after a drop
        const f = e.changedTouches[0];
        const bed = bedAt(f.clientX, f.clientY);
        if (bed !== null) drop.current(bed, start.crop);
      }
      end();
    };
    ul.addEventListener('touchstart', down, { passive: true });
    ul.addEventListener('touchmove', move, { passive: false });
    ul.addEventListener('touchend', up);
    ul.addEventListener('touchcancel', end);
    ul.addEventListener('contextmenu', menu);
    return () => {
      ul.removeEventListener('contextmenu', menu);
      window.clearTimeout(hold);
      ul.removeEventListener('touchstart', down);
      ul.removeEventListener('touchmove', move);
      ul.removeEventListener('touchend', up);
      ul.removeEventListener('touchcancel', end);
    };
  }, []);
  return { list, lifted, ghost, at };
}

/** Under the drawing: a slider from today to a year ahead (the drawing shows
 *  the garden on that day) and a line saying what is ready and growing then. */
function Timeline({
  weeks,
  onWeeks,
  line,
}: {
  weeks: number;
  onWeeks: (weeks: number) => void;
  line: string;
}) {
  const { t, i18n } = useTranslation('huerta');
  const day = addDays(today(), 7 * weeks);
  const long = new Intl.DateTimeFormat(i18n.language, {
    day: 'numeric',
    month: 'long',
  }).format(new Date(`${day}T12:00:00`));
  const tick = (months: number) =>
    new Intl.DateTimeFormat(i18n.language, { month: 'short' }).format(
      new Date(`${monthAhead(today(), months)}T12:00:00`)
    );
  return (
    <div className='border-t border-border px-4 py-2'>
      <div className='flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1'>
        <label
          htmlFor='planner-when'
          className='text-sm font-semibold text-foreground'
        >
          {weeks ? long : t('planner.timeline.now')}
        </label>
        {weeks ? (
          <Button
            variant='link'
            className='h-auto p-0 text-sm'
            onClick={() => onWeeks(0)}
          >
            {t('planner.timeline.back')}
          </Button>
        ) : (
          <span className='text-sm text-muted-foreground'>
            {t('planner.timeline.hint')}
          </span>
        )}
      </div>
      <input
        id='planner-when'
        type='range'
        min={0}
        max={TIMELINE_WEEKS}
        step={1}
        value={weeks}
        onChange={e => onWeeks(Number(e.target.value))}
        aria-valuetext={weeks ? long : t('planner.timeline.now')}
        className='h-7 w-full cursor-pointer accent-primary'
      />
      <div className='-mt-1 flex justify-between text-xs text-muted-foreground'>
        <span>{t('planner.timeline.now')}</span>
        <span>{tick(6)}</span>
        <span>{tick(12)}</span>
      </div>
      {weeks ? (
        <p className='mt-2 text-sm text-muted-foreground'>{line}</p>
      ) : null}
    </div>
  );
}

/** A warning in the section's card: what will kill it, or how to keep it. */
const WARNING =
  'flex gap-2 rounded-lg border-2 border-status-warning-border bg-status-warning-background p-3 text-sm text-status-warning-text';

const COMPASS = ['north', 'east', 'south', 'west'] as const;

type Edge = keyof NonNullable<Garden['sides']>;
const SIDE_KINDS = ['open', 'fence', 'house', 'trees'] as const;
const EIGHT = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'] as const;
/** The plot's sides as drawn (an L's run on round its cut corner). */
const EDGES: Edge[] = ['top', 'right', 'bottom', 'left'];
/** The compass point a side faces (the plot's top faces `north`). */
function facing(g: Garden, edge: Edge) {
  const bearing =
    (g.north ?? 0) + 90 * ['top', 'right', 'bottom', 'left'].indexOf(edge);
  return EIGHT[Math.round((((bearing % 360) + 360) % 360) / 45) % 8];
}
/** The compass side of a bed's first section: its top end, or its left end
 *  when beds run across. */
function firstEnd(g: Garden) {
  const bearing = (g.north ?? 0) + (axisOf(g) === 'y' ? 0 : 270);
  return Math.round((((bearing % 360) + 360) % 360) / 90) % 4;
}

/** "Bed 2, north half" (or "Strip 2" in an open plot). */
const placeName = (t: T, s: Section, g: Garden) => {
  const first = COMPASS[firstEnd(g)],
    last = COMPASS[(firstEnd(g) + 2) % 4];
  return [
    t(g.ground === 'rows' ? 'planner.strip' : 'planner.bed', { n: s.bed + 1 }),
    s.parts === 1
      ? null
      : t(
          `planner.part.${
            s.parts === 2
              ? `${s.part ? last : first}Half`
              : s.part === 0
                ? `${first}End`
                : s.part === s.parts - 1
                  ? `${last}End`
                  : 'middle'
          }`
        ),
  ]
    .filter(Boolean)
    .join(', ');
};

function SectionPanel({
  section: s,
  index,
  sections,
  garden,
  advice,
  need,
  harvest,
  grow,
  year,
  count,
  sunHere,
  short,
  onChoose,
  rounds: turns,
  onFollow,
  onPlanted,
  onDay,
  onSplit,
  onMerge,
  onLength,
  onDeleteBed,
  past,
  onEnd,
  onPick,
}: {
  section: Section;
  index: number;
  sections: Section[];
  garden: Garden;
  advice: PlaceAdvice;
  need?: CropNeeds;
  /** The crop's harvest months at the place (bit 0 = January), when known. */
  harvest?: number;
  /** How crops grow at the place (growIn), when known. */
  grow?: Grow | null;
  /** The place's year (its climate and the crops' hardiness), when known. */
  year?: PlaceYear | null;
  count: (s: Section) => string;
  /** Its sun in the month planned for, in words; none where not known. */
  sunHere?: string;
  /** Its crop gets less sun than it needs. */
  short?: boolean;
  /** Choose a crop for it. */
  onChoose: () => void;
  /** Its crops in turn, and choosing the `k`th after the first; none before
   *  the place's year is known. */
  rounds?: Round[];
  onFollow: (k: number) => void;
  onPlanted: (day: string | undefined) => void;
  /** The day it went in, put right. */
  onDay: (day: string) => void;
  onSplit: () => void;
  onMerge: (dir: -1 | 1) => void;
  onLength: (delta: number) => void;
  onDeleteBed: () => void;
  /** What has come out of the garden (the plan's past). */
  past?: Grown[];
  /** Take it out: harvested, or lost (and to what). */
  onEnd: (how: Grown['end'], why?: LostTo) => void;
  /** Select these sections instead (its whole bed, all of its crop). */
  onPick: (ids: number[]) => void;
}) {
  const { t, i18n } = useTranslation('huerta');
  const crop = s.crop ? CROP[s.crop] : null;
  const st = s.crop ? advice.crops[s.crop] : undefined;
  // Planned for a later day: it waits for that, whatever this week says.
  const later = !s.planted && s.sow && s.sow > today() ? s.sow : null;
  // Its status when it goes in: this week's, or its planned month's.
  const then =
    later && crop
      ? inMonth(crop.id, Number(later.slice(5, 7)) - 1, year, need)
      : st;
  const f = fit(s, garden.ground === 'rows');
  const due = crop
    ? ready(st, need?.days ?? null, new Date(`${advice.day}T12:00:00`))
    : null;
  const month = (m: number) =>
    new Intl.DateTimeFormat(i18n.language, { month: 'long' }).format(
      new Date(2026, m, 1)
    );
  // Put where it can't go in any more: no ready day to promise.
  const gone =
    !s.planted &&
    (then === 'too_late' || (then !== undefined && WONT_GROW.includes(then)));
  const start = s.planted ?? (s.sow && s.sow > today() ? s.sow : today());
  const site = { year, frost: advice };
  // When the place's climate kills it, going in on `from`, if before it is
  // ready (a perennial or a bulb: whenever).
  const lostBy = (from: string) =>
    crop ? lostOn(crop.id, need, growAt(grow, s), from, site) : null;
  // As planted, or as planned; and, not in yet and not going in now, what
  // putting it in today would do.
  const lost = crop && !gone ? lostBy(start) : null;
  const ifNow =
    crop && !s.planted && (later || st !== 'now') ? lostBy(today()) : null;
  // The day it is ready, from the warmth since its planted (or planned) day;
  // none when it dies first.
  const readyOn =
    crop && !crop.note && !gone && grow && need?.days
      ? readyDay(
          crop.id,
          need,
          growAt(grow, s),
          start,
          fate(crop.id, need, start, site)?.day
        )
      : null;
  // A perennial, next-year crop or bulb: its first crop at the place.
  const firstOn = crop?.note && !gone ? firstCrop(crop.id, year, start) : null;
  const monthYear = (day: string) =>
    new Intl.DateTimeFormat(i18n.language, {
      month: 'long',
      year: 'numeric',
    }).format(new Date(`${day}T12:00:00`));
  // Put in late in its cold season: until when it needs covering.
  const cover =
    crop && !gone && !lost ? coverUntil(crop.id, need, start, site) : null;
  // Seeds sown in the last two weeks into soil this week's too cold or too
  // warm for: they may not come up.
  const seeds =
    crop?.how === 'sow' &&
    s.planted &&
    s.planted >= addDays(today(), -14) &&
    (st === 'wait_soil' || st === 'too_warm')
      ? st
      : null;
  const day = (d: string) =>
    new Intl.DateTimeFormat(i18n.language, {
      day: 'numeric',
      month: 'long',
    }).format(new Date(`${d}T12:00:00`));
  // What kills it, and when: now, or a day to come.
  const fateText = (dies: Fate) =>
    dies.day <= today()
      ? t(`planner.fate.${dies.by}Now`)
      : t(`planner.fate.${dies.by}`, { date: day(dies.day) });
  const warnings = [
    lost && fateText(lost),
    cover &&
      t(
        cover.by === 'frost'
          ? 'planner.fate.coverFrost'
          : 'planner.fate.coverWinter',
        { date: day(cover.day) }
      ),
    seeds &&
      t(
        seeds === 'too_warm'
          ? 'planner.warn.warmSeeds'
          : 'planner.warn.coldSeeds'
      ),
    short &&
      crop &&
      t('planner.sun.short', {
        crop: t(`crops.${crop.id}`),
        hours: crop.sun,
      }),
  ].filter((w): w is string => Boolean(w));
  const near = notes(sections, index, garden.north ?? 0);
  // What grew here last, and the reasons asked for once it is marked lost.
  const before = pastAt(past, s)[0];
  const [losing, setLosing] = useState(false);
  const takeOut = crop ? endAs(crop.id) : null;
  const bedIds = sections.flatMap((x, k) => (x.bed === s.bed ? [k] : []));
  const cropIds = s.crop
    ? sections.flatMap((x, k) => (x.crop === s.crop ? [k] : []))
    : [];
  const axis: Axis = axisOf(garden);
  const length = axis === 'y' ? s.y1 - s.y0 : s.x1 - s.x0;

  return (
    <div className='flex flex-col gap-4'>
      {sunHere ? (
        <p className='-mt-2 flex items-start gap-2 text-sm text-muted-foreground'>
          <Sun className='mt-0.5 size-4 shrink-0' />
          {sunHere}
        </p>
      ) : null}
      {/* Many at once, without a tap each: its bed, or every section of its
          crop. */}
      {bedIds.length > 1 || cropIds.length > 1 ? (
        <div className='-mt-2 flex flex-wrap gap-x-4'>
          {bedIds.length > 1 ? (
            <Button
              variant='link'
              className='h-auto min-h-11 p-0'
              onClick={() => onPick(bedIds)}
            >
              {t(
                garden.ground === 'rows'
                  ? 'planner.pick.strip'
                  : 'planner.pick.bed',
                { count: bedIds.length }
              )}
            </Button>
          ) : null}
          {crop && cropIds.length > 1 ? (
            <Button
              variant='link'
              className='h-auto min-h-11 p-0'
              onClick={() => onPick(cropIds)}
            >
              {t('planner.pick.crop', {
                crop: t(`crops.${crop.id}`),
                count: cropIds.length,
              })}
            </Button>
          ) : null}
        </div>
      ) : null}
      {crop ? (
        <>
          <div className='grid grid-cols-[4rem_minmax(0,1fr)] items-center gap-3'>
            <img
              src={photo(crop.id)}
              alt=''
              className='size-16 rounded-xl object-cover'
            />
            <div className='min-w-0'>
              <p className='text-lg leading-tight font-semibold text-foreground'>
                {t(`crops.${crop.id}`)}
              </p>
              <p className='text-xs text-muted-foreground italic'>
                {crop.scientific}
              </p>
              {s.planted ? null : (
                // Its planned month when it goes in then; else, in a red
                // outline, why not (this week, or in the planned month).
                <Badge
                  variant={later || then !== 'now' ? 'outline' : 'default'}
                  className={cn(
                    'mt-1.5',
                    later &&
                      then === 'now' &&
                      'font-semibold text-primary-text',
                    then !== 'now' &&
                      'border-destructive-text text-destructive-text'
                  )}
                >
                  {later && then === 'now'
                    ? t(
                        crop.how === 'sow'
                          ? 'planner.sowIn'
                          : 'planner.plantIn',
                        { month: month(Number(later.slice(5, 7)) - 1) }
                      )
                    : then === 'now'
                      ? t(`sheet.${crop.how}Now`)
                      : then
                        ? t(`status.${then}`)
                        : '–'}
                </Badge>
              )}
            </div>
          </div>
          <dl className='grid grid-cols-[6rem_minmax(0,1fr)] gap-x-3 gap-y-2 text-sm'>
            <dt className='text-muted-foreground'>{t('planner.howMany')}</dt>
            <dd className='text-foreground'>{count(s)}</dd>
            <dt className='text-muted-foreground'>{t('sheet.facts.depth')}</dt>
            <dd className='text-foreground'>
              {crop.depth === null
                ? t('sheet.depthPot')
                : t('sheet.depthCm', { value: crop.depth })}
            </dd>
            <dt className='text-muted-foreground'>{t('planner.spacing')}</dt>
            <dd className='text-foreground'>
              {!f
                ? t('sheet.scatter')
                : Math.round(f.spacing * 100) === Math.round(f.across * 100)
                  ? t('planner.eachWay', { value: Math.round(f.spacing * 100) })
                  : t('sheet.apartRows', {
                      value: Math.round(f.spacing * 100),
                      rows: Math.round(f.across * 100),
                    })}
            </dd>
            <dt className='text-muted-foreground'>{t('planner.when')}</dt>
            <dd className='text-foreground'>
              {crop.note
                ? firstOn
                  ? t('planner.readyAround', { month: monthYear(firstOn) })
                  : t(`sheet.ready.${crop.note}`)
                : gone
                  ? '–'
                  : lost
                    ? lost.day <= today()
                      ? '–'
                      : t('planner.fate.lostAround', { date: day(lost.day) })
                    : readyOn
                      ? t('planner.readyOn', { date: day(readyOn) })
                      : harvest
                        ? t('planner.readyAround', {
                            month: month(
                              nextMonth(harvest, new Date().getMonth()) ?? 0
                            ),
                          })
                        : due?.key === 'readyNextSpring'
                          ? t('planner.readyNextSpring')
                          : due
                            ? t('planner.readyAround', {
                                month: month(due.month),
                              })
                            : '–'}
            </dd>
            {/* The family to follow it, where no crop is planned to. */}
            {turns && turns.length > 1 ? null : (
              <>
                <dt className='text-muted-foreground'>
                  {t('planner.nextYear')}
                </dt>
                <dd className='text-foreground'>
                  {t(`planner.next.${nextYear(crop.id)}`)}
                </dd>
              </>
            )}
            {before ? (
              <>
                <dt className='text-muted-foreground'>{t('planner.before')}</dt>
                <dd className='text-foreground'>
                  {t('planner.beforeText', {
                    crop: t(`crops.${before.crop}`),
                    date: day(before.ended),
                  })}
                </dd>
              </>
            ) : null}
          </dl>
          {warnings.map(warning => (
            <p key={warning} className={WARNING}>
              <AlertTriangle className='mt-0.5 size-4 shrink-0' />
              {warning}
            </p>
          ))}
          {ifNow ? (
            <p className={WARNING}>
              <AlertTriangle className='mt-0.5 size-4 shrink-0' />
              <span>
                <strong className='block'>{t('planner.fate.ifNow')}</strong>
                {fateText(ifNow)}
              </span>
            </p>
          ) : null}
          {s.planted ? (
            <div className='flex flex-wrap items-center gap-x-3 gap-y-2 text-sm'>
              <label className='flex items-center gap-2 font-medium text-foreground'>
                <Check className='size-4 text-primary-text' />
                {t(
                  crop.how === 'sow'
                    ? 'planner.sownOnInput'
                    : 'planner.plantedOnInput'
                )}
                <Input
                  type='date'
                  value={s.planted}
                  max={today()}
                  onChange={e => e.target.value && onDay(e.target.value)}
                  className='h-8 w-auto px-2 text-sm'
                />
              </label>
              <Button
                variant='link'
                className='h-auto p-0'
                onClick={() => onPlanted(undefined)}
              >
                {t('planner.notPlanted')}
              </Button>
              {/* Out of the bed: the harvest in (a perennial stays), or lost. */}
              <div className='flex w-full flex-wrap gap-2'>
                {takeOut ? (
                  <Button onClick={() => onEnd('harvested')}>
                    {t(`week.todo.end.${takeOut}`)}
                  </Button>
                ) : null}
                <Button
                  variant='outline'
                  aria-expanded={losing}
                  onClick={() => setLosing(on => !on)}
                >
                  {t('planner.end.lost')}
                </Button>
              </div>
              {losing ? (
                <div
                  role='group'
                  aria-label={t('planner.end.why')}
                  className='flex w-full flex-col gap-2'
                >
                  <p className='text-muted-foreground'>
                    {t('planner.end.why')}
                  </p>
                  <div className='flex flex-wrap gap-2'>
                    {LOST_TO.map(why => (
                      <Button
                        key={why}
                        variant='outline'
                        className='px-3'
                        onClick={() => onEnd('lost', why)}
                      >
                        {t(`planner.end.${why}`)}
                      </Button>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          ) : (
            <div className='flex flex-wrap gap-2'>
              {/* Not the first thing to do while it can't go in yet. */}
              <Button
                variant={then === 'now' && !later ? 'default' : 'outline'}
                onClick={() => onPlanted(today())}
              >
                {t(goesIn([crop.id]))}
              </Button>
              <Button variant='outline' onClick={onChoose}>
                {t('planner.change')}
              </Button>
            </div>
          )}
          {/* Nothing follows a crop that stays. */}
          {turns?.[0]?.free ? (
            <FollowOn
              rounds={turns}
              stop={nextOf(s)?.stop}
              onChoose={onFollow}
            />
          ) : null}
          <div>
            <h3 className='type-micro mb-2 text-muted-foreground'>
              {t('planner.neighbours')}
            </h3>
            {near.length ? (
              <ul className='flex flex-col gap-2 text-sm'>
                {near.map(n => (
                  <li
                    key={n.with + n.key}
                    className='grid grid-cols-[1rem_minmax(0,1fr)] gap-2'
                  >
                    <span
                      aria-hidden='true'
                      className={cn(
                        'font-bold',
                        n.bad ? 'text-destructive-text' : 'text-primary-text'
                      )}
                    >
                      {n.bad ? '!' : '✓'}
                    </span>
                    <span>
                      <span className='text-foreground'>
                        {n.key === 'shade'
                          ? t('planner.rule.shade', {
                              tall: t(`crops.${n.tall}`),
                              short: t(`crops.${n.short}`),
                            })
                          : t(`planner.rule.${n.key}`)}
                      </span>
                      <span className='block text-xs text-muted-foreground'>
                        {t('planner.nextTo', { crop: t(`crops.${n.with}`) })} ·{' '}
                        {t(`planner.basis.${n.basis}`)}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className='text-sm text-muted-foreground'>
                {t('planner.noNeighbours')}
              </p>
            )}
          </div>
        </>
      ) : (
        <Button className='self-start' onClick={onChoose}>
          {t('planner.choose')}
        </Button>
      )}
      {/* The bed's own shape, changed far less often than its crop. */}
      <Collapsible>
        <CollapsibleTrigger asChild>
          <Button variant='ghost' className='group -ml-4 px-4'>
            {t(garden.ground === 'rows' ? 'planner.editStrip' : 'planner.edit')}
            <ChevronDown className='size-4 transition-transform duration-base group-data-[state=open]:rotate-180' />
          </Button>
        </CollapsibleTrigger>
        <CollapsibleContent className='flex flex-col gap-2 pt-2'>
          <div className='flex flex-wrap gap-2'>
            <Button variant='outline' disabled={length < 0.6} onClick={onSplit}>
              {t('planner.split')}
            </Button>
            <Button
              variant='outline'
              disabled={s.part === 0}
              onClick={() => onMerge(-1)}
            >
              {t('planner.mergePrev')}
            </Button>
            <Button
              variant='outline'
              disabled={s.part === s.parts - 1}
              onClick={() => onMerge(1)}
            >
              {t('planner.mergeNext')}
            </Button>
          </div>
          <div className='flex items-center gap-2 text-sm'>
            <span className='text-muted-foreground'>{t('planner.length')}</span>
            <Button
              variant='outline'
              size='icon'
              aria-label={t('planner.shorter')}
              disabled={s.parts < 2 || length <= 0.31}
              onClick={() => onLength(-0.1)}
            >
              <Minus className='size-4' />
            </Button>
            <span className='min-w-14 text-center text-foreground tabular-nums'>
              {t('planner.lengthValue', { value: length.toFixed(1) })}
            </span>
            <Button
              variant='outline'
              size='icon'
              aria-label={t('planner.longer')}
              disabled={s.parts < 2}
              onClick={() => onLength(0.1)}
            >
              <Plus className='size-4' />
            </Button>
          </div>
          <Button
            variant='ghost'
            className='self-start text-destructive-text'
            onClick={onDeleteBed}
          >
            <Trash2 className='size-4' />
            {t(
              garden.ground === 'rows'
                ? 'planner.deleteStrip'
                : 'planner.deleteBed'
            )}
          </Button>
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}
