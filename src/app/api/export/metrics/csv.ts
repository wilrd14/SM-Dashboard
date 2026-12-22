import type { MetricsExportRow } from '@/modules/metrics/service';
import { es } from '@/shared/lib/i18n/es';

// Column names are part of the file format (PRD RF-12), not interface copy.
const HEADER = 'fecha,red,cuenta,seguidores,impresiones,alcance,interacciones,tasa';
const BOM = '\uFEFF';

/**
 * Account names come from the networks, so a cell must never run as a formula. Excel splits on ";"
 * in some locales, so text after ";" or a line break counts as the start of a cell too.
 */
function textCell(value: string): string {
  const safe = value.replace(/(?<=^|[;\r\n])(?="*[=+\-@\t\r])/g, "'");
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/** RF-12 CSV: BOM for Excel, CRLF lines, unavailable values empty, rate as a 0–1 fraction. */
export function metricsCsv(rows: MetricsExportRow[]): string {
  const lines = rows.map((row) =>
    [
      row.date,
      es.platforms[row.platform],
      textCell(row.displayName),
      row.followers,
      row.impressions,
      row.reach,
      row.engagements,
      row.engagementRate,
    ].join(','),
  );
  return `${BOM}${[HEADER, ...lines].join('\r\n')}\r\n`;
}
