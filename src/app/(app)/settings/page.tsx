import { es } from '@/shared/lib/i18n/es';

export default function SettingsPage() {
  return (
    <section className="flex flex-col gap-2">
      <h1 className="text-2xl font-medium leading-8 text-text">{es.pages.settings.title}</h1>
      <p className="text-sm leading-5 text-text-muted">{es.pages.settings.placeholder}</p>
    </section>
  );
}
