import type { ComponentProps } from 'react';

import { cn } from '@/shared/ui/cn';

type TableScrollProps = ComponentProps<'div'> & { label: string };

/** Horizontal scroll container for tables; focusable so the arrow keys can scroll it (Brief §9). */
export function TableScroll({ label, className, ...props }: TableScrollProps) {
  return (
    <div
      role="group"
      aria-label={label}
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- A scroll area needs focus to be scrolled with the keyboard.
      tabIndex={0}
      className={cn('overflow-x-auto', className)}
      {...props}
    />
  );
}
