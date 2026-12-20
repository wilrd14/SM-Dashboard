'use client';

import { LogOut } from 'lucide-react';
import Link from 'next/link';

import { es } from '@/shared/lib/i18n/es';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';

export function UserMenu() {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={es.topbar.userMenu}
        className="inline-flex size-11 items-center justify-center rounded-avatar bg-surface-2 text-xs font-medium text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus md:size-9"
      >
        SM
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem asChild>
          <Link href="/settings">{es.topbar.openSettings}</Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild className="gap-2">
          {/* Full page load: the logout route redirects to Cloudflare Access. */}
          <a href="/api/auth/logout">
            <LogOut aria-hidden className="size-4" strokeWidth={1.5} />
            {es.topbar.signOut}
          </a>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
