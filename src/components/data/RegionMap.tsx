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
  type Position,
  type Reading,
  type Sheet,
  type View,
  blendViews,
  boxOf,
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
import styles from './RegionMap.module.scss';

const GLIDE_MS = 1100;
/** Streaks a square of 100 × 100 px holds per mm of the day's rain. */
const STREAKS_PER_MM = 0.9;
const MAX_STREAKS = 260;
/** At or below this mean temperature the day's precipitation falls as snow. */
const SNOW_C = 0.5;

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
  zones: GeoJSON.FeatureCollection;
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
      zones.features.map(feature => {
        const rings = outerRings(feature.geometry);
        const box = boxOf(sheet, rings);
        const at = feature.properties?.at as Position | undefined;
        const d = pathOf(sheet, rings);
        return {
          id: feature.properties?.zone as string,
          d,
          // jsdom has no Path2D; the canvas is not drawn there either.
          path: typeof Path2D === 'undefined' ? null : new Path2D(d),
          box,
          at: at
            ? onSheet(sheet, at)
            : ([(box[0] + box[2]) / 2, (box[1] + box[3]) / 2] as Position),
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
      for (const shape of shapes) {
        const el = labels.current.get(shape.id);
        if (el)
          el.style.transform = `translate(${x + shape.at[0] * next.scale}px, ${y + shape.at[1] * next.scale}px) translate(-50%, -50%)`;
      }
    },
    [originX, originY, shapes]
  );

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

  // The day's rain and snow. Drawn while the map is on screen; still under
  // reduced motion.
  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext('2d');
    if (!el || !ctx || !width || !height) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    el.width = Math.round(width * dpr);
    el.height = Math.round(height * dpr);
    const falling = shapes
      .map(shape => ({ ...shape, row: rows.get(shape.id) }))
      .filter(s => s.path && (s.row?.precip_mm ?? 0) >= 0.2);

    const draw = (seconds: number) => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      const v = view.current;
      if (!v) return;
      const dx = originX - v.x * v.scale;
      const dy = originY - v.y * v.scale;
      for (const { id, path, box, row } of falling) {
        const x0 = Math.max(0, box[0] * v.scale + dx);
        const x1 = Math.min(width, box[2] * v.scale + dx);
        const y0 = Math.max(0, box[1] * v.scale + dy);
        const y1 = Math.min(height, box[3] * v.scale + dy);
        if (x1 <= x0 || y1 <= y0) continue;
        const mm = Math.min(30, row!.precip_mm!);
        const snow = (row!.temp_avg ?? 10) <= SNOW_C;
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
        ctx.clip(path!);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.globalAlpha = selected && selected !== id ? 0.35 : 0.85;
        ctx.beginPath();
        // Leaning with the day's wind.
        const lean = Math.min(0.8, (row!.wind_ms ?? 0) / 14);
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
    };

    if (!falling.length) {
      draw(0);
      return;
    }
    let frame = 0;
    let last = 0;
    let onScreen = true;
    const still = prefersReducedMotion();
    const loop = (now: number) => {
      // 30 frames a second are plenty for rain.
      if (now - last > 30) {
        last = now;
        draw(now / 1000);
      }
      if (onScreen) frame = requestAnimationFrame(loop);
    };
    if (still) {
      // After the view has settled (it jumps there under reduced motion).
      frame = requestAnimationFrame(() => draw(1));
      return () => cancelAnimationFrame(frame);
    }
    const watch = new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(frame);
      onScreen = entry.isIntersecting;
      if (onScreen) frame = requestAnimationFrame(loop);
    });
    watch.observe(el);
    return () => {
      watch.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [shapes, rows, selected, width, height, originX, originY, target]);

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
