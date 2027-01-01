import { useTranslation } from 'react-i18next';
import type { Crop } from '@/lib/huerta';
import styles from './Guide.module.scss';

/** The row in the soil, cut open and true to scale: how deep the seed goes and
 *  how far apart. Nothing for a crop without a spacing (scattered seed). */
export function SowingRow({ crop }: { crop: Crop }) {
  const { spacing } = crop;
  if (spacing === null) return null;
  return (
    <figure className={styles.row}>
      <Cut crop={crop} spacing={spacing} width={1200} gaps={6} text={24} />
      <Cut crop={crop} spacing={spacing} width={400} gaps={3} text={16} />
    </figure>
  );
}

function Cut({
  crop,
  spacing,
  width,
  gaps,
  text,
}: {
  crop: Crop;
  spacing: number;
  width: number;
  /** Plants' distances across the drawing. */
  gaps: number;
  /** The words' size. */
  text: number;
}) {
  const { t } = useTranslation('huerta');
  // One scale both ways. A plant from a pot has no depth of its own.
  const scale = width / (spacing * gaps);
  const potted = crop.depth === null;
  const deep = (crop.depth ?? 0) * scale;
  const surface = text * 4;
  const seed = Math.min(9, Math.max(3.5, scale * 0.35));
  const height = surface + Math.max(deep + seed + text, text * 3);
  const step = width / gaps;
  const at = (i: number) => (i + 0.5) * step;
  // The last place stays free for the depth's words.
  const plants = potted ? gaps : gaps - 1;
  const from = Math.floor((plants - 1) / 2);
  const [first, second] = [at(from), at(from + 1)];
  const side = at(plants - 1) + text;
  const apart = t('sheet.apart', { value: spacing });
  const depth = potted
    ? t('sheet.depthPot')
    : t('sheet.depthCm', { value: crop.depth });
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      role='img'
      aria-label={`${depth}, ${apart}`}
    >
      <rect
        className={styles.soil}
        y={surface}
        width={width}
        height={height - surface}
      />
      <path className={styles.surface} d={`M0 ${surface}H${width}`} />
      {Array.from({ length: plants }, (_, i) => (
        <g key={i} transform={`translate(${at(i)} ${surface})`}>
          <path
            className={styles.shoot}
            d={`M0 ${deep}V-22M0 -12C-4 -24 -14 -28 -22 -27M0 -12C4 -24 14 -28 22 -27`}
          />
          {potted ? null : (
            <circle className={styles.seed} cy={deep} r={seed} />
          )}
        </g>
      ))}
      {/* From plant to plant, above the soil. */}
      <path
        className={styles.measure}
        d={`M${first} ${text * 1.6}v${text * 0.7}m0 ${text * -0.35}H${second}m0 ${text * -0.35}v${text * 0.7}`}
      />
      <text
        className={styles.said}
        x={(first + second) / 2}
        y={text * 1.15}
        textAnchor='middle'
        fontSize={text}
      >
        {apart}
      </text>
      {/* From the surface down to the seed. */}
      {potted ? null : (
        <>
          <path
            className={styles.measure}
            d={`M${side - 7} ${surface}h14m-7 0v${deep}m-7 0h14`}
          />
          <text
            className={styles.said}
            x={side + text * 0.75}
            y={surface + Math.max(deep / 2 + text * 0.35, text * 1.3)}
            fontSize={text}
          >
            {depth}
          </text>
        </>
      )}
    </svg>
  );
}
