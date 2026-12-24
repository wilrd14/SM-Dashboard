import type { ReactNode } from 'react';

import { Label } from '@/shared/ui/label';

type FieldProps = {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  children: ReactNode;
};

export function fieldDescribedBy(id: string, hint?: string, error?: string): string | undefined {
  const ids = [hint ? `${id}-hint` : undefined, error ? `${id}-error` : undefined].filter(Boolean);
  return ids.length > 0 ? ids.join(' ') : undefined;
}

export function Field({ id, label, hint, error, children }: FieldProps) {
  return (
    <div className="flex flex-col gap-1">
      {/* The gap below belongs to the label too: together with the control they are over 44 px. */}
      <Label
        htmlFor={id}
        className="relative after:absolute after:inset-x-0 after:top-full after:h-1"
      >
        {label}
      </Label>
      {children}
      {hint ? (
        <p id={`${id}-hint`} className="text-xs leading-4 text-text-muted">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className="text-xs leading-4 text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
