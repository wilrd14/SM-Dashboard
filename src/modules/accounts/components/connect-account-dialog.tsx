'use client';

import { ArrowRight, Plus } from 'lucide-react';
import { useState } from 'react';

import { es } from '@/shared/lib/i18n/es';
import { Button } from '@/shared/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/shared/ui/dialog';
import { PlatformIcon } from '@/shared/ui/platform-icon';

import type { PlatformOption } from './format';

type ConnectPlatformListProps = {
  platforms: readonly PlatformOption[];
};

/** List of networks rendered inside the Connect Account dialog (Brief §12.3). */
export function ConnectPlatformList({ platforms }: ConnectPlatformListProps) {
  return (
    <ul className="flex flex-col gap-2">
      {platforms.map(({ platform, configured }) => {
        const label = es.platforms[platform];
        if (!configured) {
          return (
            <li key={platform}>
              <div
                aria-disabled="true"
                className="flex min-h-11 items-center justify-between gap-3 rounded-control border border-border bg-surface-2 px-3 py-2 text-text-muted opacity-75"
              >
                <span className="flex min-w-0 items-center gap-3">
                  <PlatformIcon platform={platform} className="shrink-0 opacity-70" />
                  <span className="truncate text-sm font-medium leading-5">{label}</span>
                </span>
                <span className="shrink-0 text-xs leading-4">
                  {es.accounts.connectDialog.notConfigured}
                </span>
              </div>
            </li>
          );
        }

        return (
          <li key={platform}>
            <a
              href={`/api/connect/${platform}`}
              className="flex min-h-11 items-center justify-between gap-3 rounded-control border border-border bg-surface px-3 py-2 text-text transition-colors hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            >
              <span className="flex min-w-0 items-center gap-3">
                <PlatformIcon platform={platform} className="shrink-0" />
                <span className="truncate text-sm font-medium leading-5">{label}</span>
              </span>
              <span className="flex shrink-0 items-center gap-1 text-xs font-medium leading-4 text-primary">
                {es.accounts.connectDialog.connectAction}
                <ArrowRight aria-hidden className="size-4" strokeWidth={1.5} />
              </span>
            </a>
          </li>
        );
      })}
    </ul>
  );
}

type ConnectAccountDialogProps = {
  platforms: readonly PlatformOption[];
  triggerLabel?: string;
};

/** Button and modal dialog to pick a social network and start the OAuth flow. */
export function ConnectAccountDialog({
  platforms,
  triggerLabel = es.accounts.connectAccount,
}: ConnectAccountDialogProps) {
  const [open, setOpen] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="primary" className="min-h-11 shrink-0 md:min-h-9">
          <Plus aria-hidden className="size-4" strokeWidth={1.5} />
          {triggerLabel}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100vh-2rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{es.accounts.connectDialog.title}</DialogTitle>
          <DialogDescription>{es.accounts.connectDialog.description}</DialogDescription>
        </DialogHeader>
        <ConnectPlatformList platforms={platforms} />
      </DialogContent>
    </Dialog>
  );
}
