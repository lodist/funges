import * as React from 'react';
import { Link, useLocation } from '@tanstack/react-router';
import {
  LayoutGrid,
  Map,
  MapPinned,
  Database,
  ChefHat,
  BookOpen,
  CalendarRange,
  Download,
  Settings,
  Heart,
  Info,
  ShieldCheck,
  Gavel,
  BarChart2,
  LifeBuoy,
  Smartphone,
  ScanSearch,
  User,
} from '@/lib/icons';
import { currentSpace } from '@/lib/spaces';
import { SpaceSwitcher } from '@/components/SpaceSwitcher';
import { isPlayApp, offersPlayStore, PLAY_STORE_URL } from '@/lib/platform';
import { IDENTIFY_PATH } from '@/lib/isolation';
import {
  Sidebar,
  SidebarContent,
  SidebarHeader,
  SidebarSeparator,
  SidebarTrigger,
  useSidebar,
} from '@/components/ui/sidebar';
import { NavMain } from './nav-main';
import { useTranslation } from 'react-i18next';
import { huertaPage } from '@/lib/seo-pages';
import { useIsMobile } from '@/hooks/use-mobile';
import { shouldShowOfflineFeatures } from '@/lib/feature-flags';
import { NAV_SURFACE_CLASS } from '@/lib/nav-surface';
import MapLastUpdated from '@/components/MapLastUpdated';
import ThemeToggle from '@/components/ThemeToggle';
import { Logo, LogoMark } from '@/components/Logo';

const basePath = import.meta.env.BASE_URL || '/';

export const AppSidebar = (props: React.ComponentProps<typeof Sidebar>) => {
  const { t, i18n } = useTranslation('sidebar');
  const { t: tCommon } = useTranslation('common');
  // Huerta's pages in the app language's words (German under /de).
  const huerta = (page: Parameters<typeof huertaPage>[0]) =>
    basePath + huertaPage(page, i18n.language).slice(1);
  const { state, toggleSidebar } = useSidebar();
  const isMobile = useIsMobile();
  const { pathname } = useLocation();
  // Each space lists its own pages; Help is shared.
  const huertaNav = [
    {
      title: t('huertaMap'),
      url: huerta('map'),
      icon: Map,
      isActive: true,
    },
    {
      title: t('huertaPlanner'),
      url: huerta('planner'),
      icon: LayoutGrid,
      isActive: false,
    },
    {
      title: t('huertaWeek'),
      url: huerta('crops'),
      icon: Database,
      isActive: false,
    },
    {
      title: t('huertaYear'),
      url: huerta('calendar'),
      icon: CalendarRange,
      isActive: false,
    },
    // As in Terra: on phones it sits in the Settings hub.
    ...(!isMobile
      ? [
          {
            title: t('instructions'),
            url: `${basePath}huerta/instructions`,
            icon: BookOpen,
            isActive: false,
          },
        ]
      : []),
  ];
  const data = {
    navMain: [
      {
        title: t('map'),
        url: `${basePath}map`,
        icon: Map,
        isActive: true,
      },
      // Beside the map on purpose: the product's two mechanisms, when to go
      // and what you are holding, as the first two rows.
      {
        title: t('identify'),
        url: IDENTIFY_PATH,
        icon: ScanSearch,
        isActive: false,
        reloadDocument: true,
      },
      {
        title: t('worthForagingNow'),
        url: `${basePath}worth-foraging-now`,
        icon: CalendarRange,
        isActive: false,
      },
      {
        title: t('spots'),
        url: `${basePath}spots`,
        icon: MapPinned,
        isActive: false,
      },
      {
        title: t('species'),
        url: `${basePath}species`,
        icon: Database,
        isActive: false,
      },
      {
        title: t('data'),
        url: `${basePath}data`,
        icon: BarChart2,
        isActive: false,
      },
      {
        title: t('recipes'),
        url: `${basePath}recipes`,
        icon: ChefHat,
        isActive: false,
      },
      ...(!isMobile
        ? [
            {
              title: t('instructions'),
              url: `${basePath}instructions`,
              icon: BookOpen,
              isActive: false,
            },
          ]
        : []),
      ...(!isMobile && shouldShowOfflineFeatures
        ? [
            {
              title: t('offlineMaps'),
              url: `${basePath}offline`,
              icon: Download,
              isActive: false,
            },
          ]
        : []),
      // Add settings to main nav only on mobile
      ...(isMobile
        ? [
            {
              title: t('settings'),
              url: `${basePath}settings`,
              icon: Settings,
              isActive: false,
            },
          ]
        : []),
    ],
    // Four low-frequency utility links under one entry. `#help` is the
    // parent-without-a-destination convention this file already uses.
    navHelp: !isMobile
      ? [
          {
            title: t('help'),
            url: '#help',
            icon: LifeBuoy,
            items: [
              // The Huerta account (sign out, delete), in Huerta only: from
              // Terra it would jump spaces. Phones have it in Settings.
              ...(currentSpace(pathname) === 'huerta'
                ? [
                    {
                      title: t('account'),
                      url: `${basePath}huerta/account`,
                      icon: User,
                    },
                  ]
                : []),
              ...(isPlayApp()
                ? []
                : [
                    {
                      title: t('support'),
                      url: `${basePath}support`,
                      icon: Heart,
                    },
                  ]),
              ...(offersPlayStore()
                ? [
                    {
                      title: t('googlePlay'),
                      url: PLAY_STORE_URL,
                      icon: Smartphone,
                    },
                  ]
                : []),
              {
                title: t('impressum'),
                url: `${basePath}impressum`,
                icon: Info,
              },
              {
                title: t('privacyPolicy'),
                url: `${basePath}privacy-policy`,
                icon: ShieldCheck,
              },
              {
                title: t('termsOfUse'),
                url: `${basePath}termsuse`,
                icon: Gavel,
              },
            ],
            flyoutFooter: (
              <div className='flex flex-col gap-2'>
                <ThemeToggle />
                <MapLastUpdated variant='sidebar' />
              </div>
            ),
          },
        ]
      : [],
  };

  return (
    <Sidebar
      variant='floating'
      collapsible='icon'
      // shadcn's `variant='floating'` is layout/shape only; the elevation level
      // here is Raised, shared with MobileNavbar. See CONTEXT.md's note on the
      // naming collision. This replaces a hand-rolled
      // `bg-background/95 backdrop-blur` that sat on the positioning container
      // and so was painted over by the surface's own opaque background.
      surfaceClassOverride={NAV_SURFACE_CLASS}
      {...props}
    >
      {/* px-5 is the spine: the wordmark, the dividers and the nav labels all
          start at 20px from the panel edge. The rail drops to px-2, where the
          44px targets are all that fit. */}
      <SidebarHeader className='px-2 pt-4 pb-4 group-data-[collapsible=icon]:px-0'>
        {state === 'collapsed' && !isMobile ? (
          // In the rail the mark is the only way back, so it is the control.
          <button
            type='button'
            onClick={toggleSidebar}
            aria-label={tCommon('sidebar.toggle')}
            className='focus-ring mx-auto flex size-11 items-center justify-center rounded-full'
          >
            <LogoMark className='h-8' />
          </button>
        ) : (
          <div className='flex items-center gap-2'>
            {/* Logo = Home everywhere the logo is visible. In the collapsed
                rail (above) the mark stays the toggle, since it is the only
                way back out of the rail. */}
            <Link
              to='/'
              className='focus-ring min-w-0 flex-1 rounded-md'
              aria-label={t('appName', { defaultValue: 'Funges' })}
            >
              <Logo />
            </Link>
            {!isMobile && <SidebarTrigger className='shrink-0' />}
          </div>
        )}
        {(state !== 'collapsed' || isMobile) && (
          <SpaceSwitcher className='mt-2 w-full' />
        )}
      </SidebarHeader>
      <SidebarSeparator className='mx-2 group-data-[collapsible=icon]:mx-2' />
      <SidebarContent className='px-2 pt-4 pb-0 group-data-[collapsible=icon]:px-0'>
        <NavMain
          items={currentSpace(pathname) === 'huerta' ? huertaNav : data.navMain}
        />
        <NavMain items={data.navHelp} className='mt-auto' />
      </SidebarContent>
    </Sidebar>
  );
};
