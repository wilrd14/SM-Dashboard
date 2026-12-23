import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { requireUser } from '@/modules/auth/session';
import { ThemePicker } from '@/modules/settings/components/theme-picker';
import { TimezonePicker } from '@/modules/settings/components/timezone-picker';
import { es } from '@/shared/lib/i18n/es';
import { parseThemePreference } from '@/shared/ui/theme';

export const metadata: Metadata = { title: es.pages.settings.title };

// UTC is the default zone and some runtimes leave it out of the list.
const TIME_ZONES = ['UTC', ...Intl.supportedValuesOf('timeZone').filter((zone) => zone !== 'UTC')];

export default async function SettingsPage() {
  const session = await requireUser();
  if (!session.ok) notFound();
  const { email, timezone, theme } = session.data.user;

  return (
    <section className="flex max-w-2xl flex-col gap-6">
      <h1 className="text-2xl leading-8 font-medium text-text">{es.pages.settings.title}</h1>
      <section
        aria-labelledby="settings-profile"
        className="flex flex-col gap-4 rounded-card border border-border bg-surface p-4 md:p-6"
      >
        <h2 id="settings-profile" className="text-lg leading-7 font-medium text-text">
          {es.pages.settings.profile}
        </h2>
        <dl className="flex flex-col gap-1">
          <dt className="text-sm leading-5 font-medium text-text">{es.pages.settings.email}</dt>
          <dd className="text-sm leading-5 break-all text-text-muted">{email}</dd>
        </dl>
      </section>
      <section
        aria-labelledby="settings-preferences"
        className="flex flex-col gap-6 rounded-card border border-border bg-surface p-4 md:p-6"
      >
        <h2 id="settings-preferences" className="text-lg leading-7 font-medium text-text">
          {es.pages.settings.preferences}
        </h2>
        <ThemePicker value={parseThemePreference(theme)} />
        <TimezonePicker value={timezone} zones={TIME_ZONES} />
      </section>
    </section>
  );
}
