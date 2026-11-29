import type { Task } from '@/app/(tabs)/tasks/types'
import { activityStreak, completionDays } from '@/app/(tabs)/tasks/utils/taskActivity'
import { restoreTask, rollRecurring } from '@/app/(tabs)/tasks/utils/taskTransitions'
import { useTaskStore } from '@/lib/store/taskStore'
import { localDayKey, offsetDay, todayISO } from '@/lib/utils/helpers'

function validGoal(goal: unknown): goal is number {
  return typeof goal === 'number' && Number.isInteger(goal) && goal >= 1 && goal <= 7
}

export function isHabit(task: Task): task is Task & { habitGoalPerWeek: number } {
  return task.recurring === 'daily' && validGoal(task.habitGoalPerWeek) && task.status !== 'archived' && !task.archivedAt
}

function recordedDays(task: Task) {
  const days = new Set<string>()
  for (const value of Array.isArray(task.completedDates) ? task.completedDates : []) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:T|$)/.test(value) || !localDayKey(value.slice(0, 10))) continue
    const day = localDayKey(value)
    if (day) days.add(day)
  }
  return days
}

export function habitProgress(task: Task, today: string) {
  const days = recordedDays(task)
  const first = offsetDay(today, -((new Date(`${today}T12:00:00`).getDay() + 6) % 7))
  const week = Array.from({ length: 7 }, (_, i) => {
    const date = offsetDay(first, i)
    return { date, checked: date <= today && days.has(date) }
  })
  const streak = activityStreak(Object.fromEntries(Array.from(days, day => [day, 1])), today)
  return { week, count: week.filter(d => d.checked).length, checked: days.has(today), streak }
}

export type HabitResult = 'saved' | 'invalid' | 'duplicate' | 'changed' | 'blocked' | 'storage'

// Verify the canonical task write. If the store optimistically published it, restore
// the previous state (including Undo) without losing the original storage bytes.
function save(action: () => void): HabitResult {
  const before = useTaskStore.getState()
  if (!useTaskStore.persist?.hasHydrated()) return 'storage'
  const { name, version } = useTaskStore.persist.getOptions()
  if (!name) return 'storage'
  let raw: string | null
  try {
    raw = localStorage.getItem(name)
    const disk = raw === null ? { state: { tasks: [] } } : JSON.parse(raw)
    const rows = disk?.state?.tasks
    if (!Array.isArray(rows) || (disk.version !== undefined && disk.version !== version)) return 'storage'
    const current = JSON.stringify(before.tasks)
    if (JSON.stringify(rows) !== current && JSON.stringify(rows.map(t => restoreTask(t, todayISO()))) !== current) return 'changed'
  } catch { return 'storage' }
  try {
    action()
    const stored = JSON.parse(localStorage.getItem(name) ?? 'null')
    if (JSON.stringify(stored?.state?.tasks) === JSON.stringify(useTaskStore.getState().tasks)) return 'saved'
  } catch { /* A failed write must not look like a check-in. */ }
  if (useTaskStore.getState() !== before) {
    try { useTaskStore.setState(before, true) } catch { /* Storage may still be full. */ }
  }
  try {
    if (localStorage.getItem(name) !== raw) {
      if (raw === null) localStorage.removeItem(name)
      else localStorage.setItem(name, raw)
    }
  } catch { /* Do not acknowledge an unverified result. */ }
  return 'storage'
}

export function addHabit(title: string, goal: number): HabitResult {
  const name = title.trim()
  if (!name || name.length > 120 || !validGoal(goal)) return 'invalid'
  const key = (s: string) => s.trim().normalize('NFC').toLowerCase()
  if (useTaskStore.getState().tasks.some(t => isHabit(t) && key(t.title) === key(name))) return 'duplicate'
  return save(() => useTaskStore.getState().addTask({ title: name, habitGoalPerWeek: goal, recurring: 'daily',
    dueDate: todayISO(), status: 'today', category: 'personal', priority: 'medium', completed: false }))
}

function findHabit(id: string) {
  const matches = useTaskStore.getState().tasks.filter(task => task.id === id)
  return matches.length === 1 && isHabit(matches[0]) ? matches[0] : null
}

export function setHabitGoal(id: string, goal: number): HabitResult {
  if (!validGoal(goal)) return 'invalid'
  if (!findHabit(id)) return 'changed'
  return save(() => useTaskStore.getState().updateTask(id, { habitGoalPerWeek: goal }))
}

export function toggleHabitToday(id: string, day: string): HabitResult {
  const task = findHabit(id)
  if (!task || day !== todayISO()) return 'changed'
  const state = useTaskStore.getState()
  const days = recordedDays(task)
  const done = !days.has(day)
  if (done && !state.canComplete(id)) return 'blocked'
  if (done) days.add(day); else days.delete(day)
  if (task.completed !== done) {
    // Refuse an inconsistent unhydrated row if the normal task action would invent a historical check-in.
    const predicted = new Set(completionDays(task))
    if (done) predicted.add(day); else predicted.delete(day)
    if (predicted.size !== days.size || Array.from(days).some(d => !predicted.has(d))) return 'changed'
  }
  return save(() => {
    if (task.completed !== done) state.toggleComplete(id)
    else {
      // The shell's refreshRecurring uses this same rollover. If it has not run yet,
      // fold the target's rollover and check-in into one write, never touching another task.
      const rolled = rollRecurring(task, day)
      state.updateTask(id, { completed: done, status: done ? 'completed' : 'today', completedAt: done ? new Date().toISOString() : undefined,
        resumeStatus: rolled !== task ? 'today' : task.resumeStatus, dueDate: day, completedDates: Array.from(days) })
    }
    const updated = findHabit(id)!
    if (updated.completed !== done || todayISO() !== day || updated.completedDates.length !== days.size
      || !updated.completedDates.every(d => days.has(d))) throw new Error('Check-in changed')
  })
}
