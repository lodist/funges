import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import report from '@/components/data/Report.module.scss';
import type { Recipe } from '@/data/recipes';
import { Clock } from '@/lib/icons';
import { cn } from '@/lib/utils';
import styles from './Guide.module.scss';

/** How to cook and keep it, beside photographs of its dishes. */
export function Kitchen({
  cooking,
  keeps,
  dishes,
}: {
  cooking: string | null;
  keeps: string | null;
  /** At least one: without dishes the texts stand on their own. */
  dishes: Recipe[];
}) {
  const { t } = useTranslation(['species', 'common', 'recipes']);
  return (
    <section className={styles.kitchen}>
      <div className={styles.cooking}>
        <h2 className={report.shout}>
          {t('common:worthForagingNow.kitchenPayoff')}
        </h2>
        {cooking ? <p className={styles.prose}>{cooking}</p> : null}
        {keeps ? (
          <div>
            <h3>{t('guide.keeps')}</h3>
            <p className={styles.prose}>{keeps}</p>
          </div>
        ) : null}
      </div>
      <ul className={styles.dishes}>
        {dishes.map(dish => (
          <li key={dish.id}>
            <Link
              to='/recipes'
              search={{ q: dish.title }}
              className={cn('focus-ring', styles.tile)}
            >
              {dish.image ? (
                <img src={dish.image} alt='' loading='lazy' decoding='async' />
              ) : null}
              <span>
                {dish.title}
                <small>
                  <span>
                    <Clock />
                    {dish.prepTime}
                  </span>
                  <span>{t(`recipes:tags.${dish.difficulty}`)}</span>
                </small>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
