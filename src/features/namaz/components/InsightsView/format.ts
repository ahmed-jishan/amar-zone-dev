import type { Language } from '@/features/settings/store/settingsStore';

function civilDate(key: string) {
  return new Date(`${key}T00:00:00Z`);
}

function createFormats(locale: string) {
  const count = new Intl.NumberFormat(locale);
  const percent = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 });
  const month = new Intl.DateTimeFormat(locale, { timeZone: 'UTC', month: 'long', year: 'numeric' });
  const shortDate = new Intl.DateTimeFormat(locale, { timeZone: 'UTC', month: 'short', day: 'numeric' });
  const dated = new Intl.DateTimeFormat(locale, { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' });
  const fullDate = new Intl.DateTimeFormat(locale, { timeZone: 'UTC', dateStyle: 'full' });
  const list = new Intl.ListFormat(locale);

  return {
    count: (value: number) => count.format(value),
    percent: (value: number) => percent.format(value / 100),
    month: (key: string) => month.format(civilDate(`${key}-01`)),
    shortDate: (key: string) => shortDate.format(civilDate(key)),
    dated: (key: string) => dated.format(civilDate(key)),
    fullDate: (key: string) => fullDate.format(civilDate(key)),
    list: (names: string[]) => list.format(names),
  };
}

export const insightsFormat: Record<Language, ReturnType<typeof createFormats>> = {
  en: createFormats('en-US'),
  bn: createFormats('bn-BD'),
};
