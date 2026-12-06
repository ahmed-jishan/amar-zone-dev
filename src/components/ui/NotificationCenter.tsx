'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { LocalNotifications } from '@capacitor/local-notifications'
import { useShallow } from 'zustand/react/shallow'
import { useTaskStore } from '@/lib/store/taskStore'
import { DurableStorageError } from '@/lib/store/durablePersist'
import { useLocalDay } from '@/app/(tabs)/tasks/hooks/useLocalDay'
import { allowed, isQuiet, reconcileDeviceQueue, SCHEDULE_KEY, taskNotices, type DeviceNotice, type DevicePolicy } from '@/app/(tabs)/tasks/utils/deviceReminders'
import { useMoneyStore } from '@/features/money/store/moneyStore'
import { selectCategoryBreakdown } from '@/features/money/selectors'
import { getUpcomingSchedule } from '@/features/money/recurring'
import { CATEGORY_META } from '@/features/money/constants'
import { useSettingsStore } from '@/features/settings/store/settingsStore'
import { calendarDayDifference, todayISO } from '@/lib/utils/helpers'
import { getNotificationPermission, isNativeNotificationPlatform, notificationId, requestAppNotificationPermission, scheduleAppNotification } from '@/lib/native/notifications'

const FIRED_KEY = 'selfsync-fired-alerts-v1'
const button = 'min-h-11 rounded-lg border border-[rgba(var(--border),0.7)] px-3 text-sm font-semibold'
let nativeQueue = Promise.resolve()

function readMap<T extends number | string>(key: string): Record<string, T> {
  try {
    const value = JSON.parse(localStorage.getItem(key) || '{}')
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  } catch { return {} }
}

export default function NotificationCenter({ onHeaderState }: { onHeaderState?: (state: { open: boolean; hasReminders: boolean }) => void } = {}) {
  const tasks = useTaskStore((s) => s.tasks)
  const day = useLocalDay()
  const [open, setOpen] = useState(false)
  const [permission, setPermission] = useState<NotificationPermission | null>(null)
  const [clock, setClock] = useState(Date.now)
  const [deviceError, setDeviceError] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const native = isNativeNotificationPlatform()
  const { transactions, subscriptions, recurringTemplates, wallets, budgets, loans, savingsGoals } = useMoneyStore(useShallow((s) => ({
    transactions: s.transactions, subscriptions: s.subscriptions, recurringTemplates: s.recurringTemplates, wallets: s.wallets,
    budgets: s.budgets, loans: s.loans, savingsGoals: s.savingsGoals,
  })))
  const { currency_symbol, notificationsEnabled, taskDevices, moneyDevices, quiet, start, end, privateAlerts } = useSettingsStore(useShallow((s) => ({
    currency_symbol: s.currency_symbol, notificationsEnabled: s.notificationsEnabled, taskDevices: s.notificationCategories?.tasks,
    moneyDevices: s.notificationCategories?.money, quiet: s.quietHoursEnabled, start: s.quietHoursStart, end: s.quietHoursEnd, privateAlerts: s.pinEnabled,
  })))
  const policy: DevicePolicy = useMemo(() => ({ enabled: notificationsEnabled && permission === 'granted', tasks: taskDevices, money: moneyDevices, quiet, start, end }), [notificationsEnabled, permission, taskDevices, moneyDevices, quiet, start, end])
  const reminders = useMemo(() => taskNotices(tasks), [tasks])
  const money = useMemo(() => {
    const alerts: DeviceNotice[] = []
    const at = new Date(`${day}T00:00:00`).getTime()
    const add = (id: string, title: string, body: string) => alerts.push({ category: 'money', tag: `${id}:center-v2:${day}`, title, body, at, alertId: id })
    const amount = (n: number) => `${currency_symbol}${n.toLocaleString(undefined, { maximumFractionDigits: 2 })}`
    const when = (days: number) => days < 0 ? 'overdue' : days === 0 ? 'due today' : `due in ${days} days`
    for (const item of getUpcomingSchedule({ subscriptions, recurringTemplates, wallets, transactions, fromDate: new Date(`${day}T12:00:00`), daysAhead: 4 })) {
      if (!item.isNext) continue
      const days = calendarDayDifference(item.date, day)
      const value = item.amount.toLocaleString(undefined, { maximumFractionDigits: 2 })
      const scheduledAmount = item.walletId && item.currency ? `${item.currency} ${value}` : `${value} (currency not assigned)`
      add(item.id, `${item.title} ${item.kind === 'subscription' ? 'bill' : item.type} ${when(days)}`, `${scheduledAmount} scheduled for ${item.date}.`)
    }
    for (const l of loans || []) {
      if (!l.dueDate || l.settled || !l.reminderEnabled) continue
      const days = calendarDayDifference(l.dueDate, day)
      if (days <= 3) add(`loan-${l.id}-${l.dueDate}`, `${l.personName} loan ${when(days)}`, `${amount(l.currentBalance)} remaining.`)
    }
    for (const g of savingsGoals || []) {
      if (!g.deadline || !(g.targetAmount > g.currentAmount)) continue
      const days = calendarDayDifference(g.deadline, day)
      if (days <= 7) add(`goal-${g.id}-${g.deadline}`, `${g.title} ${when(days)}`, `${amount(g.targetAmount - g.currentAmount)} still needed.`)
    }
    const month = day.slice(0, 7)
    const caps = budgets?.find((b) => b.month === month)?.budgets
    if (caps) {
      const spent = selectCategoryBreakdown(transactions || [], month)
      for (const [category, cap] of Object.entries(caps)) {
        if (cap > 0 && spent[category] >= cap * 0.8) add(`budget-${month}-${category}`, `${CATEGORY_META[category as keyof typeof CATEGORY_META]?.labelEn || category} budget ${spent[category] >= cap ? 'exceeded' : 'near limit'}`, `${amount(spent[category])} of ${amount(cap)} used.`)
      }
    }
    return alerts
  }, [day, subscriptions, recurringTemplates, wallets, transactions, loans, savingsGoals, budgets, currency_symbol])

  const devices = useMemo(() => [...reminders, ...money].map((n) => privateAlerts
    ? { ...n, title: 'SelfSync reminder', body: 'Unlock SelfSync to view this reminder.' } : n), [reminders, money, privateAlerts])
  const hasReminders = money.length > 0 || reminders.some((n) => n.at <= clock)
  useEffect(() => { onHeaderState?.({ open, hasReminders }) }, [open, hasReminders, onHeaderState])
  const wake = useCallback(() => setClock(Date.now()), [])
  useEffect(() => {
    try { useTaskStore.getState().refreshRecurring(day) } catch (error) {
      if (error instanceof DurableStorageError) setDeviceError(error.message)
      else throw error
    }
  }, [day])
  useEffect(() => {
    let live = true
    const refresh = () => {
      if (document.hidden) return
      void getNotificationPermission().then((p) => { if (live) { setPermission(p); wake() } })
    }
    const show = () => { setOpen(true); refresh() }
    refresh()
    window.addEventListener('selfsync-open-notifications', show)
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('focus', refresh)
    return () => { live = false; window.removeEventListener('selfsync-open-notifications', show); document.removeEventListener('visibilitychange', refresh); window.removeEventListener('focus', refresh) }
  }, [wake])
  useEffect(() => {
    if (open && dialog.current && !dialog.current.open) dialog.current.showModal()
  }, [open])

  useEffect(() => {
    const now = Date.now()
    let next = reminders.find((n) => n.at > now)?.at ?? Infinity
    if (money.length && policy.enabled && isQuiet(now, policy) && start !== end) {
      const until = new Date(`${todayISO()}T${end}:01`)
      if (until.getTime() <= now) until.setDate(until.getDate() + 1)
      next = Math.min(next, until.getTime())
    }
    if (!Number.isFinite(next)) return
    const timer = window.setTimeout(wake, Math.min(2147483647, Math.max(1, next - now)))
    return () => window.clearTimeout(timer)
  }, [reminders, money, policy, start, end, clock, wake])

  const confirm = useCallback((n: DeviceNotice) => {
    if (n.at > Date.now()) return
    if (n.category === 'tasks' && n.taskId && n.reminderId) {
      try { useTaskStore.getState().markReminderTriggered(n.taskId, n.reminderId, n.remindAt) }
      catch { setDeviceError('Device delivery was observed, but its receipt could not be saved.') }
    } else if (n.alertId) {
      const today = todayISO()
      if (!n.tag.endsWith(`:center-v2:${today}`)) return
      const fired = Object.fromEntries(Object.entries(readMap<string>(FIRED_KEY)).filter(([, day]) => day === today))
      try { localStorage.setItem(FIRED_KEY, JSON.stringify({ ...fired, [n.alertId]: today })) }
      catch { setDeviceError('Device delivery was observed, but its receipt could not be saved.') }
    }
  }, [])
  const latest = useRef(devices)
  latest.current = devices
  useEffect(() => {
    if (!native) return
    let live = true
    const receive = (tag?: string) => {
      const n = latest.current.find((v) => v.tag === tag)
      if (live && n) confirm(n)
    }
    const received = LocalNotifications.addListener('localNotificationReceived', (v) => receive(v.extra?.tag))
    const tapped = LocalNotifications.addListener('localNotificationActionPerformed', (v) => receive(v.notification.extra?.tag))
    return () => { live = false; void received.then((h) => h.remove()); void tapped.then((h) => h.remove()) }
  }, [native, confirm])

  const shown = useRef(new Set<string>())
  useEffect(() => {
    if (permission === null || !useTaskStore.persist.hasHydrated() || !useMoneyStore.persist.hasHydrated() || !useSettingsStore.persist.hasHydrated()) return
    let live = true
    const fired = readMap<string>(FIRED_KEY)
    const notices = devices.filter((n) => !n.alertId || fired[n.alertId] !== day)
    if (native) {
      // Serialize replacements across quick edits, StrictMode and shell remounts.
      nativeQueue = nativeQueue.then(async () => {
        if (!live) return
        const accepted = readMap<number>(SCHEDULE_KEY)
        const before = JSON.stringify(accepted)
        let failed = false
        try {
          await reconcileDeviceQueue(notices, policy, accepted, {
            pending: async () => (await LocalNotifications.getPending()).notifications,
            delivered: async () => (await LocalNotifications.getDeliveredNotifications()).notifications,
            idFor: notificationId,
            cancel: (id) => LocalNotifications.cancel({ notifications: [{ id }] }),
            schedule: async (n, at) => {
              const success = await scheduleAppNotification({ tag: n.tag, title: n.title, body: n.body, category: n.category, at })
              if (!success) failed = true
              return success
            },
            fired: confirm,
          }, Date.now(), () => live)
          if (live) setDeviceError(failed ? 'A device alert could not be scheduled. Your in-app reminder is still saved.' : '')
        } finally {
          const after = JSON.stringify(accepted)
          if (after !== before) localStorage.setItem(SCHEDULE_KEY, after)
        }
      }).catch(() => { if (live) setDeviceError('Device scheduling could not be verified. In-app reminders are still available.') })
    } else if (policy.enabled && !document.hidden && !isQuiet(Date.now(), policy) && 'Notification' in window) {
      const ids = new Set(notices.map((n) => n.tag))
      for (const tag of shown.current) if (!ids.has(tag)) shown.current.delete(tag)
      for (const n of notices) {
        if (n.at > Date.now() || !allowed(n, policy, Date.now()) || shown.current.has(n.tag)) continue
        try {
          const notification = new Notification(n.title, { body: n.body, tag: n.tag })
          shown.current.add(n.tag)
          notification.onshow = () => confirm(n)
          notification.onerror = () => { shown.current.delete(n.tag); setDeviceError('This browser could not display a device alert.') }
        } catch { setDeviceError('This browser could not display a device alert.') }
      }
    }
    return () => { live = false }
  }, [permission, devices, day, policy, native, clock, confirm])

  if (!open) return null
  const due = reminders.filter((n) => n.at <= Date.now())
  const changeReminder = (n: DeviceNotice, snooze: boolean) => {
    const store = useTaskStore.getState()
    const task = store.tasks.find((t) => t.id === n.taskId)
    if (!task) return
    store.updateTask(task.id, { reminders: task.reminders.map((r) => r.id !== n.reminderId || r.remindAt !== n.remindAt ? r
      : snooze ? { ...r, remindAt: new Date(Date.now() + 600_000).toISOString(), triggered: false, dismissed: false } : { ...r, dismissed: true }) })
  }
  const enabled = permission === 'granted' && notificationsEnabled
  return createPortal(<dialog id="shell-notification-center" ref={dialog} aria-labelledby="selfsync-alerts-title" onClose={() => setOpen(false)}
    className="m-auto max-h-[82dvh] w-[min(26rem,94vw)] overflow-auto rounded-2xl border border-[rgba(var(--border),0.7)] bg-[rgb(var(--bg))] p-4 text-[rgb(var(--fg))] shadow-xl backdrop:bg-black/50">
    <header className="flex items-center justify-between gap-3"><h2 id="selfsync-alerts-title" className="text-lg font-bold">Notification center</h2>
      <button type="button" data-back-dismiss aria-label="Close notifications" className={button} onClick={() => dialog.current?.close()}>Close</button></header>
    <section className="my-4 space-y-2 rounded-xl border border-[rgba(var(--border),0.6)] p-3">
      <h3 className="font-semibold">Device alerts: {permission === null ? 'checking' : enabled ? 'enabled' : 'off'}</h3>
      <p className="text-sm">{native ? 'Future task reminders can be scheduled on this device. Delivery depends on device settings.' : 'Browser alerts require permission and an open app. There are no background web alarms.'} Task alerts are {taskDevices ? 'on' : 'off'}; money alerts are {moneyDevices ? 'on' : 'off'}.</p>
      {permission === 'denied' && <p className="text-sm">Device permission is blocked or not supported. In-app reminders still work.</p>}
      {!enabled && permission !== 'denied' && <button type="button" className={button} onClick={async () => {
        try {
          const p = await requestAppNotificationPermission(); setPermission(p)
          if (p === 'granted') useSettingsStore.getState().update({ notificationsEnabled: true })
        } catch { setDeviceError('Permission could not be requested. In-app reminders still work.') }
      }}>Enable device alerts</button>}
      {quiet && <p className="text-sm">Quiet hours: {start} to {end}.</p>}
      {deviceError && <p role="status" className="text-sm">{deviceError} <button type="button" className={button} onClick={wake}>Retry</button></p>}
    </section>
    <h3 className="font-semibold">In-app reminders</h3><p className="mb-2 text-sm text-[rgb(var(--muted))]">Shown here even when device alerts are off.</p>
    {!due.length && !money.length && <p className="py-3 text-sm">Nothing is due right now.</p>}
    {[...due, ...money].map((n) => <article key={n.tag} className="space-y-1 border-t border-[rgba(var(--border),0.6)] py-3">
      <p className="font-semibold">{n.title}</p><p className="text-sm">{n.body}</p>
      {n.category === 'tasks' && <div className="flex flex-wrap gap-2 pt-1">
        <button type="button" className={button} onClick={() => changeReminder(n, true)}>Snooze 10 min</button>
        <button type="button" className={button} onClick={() => changeReminder(n, false)}>Dismiss in app</button>
      </div>}
    </article>)}
  </dialog>, document.querySelector('.app-shell') ?? document.body)
}
