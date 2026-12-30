import { useTranslation } from 'react-i18next';
import SEO from '@/components/SEO';

export default function PrivacyPolicyPage() {
  const { t } = useTranslation('privacy');
  const { t: tCommon } = useTranslation('common');

  return (
    <>
      <SEO
        title={t('title')}
        description={t('seoDescription')}
        canonicalUrl={`${import.meta.env.BASE_URL}privacy-policy`}
      />
      <div className='privacy-policy-page max-w-4xl mx-auto px-4 py-8 [&_h2]:break-words [&_h2]:hyphens-auto'>
        <div className='space-y-8'>
          {/* Header */}
          <div className='text-center'>
            <h1 className='text-3xl font-bold text-foreground dark:text-white mb-4 break-words hyphens-auto'>
              {t('title')}
            </h1>
            <p className='text-lg text-muted-foreground leading-relaxed max-w-3xl mx-auto'>
              {t('subtitle')}
            </p>
          </div>

          {/* Scope */}
          <section className='bg-card rounded-lg p-6 shadow-sm'>
            <h2 className='text-xl font-semibold text-foreground dark:text-white mb-4'>
              {t('scope.title')}
            </h2>
            <p className='text-foreground leading-relaxed'>
              {t('scope.content')}
            </p>
          </section>

          {/* Information Collection and Use */}
          <section className='bg-card rounded-lg p-6 shadow-sm'>
            <h2 className='text-xl font-semibold text-foreground dark:text-white mb-4'>
              {t('collection.title')}
            </h2>
            <div className='space-y-4 text-foreground leading-relaxed'>
              <p>{t('collection.content')}</p>
            </div>
          </section>

          {/* Location Data */}
          <section className='bg-card rounded-lg p-6 shadow-sm'>
            <h2 className='text-xl font-semibold text-foreground dark:text-white mb-4'>
              {t('location.title')}
            </h2>
            <p className='text-foreground leading-relaxed'>
              {t('location.content')}
            </p>
          </section>

          {/* My spots: places too, and they stay on the device as well. */}
          <section className='bg-card rounded-lg p-6 shadow-sm'>
            <h2 className='text-xl font-semibold text-foreground dark:text-white mb-4'>
              {t('spots.title')}
            </h2>
            <div className='space-y-4 text-foreground leading-relaxed'>
              <p>{t('spots.content')}</p>
              <p>{t('spots.photo')}</p>
              <p>{t('spots.score')}</p>
              <p>{t('spots.sharing')}</p>
            </div>
          </section>

          {/* Photos and species identification.
              Placed straight after Location Data because both concern data that
              stays on the device, and because a reader looking for "what happens
              to my photos" scans for it near the other device-data section.

              This page renders every section by explicit key, so adding the
              translations was not enough to make them appear — they were present
              in all six languages and rendered nowhere. */}
          <section className='bg-card rounded-lg p-6 shadow-sm'>
            <h2 className='text-xl font-semibold text-foreground dark:text-white mb-4'>
              {t('photos.title')}
            </h2>
            <div className='space-y-4 text-foreground leading-relaxed'>
              <p>{t('photos.content')}</p>
              <p>{t('photos.camera')}</p>
              <p>{t('photos.model')}</p>
            </div>
          </section>

          {/* Huerta accounts: the one part of Funges that keeps personal data. */}
          <section className='bg-card rounded-lg p-6 shadow-sm'>
            <h2 className='text-xl font-semibold text-foreground dark:text-white mb-4'>
              {t('accounts.title')}
            </h2>
            <div className='space-y-4 text-foreground leading-relaxed'>
              <p>{t('accounts.content')}</p>
              <p>{t('accounts.google')}</p>
              <p>{t('accounts.legal')}</p>
              <p>{t('accounts.outcomes')}</p>
              <p>{t('accounts.storage')}</p>
              <p>{t('accounts.retention')}</p>
              <p>{t('accounts.alerts')}</p>
              <p>{t('accounts.device')}</p>
              <p>{t('accounts.age')}</p>
              <p>{t('accounts.delete')}</p>
            </div>
          </section>

          {/* Your Rights */}
          <section className='bg-card rounded-lg p-6 shadow-sm'>
            <h2 className='text-xl font-semibold text-foreground dark:text-white mb-4'>
              {t('rights.title')}
            </h2>
            <div className='space-y-4'>
              <p className='text-foreground leading-relaxed'>
                {t('rights.intro')}
              </p>
              <ul className='space-y-2 text-foreground'>
                <li className='flex items-start'>
                  <span className='text-primary-text mr-2'>•</span>
                  {t('rights.access')}
                </li>
                <li className='flex items-start'>
                  <span className='text-primary-text mr-2'>•</span>
                  {t('rights.rectification')}
                </li>
                <li className='flex items-start'>
                  <span className='text-primary-text mr-2'>•</span>
                  {t('rights.erasure')}
                </li>
                <li className='flex items-start'>
                  <span className='text-primary-text mr-2'>•</span>
                  {t('rights.restriction')}
                </li>
                <li className='flex items-start'>
                  <span className='text-primary-text mr-2'>•</span>
                  {t('rights.objection')}
                </li>
                <li className='flex items-start'>
                  <span className='text-primary-text mr-2'>•</span>
                  {t('rights.portability')}
                </li>
              </ul>
              <p className='text-foreground leading-relaxed'>
                {t('rights.exercise')}
              </p>
            </div>
          </section>

          {/* Data Protection */}
          <section className='bg-card rounded-lg p-6 shadow-sm'>
            <h2 className='text-xl font-semibold text-foreground dark:text-white mb-4'>
              {t('protection.title')}
            </h2>
            <div className='space-y-4 text-foreground leading-relaxed'>
              <p>{t('protection.content')}</p>
              <p>{t('protection.security')}</p>
            </div>
          </section>

          {/* International Transfers */}
          <section className='bg-card rounded-lg p-6 shadow-sm'>
            <h2 className='text-xl font-semibold text-foreground dark:text-white mb-4'>
              {t('transfers.title')}
            </h2>
            <p className='text-foreground leading-relaxed'>
              {t('transfers.content')}
            </p>
          </section>

          {/* Changes to This Privacy Policy */}
          <section className='bg-card rounded-lg p-6 shadow-sm'>
            <h2 className='text-xl font-semibold text-foreground dark:text-white mb-4'>
              {t('changes.title')}
            </h2>
            <p className='text-foreground leading-relaxed'>
              {t('changes.content')}
            </p>
          </section>

          {/* Contact */}
          <section className='bg-card rounded-lg p-6 shadow-sm'>
            <h2 className='text-xl font-semibold text-foreground dark:text-white mb-4'>
              {t('contact.title')}
            </h2>
            <div className='space-y-2 text-foreground'>
              <p>{t('contact.intro')}</p>
              <p>
                <span className='font-medium'>{tCommon('common.email')}:</span>{' '}
                <a
                  href={`mailto:${t('contact.email')}`}
                  className='text-primary-text hover:underline'
                >
                  {t('contact.email')}
                </a>
              </p>
            </div>
          </section>

          {/* Last Updated */}
          <div className='text-center text-sm text-muted-foreground pt-4'>
            {t('lastUpdated')}
          </div>
        </div>
      </div>
    </>
  );
}
