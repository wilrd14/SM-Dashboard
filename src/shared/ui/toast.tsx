'use client';

import { Toaster as SonnerToaster, toast as sonnerToast } from 'sonner';

export function Toaster() {
  return (
    <SonnerToaster
      duration={5000}
      position="bottom-right"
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
  error: (message: string, id?: string) => sonnerToast.error(message, { id }),
  info: (message: string) => sonnerToast.info(message),
};
