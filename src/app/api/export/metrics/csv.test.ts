import { describe, expect, it } from 'vitest';

import { metricsCsv } from '@/app/api/export/metrics/csv';
import type { MetricsExportRow } from '@/modules/metrics/service';

const ROW: MetricsExportRow = {
  date: '2026-03-01',
  platform: 'instagram',
  displayName: 'Cuenta',
  followers: 1000,
  impressions: 100,
  reach: 50,
  engagements: 5,
  profileViews: 7,
  engagementRate: 0.1,
};

function accountCell(displayName: string): string {
  const csv = metricsCsv([{ ...ROW, displayName }]);
  const start = csv.indexOf('Instagram,') + 'Instagram,'.length;
  return csv.slice(start, csv.lastIndexOf(',1000,100,50,5,0.1'));
}

describe('metricsCsv', () => {
  it('writes the BOM, the header and one line per row', () => {
    expect(metricsCsv([ROW])).toBe(
      '\uFEFFfecha,red,cuenta,seguidores,impresiones,alcance,interacciones,tasa\r\n' +
        '2026-03-01,Instagram,Cuenta,1000,100,50,5,0.1\r\n',
    );
  });

  it('leaves unavailable values empty and keeps zeros', () => {
    const row = { ...ROW, followers: null, impressions: 0, reach: null, engagementRate: null };
    expect(metricsCsv([row])).toContain('\r\n2026-03-01,Instagram,Cuenta,,0,,5,\r\n');
  });

  it('quotes commas, quotes and line breaks', () => {
    expect(accountCell('Café "Sol", S.A.')).toBe('"Café ""Sol"", S.A."');
    expect(accountCell('a\nb')).toBe('"a\nb"');
  });

  it.each([
    ['=1+1', "'=1+1"],
    ['+1', "'+1"],
    ['-1', "'-1"],
    ['@SUM(A1)', "'@SUM(A1)"],
    ['\t=1', "'\t=1"],
    ['\r=1', `"'\r'=1"`],
    ['=HYPERLINK("http://x.test","a")', `"'=HYPERLINK(""http://x.test"",""a"")"`],
    // Excel splits on ";" in some locales, so the text after it can start a cell.
    ['a;=1+1', "a;'=1+1"],
    ['a-b=c@d', 'a-b=c@d'],
  ])('neutralises formulas in the account name %j', (name, cell) => {
    expect(accountCell(name)).toBe(cell);
  });

  it('does not touch numeric columns', () => {
    expect(metricsCsv([{ ...ROW, engagements: -5, engagementRate: -0.1 }])).toContain(
      ',1000,100,50,-5,-0.1\r\n',
    );
  });
});
