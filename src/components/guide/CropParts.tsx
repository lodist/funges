import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ZoomableImage } from '@/components/ZoomableImage';
import { GUIDES, type CropGuide } from '@/lib/crop-guides';
import { harvestFrom } from '@/lib/garden-week';
import { huertaImage, type Crop, type CropNeeds } from '@/lib/huerta';
import { nextYear, partners } from '@/lib/planner';
import { PLANT_LOOK } from '@/lib/planner-data';
import { PROBLEMS, problemPhoto } from '@/lib/problems';
import type { Acidity } from '@/lib/soil';
import { GuidePart, GuideSource } from './GuidePart';

/** How to grow it, under the crop's opening. What a garden adds (the crop's
 *  needs, its months there, the soil) is missing for a visitor. */
export function CropParts({
  crop,
  need,
  harvest,
  hardy,
  soil = null,
}: {
  crop: Crop;
  need?: CropNeeds;
  harvest?: number;
  hardy?: number | null;
  soil?: Acidity | null;
}) {
  const { t } = useTranslation('huerta');
  const guide = GUIDES[crop.id];
  return (
    <>
      <Facts crop={crop} need={need} harvest={harvest} />
      <Weather crop={crop} need={need} hardy={hardy} soil={soil} />
      {guide ? <Care crop={crop} guide={guide} /> : null}
      <Neighbours crop={crop} />
      {guide ? <Harvest crop={crop} /> : null}
      <GuideSource>
        {t('sheet.source')}
        {guide ? ` ${t(`grow.${crop.id}.source`)}` : null}
      </GuideSource>
    </>
  );
}

/** Label over its text on a phone, side by side from a tablet up. */
function Rows({
  rows,
}: {
  rows: { key: string; label: string; value: ReactNode }[];
}) {
  return (
    <dl className='flex flex-col gap-4 text-sm sm:gap-3'>
      {rows.map(row => (
        <div
          key={row.key}
          className='grid gap-1 sm:grid-cols-[7rem_minmax(0,1fr)] sm:gap-3'
        >
          <dt className='text-muted-foreground'>{row.label}</dt>
          <dd className='text-foreground'>{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** How to grow it: depth, spacing, place, when it is ready, how tall it
 *  grows and how many to grow. A perennial's, next-year crop's or bulb's
 *  first crop is the month its harvest begins at the place (`harvest`, the
 *  calendar's months), where there is one. */
function Facts({
  crop,
  need,
  harvest,
}: {
  crop: Crop;
  need?: CropNeeds;
  harvest?: number;
}) {
  const { t, i18n } = useTranslation('huerta');
  const days = need?.days ?? null;
  const from = harvestFrom(harvest);
  const ready = crop.note
    ? crop.note === 'perennial' && harvest === 0xfff
      ? t('sheet.ready.perennial_all')
      : from !== null
        ? t(`sheet.ready.${crop.note}_at`, {
            month: new Intl.DateTimeFormat(i18n.language, {
              month: 'long',
            }).format(new Date(2026, from, 1)),
          })
        : t(`sheet.ready.${crop.note}`)
    : days === null
      ? null
      : crop.kind === 'flower'
        ? t('sheet.ready.flowers', { count: Math.round(days / 7) })
        : crop.kind === 'cover'
          ? t('sheet.ready.cover', { count: Math.round(days / 7) })
          : days >= 84
            ? t('sheet.ready.months', { count: Math.round(days / 30) })
            : t('sheet.ready.weeks', { count: Math.round(days / 7) });
  const height = PLANT_LOOK[crop.id]?.height;
  const each = GUIDES[crop.id]?.perPerson;
  const facts = [
    {
      key: 'depth',
      value:
        crop.depth === null
          ? t('sheet.depthPot')
          : t('sheet.depthCm', { value: crop.depth }),
    },
    {
      key: 'spacing',
      value:
        crop.spacing === null
          ? t('sheet.scatter')
          : crop.rows === null
            ? t('sheet.apart', { value: crop.spacing })
            : t('sheet.apartRows', { value: crop.spacing, rows: crop.rows }),
    },
    { key: 'place', value: t(`sheet.sun.${crop.sun}`) },
    ...(ready ? [{ key: 'ready', value: ready }] : []),
    ...(height
      ? [
          {
            key: 'height',
            value: new Intl.NumberFormat(i18n.language, {
              style: 'unit',
              unit: height >= 1 ? 'meter' : 'centimeter',
              maximumFractionDigits: 1,
            }).format(height >= 1 ? height : Math.round(height * 100)),
          },
        ]
      : []),
    ...(each
      ? [
          {
            key: 'howMany',
            value: each.keep
              ? t('grow.perPersonKeep', {
                  from: each.fresh[0],
                  to: each.fresh[1],
                  keepFrom: each.keep[0],
                  keepTo: each.keep[1],
                })
              : t('grow.perPerson', {
                  from: each.fresh[0],
                  to: each.fresh[1],
                }),
          },
        ]
      : []),
  ];
  return (
    <GuidePart title={t(`sheet.how.${crop.how}`)}>
      <dl className='grid grid-cols-2 gap-4 text-sm sm:grid-cols-3'>
        {facts.map(fact => (
          <div key={fact.key}>
            <dt className='type-micro text-muted-foreground'>
              {t(`sheet.facts.${fact.key}`)}
            </dt>
            <dd className='mt-1 text-foreground'>{fact.value}</dd>
          </div>
        ))}
      </dl>
    </GuidePart>
  );
}

/** Whether the soil's pH suits a crop's range; the soil classes part at
 *  pH 6 and 7.5 (lib/soil). */
const phFit = (soil: Acidity, [low, high]: [number, number]) =>
  soil === 'acid' && low >= 6
    ? 'acid'
    : soil === 'alkaline' && high < 7.5
      ? 'alkaline'
      : 'fits';

/** The cold it takes, the warmth it goes in at, and the soil it likes. */
function Weather({
  crop,
  need,
  hardy,
  soil,
}: {
  crop: Crop;
  need?: CropNeeds;
  /** The coldest it survives, °C, where known. */
  hardy?: number | null;
  /** The garden's soil; null without a garden. */
  soil: Acidity | null;
}) {
  const { t, i18n } = useTranslation('huerta');
  const num = (v: number) => new Intl.NumberFormat(i18n.language).format(v);
  const rows: { key: string; label: string; value: ReactNode }[] = [];
  if (need) {
    rows.push({
      key: 'frost',
      label: t('grow.facts.frost'),
      value:
        need.frost === 'tender'
          ? t('grow.frost.tender')
          : hardy != null
            ? t('grow.frost.to', { value: num(hardy) })
            : t(`grow.frost.${need.frost}`),
    });
    const [min, max] = need.soil;
    const warmth = [
      min === null
        ? null
        : crop.how === 'plant'
          ? t('grow.warmth.plant', { min: num(min) })
          : max === null
            ? t('grow.warmth.sow', { min: num(min) })
            : t('grow.warmth.sowRange', { min: num(min), max: num(max) }),
      need.night === null
        ? null
        : t('grow.warmth.nights', { night: num(need.night) }),
    ].filter(Boolean);
    if (warmth.length)
      rows.push({
        key: 'warmth',
        label: t('grow.facts.warmth'),
        value: warmth.join(' '),
      });
  }
  const ph = GUIDES[crop.id]?.ph;
  if (ph)
    rows.push({
      key: 'ph',
      label: t('grow.facts.ph'),
      value: [
        t('grow.ph.range', { from: num(ph[0]), to: num(ph[1]) }),
        soil ? t(`grow.ph.${phFit(soil, ph)}`) : null,
      ]
        .filter(Boolean)
        .join(' '),
    });
  if (rows.length === 0) return null;
  return (
    <GuidePart title={t('grow.weather')}>
      <Rows rows={rows} />
    </GuidePart>
  );
}

/** Water, feeding and pots. */
function Care({ crop, guide }: { crop: Crop; guide: CropGuide }) {
  const { t } = useTranslation('huerta');
  return (
    <GuidePart title={t('grow.care')}>
      <Rows
        rows={[
          {
            key: 'water',
            label: t('grow.facts.water'),
            value: t(`grow.${crop.id}.water`),
          },
          {
            key: 'feed',
            label: t('grow.facts.feed'),
            value: t(`grow.${crop.id}.feed`),
          },
          {
            key: 'pot',
            label: t('grow.facts.pot'),
            value:
              guide.pot === null
                ? t('grow.noPot')
                : t('grow.pot', { value: guide.pot }),
          },
        ]}
      />
    </GuidePart>
  );
}

/** Its good and bad neighbours, and what follows it in its bed next year. */
function Neighbours({ crop }: { crop: Crop }) {
  const { t, i18n } = useTranslation('huerta');
  const names = new Intl.ListFormat(i18n.language, { type: 'conjunction' });
  const pairs = partners(crop.id);
  const group = (bad: boolean) => {
    const these = pairs.filter(p => p.bad === bad);
    return these.length === 0
      ? []
      : [
          {
            key: bad ? 'bad' : 'good',
            label: t(bad ? 'grow.apartFrom' : 'grow.goodWith'),
            value: (
              <ul className='flex flex-col gap-2'>
                {these.map(p => (
                  <li key={p.key}>
                    {/* A rule over most vegetables (fennel's) says so itself. */}
                    {p.with.length <= 8 ? (
                      <span className='font-semibold'>
                        {names.format(p.with.map(c => t(`crops.${c}`)))}:{' '}
                      </span>
                    ) : null}
                    {t(`planner.rule.${p.key}`)}{' '}
                    <span className='text-muted-foreground'>
                      ({t(`planner.basis.${p.basis}`)})
                    </span>
                  </li>
                ))}
              </ul>
            ),
          },
        ];
  };
  return (
    <GuidePart title={t('planner.neighbours')}>
      <Rows
        rows={[
          ...group(false),
          ...group(true),
          {
            key: 'next',
            label: t('grow.facts.nextYear'),
            value: t(`planner.next.${nextYear(crop.id)}`),
          },
        ]}
      />
    </GuidePart>
  );
}

/** When and how to pick it, how it keeps, and what goes wrong. */
function Harvest({ crop }: { crop: Crop }) {
  const { t, i18n } = useTranslation('huerta');
  const keeps = `grow.${crop.id}.keeps`;
  const problems = t(`grow.${crop.id}.problems`, {
    returnObjects: true,
  }) as { name: string; fix: string }[];
  return (
    <>
      <GuidePart title={t(`grow.harvest.${crop.kind}`)}>
        <p className='text-sm text-foreground'>
          {t(`grow.${crop.id}.harvest`)}
          {i18n.exists(keeps) ? ` ${t(keeps)}` : null}
        </p>
      </GuidePart>
      <GuidePart title={t('grow.problems')}>
        <ul className='flex flex-col gap-2 text-sm text-foreground'>
          {problems.map((p, i) => {
            const photo = problemPhoto(crop.id, PROBLEMS[crop.id]?.[i]);
            return (
              <li key={p.name} className={photo ? 'flex gap-3' : undefined}>
                {photo ? (
                  <ZoomableImage
                    src={huertaImage(`problems/${photo.file}`)}
                    alt={p.name}
                    className='size-16 rounded-lg'
                  />
                ) : null}
                <span>
                  <span className='font-semibold'>{p.name}.</span> {p.fix}
                  {photo?.by ? (
                    <a
                      href={photo.source}
                      target='_blank'
                      rel='noreferrer'
                      className='mt-1 block text-xs text-muted-foreground underline'
                    >
                      {t('grow.photoBy', {
                        by: photo.by,
                        licence: photo.licence,
                      })}
                    </a>
                  ) : null}
                </span>
              </li>
            );
          })}
        </ul>
      </GuidePart>
    </>
  );
}
