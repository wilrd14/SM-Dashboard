'use client';

import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Check, ChevronDown } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useOptimistic, useTransition } from 'react';

import { dashboardHref, togglePlatform } from '@/modules/metrics/components/dashboard-url';
import type { RangeDays } from '@/modules/metrics/types';
import { es } from '@/shared/lib/i18n/es';
import { buttonVariants } from '@/shared/ui/button';
import { cn } from '@/shared/ui/cn';
import { PlatformIcon, type Platform } from '@/shared/ui/platform-icon';

type PlatformFilterProps = {
  range: RangeDays;
  /** Selected networks; empty means all. */
  selected: Platform[];
  /** Networks the user has accounts on. */
  options: Platform[];
};

/** Multi-select of networks; every change rewrites `?platforms=` in the URL. */
export function PlatformFilter({ range, selected, options }: PlatformFilterProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  // Ahead of the URL while it changes, so the next click adds to this one instead of replacing it.
  const [chosen, setChosen] = useOptimistic(selected);
  const label =
    chosen.length === 0
      ? es.pages.dashboard.allPlatforms
      : es.pages.dashboard.somePlatforms(chosen.length);

  const toggle = (platform: Platform) =>
    startTransition(() => {
      const platforms = togglePlatform(chosen, platform);
      setChosen(platforms);
      router.push(dashboardHref({ range, platforms }));
    });

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger
        aria-label={`${es.pages.dashboard.platformsLabel}: ${label}`}
        aria-busy={pending || undefined}
        className={cn(buttonVariants({ variant: 'secondary', size: 'sm' }), 'min-h-11 md:min-h-8')}
      >
        {label}
        <ChevronDown aria-hidden className="size-4 text-text-muted" strokeWidth={1.5} />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          className="z-50 min-w-48 rounded-card border border-border bg-surface p-1 text-text shadow-float"
        >
          {options.map((platform) => (
            <DropdownMenu.CheckboxItem
              key={platform}
              checked={chosen.includes(platform)}
              // Keep the menu open so several networks can be picked in a row.
              onSelect={(event) => event.preventDefault()}
              onCheckedChange={() => toggle(platform)}
              className="flex min-h-11 cursor-pointer items-center gap-2 rounded-control px-2 text-sm leading-5 outline-none data-[highlighted]:bg-surface-2 md:min-h-9"
            >
              <span className="flex size-4 items-center justify-center">
                <DropdownMenu.ItemIndicator>
                  <Check aria-hidden className="size-4" strokeWidth={1.5} />
                </DropdownMenu.ItemIndicator>
              </span>
              <PlatformIcon platform={platform} />
              {es.platforms[platform]}
            </DropdownMenu.CheckboxItem>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
