import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
} from 'react';
import { contours } from 'd3-contour';
import { prefersReducedMotion } from '@/lib/motion';
import {
  type Box,
  type Position,
  type Sheet,
  type View,
  blendViews,
  boxOf,
  fitBox,
  onSheet,
  pathOf,
} from '@/lib/region-map';
import { ATLAS_RAMP, type AtlasPlace, IN_SEASON } from '@/lib/season-atlas';
import { ATLAS_BASE } from '@/lib/season-atlas-files';
import { decodeFrames, fieldOn, smooth, spread } from '@/lib/season-year';
import { cn } from '@/lib/utils';
import styles from './SeasonMap.module.scss';

const GLIDE_MS = 1400;
/** The closest view, in degrees of latitude: a small country keeps its
 *  neighbours around it. */
const CLOSEST = 9;
/** Cells the field runs on past the coast, so the front meets the shore. */
const SPREAD = 4;
/** Islands and holes of the front smaller than this many cells are noise. */
const SPECK = 14;
const [NIGHT, DIM, LIT, , LIGHT, , PEAK] = ATLAS_RAMP;

const ease = (f: number) => (f < 0.5 ? 4 * f ** 3 : 1 - (-2 * f + 2) ** 3 / 2);

/** The 12 month frames of a species over the continent. */
function useFrames(
  map: string,
  species: string,
  [width, height]: [number, number]
) {
  const src = `${ATLAS_BASE}${map}/${species}.webp`;
  const [loaded, setLoaded] = useState<{ map: string; frames: Float32Array }>();
  useEffect(() => {
    let live = true;
    const image = new Image();
    image.onload = () => {
      if (!live) return;
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height * 12;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;
      ctx.drawImage(image, 0, 0);
      const { data } = ctx.getImageData(0, 0, width, height * 12);
      setLoaded({
        map,
        frames: spread(
          smooth(decodeFrames(data), width, height),
          width,
          height,
          SPREAD
        ),
      });
    };
    // No picture: no front, rather than the last mushroom's.
    image.onerror = () => live && setLoaded(undefined);
    image.src = src;
    return () => {
      live = false;
    };
  }, [src, map, width, height]);
  // The last species' frames stay until the next ones are here, but never on
  // another continent's map.
  return loaded?.map === map ? loaded.frames : null;
}

/**
 * A mushroom's season over its continent on the deep green: a line round every
 * area that is in season on the day shown, moving as the year plays. The view
 * glides to the place chosen; its neighbours stay in sight and open with a
 * press.
 */
export function SeasonMap({
  map,
  sheet,
  speciesKey,
  day,
  place,
  canOpen,
  onOpen,
  nameOf,
  label,
  insetLeft = 0,
  className,
}: {
  /** The continent's atlas file. */
  map: AtlasPlace;
  sheet: Sheet;
  speciesKey: string;
  day: number;
  /** The place the view is on: the continent, or one of its parts. */
  place: string;
  canOpen: (id: string) => boolean;
  onOpen: (id: string) => void;
  nameOf: (id: string) => string;
  label: string;
  insetLeft?: number;
  className?: string;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<View | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [hover, setHover] = useState<{ id: string; x: number; y: number }>();
  const frames = useFrames(map.id, speciesKey, map.frame);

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

  const shapes = useMemo(() => {
    const land = new Path2D(pathOf(sheet, map.land));
    const parts: { id: string; path: Path2D; box: Box }[] = [];
    let first = 0;
    for (const [id, count] of map.parts ?? []) {
      const rings: Position[][] = map.land.slice(first, first + count);
      first += count;
      if (id)
        parts.push({
          id,
          path: new Path2D(pathOf(sheet, rings)),
          box: boxOf(sheet, rings),
        });
    }
    const [west, south, east, north] = sheet.core ?? map.extent;
    const box = boxOf(sheet, [
      [
        [west, south],
        [east, north],
      ],
    ]);
    return { land, parts, box };
  }, [map, sheet]);
  const chosen = shapes.parts.find(p => p.id === place);

  // The line round what is in season on the day.
  const front = useMemo(() => {
    if (!frames) return null;
    const [w, h] = map.frame;
    const [west, south, east, north] = map.extent;
    const values = fieldOn(frames, day, new Float32Array(w * h));
    const point = ([x, y]: Position) =>
      onSheet(sheet, [
        west + (x / w) * (east - west),
        north - (y / h) * (north - south),
      ]);
    const line = new Path2D();
    const [shape] = contours().size([w, h]).thresholds([IN_SEASON])(
      // All d3-contour asks of an array, a Float32Array has.
      values as unknown as number[]
    );
    for (const polygon of shape.coordinates)
      for (const ring of polygon as Position[][])
        if (ringArea(ring) >= SPECK) smoothRing(line, ring, point);
    return line;
  }, [frames, day, map, sheet]);

  const { width, height } = size;
  const originX = insetLeft + (width - insetLeft) / 2;
  const originY = height / 2;

  const coast = useRef<HTMLCanvasElement | null>(null);
  const lastShore = useRef<{ land?: Path2D; drawnFor?: string }>({});
  const hovered = hover?.id;
  const draw = useCallback(() => {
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
    const s = dpr * v.scale;
    const onMap = (c: CanvasRenderingContext2D) =>
      c.setTransform(
        s,
        0,
        0,
        s,
        dpr * (originX - v.x * v.scale),
        dpr * (originY - v.y * v.scale)
      );
    const px = 1 / v.scale;

    // The shore lit all along, for the stretches in season to show. The line
    // is the outer half of every border, so borders inside the land leave none.
    // It stays the same while only the day moves.
    coast.current ??= document.createElement('canvas');
    const shore = coast.current;
    const drawnFor = [w, h, s, v.x, v.y, originX, originY].join();
    if (
      lastShore.current.land !== shapes.land ||
      lastShore.current.drawnFor !== drawnFor
    ) {
      lastShore.current = { land: shapes.land, drawnFor };
      if (shore.width !== w || shore.height !== h) {
        shore.width = w;
        shore.height = h;
      }
      const lit = shore.getContext('2d')!;
      lit.setTransform(1, 0, 0, 1, 0, 0);
      lit.globalCompositeOperation = 'source-over';
      lit.clearRect(0, 0, w, h);
      onMap(lit);
      lit.lineJoin = 'round';
      lit.lineWidth = 4 * px;
      lit.strokeStyle = PEAK;
      lit.stroke(shapes.land);
      lit.globalCompositeOperation = 'destination-out';
      lit.fill(shapes.land, 'nonzero');
    }

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, w, h);
    onMap(ctx);
    ctx.lineJoin = 'round';
    ctx.fillStyle = DIM;
    ctx.globalAlpha = 0.34;
    ctx.fill(shapes.land, 'nonzero');
    ctx.globalAlpha = 1;

    if (front) {
      ctx.save();
      ctx.clip(shapes.land, 'nonzero');
      ctx.fillStyle = LIT;
      ctx.globalAlpha = 0.3;
      ctx.fill(front, 'evenodd');
      ctx.restore();
    }
    ctx.lineWidth = px;
    ctx.strokeStyle = NIGHT;
    ctx.globalAlpha = 0.75;
    ctx.stroke(shapes.land);
    ctx.globalAlpha = 1;

    if (front) {
      ctx.save();
      ctx.clip(shapes.land, 'nonzero');
      // A light around the line, like the region map's.
      ctx.strokeStyle = LIGHT;
      ctx.globalAlpha = 0.22;
      ctx.lineWidth = 10 * px;
      ctx.stroke(front);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = PEAK;
      ctx.lineWidth = 2.25 * px;
      ctx.stroke(front);
      ctx.restore();
      ctx.save();
      ctx.clip(front, 'evenodd');
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(shore, 0, 0);
      ctx.restore();
    }

    if (sheet.fade) {
      onMap(ctx);
      ctx.globalCompositeOperation = 'destination-out';
      const { east, south } = sheet.fade;
      const [x0, y0] = onSheet(sheet, [east[0], south[0]]);
      const [x1, y1] = onSheet(sheet, [east[1], south[1]]);
      const rub = (gradient: CanvasGradient, x: number, y: number) => {
        gradient.addColorStop(0, 'transparent');
        gradient.addColorStop(1, 'black');
        ctx.fillStyle = gradient;
        ctx.fillRect(x, y, 400, 400);
      };
      rub(ctx.createLinearGradient(x0, 0, x1, 0), x0, -200);
      rub(ctx.createLinearGradient(0, y0, 0, y1), -200, y0);
      ctx.globalCompositeOperation = 'source-over';
    }

    // The place chosen gets its own outline, and the rest steps back.
    if (chosen) {
      ctx.save();
      onMap(ctx);
      const rest = new Path2D(chosen.path);
      rest.rect(-1e3, -1e3, 2e3, 2e3);
      ctx.fillStyle = NIGHT;
      ctx.globalAlpha = 0.55;
      ctx.fill(rest, 'evenodd');
      ctx.strokeStyle = LIGHT;
      ctx.globalAlpha = 1;
      ctx.lineWidth = 1.75 * px;
      ctx.stroke(chosen.path);
      ctx.restore();
    }
    const under = shapes.parts.find(p => p.id === hovered);
    if (under) {
      onMap(ctx);
      ctx.strokeStyle = PEAK;
      ctx.lineWidth = 1.5 * px;
      ctx.stroke(under.path);
    }
  }, [width, height, originX, originY, sheet, shapes, front, chosen, hovered]);

  const latest = useRef(draw);
  useLayoutEffect(() => {
    latest.current = draw;
    draw();
  }, [draw]);

  // Glide to the place chosen, or back out to the continent.
  const target = useMemo(() => {
    if (!width || !height) return null;
    const room = width - insetLeft;
    const margin = Math.min(room, height) * (chosen ? 0.14 : 0.05);
    const fit = fitBox(chosen?.box ?? shapes.box, room, height, margin);
    return { ...fit, scale: Math.min(fit.scale, height / CLOSEST) };
  }, [width, height, insetLeft, chosen, shapes]);
  const lastMap = useRef(map.id);
  useEffect(() => {
    if (!target) return;
    const from = view.current;
    const jump = !from || lastMap.current !== map.id || prefersReducedMotion();
    lastMap.current = map.id;
    if (jump) {
      view.current = target;
      latest.current();
      return;
    }
    let frame = 0;
    const start = performance.now();
    const step = (now: number) => {
      const f = Math.min(1, (now - start) / GLIDE_MS);
      view.current = blendViews(from, target, ease(f));
      latest.current();
      if (f < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target, map.id]);

  /** The place under the pointer that has a map of its own. */
  const under = (event: PointerEvent<HTMLElement>) => {
    const ctx = coast.current?.getContext('2d');
    const v = view.current;
    if (!ctx || !v) return undefined;
    const box = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - box.left;
    const y = event.clientY - box.top;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const part = shapes.parts.find(p =>
      ctx.isPointInPath(
        p.path,
        (x - originX) / v.scale + v.x,
        (y - originY) / v.scale + v.y
      )
    );
    return part && part.id !== place && canOpen(part.id)
      ? { id: part.id, x, y }
      : undefined;
  };

  return (
    <div
      ref={wrap}
      className={cn(styles.map, hover && styles.open, className)}
      onPointerMove={event =>
        event.pointerType === 'mouse' && setHover(under(event))
      }
      onPointerLeave={() => setHover(undefined)}
      onPointerUp={event => {
        if (event.button !== 0) return;
        const part = under(event);
        setHover(undefined);
        if (part) onOpen(part.id);
      }}
    >
      <canvas ref={canvas} role='img' aria-label={label} />
      {hover ? (
        <span
          className={styles.name}
          style={{ left: hover.x, top: hover.y }}
          aria-hidden='true'
        >
          {nameOf(hover.id)}
        </span>
      ) : null}
    </div>
  );
}

/** A ring's area, in cells. */
const ringArea = (ring: Position[]) =>
  Math.abs(
    ring.reduce((sum, [x, y], i) => {
      const [nx, ny] = ring[(i + 1) % ring.length];
      return sum + x * ny - nx * y;
    }, 0) / 2
  );

/** A contour ring as a smooth line: through the middles of its sides, bent at
 *  its corners. */
function smoothRing(
  path: Path2D,
  ring: Position[],
  point: (p: Position) => Position
) {
  // The last point repeats the first.
  const points = ring.slice(0, -1).map(point);
  if (points.length < 3) return;
  const middle = (a: Position, b: Position): Position => [
    (a[0] + b[0]) / 2,
    (a[1] + b[1]) / 2,
  ];
  path.moveTo(...middle(points[points.length - 1], points[0]));
  points.forEach((p, i) =>
    path.quadraticCurveTo(...p, ...middle(p, points[(i + 1) % points.length]))
  );
  path.closePath();
}
