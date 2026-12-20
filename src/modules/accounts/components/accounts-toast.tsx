'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';

import { es } from '@/shared/lib/i18n/es';
import { toast } from '@/shared/ui/toast';

import { connectErrorMessage } from './format';

type AccountsToastProps = {
  connected?: string;
  error?: string;
};

/** Fires once for `?connected=` or `?error=` callback params and clears them from the URL. */
export function AccountsToast({ connected, error }: AccountsToastProps) {
  const router = useRouter();
  const lastHandledRef = useRef<string | null>(null);

  useEffect(() => {
    if (!connected && !error) {
      return;
    }
    const key = `${connected ?? ''}|${error ?? ''}`;
    if (lastHandledRef.current === key) {
      return;
    }
    lastHandledRef.current = key;

    if (connected) {
      toast.success(es.accounts.toasts.connected);
    } else {
      const message = connectErrorMessage(error);
      if (message) {
        toast.error(message);
      }
    }
    router.replace('/accounts', { scroll: false });
  }, [connected, error, router]);

  return null;
}
