import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { LoaderCircle } from 'lucide-react';
import type { ButtonHTMLAttributes } from 'react';

import { cn } from '@/shared/ui/cn';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 rounded-control font-medium transition motion-safe:active:scale-97 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:pointer-events-none disabled:opacity-50',
  {
    variants: {
      variant: {
        primary: 'bg-primary text-primary-fg hover:opacity-90 active:opacity-80',
        secondary:
          'border border-border bg-surface text-text hover:bg-surface-2 active:bg-surface-2',
        ghost: 'bg-transparent text-text hover:bg-surface-2 active:bg-surface-2',
        destructive: 'bg-danger text-bg hover:opacity-90 active:opacity-80',
      },
      size: {
        sm: 'h-8 px-3 text-xs leading-4',
        md: 'h-9 px-4 text-sm leading-5',
      },
    },
    defaultVariants: {
      variant: 'primary',
      size: 'md',
    },
  },
);

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
    loading?: boolean;
  };

export function Button({
  className,
  variant,
  size,
  asChild = false,
  loading = false,
  disabled,
  children,
  ...props
}: ButtonProps) {
  const classes = cn(buttonVariants({ variant, size }), loading && 'relative', className);

  if (asChild) {
    return (
      <Slot className={classes} {...props}>
        {children}
      </Slot>
    );
  }

  return (
    <button
      className={classes}
      disabled={disabled === true || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading ? (
        <LoaderCircle aria-hidden className="size-4 animate-spin" strokeWidth={1.5} />
      ) : null}
      {children}
    </button>
  );
}

export { buttonVariants };
