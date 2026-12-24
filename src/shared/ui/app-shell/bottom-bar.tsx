'use client';

import { MoreHorizontal } from 'lucide-react';
import Link from 'next/link';

import { es } from '@/shared/lib/i18n/es';
import { BOTTOM_BAR_ITEMS, isActivePath } from '@/shared/ui/app-shell/nav-items';
import { useNavPathname } from '@/shared/ui/app-shell/nav-pathname';
import { cn } from '@/shared/ui/cn';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';

export function BottomBar() {
  const pathname = useNavPathname();
  const moreActive = isActivePath(pathname, '/settings');

  return (
    <nav
      aria-label={es.nav.bottom}
      className="fixed inset-x-0 bottom-0 z-40 flex border-t border-border bg-surface md:hidden"
    >
      {BOTTOM_BAR_ITEMS.map((item) => {
        const active = isActivePath(pathname, item.href);
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'flex min-h-11 flex-1 flex-col items-center justify-center gap-1 py-2 text-xs font-medium leading-4 text-text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
              active && 'bg-surface-2 text-text',
            )}
          >
            <Icon aria-hidden className="size-4.5" strokeWidth={1.5} />
            {item.label}
          </Link>
        );
      })}
      <DropdownMenu>
        <DropdownMenuTrigger
          className={cn(
            'flex min-h-11 flex-1 flex-col items-center justify-center gap-1 py-2 text-xs font-medium leading-4 text-text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
            moreActive && 'bg-surface-2 text-text',
          )}
        >
          <MoreHorizontal aria-hidden className="size-4.5" strokeWidth={1.5} />
          {es.nav.more}
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="end">
          <DropdownMenuItem asChild>
            <Link href="/settings">{es.nav.settings}</Link>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </nav>
  );
}
