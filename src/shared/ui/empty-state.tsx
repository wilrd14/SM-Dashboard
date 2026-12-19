import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

type EmptyStateProps = {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: ReactNode;
};

export function EmptyState({ icon: Icon, title, description, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-card border border-border bg-surface px-6 py-12 text-center">
      <Icon aria-hidden className="size-8 text-text-muted" strokeWidth={1.5} />
      <h2 className="text-lg font-medium leading-7 text-text">{title}</h2>
      <p className="max-w-md text-sm leading-5 text-text-muted">{description}</p>
      {action}
    </div>
  );
}
