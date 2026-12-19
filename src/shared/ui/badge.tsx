import { cva, type VariantProps } from 'class-variance-authority';
import type { HTMLAttributes } from 'react';

import { cn } from '@/shared/ui/cn';

const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-control px-2 py-0.5 text-xs font-medium leading-4',
  {
    variants: {
      variant: {
        default: 'bg-surface-2 text-text',
        success: 'bg-surface-2 text-success',
        warning: 'bg-surface-2 text-warning',
        danger: 'bg-surface-2 text-danger',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);

export type BadgeProps = HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>;

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
