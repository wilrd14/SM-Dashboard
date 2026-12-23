'use client';

import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Check, ChevronDown } from 'lucide-react';

import { togglePlatform } from '@/modules/metrics/components/dashboard-url';
import { es } from '@/shared/lib/i18n/es';
import { buttonVariants } from '@/shared/ui/button';
import { cn } from '@/shared/ui/cn';
import { PlatformIcon, type Platform } from '@/shared/ui/platform-icon';

type PlatformFilterProps = {
  /** Selected networks; empty means all. */
  selected: Platform[];
  /** Networks the user has accounts on. */
  options: Platform[];
  pending: boolean;
  onChange: (platforms: Platform[]) => void;
};

/** Multi-select of networks. */
export function PlatformFilter({ selected, options, pending, onChange }: PlatformFilterProps) {
  const label =
    selected.length === 0
      ? es.pages.dashboard.allPlatforms
      : es.pages.dashboard.somePlatforms(selected.length);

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
              checked={selected.includes(platform)}
              // Keep the menu open so several networks can be picked in a row.
              onSelect={(event) => event.preventDefault()}
              onCheckedChange={() => onChange(togglePlatform(selected, platform))}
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
