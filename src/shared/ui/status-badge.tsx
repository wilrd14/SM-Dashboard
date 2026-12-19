import { CircleAlert, CircleCheck, RefreshCw, Unplug } from 'lucide-react';

import { es } from '@/shared/lib/i18n/es';
import { Badge } from '@/shared/ui/badge';

export type AccountStatus = 'active' | 'syncing' | 'needs_reconnect' | 'error';

const STATUS_CONFIG = {
  active: { label: es.status.active, icon: CircleCheck, variant: 'success' as const },
  syncing: { label: es.status.syncing, icon: RefreshCw, variant: 'default' as const },
  needs_reconnect: { label: es.status.needs_reconnect, icon: Unplug, variant: 'warning' as const },
  error: { label: es.status.error, icon: CircleAlert, variant: 'danger' as const },
};

type StatusBadgeProps = {
  status: AccountStatus;
};

export function StatusBadge({ status }: StatusBadgeProps) {
  const config = STATUS_CONFIG[status];
  const Icon = config.icon;

  return (
    <Badge variant={config.variant} data-status={status}>
      <Icon
        aria-hidden
        className={status === 'syncing' ? 'size-4 animate-spin' : 'size-4'}
        strokeWidth={1.5}
      />
      {config.label}
    </Badge>
  );
}
