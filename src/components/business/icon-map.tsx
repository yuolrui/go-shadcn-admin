import {
  BookMarked,
  Circle,
  GitFork,
  LayoutDashboard,
  ScrollText,
  Settings,
  ShieldCheck,
  UserCircle,
  Users,
  type LucideIcon,
} from 'lucide-react';

const ICON_MAP: Record<string, LucideIcon> = {
  LayoutDashboard,
  Settings,
  Users,
  ShieldCheck,
  GitFork,
  BookMarked,
  ScrollText,
  UserCircle,
};

export function MenuIcon({ name, className }: { name?: string; className?: string }) {
  const Icon = (name && ICON_MAP[name]) || Circle;
  return <Icon className={className} />;
}

export const AVAILABLE_ICON_NAMES = Object.keys(ICON_MAP);
