'use client';

import { LogOut } from 'lucide-react';
import { useRouter } from 'next/navigation';

import { authClient } from '@/modules/auth/client';
import { es } from '@/shared/lib/i18n/es';
import { DropdownMenuItem } from '@/shared/ui/dropdown-menu';
import { toast } from '@/shared/ui/toast';

/** "Cerrar sesión" entry of the user menu: ends the session and goes to `/login`. */
export function SignOutMenuItem() {
  const router = useRouter();

  async function signOut() {
    try {
      const { error } = await authClient.signOut();
      if (error) {
        toast.error(es.topbar.signOutError);
        return;
      }
    } catch {
      // Network failure in the browser; the server logger is not available here.
      toast.error(es.topbar.signOutError);
      return;
    }
    router.replace('/login');
    router.refresh();
  }

  return (
    <DropdownMenuItem onSelect={() => void signOut()} className="gap-2">
      <LogOut aria-hidden className="size-4" strokeWidth={1.5} />
      {es.topbar.signOut}
    </DropdownMenuItem>
  );
}
