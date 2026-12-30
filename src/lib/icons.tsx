import type { ComponentType, ReactElement } from 'react';
import type { LucideProps } from 'lucide-react';
import {
  AlertTriangle as LucideAlertTriangle,
  ArrowLeft as LucideArrowLeft,
  ArrowRight as LucideArrowRight,
  ArrowUpRight as LucideArrowUpRight,
  BarChart2 as LucideBarChart2,
  BarChart3 as LucideBarChart3,
  Bitcoin as LucideBitcoin,
  BookOpen as LucideBookOpen,
  Bookmark as LucideBookmark,
  Bug as LucideBug,
  Calendar as LucideCalendar,
  CalendarRange as LucideCalendarRange,
  Camera as LucideCamera,
  Bean as LucideBean,
  Check as LucideCheck,
  CheckCircle as LucideCheckCircle,
  CheckIcon as LucideCheckIcon,
  ChefHat as LucideChefHat,
  ChevronDown as LucideChevronDown,
  ChevronDownIcon as LucideChevronDownIcon,
  ChevronRight as LucideChevronRight,
  ChevronRightIcon as LucideChevronRightIcon,
  ChevronUpIcon as LucideChevronUpIcon,
  CircleIcon as LucideCircleIcon,
  Clock as LucideClock,
  CloudFog as LucideCloudFog,
  CloudRain as LucideCloudRain,
  Coffee as LucideCoffee,
  Coins as LucideCoins,
  Copy as LucideCopy,
  Database as LucideDatabase,
  Download as LucideDownload,
  Droplets as LucideDroplets,
  ExternalLink as LucideExternalLink,
  Eye as LucideEye,
  EyeOff as LucideEyeOff,
  Filter as LucideFilter,
  FlaskConical as LucideFlaskConical,
  Flower2 as LucideFlower2,
  Gavel as LucideGavel,
  Github as LucideGithub,
  Globe as LucideGlobe,
  Grape as LucideGrape,
  Heart as LucideHeart,
  HelpCircle as LucideHelpCircle,
  ImageIcon as LucideImageIcon,
  ImagePlus as LucideImagePlus,
  Info as LucideInfo,
  LayoutGrid as LucideLayoutGrid,
  Leaf as LucideLeaf,
  LifeBuoy as LucideLifeBuoy,
  Lightbulb as LucideLightbulb,
  List as LucideList,
  Loader2 as LucideLoader2,
  Lock as LucideLock,
  Mail as LucideMail,
  Map as LucideMap,
  Maximize2 as LucideMaximize2,
  MapPin as LucideMapPin,
  MapPinOff as LucideMapPinOff,
  MapPinned as LucideMapPinned,
  Hand as LucideHand,
  Minus as LucideMinus,
  Repeat as LucideRepeat,
  SquareDashedMousePointer as LucideSquareDashedMousePointer,
  MoreHorizontal as LucideMoreHorizontal,
  Monitor as LucideMonitor,
  Moon as LucideMoon,
  Mountain as LucideMountain,
  MousePointerClick as LucideMousePointerClick,
  Navigation as LucideNavigation,
  Palette as LucidePalette,
  PanelLeftIcon as LucidePanelLeftIcon,
  Pause as LucidePause,
  Pencil as LucidePencil,
  Play as LucidePlay,
  Plus as LucidePlus,
  QrCode as LucideQrCode,
  RefreshCw as LucideRefreshCw,
  RotateCcw as LucideRotateCcw,
  RotateCw as LucideRotateCw,
  RouteIcon as LucideRouteIcon,
  RouteOff as LucideRouteOff,
  ScanSearch as LucideScanSearch,
  Search as LucideSearch,
  Settings as LucideSettings,
  Share as LucideShare,
  Smartphone as LucideSmartphone,
  ShieldCheck as LucideShieldCheck,
  Skull as LucideSkull,
  Shovel as LucideShovel,
  Snail as LucideSnail,
  Snowflake as LucideSnowflake,
  Sprout as LucideSprout,
  Squirrel as LucideSquirrel,
  Star as LucideStar,
  Sun as LucideSun,
  Sunrise as LucideSunrise,
  Sunset as LucideSunset,
  Target as LucideTarget,
  Thermometer as LucideThermometer,
  Trash2 as LucideTrash2,
  Undo2 as LucideUndo2,
  Upload as LucideUpload,
  User as LucideUser,
  Users as LucideUsers,
  Volume2 as LucideVolume2,
  VolumeX as LucideVolumeX,
  WifiOff as LucideWifiOff,
  Wind as LucideWind,
  X as LucideX,
  XIcon as LucideXIcon,
  ZoomIn as LucideZoomIn,
  ZoomOut as LucideZoomOut,
  SlidersHorizontal as LucideSlidersHorizontal,
  createLucideIcon,
  TrendingDown as LucideTrendingDown,
  TrendingUp as LucideTrendingUp,
} from 'lucide-react';

/**
 * The single import path for icons.
 *
 * Lucide gives an icon no ARIA attributes at all (`defaultAttributes` is
 * `xmlns/width/height/viewBox/fill/stroke/stroke-width/linecap/linejoin`), so
 * whether a glyph is decorative or meaningful was decided 108 times at 108 call
 * sites, and got decided wrong 108 times. Here it is decided once:
 *
 * - no `aria-label`/`aria-labelledby` -> `aria-hidden`, out of the
 *   accessibility tree. Correct for an icon that sits beside its own label,
 *   and the same guarantee across every browser/AT pairing rather than a bet
 *   on how each one maps an unnamed `<svg>`.
 * - with one -> `role='img'`, so the name it carries is actually exposed.
 *
 * A call site can still override either attribute explicitly; `props` is
 * spread last on purpose. `lucide-react` is ESLint-banned everywhere else, so
 * the 109th icon cannot quietly reopen the hole the sweep closed.
 */
export type LucideIcon = ComponentType<LucideProps>;

const decorativeByDefault = (Icon: ComponentType<LucideProps>): LucideIcon => {
  const Wrapped = (props: LucideProps): ReactElement => (
    <Icon
      {...((props['aria-label'] ?? props['aria-labelledby'])
        ? { role: 'img' }
        : { 'aria-hidden': true })}
      {...props}
    />
  );
  Wrapped.displayName = `Icon(${Icon.displayName ?? 'Lucide'})`;
  return Wrapped;
};

export const AlertTriangle = decorativeByDefault(LucideAlertTriangle);
export const ArrowLeft = decorativeByDefault(LucideArrowLeft);
export const ArrowRight = decorativeByDefault(LucideArrowRight);
export const ArrowUpRight = decorativeByDefault(LucideArrowUpRight);
export const BarChart2 = decorativeByDefault(LucideBarChart2);
export const BarChart3 = decorativeByDefault(LucideBarChart3);
export const Bean = decorativeByDefault(LucideBean);
export const Bitcoin = decorativeByDefault(LucideBitcoin);
export const BookOpen = decorativeByDefault(LucideBookOpen);
export const Bookmark = decorativeByDefault(LucideBookmark);
export const Bug = decorativeByDefault(LucideBug);
export const Calendar = decorativeByDefault(LucideCalendar);
export const CalendarRange = decorativeByDefault(LucideCalendarRange);
export const Camera = decorativeByDefault(LucideCamera);
export const Check = decorativeByDefault(LucideCheck);
export const CheckCircle = decorativeByDefault(LucideCheckCircle);
export const CheckIcon = decorativeByDefault(LucideCheckIcon);
export const ChefHat = decorativeByDefault(LucideChefHat);
export const ChevronDown = decorativeByDefault(LucideChevronDown);
export const ChevronDownIcon = decorativeByDefault(LucideChevronDownIcon);
export const ChevronRight = decorativeByDefault(LucideChevronRight);
export const ChevronRightIcon = decorativeByDefault(LucideChevronRightIcon);
export const ChevronUpIcon = decorativeByDefault(LucideChevronUpIcon);
export const CircleIcon = decorativeByDefault(LucideCircleIcon);
export const Clock = decorativeByDefault(LucideClock);
export const CloudFog = decorativeByDefault(LucideCloudFog);
export const CloudRain = decorativeByDefault(LucideCloudRain);
export const Coffee = decorativeByDefault(LucideCoffee);
export const Coins = decorativeByDefault(LucideCoins);
export const Copy = decorativeByDefault(LucideCopy);
export const Database = decorativeByDefault(LucideDatabase);
export const Download = decorativeByDefault(LucideDownload);
export const Droplets = decorativeByDefault(LucideDroplets);
export const ExternalLink = decorativeByDefault(LucideExternalLink);
export const Eye = decorativeByDefault(LucideEye);
export const EyeOff = decorativeByDefault(LucideEyeOff);
export const Filter = decorativeByDefault(LucideFilter);
export const FlaskConical = decorativeByDefault(LucideFlaskConical);
export const Flower2 = decorativeByDefault(LucideFlower2);
export const Gavel = decorativeByDefault(LucideGavel);
export const Github = decorativeByDefault(LucideGithub);
export const Globe = decorativeByDefault(LucideGlobe);
export const Grape = decorativeByDefault(LucideGrape);
export const Heart = decorativeByDefault(LucideHeart);
export const HelpCircle = decorativeByDefault(LucideHelpCircle);
export const ImageIcon = decorativeByDefault(LucideImageIcon);
export const ImagePlus = decorativeByDefault(LucideImagePlus);
export const Info = decorativeByDefault(LucideInfo);
export const LayoutGrid = decorativeByDefault(LucideLayoutGrid);
export const Leaf = decorativeByDefault(LucideLeaf);
export const LifeBuoy = decorativeByDefault(LucideLifeBuoy);
export const Lightbulb = decorativeByDefault(LucideLightbulb);
export const List = decorativeByDefault(LucideList);
export const Loader2 = decorativeByDefault(LucideLoader2);
export const Lock = decorativeByDefault(LucideLock);
export const Mail = decorativeByDefault(LucideMail);
export const Map = decorativeByDefault(LucideMap);
export const Maximize2 = decorativeByDefault(LucideMaximize2);
export const MapPin = decorativeByDefault(LucideMapPin);
export const MapPinOff = decorativeByDefault(LucideMapPinOff);
export const MapPinned = decorativeByDefault(LucideMapPinned);
export const Hand = decorativeByDefault(LucideHand);
export const Minus = decorativeByDefault(LucideMinus);
export const Repeat = decorativeByDefault(LucideRepeat);
export const SquareDashedMousePointer = decorativeByDefault(
  LucideSquareDashedMousePointer
);
export const MoreHorizontal = decorativeByDefault(LucideMoreHorizontal);
export const Monitor = decorativeByDefault(LucideMonitor);
export const Moon = decorativeByDefault(LucideMoon);
export const Mountain = decorativeByDefault(LucideMountain);
export const MousePointerClick = decorativeByDefault(LucideMousePointerClick);
export const Navigation = decorativeByDefault(LucideNavigation);
export const Palette = decorativeByDefault(LucidePalette);
export const PanelLeftIcon = decorativeByDefault(LucidePanelLeftIcon);
export const Pause = decorativeByDefault(LucidePause);
export const Pencil = decorativeByDefault(LucidePencil);
export const Play = decorativeByDefault(LucidePlay);
export const Plus = decorativeByDefault(LucidePlus);
export const QrCode = decorativeByDefault(LucideQrCode);
export const RefreshCw = decorativeByDefault(LucideRefreshCw);
export const RotateCcw = decorativeByDefault(LucideRotateCcw);
export const RotateCw = decorativeByDefault(LucideRotateCw);
export const RouteIcon = decorativeByDefault(LucideRouteIcon);
export const RouteOff = decorativeByDefault(LucideRouteOff);
export const ScanSearch = decorativeByDefault(LucideScanSearch);
export const Search = decorativeByDefault(LucideSearch);
export const Settings = decorativeByDefault(LucideSettings);
export const Share = decorativeByDefault(LucideShare);
export const Smartphone = decorativeByDefault(LucideSmartphone);
export const ShieldCheck = decorativeByDefault(LucideShieldCheck);
export const Skull = decorativeByDefault(LucideSkull);
export const Shovel = decorativeByDefault(LucideShovel);
export const Snail = decorativeByDefault(LucideSnail);
export const Snowflake = decorativeByDefault(LucideSnowflake);
export const Sprout = decorativeByDefault(LucideSprout);
export const Squirrel = decorativeByDefault(LucideSquirrel);
export const Star = decorativeByDefault(LucideStar);
export const Sun = decorativeByDefault(LucideSun);
export const Sunrise = decorativeByDefault(LucideSunrise);
export const Sunset = decorativeByDefault(LucideSunset);
export const Target = decorativeByDefault(LucideTarget);
export const Thermometer = decorativeByDefault(LucideThermometer);
export const Trash2 = decorativeByDefault(LucideTrash2);
export const TrendingDown = decorativeByDefault(LucideTrendingDown);
export const TrendingUp = decorativeByDefault(LucideTrendingUp);
export const Undo2 = decorativeByDefault(LucideUndo2);
export const Upload = decorativeByDefault(LucideUpload);
export const User = decorativeByDefault(LucideUser);
export const Users = decorativeByDefault(LucideUsers);
export const Volume2 = decorativeByDefault(LucideVolume2);
export const VolumeX = decorativeByDefault(LucideVolumeX);
export const WifiOff = decorativeByDefault(LucideWifiOff);
export const Wind = decorativeByDefault(LucideWind);
export const X = decorativeByDefault(LucideX);
export const XIcon = decorativeByDefault(LucideXIcon);
export const ZoomIn = decorativeByDefault(LucideZoomIn);
export const ZoomOut = decorativeByDefault(LucideZoomOut);
export const SlidersHorizontal = decorativeByDefault(LucideSlidersHorizontal);

// Trailhead: lucide has no mushroom and this app forages them. Built with
// createLucideIcon so it takes the same size/strokeWidth/currentColor contract
// as every other glyph here, and the same decorative-by-default wrapper.
const LucideMushroom = createLucideIcon('Mushroom', [
  ['path', { d: 'M4 13a8 7 0 0 1 16 0Z', key: 'cap' }],
  ['path', { d: 'M10 13v5a2 2 0 0 0 4 0v-5', key: 'stem' }],
]);

export const Mushroom = decorativeByDefault(LucideMushroom);
