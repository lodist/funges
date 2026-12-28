import type { KeyboardEvent, PointerEvent } from 'react';

/** A strip of days worked like a slider: press or drag anywhere on it, or use
 *  the arrow keys (Page Up and Down for a bigger step). Spread the result on
 *  the strip. */
export function useScrub({
  min,
  max,
  value,
  onChange,
  bigStep = 7,
  label,
  valueText,
}: {
  min: number;
  max: number;
  value: number;
  onChange: (value: number) => void;
  bigStep?: number;
  label: string;
  valueText: string;
}) {
  const clamp = (v: number) => Math.min(max, Math.max(min, v));
  const at = (event: PointerEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const f = (event.clientX - box.left) / Math.max(1, box.width);
    onChange(clamp(min + Math.floor(f * (max - min + 1))));
  };
  return {
    role: 'slider',
    tabIndex: 0,
    'aria-label': label,
    'aria-valuemin': min,
    'aria-valuemax': max,
    'aria-valuenow': value,
    'aria-valuetext': valueText,
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      event.currentTarget.setPointerCapture(event.pointerId);
      at(event);
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) at(event);
    },
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      const step = {
        ArrowLeft: -1,
        ArrowDown: -1,
        ArrowRight: 1,
        ArrowUp: 1,
        PageDown: -bigStep,
        PageUp: bigStep,
        Home: min - value,
        End: max - value,
      }[event.key];
      if (step === undefined) return;
      event.preventDefault();
      onChange(clamp(value + step));
    },
  } as const;
}
