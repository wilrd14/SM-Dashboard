'use client';

import { Monitor, Moon, Sun } from 'lucide-react';
import { useState, useTransition } from 'react';

import { updatePreferencesAction } from '@/modules/settings/actions';
import { es } from '@/shared/lib/i18n/es';
import { THEME_COOKIE, type ThemePreference } from '@/shared/ui/theme';
import { toast } from '@/shared/ui/toast';

const OPTIONS = [
  { value: 'light', icon: Sun },
  { value: 'dark', icon: Moon },
  { value: 'system', icon: Monitor },
] as const;

const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

/** Same rule as THEME_INIT_SCRIPT: system follows the OS. */
export function prefersDarkClass(theme: ThemePreference, osDark: boolean): boolean {
  return theme === 'dark' || (theme === 'system' && osDark);
}

function applyTheme(theme: ThemePreference) {
  const osDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  document.documentElement.classList.toggle('dark', prefersDarkClass(theme, osDark));
}

export function ThemePicker({ value }: { value: ThemePreference }) {
  const [theme, setTheme] = useState(value);
  const [pending, startTransition] = useTransition();

  function choose(next: ThemePreference) {
    const previous = theme;
    setTheme(next);
    applyTheme(next);
    startTransition(async () => {
      const result = await updatePreferencesAction({ theme: next });
      if (!result.ok) {
        setTheme(previous);
        applyTheme(previous);
        toast.error(es.pages.settings.saveError);
        return;
      }
      // The action's cookie has no expiry; keep the choice across browser restarts and sign-ins.
      document.cookie = `${THEME_COOKIE}=${next}; path=/; max-age=${ONE_YEAR_SECONDS}; samesite=lax`;
      toast.success(es.pages.settings.saved);
    });
  }

  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="mb-1 text-sm leading-5 font-medium text-text">
        {es.pages.settings.theme}
      </legend>
      <div
        aria-busy={pending || undefined}
        className="inline-flex w-full rounded-control border border-border bg-surface p-0.5 md:w-auto md:self-start"
      >
        {OPTIONS.map(({ value: option, icon: Icon }) => (
          <label
            key={option}
            className="relative flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-2 rounded-control px-3 text-sm leading-5 text-text-muted has-checked:bg-surface-2 has-checked:text-text has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus md:flex-none md:min-h-8"
          >
            <input
              type="radio"
              name="theme"
              value={option}
              checked={theme === option}
              onChange={() => choose(option)}
              className="sr-only"
            />
            <Icon aria-hidden className="size-4" strokeWidth={1.5} />
            {es.pages.settings.themes[option]}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
