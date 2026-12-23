'use client';

import { Check } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';

import { updatePreferencesAction } from '@/modules/settings/actions';
import { es } from '@/shared/lib/i18n/es';
import { cn } from '@/shared/ui/cn';
import { Input } from '@/shared/ui/input';
import { toast } from '@/shared/ui/toast';

/** Case-insensitive match where spaces stand for the underscores in zone names. */
export function filterTimeZones(zones: readonly string[], query: string): string[] {
  const needle = query.trim().toLowerCase().replace(/\s+/g, '_');
  if (needle === '') return [...zones];
  return zones.filter((zone) => zone.toLowerCase().includes(needle));
}

type Props = { value: string; zones: readonly string[] };

export function TimezonePicker({ value, zones }: Props) {
  const router = useRouter();
  const [current, setCurrent] = useState(value);
  const [query, setQuery] = useState('');
  const [pending, startTransition] = useTransition();
  const matches = filterTimeZones(zones, query);

  function choose(zone: string) {
    if (zone === current) return;
    const previous = current;
    setCurrent(zone);
    startTransition(async () => {
      const result = await updatePreferencesAction({ timezone: zone });
      if (!result.ok) {
        setCurrent(previous);
        toast.error(es.pages.settings.saveError);
        return;
      }
      toast.success(es.pages.settings.saved);
      // Server-rendered dates pick up the new zone.
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col gap-1">
        <h3 className="text-sm leading-5 font-medium text-text">{es.pages.settings.timezone}</h3>
        <p className="text-xs leading-4 text-text-muted">
          {es.pages.settings.timezoneCurrent(current)}
        </p>
      </div>
      <Input
        id="timezone-search"
        type="search"
        label={es.pages.settings.timezoneSearch}
        placeholder={es.pages.settings.timezonePlaceholder}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        aria-controls={matches.length > 0 ? 'timezone-results' : undefined}
        autoComplete="off"
      />
      {matches.length === 0 ? (
        <p role="status" className="text-sm leading-5 text-text-muted">
          {es.pages.settings.timezoneNoResults}
        </p>
      ) : (
        <ul
          id="timezone-results"
          aria-label={es.pages.settings.timezoneResults}
          aria-busy={pending || undefined}
          className="max-h-64 overflow-y-auto rounded-control border border-border"
        >
          {matches.map((zone) => {
            const selected = zone === current;
            return (
              <li key={zone}>
                <button
                  type="button"
                  aria-pressed={selected}
                  onClick={() => choose(zone)}
                  className={cn(
                    'flex min-h-11 w-full items-center justify-between gap-2 px-3 text-left text-sm leading-5 text-text hover:bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus md:min-h-9',
                    selected && 'bg-surface-2 font-medium',
                  )}
                >
                  <span className="min-w-0 break-all">{zone}</span>
                  {selected ? (
                    <Check aria-hidden className="size-4 shrink-0" strokeWidth={1.5} />
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
