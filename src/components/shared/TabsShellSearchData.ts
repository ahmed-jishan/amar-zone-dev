import type { Task } from '@/app/(tabs)/tasks/types'
import type { Note } from '@/features/notes/types'

const sections = [
  ['/home/?panel=notes', 'Notes', 'নোট'],
  ['/home/?panel=health', 'Health / BMI', 'স্বাস্থ্য / বিএমআই'],
  ['/home/?panel=zakat', 'Zakat', 'যাকাত'],
  ['/analytics/', 'Summary and reports', 'সারাংশ ও প্রতিবেদন'],
  ['/habits/', 'Habits', 'অভ্যাস'],
  ['/money/?tab=budget', 'Monthly budget', 'মাসিক বাজেট'],
  ['/market/', 'Market prices', 'আজকের বাজার'],
  ['/namaz/', 'Prayer times and logs', 'নামাজের সময় ও লগ'],
  ['/tasks/', 'Tasks', 'কাজ'],
  ['/money/', 'Money', 'টাকা'],
  ['/settings/', 'Settings', 'সেটিংস'],
  ['/mail/', 'Postroom / Gmail', 'ডাকঘর / জিমেইল'],
] as const

type Result = { title: string; href: string }
const normalize = (s: string) => s.normalize('NFKC').toLowerCase().trim()

export function searchTitles(query: string, tasks: Task[], notes: Note[], bn: boolean) {
  const q = normalize(query)
  const pages = sections.filter(([, en, label]) => normalize(`${en} ${label}`).includes(q))
    .map(([href, en, label]) => ({ title: bn ? label : en, href }))
  const taskHits: Result[] = [], noteHits: Result[] = []
  if (q) {
    for (const t of Array.isArray(tasks) ? tasks : []) {
      if (t?.id && !t.completed && t.status !== 'completed' && t.status !== 'archived' && typeof t.title === 'string' && normalize(t.title).includes(q)) {
        taskHits.push({ title: t.title, href: `/tasks/?task=${encodeURIComponent(t.id)}` })
        if (taskHits.length === 6) break
      }
    }
    for (const n of Array.isArray(notes) ? notes : []) {
      if (n?.id && n.type === 'text' && !('password' in n || 'username' in n) && n.archivedAt == null && n.trashedAt == null && typeof n.title === 'string' && normalize(n.title).includes(q)) {
        noteHits.push({ title: n.title, href: `/home/?panel=notes&note=${encodeURIComponent(n.id)}` })
        if (noteHits.length === 6) break
      }
    }
  }
  return { pages, tasks: taskHits, notes: noteHits }
}
