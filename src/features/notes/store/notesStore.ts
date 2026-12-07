import { toLocalDateISO } from '@/lib/utils/helpers'
// ── Notes Zustand Store with localStorage Persistence (Premium Enhanced) ──

import { create } from 'zustand'
import { Note, NoteType, NewNoteType, NoteCategory, NoteStatus, NoteSortKey, NoteAnalytics, isNoteImage, noteStatus, noteWebUrl } from '../types'

const STORAGE_KEY = 'az-notes'
const READ_ERROR = 'Local notes could not be read. They have not been overwritten.'

function loadNotes(): Note[] | null {
  if (typeof window === 'undefined') return []
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    const rows: unknown = raw === null ? [] : JSON.parse(raw)
    if (!Array.isArray(rows) || !rows.every(n => n && typeof n.id === 'string' && typeof n.title === 'string'
      && ['text', 'image', 'password', 'link'].includes(n.type)
      && (n.tags == null || Array.isArray(n.tags) && n.tags.every((tag: unknown) => typeof tag === 'string'))
      && ['category', 'body', 'url', 'caption', 'description', 'username', 'password', 'dataUrl'].every(k => n[k] == null || typeof n[k] === 'string')
      && ['archivedAt', 'trashedAt', 'createdAt', 'updatedAt', 'reminderAt'].every(k => n[k] == null || Number.isFinite(n[k]))
      && (n.linkedNoteIds == null || Array.isArray(n.linkedNoteIds) && n.linkedNoteIds.every((id: unknown) => typeof id === 'string')))
      || new Set(rows.map(n => n.id)).size !== rows.length) return null
    return rows.map(n => n.tags == null ? { ...n, tags: [] } : n)
  } catch {
    return null
  }
}

let noteCounter = 0
function generateId(): string {
  noteCounter++
  return `note_${Date.now()}_${noteCounter}_${Math.random().toString(36).slice(2, 8)}`
}

// ── Analytics Helpers (memoized, runs only when notes change) ──

function computeAnalytics(notes: Note[]): NoteAnalytics {
  const active = notes.filter(n => noteStatus(n) === 'active')
  const trashed = notes.filter(n => noteStatus(n) === 'trashed')
  const archived = notes.filter(n => noteStatus(n) === 'archived')

  // Total words in text notes
  let totalWords = 0
  active.forEach((n) => {
    if (n.type === 'text') {
      totalWords += n.body?.split(/\s+/).filter(Boolean).length || 0
    }
  })

  // Writing streak (consecutive days with at least one note created/updated)
  const dates = new Set<string>()
  active.forEach((n) => {
    const d = toLocalDateISO(new Date(n.createdAt))
    dates.add(d)
    const ud = toLocalDateISO(new Date(n.updatedAt))
    dates.add(ud)
  })
  const sortedDates = Array.from(dates).sort().reverse()
  let streak = 0
  const checkDate = new Date()
  for (const d of sortedDates) {
    const expected = toLocalDateISO(checkDate)
    if (d === expected) {
      streak++
      checkDate.setDate(checkDate.getDate() - 1)
    } else {
      break
    }
  }

  // Longest streak
  let longest = 0
  let current = 0
  const ascDates = Array.from(dates).sort()
  for (let i = 0; i < ascDates.length; i++) {
    if (i === 0) {
      current = 1
    } else {
      const prev = new Date(ascDates[i - 1])
      const curr = new Date(ascDates[i])
      const diffDays = Math.round((curr.getTime() - prev.getTime()) / 86400000)
      if (diffDays === 1) {
        current++
      } else {
        current = 1
      }
    }
    longest = Math.max(longest, current)
  }

  // Most productive day of week
  const dayCounts: Record<string, number> = { Sun: 0, Mon: 0, Tue: 0, Wed: 0, Thu: 0, Fri: 0, Sat: 0 }
  const weekdays = Object.keys(dayCounts)
  active.forEach((n) => {
    const day = weekdays[new Date(n.createdAt).getDay()]
    if (day) dayCounts[day]++
  })
  const mostProductiveDay = Object.entries(dayCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || 'Mon'

  // Category distribution
  const categoryDistribution: Record<string, number> = {}
  active.forEach((n) => {
    categoryDistribution[n.category] = (categoryDistribution[n.category] || 0) + 1
  })

  // Monthly counts (last 6 months)
  const monthlyCounts: Record<string, number> = {}
  const now = new Date()
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    monthlyCounts[key] = 0
  }
  active.forEach((n) => {
    const d = new Date(n.createdAt)
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    if (monthlyCounts[key] !== undefined) monthlyCounts[key]++
  })

  // Top tags
  const tagCounts: Record<string, number> = {}
  active.forEach((n) => {
    n.tags.forEach((t) => {
      tagCounts[t] = (tagCounts[t] || 0) + 1
    })
  })
  const topTags = Object.entries(tagCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([tag, count]) => ({ tag, count }))

  // Notes this week
  const weekAgo = Date.now() - 7 * 86400000
  const notesThisWeek = active.filter((n) => n.createdAt > weekAgo).length

  return {
    totalNotes: active.length,
    totalWords,
    writingStreak: streak,
    longestStreak: longest,
    mostProductiveDay,
    categoryDistribution,
    monthlyCounts,
    topTags,
    notesThisWeek,
    pinnedCount: active.filter((n) => n.pinned).length,
    archivedCount: archived.length,
    trashedCount: trashed.length,
  }
}

interface NoteDraft {
  title: string
  category: NoteCategory
  tags?: string[]
  body?: string
  url?: string
  dataUrl?: string
  caption?: string
  description?: string
  reminderAt?: number
  templateId?: string
  accentColor?: string
}

function draftFields(type: NewNoteType, data: NoteDraft) {
  if (!data.title?.trim() || 'password' in data || 'username' in data || ('type' in data && data.type !== type)) return null
  if (type === 'link' && !noteWebUrl(data.url ?? '', true)) return null
  const common = { title: data.title.trim(), category: data.category, tags: data.tags ?? [],
    templateId: data.templateId, reminderAt: data.reminderAt }
  switch (type) {
    case 'text': return { ...common, type, body: data.body ?? '' }
    case 'image': return data.dataUrl && isNoteImage(data.dataUrl)
      ? { ...common, type, dataUrl: data.dataUrl, caption: data.caption ?? '' } : null
    case 'link': return { ...common, type, url: data.url ?? '', description: data.description ?? '' }
  }
}

interface NotesState {
  notes: Note[]
  storageError: string | null
  searchQuery: string
  statusFilter: NoteStatus
  categoryFilter: string
  typeFilter: NoteType | 'all'
  sortBy: NoteSortKey
  analytics: NoteAnalytics

  // Actions
  addNote: (type: NewNoteType, data: NoteDraft) => boolean
  updateNote: (id: string, data: NoteDraft) => boolean
  deleteNote: (id: string) => boolean
  softDeleteNote: (id: string) => boolean
  restoreNote: (id: string) => boolean
  permanentDeleteNote: (id: string, confirmed: boolean) => boolean
  archiveNote: (id: string) => boolean
  unarchiveNote: (id: string) => boolean
  togglePin: (id: string) => void
  setSearchQuery: (q: string) => void
  setStatusFilter: (s: NoteStatus) => void
  setCategoryFilter: (c: string) => void
  setTypeFilter: (t: NoteType | 'all') => void
  setSortBy: (s: NoteSortKey) => void
  setReminder: (id: string, reminderAt: number | undefined) => void
  linkNotes: (sourceId: string, targetId: string) => void
  unlinkNote: (sourceId: string, targetId: string) => void
  getFilteredNotes: () => Note[]
  getDueReminders: () => Note[]
  markReminderFired: (id: string) => void
  refreshAnalytics: () => void
}

const initialNotes = loadNotes()

export function selectVisibleNotes({ notes, statusFilter, categoryFilter, typeFilter, searchQuery, sortBy }: NotesState): Note[] {
  const q = searchQuery.trim().toLowerCase()
  return notes.filter(n => {
    if (noteStatus(n) !== statusFilter || (categoryFilter !== 'all' && n.category !== categoryFilter) || (typeFilter !== 'all' && n.type !== typeFilter)) return false
    if (!q || n.title.toLowerCase().includes(q) || n.tags.some(t => t.toLowerCase().includes(q))) return true
    if (n.type === 'text') return n.body?.toLowerCase().includes(q)
    if (n.type === 'link') return n.url?.toLowerCase().includes(q) || n.description?.toLowerCase().includes(q)
    if (n.type === 'image') return n.caption?.toLowerCase().includes(q)
    return false
  }).sort((a, b) => {
    if (sortBy === 'pinned' && a.pinned !== b.pinned) return a.pinned ? -1 : 1
    if (sortBy === 'newest') return b.createdAt - a.createdAt
    if (sortBy === 'oldest') return a.createdAt - b.createdAt
    if (sortBy === 'title') return a.title.localeCompare(b.title)
    return b.updatedAt - a.updatedAt
  })
}

export const useNotesStore = create<NotesState>((set, get) => {
  function commit(notes: Note[], filters?: Partial<Pick<NotesState, 'searchQuery' | 'categoryFilter' | 'typeFilter' | 'statusFilter'>>) {
    if (get().storageError === READ_ERROR) return false
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(notes))
    } catch {
      set({ storageError: 'Could not save to this device. Free some space and try again.' })
      return false
    }
    set({ notes, analytics: computeAnalytics(notes), storageError: null, ...filters })
    return true
  }

  function change(id: string, transform: (note: Note) => Note | null) {
    const notes = get().notes
    const index = notes.findIndex(n => n.id === id)
    if (index === -1) return false
    const next = transform(notes[index])
    if (!next) return false
    return commit(notes.map((note, i) => i === index ? next : note))
  }

  return {
    notes: initialNotes ?? [], storageError: initialNotes ? null : READ_ERROR,
    searchQuery: '', statusFilter: 'active', categoryFilter: 'all', typeFilter: 'all', sortBy: 'pinned',
    analytics: computeAnalytics(initialNotes ?? []),
    addNote: (type, data) => {
      const fields = draftFields(type, data)
      if (!fields) return false
      const now = Date.now()
      const note = { ...fields, id: generateId(), pinned: false, createdAt: now, updatedAt: now, accentColor: data.accentColor }
      return commit([note, ...get().notes], { statusFilter: 'active', searchQuery: '', categoryFilter: 'all', typeFilter: 'all' })
    },
    updateNote: (id, data) => change(id, n => {
      if (noteStatus(n) === 'trashed' || n.type === 'password') return null
      const fields = draftFields(n.type, data)
      return fields ? { ...n, ...fields, updatedAt: Date.now() } : null
    }),
    softDeleteNote: id => change(id, n => n.trashedAt != null ? null : { ...n, trashedAt: Date.now(), updatedAt: Date.now() }),
    deleteNote: id => get().softDeleteNote(id),
    restoreNote: id => change(id, n => n.trashedAt == null ? null : { ...n, trashedAt: undefined, updatedAt: Date.now() }),
    permanentDeleteNote: (id, confirmed) => {
      const { notes, statusFilter } = get()
      const target = notes.find(n => n.id === id)
      if (confirmed !== true || statusFilter !== 'trashed' || target?.trashedAt == null) return false
      return commit(notes.filter(n => n !== target).map(n => n.linkedNoteIds?.includes(id)
        ? { ...n, linkedNoteIds: n.linkedNoteIds.filter(link => link !== id) } : n))
    },
    archiveNote: id => change(id, n => noteStatus(n) !== 'active' ? null : { ...n, archivedAt: Date.now(), updatedAt: Date.now() }),
    unarchiveNote: id => change(id, n => noteStatus(n) !== 'archived' ? null : { ...n, archivedAt: undefined, updatedAt: Date.now() }),
    togglePin: id => change(id, n => n.trashedAt != null ? null : { ...n, pinned: !n.pinned, pinnedAt: n.pinned ? undefined : Date.now(), updatedAt: Date.now() }),
    setSearchQuery: searchQuery => set({ searchQuery }), setStatusFilter: statusFilter => set({ statusFilter }),
    setCategoryFilter: categoryFilter => set({ categoryFilter }), setTypeFilter: typeFilter => set({ typeFilter }), setSortBy: sortBy => set({ sortBy }),
    setReminder: (id, reminderAt) => change(id, n => n.trashedAt != null || n.type === 'password' ? null : { ...n, reminderAt, updatedAt: Date.now() }),
    linkNotes: (a, b) => {
      if (a === b || ![a, b].every(id => get().notes.some(n => n.id === id))) return
      commit(get().notes.map(n => {
        if (n.id !== a && n.id !== b) return n
        const target = n.id === a ? b : a
        return n.linkedNoteIds?.includes(target) ? n : { ...n, linkedNoteIds: [...n.linkedNoteIds ?? [], target], updatedAt: Date.now() }
      }))
    },
    unlinkNote: (a, b) => { commit(get().notes.map(n => (n.id === a || n.id === b) && n.linkedNoteIds
      ? { ...n, linkedNoteIds: n.linkedNoteIds.filter(id => id !== (n.id === a ? b : a)), updatedAt: Date.now() } : n)) },
    getFilteredNotes: () => selectVisibleNotes(get()),
    getDueReminders: () => get().notes.filter(n => n.reminderAt != null && n.reminderAt <= Date.now() && noteStatus(n) === 'active' && n.type !== 'password'),
    markReminderFired: id => change(id, n => ({ ...n, reminderAt: undefined })),
    refreshAnalytics: () => set({ analytics: computeAnalytics(get().notes) }),
  }
})

if (typeof window !== 'undefined') {
  const reload = () => {
    const notes = loadNotes()
    useNotesStore.setState(notes ? { notes, analytics: computeAnalytics(notes), storageError: null } : { storageError: READ_ERROR })
  }
  window.addEventListener('selfsync:data-refreshed', reload)
  window.addEventListener('storage', event => { if (event.key === STORAGE_KEY || event.key === null) reload() })
}
