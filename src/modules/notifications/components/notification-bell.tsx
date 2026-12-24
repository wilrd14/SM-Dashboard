'use client';

import * as DialogPrimitive from '@radix-ui/react-dialog';
import { Bell, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';

import { markAllReadAction } from '@/modules/notifications/actions';
import { formatRelativeTime } from '@/shared/lib/dates';
import { es } from '@/shared/lib/i18n/es';
import { Button } from '@/shared/ui/button';
import { cn } from '@/shared/ui/cn';
import { DialogOverlay } from '@/shared/ui/dialog';
import { toast } from '@/shared/ui/toast';

export type NotificationView = {
  id: string;
  type: keyof typeof es.notifications.types;
  message: string;
  link: string;
  createdAt: Date;
  read: boolean;
};

type ListProps = {
  notifications: NotificationView[];
  now: Date;
  onNavigate: () => void;
};

export function NotificationList({ notifications, now, onNavigate }: ListProps) {
  if (notifications.length === 0) {
    return (
      <p className="px-4 py-12 text-center text-sm leading-5 text-text-muted">
        {es.notifications.empty}
      </p>
    );
  }
  return (
    <ul className="flex flex-col">
      {notifications.map((item) => (
        <li key={item.id} className="border-b border-border last:border-b-0">
          <Link
            href={item.link}
            onClick={onNavigate}
            className={cn(
              'flex gap-3 px-4 py-3 hover:bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus',
              !item.read && 'bg-surface-2',
            )}
          >
            <span
              aria-hidden
              className={cn(
                'mt-1.5 size-2 shrink-0 rounded-avatar',
                item.read ? 'bg-transparent' : 'bg-primary',
              )}
            />
            <span className="flex min-w-0 flex-col gap-1">
              <span className="flex flex-wrap items-center gap-x-2 text-xs leading-4 text-text-muted">
                <span className="font-medium text-text">{es.notifications.types[item.type]}</span>
                {item.read ? null : <span>{es.notifications.unread}</span>}
                <time dateTime={item.createdAt.toISOString()}>
                  {formatRelativeTime(item.createdAt, now)}
                </time>
              </span>
              <span className="text-sm leading-5 text-text">{item.message}</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

type BellProps = {
  notifications: NotificationView[];
  unread: number;
  now: Date;
};

export function NotificationBell({ notifications, unread, now }: BellProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  // Masks the list as read until router.refresh() sends new props (a new array).
  const [markedList, setMarkedList] = useState<NotificationView[] | null>(null);
  const allRead = markedList === notifications;
  const count = allRead ? 0 : unread;
  const items = allRead ? notifications.map((item) => ({ ...item, read: true })) : notifications;

  function markAll() {
    startTransition(async () => {
      const result = await markAllReadAction();
      if (!result.ok) {
        toast.error(es.notifications.markAllReadError);
        return;
      }
      setMarkedList(notifications);
      router.refresh();
    });
  }

  return (
    <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
      <DialogPrimitive.Trigger
        aria-label={es.notifications.open(count)}
        className="relative inline-flex size-11 items-center justify-center rounded-control text-text transition-[scale] motion-safe:active:scale-97 hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus md:size-9"
      >
        <Bell aria-hidden className="size-4.5" strokeWidth={1.5} />
        {count > 0 ? (
          <span
            aria-hidden
            data-slot="unread-count"
            className="absolute top-1 right-1 flex h-4 min-w-4 items-center justify-center rounded-avatar bg-primary px-1 font-mono text-xs leading-4 text-primary-fg md:top-0 md:right-0"
          >
            {count > 9 ? '9+' : count}
          </span>
        ) : null}
      </DialogPrimitive.Trigger>
      <DialogPrimitive.Portal>
        {/* Radix keeps both mounted until the exit animation ends; `inert` retires them at once. */}
        <DialogOverlay
          inert={!open}
          className="animate-fade-in data-[state=closed]:animate-fade-out"
        />
        <DialogPrimitive.Content
          inert={!open}
          aria-describedby={undefined}
          className="fixed inset-y-0 right-0 z-50 flex animate-panel-in data-[state=closed]:animate-panel-out w-full max-w-sm flex-col border-l border-border bg-surface text-text shadow-float"
        >
          <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
            <DialogPrimitive.Title className="text-lg leading-7 font-medium">
              {es.notifications.title}
            </DialogPrimitive.Title>
            <DialogPrimitive.Close
              aria-label={es.actions.close}
              className="inline-flex size-11 items-center justify-center rounded-control text-text-muted transition-[scale] motion-safe:active:scale-97 hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus md:size-8"
            >
              <X aria-hidden className="size-4" strokeWidth={1.5} />
            </DialogPrimitive.Close>
          </div>
          <div className="border-b border-border px-4 py-2">
            <Button
              variant="ghost"
              size="sm"
              className="min-h-11 md:min-h-8"
              onClick={markAll}
              loading={pending}
              disabled={count === 0}
            >
              {es.notifications.markAllRead}
            </Button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            <NotificationList notifications={items} now={now} onNavigate={() => setOpen(false)} />
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
