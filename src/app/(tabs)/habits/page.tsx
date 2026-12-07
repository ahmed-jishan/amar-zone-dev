'use client'

import { useState } from 'react'
import { useLocalDay } from '@/app/(tabs)/tasks/hooks/useLocalDay'
import { addHabit, habitProgress, isHabit, setHabitGoal, toggleHabitToday, type HabitResult } from '@/features/habits/habits'
import { useSettingsStore } from '@/features/settings/store/settingsStore'
import { useTaskStore } from '@/lib/store/taskStore'

const copy = {
  en: { title: 'Habits', intro: 'One check-in per day. Set the number of days you want to practice each week.', name: 'Habit name',
    example: 'Read for 10 minutes', goal: 'Weekly goal (days)', add: 'Add habit', week: 'This week',
    weekly: 'Monday to Sunday', streak: 'Consecutive days', check: 'Check in today', undo: 'Undo today’s check-in',
    empty: 'No active habits yet. Add one above to start your week.', foot: 'Habits are daily tasks. A streak counts recorded days through today, or yesterday if today is still open. Archived tasks are hidden.',
    recorded: 'Checked in', missing: 'No check-in', future: 'Upcoming', saved: 'Saved on this device.', invalid: 'Enter a name (up to 120 characters) and a goal from 1 to 7.',
    duplicate: 'An active habit already has this name.', changed: 'The day or task list changed. Reload the app and review before trying again.',
    blocked: 'Complete this task’s dependencies before checking in.', storage: 'Could not confirm a save on this device. Check Tasks before retrying.',
    duplicateId: 'Some habits have duplicate IDs and cannot be changed here.' },
  bn: { title: 'অভ্যাস', intro: 'দিনে একবার চিহ্ন দিন। প্রতি সপ্তাহে কত দিন অনুশীলন করবেন, সেই লক্ষ্য ঠিক করুন।', name: 'অভ্যাসের নাম',
    example: '১০ মিনিট পড়া', goal: 'সাপ্তাহিক লক্ষ্য (দিন)', add: 'অভ্যাস যোগ করুন', week: 'এই সপ্তাহ',
    weekly: 'সোমবার থেকে রবিবার', streak: 'টানা দিন', check: 'আজ চিহ্ন দিন', undo: 'আজকের চিহ্ন সরান',
    empty: 'এখন কোনো সক্রিয় অভ্যাস নেই। শুরু করতে উপরে একটি অভ্যাস যোগ করুন।', foot: 'অভ্যাস দৈনিক পুনরাবৃত্ত কাজ। আজকের চিহ্ন না থাকলে গতকাল পর্যন্ত টানা দিন গণনা হয়। আর্কাইভের কাজ এখানে দেখানো হয় না।',
    recorded: 'চিহ্নিত', missing: 'চিহ্ন নেই', future: 'আসন্ন', saved: 'এই ডিভাইসে সংরক্ষিত হয়েছে।', invalid: '১২০ অক্ষরের মধ্যে একটি নাম এবং ১ থেকে ৭ দিনের লক্ষ্য দিন।',
    duplicate: 'এই নামে ইতিমধ্যে একটি সক্রিয় অভ্যাস আছে।', changed: 'দিন বা কাজের তালিকা বদলেছে। আবার চেষ্টা করার আগে পাতাটি রিলোড করে দেখুন।',
    blocked: 'আগে এই কাজের নির্ভরশীল কাজগুলি শেষ করুন।', storage: 'এই ডিভাইসে সংরক্ষণ নিশ্চিত হয়নি। আবার চেষ্টা করার আগে কাজের তালিকা দেখুন।',
    duplicateId: 'একই আইডির একাধিক অভ্যাস থাকায় সেগুলি এখানে বদলানো যাবে না।' },
}

export default function HabitsPage() {
  const tasks = useTaskStore(s => s.tasks)
  const lang = useSettingsStore(s => s.language === 'bn' ? 'bn' : 'en')
  const t = copy[lang]
  const locale = lang === 'bn' ? 'bn-BD' : 'en-GB'
  const number = (n: number) => n.toLocaleString(locale)
  const date = (day: string, options: Intl.DateTimeFormatOptions) => new Date(`${day}T12:00:00`).toLocaleDateString(locale, options)
  const today = useLocalDay()
  const [title, setTitle] = useState('')
  const [goal, setGoal] = useState(3)
  const [notice, setNotice] = useState<HabitResult | null>(null)
  const goals = Array.from({ length: 7 }, (_, i) => <option key={i} value={i + 1}>{number(i + 1)}</option>)
  const counts = new Map<string, number>()
  tasks.forEach(task => counts.set(task.id, (counts.get(task.id) ?? 0) + 1))
  const marked = tasks.filter(isHabit)
  const habits = marked.filter(task => counts.get(task.id) === 1)
  const field = 'min-h-11 rounded-lg border border-[rgb(var(--border))] bg-[rgb(var(--bg))] px-3'

  return <section lang={lang} className="mx-auto max-w-2xl px-4 pb-28 pt-[var(--shell-top-gap)]">
    <header className="mb-5 border-l-4 border-[rgb(var(--brand))] pl-4">
      <time dateTime={today} className="text-sm text-[rgb(var(--muted))]">{date(today, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</time>
      <h1 className="text-3xl font-bold">{t.title}</h1><p className="mt-1 text-sm">{t.intro}</p>
    </header>
    <form className="card flex flex-wrap items-end gap-3" onSubmit={e => {
      e.preventDefault()
      const result = addHabit(title, goal)
      setNotice(result)
      if (result === 'saved') setTitle('')
    }}>
      <label className="grid min-w-0 flex-1 gap-1 text-sm">{t.name}
        <input className={field} dir="auto" autoComplete="off" spellCheck={false} required maxLength={120} value={title} onChange={e => setTitle(e.target.value)} placeholder={t.example} />
      </label>
      <label className="grid gap-1 text-sm">{t.goal}<select className={field} value={goal} onChange={e => setGoal(Number(e.target.value))}>{goals}</select></label>
      <button type="submit" className="btn-primary min-h-11" disabled={!title.trim()}>{t.add}</button>
    </form>
    {notice && <p role={notice === 'saved' ? 'status' : 'alert'} className="mt-3 text-sm">{t[notice]}</p>}
    <div className="mt-7 flex flex-wrap items-baseline justify-between gap-2"><h2 className="text-xl font-semibold">{t.week}</h2><span className="text-sm text-[rgb(var(--muted))]">{t.weekly}</span></div>
    {marked.length !== habits.length && <p role="alert">{t.duplicateId}</p>}
    {!marked.length && <p className="py-5 text-sm">{t.empty}</p>}
    {habits.map(task => {
      const progress = habitProgress(task, today)
      return <article key={task.id} className="mt-4 border-t border-[rgb(var(--border))] pt-4">
        <h3 dir="auto" className="break-words text-lg font-bold">{task.title}</h3>
        <p className="my-2 text-sm">{t.week}: <strong>{number(progress.count)} / {number(task.habitGoalPerWeek)}</strong> · {t.streak}: <strong>{number(progress.streak)}</strong></p>
        <ol className="grid grid-cols-7 gap-1" aria-label={t.week}>{progress.week.map(cell => {
          const status = cell.checked ? t.recorded : cell.date > today ? t.future : t.missing
          return <li key={cell.date} className={`rounded-md border py-1 text-center text-sm ${cell.date === today ? 'border-[rgb(var(--brand))]' : 'border-[rgb(var(--border))]'}`}>
            <span className="sr-only">{date(cell.date, { weekday: 'long', month: 'short', day: 'numeric' })}: {status}</span>
            <span aria-hidden="true">{date(cell.date, { weekday: 'narrow' })}<b className="block">{cell.checked ? '✓' : cell.date > today ? '·' : '−'}</b></span>
          </li>
        })}</ol>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button type="button" className="btn-ghost min-h-11" aria-pressed={progress.checked} onClick={() => setNotice(toggleHabitToday(task.id, today))}>{progress.checked ? t.undo : t.check}</button>
          <label className="flex items-center gap-2 text-sm">{t.goal}<select className={field} aria-label={`${task.title}: ${t.goal}`} value={task.habitGoalPerWeek} onChange={e => setNotice(setHabitGoal(task.id, Number(e.target.value)))}>{goals}</select></label>
        </div>
      </article>
    })}
    <p className="mt-6 text-sm text-[rgb(var(--muted))]">{t.foot}</p>
  </section>
}
