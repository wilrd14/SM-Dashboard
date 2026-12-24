'use client';

import Link from 'next/link';

import { es } from '@/shared/lib/i18n/es';
import { isActivePath, SIDEBAR_ITEMS } from '@/shared/ui/app-shell/nav-items';
import { useNavPathname } from '@/shared/ui/app-shell/nav-pathname';
import { cn } from '@/shared/ui/cn';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/ui/tooltip';

export function Sidebar() {
  const pathname = useNavPathname();

  return (
    <aside className="sticky top-0 hidden h-dvh shrink-0 overflow-x-hidden overflow-y-auto border-r border-border bg-surface md:flex md:w-16 md:flex-col lg:w-60">
      <div className="flex h-14 shrink-0 items-center px-3 lg:px-4">
        <span className="truncate text-sm font-medium leading-5 text-text lg:inline">
          <span className="lg:hidden">SM</span>
          <span className="hidden lg:inline">{es.appName}</span>
        </span>
      </div>
      <nav aria-label={es.nav.main} className="flex flex-1 flex-col gap-0.5 px-2">
        {SIDEBAR_ITEMS.map((item) => {
          const active = isActivePath(pathname, item.href);
          const Icon = item.icon;
          const link = (
            <Link
              href={item.href}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'flex h-9 items-center gap-3 rounded-control px-2 text-sm font-medium leading-5 text-text-muted hover:bg-surface-2 hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
                active && 'bg-surface-2 text-text',
              )}
            >
              <Icon aria-hidden className="size-4.5 shrink-0" strokeWidth={1.5} />
              <span className="hidden truncate lg:inline">{item.label}</span>
              <span className="sr-only lg:hidden">{item.label}</span>
            </Link>
          );

          return (
            <Tooltip key={item.href}>
              <TooltipTrigger asChild>{link}</TooltipTrigger>
              <TooltipContent side="right" className="lg:hidden">
                {item.label}
              </TooltipContent>
            </Tooltip>
          );
        })}
      </nav>
    </aside>
  );
}
