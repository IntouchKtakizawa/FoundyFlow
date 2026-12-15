/** Maps stored icon names (accounts, categories) to Lucide components. */
import {
  Banknote,
  Briefcase,
  Building2,
  CircleDashed,
  Clapperboard,
  Cpu,
  Gift,
  GraduationCap,
  HeartPulse,
  Landmark,
  type LucideIcon,
  PiggyBank,
  Receipt,
  Repeat,
  ShoppingBag,
  Smartphone,
  Tag,
  TrainFront,
  User,
  Utensils,
  Wallet,
  Home,
  Plane,
  Car,
  Coffee,
  Baby,
  PawPrint,
  Dumbbell,
  Shirt,
  Zap,
} from 'lucide-react';

export const ICONS: Record<string, LucideIcon> = {
  landmark: Landmark,
  banknote: Banknote,
  'piggy-bank': PiggyBank,
  smartphone: Smartphone,
  wallet: Wallet,
  utensils: Utensils,
  'train-front': TrainFront,
  'shopping-bag': ShoppingBag,
  clapperboard: Clapperboard,
  'graduation-cap': GraduationCap,
  cpu: Cpu,
  repeat: Repeat,
  'heart-pulse': HeartPulse,
  gift: Gift,
  user: User,
  'circle-dashed': CircleDashed,
  briefcase: Briefcase,
  'building-2': Building2,
  receipt: Receipt,
  tag: Tag,
  home: Home,
  plane: Plane,
  car: Car,
  coffee: Coffee,
  baby: Baby,
  'paw-print': PawPrint,
  dumbbell: Dumbbell,
  shirt: Shirt,
  zap: Zap,
};

export const ICON_NAMES = Object.keys(ICONS);

export function Icon({ name, className = 'size-4' }: { name?: string; className?: string }) {
  const C = (name && ICONS[name]) || Tag;
  return <C className={className} aria-hidden />;
}

/** A coloured square with the entity icon (accounts, categories). */
export function Swatch({ icon, color, size = 'md' }: { icon?: string; color?: string; size?: 'sm' | 'md' }) {
  const box = size === 'sm' ? 'size-6' : 'size-8';
  return (
    <span className={`${box} inline-flex shrink-0 items-center justify-center rounded-[3px] text-white`} style={{ background: color ?? '#5c585b' }} aria-hidden>
      <Icon name={icon} className={size === 'sm' ? 'size-3.5' : 'size-4'} />
    </span>
  );
}
