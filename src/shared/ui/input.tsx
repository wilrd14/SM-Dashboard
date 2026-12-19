import type { InputHTMLAttributes } from 'react';

import { cn } from '@/shared/ui/cn';
import { Field, fieldDescribedBy } from '@/shared/ui/field';

export type InputProps = InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  hint?: string;
  error?: string;
};

export function Input({ id, label, hint, error, className, ...props }: InputProps) {
  const inputId = id ?? props.name ?? label;
  return (
    <Field id={inputId} label={label} hint={hint} error={error}>
      <input
        id={inputId}
        aria-invalid={error ? true : undefined}
        aria-describedby={fieldDescribedBy(inputId, hint, error)}
        className={cn(
          'h-9 rounded-control border border-border bg-surface px-3 text-sm leading-5 text-text placeholder:text-text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:opacity-50',
          error && 'border-danger',
          className,
        )}
        {...props}
      />
    </Field>
  );
}
