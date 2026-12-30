'use client';

import {
  Clapperboard,
  Coins,
  Film,
  FolderHeart,
  HelpCircle,
  Home,
  Image as ImageIcon,
  Images,
  Layers,
  ListChecks,
  Lock,
  Repeat2,
  ScanText,
  Settings,
  Sparkles,
  Upload,
  UserRound,
  User as UserIcon,
  Wallet,
  type LucideIcon,
} from 'lucide-react';

const ICONS: Record<string, LucideIcon> = {
  'user-round': UserRound,
  'repeat-2': Repeat2,
  image: ImageIcon,
  images: Images,
  clapperboard: Clapperboard,
  film: Film,
  'scan-text': ScanText,
  sparkles: Sparkles,
  layers: Layers,
  'folder-heart': FolderHeart,
  'list-checks': ListChecks,
  upload: Upload,
  home: Home,
  user: UserIcon,
  settings: Settings,
  help: HelpCircle,
  wallet: Wallet,
  coins: Coins,
  lock: Lock,
};

export function ToolIcon({ name, className }: { name: string; className?: string }) {
  const Icon = ICONS[name] ?? Sparkles;
  return <Icon className={className} aria-hidden="true" />;
}
