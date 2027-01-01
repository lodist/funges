import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import type { ForagingRow } from '@/lib/data';
import { prefersReducedMotion } from '@/lib/motion';
import {
  type MapLabel,
  type Position,
  type Reading,
  type Sheet,
  type View,
  blendViews,
  boxOf,
  crowdedLabels,
  fitBox,
  joinBoxes,
  onSheet,
  outerRings,
  pathOf,
  readingColour,
  readingOf,
  readingStrength,
} from '@/lib/region-map';
import { cn } from '@/lib/utils';
import type { ZoneShape } from '@/lib/zone-shapes';
import styles from './RegionMap.module.scss';

const GLIDE_MS = 1100;
/** Streaks a square of 100 × 100 px holds per mm of the day's rain. */
const STREAKS_PER_MM = 0.9;
const MAX_STREAKS = 260;
/** At or below this mean temperature the day's precipitation falls as snow. */
const SNOW_C = 0.5;

/** The empty pixels round a name (.label's padding), which may overlap. */
const LABEL_PADDING = [16, 8];

/** A fixed spread of numbers 0-1: the drops keep their places between frames. */
const scatter = (i: number, salt: number) => {
  const v = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453;
  return v - Math.floor(v);
};

const ease = (f: number) => (f < 0.5 ? 4 * f ** 3 : 1 - (-2 * f + 2) ** 3 / 2);

/**
 * The regions of a weather file on the deep green: each one's real outline in
 * the colour of the day's reading, and that day's rain or snow falling inside
 * it, as hard as it came down. A press on a region glides the map to it.
 */
export function RegionMap({
  sheet,
  land,
  zones,
  rows,
  reading,
  selected,
  onSelect,
  label,
  valueLabel,
  zoneLabel,
  insetLeft = 0,
  className,
}: {
  sheet: Sheet;
  /** The continent's outlines, behind the regions. */
  land: Position[][];
  zones: Record<string, ZoneShape>;
  /** Each zone's row for the day shown. */
  rows: Map<string, ForagingRow>;
  reading: Reading;
  selected: string;
  onSelect: (zone: string) => void;
  label: string;
  valueLabel: (value: number) => string;
  zoneLabel: (zone: string) => string;
  /** Pixels on the left the page's words take: the map centres beside them. */
  insetLeft?: number;
  className?: string;
}) {
  const fadeId = useId();
  const wrap = useRef<HTMLDivElement>(null);
  const group = useRef<SVGGElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const labels = useRef(new Map<string, HTMLButtonElement>());
  const labelSizes = useRef(new Map<string, [number, number]>());
  const view = useRef<View | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) =>
      setSize({
        width: entry.contentRect.width,
        height: entry.contentRect.height,
      })
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const landPath = useMemo(() => pathOf(sheet, land), [sheet, land]);
  const shapes = useMemo(
    () =>
      Object.entries(zones).map(([id, { at, geometry }]) => {
        const rings = outerRings(geometry);
        const d = pathOf(sheet, rings);
        return {
          id,
          d,
          // jsdom has no Path2D; the canvas is not drawn there either.
          path: typeof Path2D === 'undefined' ? null : new Path2D(d),
          box: boxOf(sheet, rings),
          at: onSheet(sheet, at),
        };
      }),
    [sheet, zones]
  );

  const { width, height } = size;
  const originX = insetLeft + (width - insetLeft) / 2;
  const originY = height / 2;

  const apply = useCallback(
    (next: View) => {
      view.current = next;
      const x = originX - next.x * next.scale;
      const y = originY - next.y * next.scale;
      group.current?.setAttribute(
        'transform',
        `translate(${x} ${y}) scale(${next.scale})`
      );
      const placed: MapLabel[] = [];
      for (const shape of shapes) {
        const el = labels.current.get(shape.id);
        if (!el) continue;
        const left = x + shape.at[0] * next.scale;
        const top = y + shape.at[1] * next.scale;
        el.style.transform = `translate(${left}px, ${top}px) translate(-50%, -50%)`;
        // A name off the map can't be tabbed to.
        const off = left < 0 || left > width || top < 0 || top > height;
        el.style.visibility = off ? 'hidden' : '';
        const [w, h] = labelSizes.current.get(shape.id) ?? [0, 0];
        const [x0, y0, x1, y1] = shape.box;
        // The region pressed keeps its name, then the largest do.
        const rank = shape.id === selected ? Infinity : (x1 - x0) * (y1 - y0);
        if (!off)
          placed.push({
            id: shape.id,
            x: left,
            y: top,
            width: w,
            height: h,
            rank,
          });
      }
      const crowded = crowdedLabels(placed);
      for (const [id, el] of labels.current)
        el.toggleAttribute('data-crowded', crowded.has(id));
    },
    [originX, originY, width, height, shapes, selected]
  );

  // The names' sizes, read once per change and not on every frame of a glide.
  useLayoutEffect(() => {
    for (const [id, el] of labels.current)
      labelSizes.current.set(id, [
        el.offsetWidth - LABEL_PADDING[0],
        el.offsetHeight - LABEL_PADDING[1],
      ]);
    if (view.current) apply(view.current);
  }, [apply, rows, reading, valueLabel, zoneLabel]);

  // Glide to the region chosen, or back out to them all.
  const target = useMemo(() => {
    if (!width || !height || !shapes.length) return null;
    const chosen = shapes.find(s => s.id === selected);
    const room = width - insetLeft;
    const margin = Math.min(room, height) * (chosen ? 0.16 : 0.06);
    const fit = (box: (typeof shapes)[number]['box']) =>
      fitBox(box, room, height, margin);
    const all = fit(joinBoxes(shapes.map(s => s.box)));
    if (!chosen) return all;
    const close = fit(chosen.box);
    // A small region (Iceland) stays part of its surroundings.
    return { ...close, scale: Math.min(close.scale, all.scale * 2.6) };
  }, [width, height, insetLeft, shapes, selected]);

  const lastSheet = useRef(sheet);
  useLayoutEffect(() => {
    if (!target) return;
    const from = view.current;
    const jump = !from || lastSheet.current !== sheet || prefersReducedMotion();
    lastSheet.current = sheet;
    if (jump) {
      apply(target);
      return;
    }
    let frame = 0;
    const start = performance.now();
    const step = (now: number) => {
      const f = Math.min(1, (now - start) / GLIDE_MS);
      apply(blendViews(from, target, ease(f)));
      if (f < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target, sheet, apply]);

  // The day's rain and snow. The days change faster than a loop could start
  // over, so it reads what is on show from here.
  const onShow = useRef({ rows, selected });
  useLayoutEffect(() => {
    onShow.current = { rows, selected };
  }, [rows, selected]);

  const drawWeather = useCallback(
    (seconds: number) => {
      const el = canvas.current;
      const ctx = el?.getContext('2d');
      const v = view.current;
      if (!el || !ctx || !v || !width || !height) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.round(width * dpr);
      const h = Math.round(height * dpr);
      if (el.width !== w || el.height !== h) {
        el.width = w;
        el.height = h;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      const dx = originX - v.x * v.scale;
      const dy = originY - v.y * v.scale;
      const { rows, selected } = onShow.current;
      for (const { id, path, box } of shapes) {
        const row = rows.get(id);
        const mm = Math.min(30, row?.precip_mm ?? 0);
        if (!path || !row || mm < 0.2) continue;
        const x0 = Math.max(0, box[0] * v.scale + dx);
        const x1 = Math.min(width, box[2] * v.scale + dx);
        const y0 = Math.max(0, box[1] * v.scale + dy);
        const y1 = Math.min(height, box[3] * v.scale + dy);
        if (x1 <= x0 || y1 <= y0) continue;
        const snow = (row.temp_avg ?? 10) <= SNOW_C;
        const count = Math.min(
          MAX_STREAKS,
          Math.ceil((((x1 - x0) * (y1 - y0)) / 1e4) * mm * STREAKS_PER_MM) + 3
        );
        ctx.save();
        ctx.setTransform(
          dpr * v.scale,
          0,
          0,
          dpr * v.scale,
          dpr * dx,
          dpr * dy
        );
        ctx.clip(path);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.globalAlpha = selected && selected !== id ? 0.35 : 0.85;
        ctx.beginPath();
        // Leaning with the day's wind.
        const lean = Math.min(0.8, (row.wind_ms ?? 0) / 14);
        for (let i = 0; i < count; i++) {
          const pace = snow ? 0.05 + 0.05 * scatter(i, 3) : 0.7 + scatter(i, 3);
          const fall = (scatter(i, 2) + seconds * pace) % 1;
          const y = y0 - 12 + fall * (y1 - y0 + 24);
          const sway = snow
            ? Math.sin(seconds + i) * 4
            : -lean * (y - y0) * 0.3;
          const span = x1 - x0;
          const x =
            x0 + ((((scatter(i, 1) * span + sway) % span) + span) % span);
          if (snow) {
            const r = 0.9 + scatter(i, 4) * 0.9;
            ctx.moveTo(x + r, y);
            ctx.arc(x, y, r, 0, 2 * Math.PI);
          } else {
            const length = 6 + Math.min(8, mm * 0.5);
            ctx.moveTo(x, y);
            ctx.lineTo(x - lean * length, y + length);
          }
        }
        if (snow) {
          ctx.fillStyle = 'oklch(0.97 0.01 90)';
          ctx.fill();
        } else {
          ctx.strokeStyle = 'oklch(0.82 0.09 245)';
          ctx.lineWidth = 1.25;
          ctx.stroke();
        }
        ctx.restore();
      }
    },
    [shapes, width, height, originX, originY]
  );

  // It falls while the map is on screen.
  useEffect(() => {
    const el = canvas.current;
    if (!el || prefersReducedMotion()) return;
    let frame = 0;
    let last = 0;
    const loop = (now: number) => {
      // 30 frames a second are plenty for rain.
      if (now - last > 30) {
        last = now;
        drawWeather(now / 1000);
      }
      frame = requestAnimationFrame(loop);
    };
    const watch = new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(frame);
      if (entry.isIntersecting) frame = requestAnimationFrame(loop);
    });
    watch.observe(el);
    return () => {
      watch.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [drawWeather]);
  // Under reduced motion it stands still, once the view has jumped there.
  useEffect(() => {
    if (!prefersReducedMotion()) return;
    const frame = requestAnimationFrame(() => drawWeather(1));
    return () => cancelAnimationFrame(frame);
  }, [drawWeather, rows, selected, target]);

  return (
    <div
      ref={wrap}
      className={cn(styles.map, className)}
      role='group'
      aria-label={label}
    >
      <svg className={styles.sheet} aria-hidden='true'>
        <g ref={group}>
          {sheet.fade ? <LandFade id={fadeId} sheet={sheet} /> : null}
          <path
            className={styles.land}
            d={landPath}
            mask={sheet.fade ? `url(#${fadeId})` : undefined}
          />
          {shapes.map(shape => {
            const value = readingOf(rows.get(shape.id), reading);
            const away = Boolean(selected) && selected !== shape.id;
            return (
              <g
                key={shape.id}
                className={cn(
                  styles.zone,
                  away && styles.away,
                  selected === shape.id && styles.chosen
                )}
                style={
                  {
                    color: readingColour(reading, value),
                    '--glow': readingStrength(reading, value),
                  } as CSSProperties
                }
                onClick={() => onSelect(shape.id)}
              >
                <path className={styles.halo} d={shape.d} />
                <path className={styles.outline} d={shape.d} />
              </g>
            );
          })}
        </g>
      </svg>
      <canvas ref={canvas} className={styles.weather} aria-hidden='true' />
      {shapes.map(shape => {
        const value = readingOf(rows.get(shape.id), reading);
        return (
          <button
            key={shape.id}
            ref={el => {
              if (el) labels.current.set(shape.id, el);
              else labels.current.delete(shape.id);
            }}
            type='button'
            aria-pressed={selected === shape.id}
            onClick={() => onSelect(shape.id)}
            className={cn(
              styles.label,
              'focus-ring',
              selected && selected !== shape.id && styles.away
            )}
          >
            <span>{zoneLabel(shape.id)}</span>
            <strong>{value == null ? '–' : valueLabel(value)}</strong>
          </button>
        );
      })}
    </div>
  );
}

/** The land's mask: it fades out where the data ends mid-land. */
function LandFade({ id, sheet }: { id: string; sheet: Sheet }) {
  const { east, south } = sheet.fade!;
  const [x0, y0] = onSheet(sheet, [east[0], south[0]]);
  const [x1, y1] = onSheet(sheet, [east[1], south[1]]);
  const all = { x: -200, y: -200, width: 400, height: 400 };
  return (
    <defs>
      {(
        [
          ['x', { x1: x0, x2: x1, y1: 0, y2: 0 }],
          ['y', { x1: 0, x2: 0, y1: y0, y2: y1 }],
        ] as const
      ).map(([axis, line]) => (
        <linearGradient
          key={axis}
          id={`${id}${axis}`}
          gradientUnits='userSpaceOnUse'
          {...line}
        >
          <stop offset='0' stopColor='black' stopOpacity='0' />
          <stop offset='1' stopColor='black' />
        </linearGradient>
      ))}
      <mask id={id} maskUnits='userSpaceOnUse' {...all}>
        <rect {...all} fill='white' />
        <rect {...all} fill={`url(#${id}x)`} />
        <rect {...all} fill={`url(#${id}y)`} />
      </mask>
    </defs>
  );
}
