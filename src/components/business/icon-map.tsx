import {
  Bell,
  BookMarked,
  Building2,
  Circle,
  GitFork,
  KeyRound,
  LayoutDashboard,
  MonitorCheck,
  ScrollText,
  Settings,
  ShieldAlert,
  ShieldBan,
  ShieldCheck,
  SlidersHorizontal,
  Timer,
  UserCircle,
  Users,
  Webhook,
  type LucideIcon,
} from 'lucide-react';

const ICON_MAP: Record<string, LucideIcon> = {
  LayoutDashboard,
  Settings,
  Users,
  Building2,
  ShieldCheck,
  ShieldAlert,
  ShieldBan,
  GitFork,
  KeyRound,
  BookMarked,
  ScrollText,
  SlidersHorizontal,
  Bell,
  MonitorCheck,
  Timer,
  Webhook,
  UserCircle,
};

export function MenuIcon({ name, className }: { name?: string; className?: string }) {
  const Icon = (name && ICON_MAP[name]) || Circle;
  return <Icon className={className} />;
}

export const AVAILABLE_ICON_NAMES = Object.keys(ICON_MAP);
