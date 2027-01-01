import { Fragment, type ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/badge';
import type { ToxicSeverity } from '@/data/toxic-species';
import { AlertTriangle, ChevronDown, Skull } from '@/lib/icons';
import { lineNames, type LookalikeGroup } from '@/lib/lookalikes';
import { GuidePart } from './GuidePart';
import styles from './Guide.module.scss';

const BADGE: Record<
  ToxicSeverity,
  { variant: ComponentProps<typeof Badge>['variant']; icon?: typeof Skull }
> = {
  lethal: { variant: 'destructive', icon: Skull },
  toxic: { variant: 'warning', icon: AlertTriangle },
  inedible: { variant: 'secondary' },
};

/** Names in a row, each kept in one piece if it fits. */
const Row = ({ names, latin }: { names: string[]; latin?: boolean }) =>
  names.map((name, i) => (
    <Fragment key={name}>
      {i > 0 ? ', ' : null}
      {latin ? <i lang='la'>{name}</i> : <span>{name}</span>}
    </Fragment>
  ));

/** What could be mistaken for it: a line for those told apart the same way, the
 *  deadliest first and open, how to tell them apart inside. */
export function Lookalikes({ groups }: { groups: LookalikeGroup[] }) {
  const { t } = useTranslation(['species', 'identify']);
  if (groups.length === 0) return null;
  return (
    <GuidePart title={t('sheet.lookalikes')}>
      <div className={styles.alike}>
        {groups.map(({ severity, species, checks, reasonKey }, i) => {
          const { variant, icon: Icon } = BADGE[severity];
          const { common, unnamed, latin } = lineNames(species, toxic =>
            t(`identify:toxicity.names.${toxic.id}`)
          );
          return (
            <details key={species[0].id} open={i === 0}>
              <summary className='focus-ring'>
                <span className={styles.names}>
                  <Row names={common} />
                  {common.length && unnamed.length ? ', ' : null}
                  <Row names={unnamed} latin />
                </span>
                <span className={styles.verdict}>
                  <Badge variant={variant}>
                    {Icon ? <Icon /> : null}
                    {t(`sheet.severity.${severity}`)}
                  </Badge>
                  {latin.length ? (
                    <span className={styles.botanical}>
                      <Row names={latin} latin />
                    </span>
                  ) : null}
                </span>
                <ChevronDown />
              </summary>
              <div className={styles.told}>
                {checks.map(key => (
                  <p key={key}>{t(`identify:${key}`)}</p>
                ))}
                {reasonKey ? (
                  <p className='text-muted-foreground'>
                    {t(`identify:${reasonKey}`)}
                  </p>
                ) : null}
              </div>
            </details>
          );
        })}
      </div>
    </GuidePart>
  );
}
