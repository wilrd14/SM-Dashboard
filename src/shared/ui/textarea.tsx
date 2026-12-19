import type { TextareaHTMLAttributes } from 'react';

import { cn } from '@/shared/ui/cn';
import { Field, fieldDescribedBy } from '@/shared/ui/field';

export type TextareaProps = TextareaHTMLAttributes<HTMLTextAreaElement> & {
  label: string;
  hint?: string;
  error?: string;
};

export function Textarea({ id, label, hint, error, className, ...props }: TextareaProps) {
  const areaId = id ?? props.name ?? label;
  return (
    <Field id={areaId} label={label} hint={hint} error={error}>
      <textarea
        id={areaId}
        aria-invalid={error ? true : undefined}
        aria-describedby={fieldDescribedBy(areaId, hint, error)}
        className={cn(
          'min-h-24 rounded-control border border-border bg-surface px-3 py-2 text-sm leading-5 text-text placeholder:text-text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:opacity-50',
          error && 'border-danger',
          className,
        )}
        {...props}
      />
    </Field>
  );
}
