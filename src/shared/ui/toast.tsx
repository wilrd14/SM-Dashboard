'use client';

import { Toaster as SonnerToaster, toast as sonnerToast } from 'sonner';

import { es } from '@/shared/lib/i18n/es';

export function Toaster() {
  return (
    <SonnerToaster
      duration={5000}
      position="bottom-right"
      containerAriaLabel={es.toasts.region}
      // Above the bottom bar while there is one; `!` beats the library's own styles.
      className="max-md:bottom-18!"
      toastOptions={{
        // Sonner's own styles sit outside the Tailwind layers, so only `!` lets the tokens win.
        className: 'rounded-card border border-border! bg-surface! text-text! shadow-float',
      }}
    />
  );
}

/** Toasts with the same `id` replace each other instead of piling up. */
export const toast = {
  success: (message: string, id?: string) => sonnerToast.success(message, { id }),
  error: (message: string, id?: string) =>
    sonnerToast.error(<span role="alert">{message}</span>, { id }),
  info: (message: string) => sonnerToast.info(message),
};
