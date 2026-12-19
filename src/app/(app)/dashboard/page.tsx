import { es } from '@/shared/lib/i18n/es';

export default function DashboardPage() {
  return (
    <section className="flex flex-col gap-2">
      <h1 className="text-2xl font-medium leading-8 text-text">{es.pages.dashboard.title}</h1>
      <p className="text-sm leading-5 text-text-muted">{es.pages.dashboard.placeholder}</p>
    </section>
  );
}
