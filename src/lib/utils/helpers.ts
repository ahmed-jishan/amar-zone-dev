export const generateId = () =>
  `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`

export const formatCurrency = (amount: number, symbol = '৳') =>
  `${symbol}${amount.toLocaleString('en-BD')}`

export const toLocalDateISO = (date = new Date()) => {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export const todayISO = () => toLocalDateISO()

// A date-only field names a calendar day, not midnight UTC. Timestamps are instants.
export function localDayKey(value?: string | Date): string {
  if (!value) return ''
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const date = new Date(`${value}T12:00:00`)
    return toLocalDateISO(date) === value ? value : ''
  }
  const date = typeof value === 'string' ? new Date(value) : value
  return Number.isFinite(date.getTime()) ? toLocalDateISO(date) : ''
}

export function offsetDay(day: string, days: number): string {
  const date = new Date(`${day}T12:00:00`)
  date.setDate(date.getDate() + days)
  return localDayKey(date)
}

export function calendarDayDifference(value: string, from = todayISO()): number {
  // Only the two calendar keys enter this subtraction, so DST never adds/removes a day.
  return (Date.parse(localDayKey(value)) - Date.parse(localDayKey(from))) / 86400000
}

export const monthISO = (date = new Date()) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`

export function cn(...classes: (string | undefined | false | null)[]) {
  return classes.filter(Boolean).join(' ')
}
