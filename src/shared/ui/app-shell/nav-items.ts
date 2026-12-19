import { LayoutDashboard, Newspaper, Settings, Users } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

import { es } from '@/shared/lib/i18n/es';

export type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
};

export const SIDEBAR_ITEMS: NavItem[] = [
  { href: '/dashboard', label: es.nav.dashboard, icon: LayoutDashboard },
  { href: '/accounts', label: es.nav.accounts, icon: Users },
  { href: '/posts', label: es.nav.posts, icon: Newspaper },
  { href: '/settings', label: es.nav.settings, icon: Settings },
];

export const BOTTOM_BAR_ITEMS: NavItem[] = [
  { href: '/dashboard', label: es.nav.dashboard, icon: LayoutDashboard },
  { href: '/posts', label: es.nav.posts, icon: Newspaper },
  { href: '/accounts', label: es.nav.accounts, icon: Users },
];

export function isActivePath(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}
