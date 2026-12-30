import { parseLocalDate, toLocalDateISO } from './utils'

export type ReportRange = 'week' | 'month'

/**
 * Inclusive dates for a report and the period it is compared with.
 * offset 0 is the current period to date; -1 is the one before it, complete.
 * A running month is compared with the same number of days of the month before.
 */
export function reportPeriod(range: ReportRange, today: string, offset: number) {
  const now = parseLocalDate(today)
  const y = now.getFullYear(), m = now.getMonth(), d = now.getDate()
  const iso = (year: number, month: number, day: number) => toLocalDateISO(new Date(year, month, day))
  if (range === 'week') {
    const end = d + offset * 7
    return { start: iso(y, m, end - 6), end: iso(y, m, end), previousStart: iso(y, m, end - 13), previousEnd: iso(y, m, end - 7) }
  }
  const month = m + offset
  const lastDay = (value: number) => new Date(y, value + 1, 0).getDate()
  return {
    start: iso(y, month, 1), end: iso(y, month, offset === 0 ? d : lastDay(month)),
    previousStart: iso(y, month - 1, 1), previousEnd: iso(y, month - 1, offset === 0 ? Math.min(d, lastDay(month - 1)) : lastDay(month - 1)),
  }
}

export function reportDays(start: string, end: string) {
  const days: string[] = []
  const cursor = parseLocalDate(start)
  for (let day = toLocalDateISO(cursor); day <= end; day = toLocalDateISO(cursor)) {
    days.push(day)
    cursor.setDate(cursor.getDate() + 1)
  }
  return days
}
