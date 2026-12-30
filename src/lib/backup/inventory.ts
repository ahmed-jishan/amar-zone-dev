import { validZakatInputValue, ZAKAT_INPUT_KEYS } from '@/features/zakat/types'
import { BACKUP_STORAGE_KEYS as K, type BackupModule, type BackupPayload, type ModuleSelection } from './types'

export type Fields = Record<string, unknown>
type Rule = (value: unknown, path: string) => unknown
export const has = (obj: Fields, key: string) => Object.prototype.hasOwnProperty.call(obj, key)
export const isObject = (value: unknown): value is Fields => value !== null && typeof value === 'object' && !Array.isArray(value)
function invalid(path: string): never { throw new Error(`Invalid backup field: ${path}`) }
export function object(value: unknown, path: string): Fields { return isObject(value) ? value : invalid(path) }
const str: Rule = (v, p) => typeof v === 'string' ? v : invalid(p)
const id: Rule = (v, p) => typeof v === 'string' && v.trim() ? v : invalid(p)
const num: Rule = (v, p) => typeof v === 'number' && Number.isFinite(v) ? v : invalid(p)
const bool: Rule = (v, p) => typeof v === 'boolean' ? v : invalid(p)
const date: Rule = (v, p) => typeof v === 'string' && Number.isFinite(Date.parse(v)) ? v : invalid(p)
const time: Rule = (v, p) => typeof v === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : invalid(p)
const choices = (...values: string[]): Rule => (v, p) => typeof v === 'string' && values.includes(v) ? v : invalid(p)
const range = (min: number, max: number): Rule => (v, p) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : invalid(p)
const integer = (min: number, max: number): Rule => (v, p) => typeof v === 'number' && Number.isSafeInteger(v) && v >= min && v <= max ? v : invalid(p)
const nullable = (rule: Rule): Rule => (v, p) => v === null ? null : rule(v, p)
const array = (rule: Rule, key?: string): Rule => (v, p) => {
  if (!Array.isArray(v)) return invalid(p)
  const seen = new Set<unknown>()
  return v.map((item, i) => {
    const result = rule(item, `${p}[${i}]`)
    if (key) {
      const identity = (result as Fields)[key]
      if (seen.has(identity)) return invalid(`${p}[${i}].${key} (duplicate)`)
      seen.add(identity)
    }
    return result
  })
}
const strings = array(str)
const fields = (keys: string, rule: Rule): Record<string, Rule> => Object.fromEntries(keys.split(' ').map(k => [k, rule]))
function shape(rules: Record<string, Rule>, required = ''): Rule {
  return (v, p) => {
    const source = object(v, p)
    const result: Fields = {}
    for (const key of required.split(' ').filter(Boolean)) if (!has(source, key)) invalid(`${p}.${key}`)
    for (const [key, rule] of Object.entries(rules)) if (has(source, key)) result[key] = rule(source[key], `${p}.${key}`)
    return result
  }
}
const keyed = (rule: Rule, keyRule: Rule = id): Rule => (v, p) => Object.fromEntries(Object.entries(object(v, p)).map(([k, value]) => {
  if (k === '__proto__' || k === 'constructor' || k === 'prototype') invalid(p)
  keyRule(k, `${p} key`)
  return [k, rule(value, `${p}.${k}`)]
}))
const rows = (rules: Record<string, Rule>, required = '', key = 'id') => array(shape({ [key]: id, ...rules }, `${key} ${required}`), key)

const taskStatus = choices('inbox', 'today', 'in-progress', 'upcoming', 'completed', 'overdue', 'archived')
const task = shape({
  id, title: str, ...fields('description category notes goalId', str), status: taskStatus, resumeStatus: taskStatus,
  priority: choices('critical', 'high', 'medium', 'low'), completed: bool, ...fields('createdAt updatedAt completedAt archivedAt', date),
  dueDate: str, energyLevel: choices('low', 'medium', 'high'), tags: strings, completedDates: strings,
  habitGoalPerWeek: integer(1, 7),
  ...fields('position timeEstimate actualTime timerMinutes timerSeconds streak', num), recurring: choices('none', 'daily', 'weekly', 'monthly'),
  subtasks: rows({ title: str, completed: bool, notes: str, createdAt: date, updatedAt: date }, 'title completed'),
  sessions: rows({ startedAt: date, endedAt: date, durationSeconds: num, type: choices('focus', 'pomodoro', 'deep_work'), elapsedMs: num, runningSince: nullable(date) }, 'startedAt'),
  reminders: rows({ remindAt: date, message: str, triggered: bool, dismissed: bool }, 'remindAt'),
  // The lane and task alarm are portable; Gmail account, message and thread IDs are device-only.
  mailFollowUp: shape({ lane: choices('reply', 'waiting'), reminderId: id }, 'lane'),
  dependencies: array(shape({ taskId: id, type: choices('blocks', 'requires') }, 'taskId type')),
}, 'id title')
const type = choices('income', 'expense')
const transactions = rows({ type, amount: num, category: str, note: str, date, createdAt: date, updatedAt: date,
  isRecurring: bool, recurringInterval: str, tags: strings, status: choices('completed', 'pending', 'cancelled'), walletId: str, receiptUrl: str }, 'type amount date category')
const loans = rows({ personName: str, ...fields('amount initialAmount currentBalance interestRate', num), direction: choices('given', 'taken'), date, dueDate: str,
  note: str, settled: bool, settledDate: date, status: choices('active', 'settled', 'overdue'), reminderEnabled: bool, walletId: str,
  entries: rows({ type: choices('added', 'repaid'), amount: num, note: str, date, balanceAfter: num }, 'type amount date balanceAfter'),
}, 'personName direction date currentBalance entries')
const money = shape({ transactions, loans,
  wallets: rows({ name: str, type: choices('cash', 'bank', 'mobile', 'savings'), balance: num, currency: str, color: str, icon: str, isDefault: bool }, 'name balance'),
  budgets: rows({ salary: num, budgets: keyed(num) }, 'salary budgets', 'month'),
  savingsGoals: rows({ title: str, targetAmount: num, currentAmount: num, deadline: str, createdAt: date, category: str, color: str, walletId: str }, 'title targetAmount currentAmount'),
  subscriptions: rows({ name: str, amount: num, category: str, billingCycle: choices('monthly', 'yearly', 'weekly'), nextBillingDate: date,
    status: choices('active', 'paused', 'cancelled'), note: str, walletId: id, dayOfMonth: integer(1, 31), updatedAt: date }, 'name amount nextBillingDate'),
  insights: rows({ ...fields('type title description severity', str), date, read: bool }, 'type title description date'),
  categoryLimits: rows({ monthlyLimit: num, spent: num, alertAtPercent: num, enabled: bool }, 'monthlyLimit', 'category'),
  recurringTemplates: rows({ type, amount: num, category: str, note: str, interval: choices('daily', 'weekly', 'monthly', 'yearly'), nextDate: date,
    dayOfMonth: num, dayOfWeek: num, status: choices('active', 'paused'), walletId: str, tags: strings, updatedAt: date }, 'type amount category interval nextDate'),
  assets: rows({ name: str, type: str, value: num, purchaseDate: str, note: str, color: str, icon: str }, 'name value'),
  netWorthHistory: array(shape({ date, totalAssets: num, totalLiabilities: num, netWorth: num }, 'date totalAssets totalLiabilities netWorth')),
})
const prayer = choices('fajr', 'dhuhr', 'asr', 'maghrib', 'isha', 'Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha')
const latitude = range(-90, 90), longitude = range(-180, 180)
const location = shape({ latitude, longitude, ...fields('houseNumber road streetAddress neighborhood subLocality city district region country displayName timezone', str),
  addressLines: strings, accuracy: num, source: choices('device', 'manual', 'fallback'), updatedAt: num }, 'latitude longitude')
const prefs = shape({ location, calculationMethod: num, madhab: choices('hanafi', 'shafi'), ...fields('remindersEnabled autoDetectLocation ramadanMode travelMode azanEnabled', bool),
  reminderMinutesBefore: num, lifeMode: choices('normal', 'busy', 'sick', 'focus'), quranReciter: choices('alafasy', 'husary', 'sudais'),
  prayerTimePreferences: keyed(shape({ azanMode: choices('offset', 'fixed'), azanOffsetMinutes: num, azanFixedTime: time,
    jamatMode: choices('offset', 'fixed'), jamatOffsetMinutes: num, jamatFixedTime: time, alertsEnabled: bool }), prayer),
})
const settings = shape({ theme: choices('system', 'dark', 'light'), language: choices('bn', 'en'), currency: choices('BDT', 'USD'), currency_symbol: str,
  ...fields('notificationsEnabled calculatorEnabled voiceEnabled quietHoursEnabled', bool), quietHoursStart: time, quietHoursEnd: time,
  notificationCategories: shape(fields('tasks money prayer', bool)) })

export function privateNote(v: unknown): boolean { return isObject(v) && (v.type === 'password' || has(v, 'password') || has(v, 'username')) }
const notes: Rule = (v, p) => {
  if (!Array.isArray(v)) return invalid(p)
  const privateIds = new Set(v.filter(privateNote).map(n => n.id))
  return array((item, path) => {
    const note = object(item, path)
    const variants: Record<string, Record<string, Rule>> = { text: { body: str }, image: { dataUrl: str, caption: str }, link: { url: str, description: str } }
    if (typeof note.type !== 'string' || !has(variants, note.type)) return invalid(`${path}.type`)
    return shape({ id, type: str, title: str, category: str, tags: (v, path) => v === null ? [] : strings(v, path), pinned: bool,
      ...fields('pinnedAt archivedAt trashedAt createdAt updatedAt reminderAt', num), templateId: str, accentColor: str,
      linkedNoteIds: (links, path) => (strings(links, path) as string[]).filter(k => !privateIds.has(k)),
      ...variants[note.type] }, `id title ${note.type === 'text' ? 'body' : note.type === 'image' ? 'dataUrl' : 'url'}`)(note, path)
  }, 'id')(v.filter(item => !privateNote(item)), p)
}
const zikr = { arabic: str, transliteration: str, bangla: str, meaning: str, category: str, target: num, count: num, isCustom: bool, createdAt: num, updatedAt: num }
const position = shape({ surah: integer(1, 114), ayah: integer(1, 286) }, 'surah ayah')
const zakat = shape(Object.fromEntries(ZAKAT_INPUT_KEYS.map(key => [key,
  (value: unknown, path: string) => validZakatInputValue(key, value) ? value : invalid(path)])))

export interface Binding {
  key: typeof K[keyof typeof K]; module: BackupModule; field?: string; stateField?: string
  version?: number; text?: boolean; parse: Rule
  /** A convenience store: unreadable bytes are left out instead of blocking the backup of money, tasks and notes. */
  optional?: boolean
}
// field names a single field in its module; otherwise state fields are inlined. version marks Zustand stores.
export const inventory: readonly Binding[] = [
  { key: K.tasks, module: 'tasks', version: 0, parse: shape({ tasks: array(task, 'id'), focusedTask: nullable(task), sortMode: choices('manual', 'priority', 'dueDate', 'created', 'energy', 'title'), viewMode: choices('list', 'board', 'timeline') }) },
  { key: K.money, module: 'money', version: 0, parse: money },
  { key: K.namaz, module: 'namaz', version: 0, parse: shape({ records: rows({ prayers: keyed(choices('pending', 'prayed', 'missed', 'qaza'), prayer) }, 'prayers', 'date'),
    settings: shape({ latitude, longitude, calculationMethod: str, adhanEnabled: bool, reminderMinutesBefore: num }) }) },
  { key: K.prayerLogs, module: 'namaz', field: 'logs', stateField: 'logs', version: 0,
    parse: keyed(keyed(shape({ status: choices('pending', 'onTime', 'late', 'missed', 'jamaat'), markedAt: num, note: str }, 'status'), prayer), date) },
  { key: K.settings, module: 'settings', field: 'appSettings', version: 1, parse: settings },
  { key: K.namazPrefs, module: 'prefs', version: 3, parse: prefs },
  { key: K.travelCombination, module: 'prefs', field: 'travelCombination', text: true, parse: choices('none', 'dhuhr_asr', 'maghrib_isha') },
  { key: K.notes, module: 'notes', field: 'notes', parse: notes },
  { key: K.health, module: 'health', field: 'bmiRecords', parse: rows({ weightKg: num, heightCm: num, bmi: num, category: choices('underweight', 'normal', 'overweight', 'obese'), date: num }, 'weightKg heightCm bmi date category') },
  { key: K.tasbihData, module: 'namazExtras', field: 'tasbihData', parse: rows(zikr, 'count target') },
  { key: K.namazTasbih, module: 'namazExtras', field: 'tasbih', version: 0, parse: shape({ items: rows(zikr, 'count target'), activeId: str }) },
  { key: K.namazDua, module: 'namazExtras', field: 'duaState', version: 0, parse: shape({ customDuas: rows({ arabic: str, transliteration: str, translation: str, translationBn: str, reference: str, isCustom: bool }, 'arabic'), read: keyed(bool), favorites: keyed(bool) }) },
  { key: K.namazQuran, module: 'namazExtras', field: 'quranState', version: 0, parse: shape({ bookmarks: array(position), savedSurahs: array(integer(1, 114)), lastRead: nullable(position),
    readingTheme: choices('default', 'warm', 'cool', 'night'), ...fields('readingMode autoScroll showTranslation showPronunciation', bool) }) },
  { key: K.namazNotifications, module: 'namazExtras', field: 'notifications', parse: rows({ prayer, fireAt: num }, 'prayer fireAt') },
  { key: K.zakat, module: 'zakat', parse: zakat },
  { key: K.market, module: 'market', optional: true, parse: shape({ version: integer(1, 1), marketId: nullable(str), favorites: strings,
    basket: keyed(shape({ unit: str, quantity: str, shopPrice: str }, 'unit quantity shopPrice')) }) },
  { key: K.calculator, module: 'calculator', version: 0, optional: true, parse: shape({ history: rows({ expression: str, result: str, timestamp: num, pinned: bool }, 'expression result'),
    memory: num, isScientific: bool, isBinary: bool }) },
  { key: K.legacyTransactions, module: 'money', field: 'legacyTransactions', parse: transactions },
  { key: K.legacyLoans, module: 'money', field: 'legacyLoans', parse: loans },
]

export function unwrap(binding: Binding, value: unknown): unknown {
  if (binding.version === undefined) return value
  if (binding.key === K.namazTasbih && Array.isArray(value)) return { items: value }
  const wrapper = object(value, binding.key)
  if (!has(wrapper, 'state')) return wrapper
  if (has(wrapper, 'version') && (!Number.isSafeInteger(wrapper.version) || Number(wrapper.version) < 0 || Number(wrapper.version) > binding.version)) {
    invalid(`${binding.key}.version`)
  }
  return object(wrapper.state, `${binding.key}.state`)
}

export function putField(out: Fields, b: Binding, value: unknown) {
  const fragment = b.field ? { [b.field]: value } : object(value, b.module)
  if (Object.keys(fragment).length) out[b.module] = { ...(out[b.module] as Fields), ...fragment }
}

export function portableFields(input: unknown, selected?: ModuleSelection): Map<Binding, unknown> {
  const data = object(input, 'data')
  const result = new Map<Binding, unknown>()
  const recognized = new Set<string>()
  for (const name of Object.keys(data)) {
    if (!inventory.some(b => b.module === name)) invalid(`data.${name}`)
    const required = name === 'notes' ? 'notes' : name === 'health' ? 'bmiRecords' : name === 'settings' ? 'appSettings' : undefined
    if (required && !has(object(data[name], name), required)) invalid(`${name}.${required}`)
  }
  for (const b of inventory) {
    if (!has(data, b.module)) continue
    const section = object(data[b.module], b.module)
    if (b.field && !has(section, b.field)) continue
    const parsed = b.parse(b.field ? section[b.field] : section, b.field ? `${b.module}.${b.field}` : b.module)
    if (b.field || (isObject(parsed) && Object.keys(parsed).length)) recognized.add(b.module)
    if (b.key === K.notes && Array.isArray(section.notes) && section.notes.length && !(parsed as unknown[]).length) continue
    if (b.field && !b.stateField && b.version !== undefined && b.key !== K.settings && isObject(parsed) && !Object.keys(parsed).length) {
      if (Object.keys(object(section[b.field], b.field)).length) invalid(`${b.module}.${b.field}`)
      continue
    }
    if ((!b.field || b.key === K.settings) && isObject(parsed) && !Object.keys(parsed).length) continue
    if (!selected || selected[b.module] === true) result.set(b, parsed)
  }
  for (const name of Object.keys(data)) {
    if (!recognized.has(name) && Object.keys(object(data[name], name)).length) invalid(`${name} (no supported fields)`)
  }
  return result
}

export function normalizePayload(input: unknown): BackupPayload {
  const out: Fields = {}
  portableFields(input).forEach((value, b) => putField(out, b, value))
  return out as BackupPayload
}
