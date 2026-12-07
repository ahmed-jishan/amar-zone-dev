'use client'

import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Archive, FileText, Image, LayoutGrid, Link, List, Lock, NotebookPen, Pin, Plus, Search, Trash2, X } from 'lucide-react'
import { useSettingsStore } from '@/features/settings/store/settingsStore'
import { selectVisibleNotes, useNotesStore } from '../store/notesStore'
import { NOTE_CATEGORY_COLORS, NOTE_CATEGORIES, noteStatus, type NewNoteType } from '../types'
import AddNoteModal from './AddNoteModal'
import NoteReaderModal from './NoteReaderModal'

const noteIcons = { text: FileText, link: Link, image: Image, password: Lock }
const folders = [
  { id: 'active', icon: NotebookPen }, { id: 'archived', icon: Archive }, { id: 'trashed', icon: Trash2 },
] as const
const categoryNames = { personal: 'ব্যক্তিগত', work: 'কাজ', finance: 'অর্থ', social: 'সামাজিক', education: 'শিক্ষা', health: 'স্বাস্থ্য', other: 'অন্যান্য' }
const copy = {
  en: { capture: 'Quick capture', create: 'New note', search: 'Search notes', clear: 'Clear search', types: 'Note types',
    library: 'Library', folders: 'Note folders', active: 'Active', archived: 'Archive', trashed: 'Trash',
    view: 'Note layout', list: 'List view', grid: 'Grid view', category: 'Category', all: 'All categories',
    text: 'Text', link: 'Link', image: 'Image', password: 'Legacy password', pin: 'Pinned',
    empty: 'No notes yet', archiveEmpty: 'Nothing in Archive', trashEmpty: 'Trash is empty',
    emptyDetail: 'Start with a few words, a link, or a photo.', noMatches: 'No matching notes',
    noMatchesDetail: 'Try a different search or category.', reset: 'Reset filters', private: 'Legacy password note (unencrypted)',
    moved: 'Moved to Trash.', undo: 'Undo' },
  bn: { capture: 'দ্রুত লিখুন', create: 'নতুন নোট', search: 'নোট খুঁজুন', clear: 'খোঁজ মুছুন', types: 'নোটের ধরন',
    library: 'নোটের সংগ্রহ', folders: 'নোটের ফোল্ডার', active: 'সক্রিয়', archived: 'আর্কাইভ', trashed: 'ট্র্যাশ',
    view: 'নোট দেখার ধরন', list: 'তালিকা', grid: 'গ্রিড', category: 'বিভাগ', all: 'সব বিভাগ',
    text: 'লেখা', link: 'লিংক', image: 'ছবি', password: 'পুরোনো পাসওয়ার্ড', pin: 'পিন করা',
    empty: 'এখনও কোনো নোট নেই', archiveEmpty: 'আর্কাইভ খালি', trashEmpty: 'ট্র্যাশ খালি',
    emptyDetail: 'কয়েকটি কথা, একটি লিংক বা ছবি দিয়ে শুরু করুন।', noMatches: 'মিল আছে এমন নোট নেই',
    noMatchesDetail: 'অন্য কিছু খুঁজুন বা বিভাগ বদলান।', reset: 'ফিল্টার সরান', private: 'পুরোনো পাসওয়ার্ড নোট (এনক্রিপ্ট করা নয়)',
    moved: 'ট্র্যাশে সরানো হয়েছে।', undo: 'ফেরত আনুন' },
}

export default function NotesList({ active = true, initialAction, initialNoteId }: { active?: boolean; initialAction?: 'add' | null; initialNoteId?: string | null } = {}) {
  const state = useNotesStore()
  const { notes, searchQuery, setSearchQuery, statusFilter, setStatusFilter, categoryFilter, setCategoryFilter, restoreNote, storageError } = state
  const bn = useSettingsStore(s => s.language === 'bn')
  const t = copy[bn ? 'bn' : 'en']
  const [composer, setComposer] = useState<NewNoteType | 'choose' | null>(initialAction === 'add' ? 'text' : null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [undoId, setUndoId] = useState<string | null>(null)
  const [grid, setGrid] = useState(false)
  const search = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (initialAction === 'add') setComposer('text')
    if (initialNoteId && useNotesStore.getState().notes.some(n => n.id === initialNoteId && noteStatus(n) === 'active' && n.type !== 'password')) {
      setSelectedId(initialNoteId)
    }
  }, [initialAction, initialNoteId])
  const filtered = selectVisibleNotes(state)
  const undoNote = notes.find(n => n.id === undoId && noteStatus(n) === 'trashed')
  const isFiltered = Boolean(searchQuery.trim()) || categoryFilter !== 'all'
  const locale = bn ? 'bn-BD' : 'en-GB'
  const dateLabel = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' })
  const countLabel = bn ? `${filtered.length.toLocaleString(locale)}টি নোট` : `${filtered.length} ${filtered.length === 1 ? 'note' : 'notes'}`
  const clearSearch = () => { setSearchQuery(''); search.current?.focus() }
  const restoreListFocus = () => {
    // Native dialogs return focus to their opener; deep links and moved notes may not have one.
    requestAnimationFrame(() => { if (document.activeElement === document.body) search.current?.focus({ preventScroll: true }) })
  }

  return (
    <div className="notes-list-root">
      <section className="tool-glass note-console" aria-labelledby="notes-capture">
        <div className="note-console-head">
          <h2 className="tool-section-title" id="notes-capture">{t.capture}</h2>
          <button type="button" className="tool-button tool-primary" aria-haspopup="dialog" onClick={() => setComposer('choose')}>
            <Plus size={17} aria-hidden="true" />{t.create}
          </button>
        </div>
        <div className="note-search-actions">
          <div role="search" className="note-search">
            <Search size={18} aria-hidden="true" />
            <input ref={search} type="search" aria-label={t.search} value={searchQuery} onChange={e => setSearchQuery(e.target.value)} placeholder={t.search} autoComplete="off" />
            {searchQuery && <button type="button" className="tool-button" onClick={clearSearch} aria-label={t.clear}><X size={17} aria-hidden="true" /></button>}
          </div>
          <div className="note-create-types" role="group" aria-label={t.types}>
            {(['text', 'link', 'image'] as const).map(type => {
              const Icon = noteIcons[type]
              return <button type="button" key={type} className="tool-button" aria-haspopup="dialog" onClick={() => setComposer(type)}>
                <Icon size={16} aria-hidden="true" />{t[type]}
              </button>
            })}
          </div>
        </div>
      </section>

      <section className="tool-glass note-library" aria-labelledby="notes-library">
        <div className="note-library-head">
          <div>
            <h2 className="tool-section-title" id="notes-library">{t.library}</h2>
            <p className="tool-muted" role="status">{countLabel}</p>
          </div>
          <div className="tool-segment" role="group" aria-label={t.folders}>
            {folders.map(({ id, icon: Icon }) => <button type="button" key={id} aria-pressed={statusFilter === id}
              onClick={() => { setStatusFilter(id); setCategoryFilter('all'); setSearchQuery('') }}>
              <Icon size={15} aria-hidden="true" />{t[id]}
            </button>)}
          </div>
        </div>
        <div className="note-filter-row">
          <label className="note-category">{t.category}
            <select value={categoryFilter} onChange={e => setCategoryFilter(e.target.value as typeof categoryFilter)}>
              <option value="all">{t.all}</option>
              {NOTE_CATEGORIES.map(({ value, label }) => <option key={value} value={value}>{bn ? categoryNames[value] : label}</option>)}
            </select>
          </label>
          <div className="tool-segment note-view" role="group" aria-label={t.view}>
            <button type="button" onClick={() => setGrid(false)} aria-pressed={!grid} aria-label={t.list}><List size={17} aria-hidden="true" /></button>
            <button type="button" onClick={() => setGrid(true)} aria-pressed={grid} aria-label={t.grid}><LayoutGrid size={16} aria-hidden="true" /></button>
          </div>
        </div>
        {undoNote && <div className="note-notice" role="status">{t.moved}
          <button type="button" className="tool-button" onClick={() => { if (restoreNote(undoNote.id)) { setUndoId(null); restoreListFocus() } }}>{t.undo}</button>
        </div>}
        {storageError && <p className="tool-alert" role="alert">{storageError}</p>}
        {filtered.length > 0 ? <ul className="note-entries" data-grid={grid || undefined}>
          {filtered.map(note => {
            const Icon = noteIcons[note.type]
            const date = new Date(note.updatedAt)
            const preview = note.type === 'password' ? t.private : note.type === 'text' ? note.body : note.type === 'link' ? note.url : note.caption
            return <li key={note.id} className="min-w-0">
              <button type="button" className="note-entry" style={{ '--note-accent': NOTE_CATEGORY_COLORS[note.category] } as CSSProperties}
                aria-label={note.title} aria-haspopup="dialog" onClick={() => setSelectedId(note.id)}>
                <span className="note-card-meta">
                  <span className="note-card-type"><Icon size={15} aria-hidden="true" />{t[note.type]}</span>
                  {note.pinned && <span className="note-card-pin" title={t.pin}><Pin size={13} aria-hidden="true" /></span>}
                  {Number.isFinite(+date) && <time dateTime={date.toISOString()}>{dateLabel.format(date)}</time>}
                </span>
                <span className="note-card-title" dir="auto">{note.title}</span>
                {preview && <span className="note-card-preview" dir="auto">{preview.slice(0, 180)}</span>}
                {!grid && note.tags.length > 0 && <span className="note-card-tags">
                  {note.tags.slice(0, 3).map(tag => <span key={tag}>#{tag}</span>)}
                  {note.tags.length > 3 && <span>+{note.tags.length - 3}</span>}
                </span>}
              </button>
            </li>
          })}
        </ul> : <div className="note-empty">
          {isFiltered ? <Search size={27} aria-hidden="true" /> : <NotebookPen size={29} aria-hidden="true" />}
          <h3 className="tool-section-title">{isFiltered ? t.noMatches : statusFilter === 'trashed' ? t.trashEmpty : statusFilter === 'archived' ? t.archiveEmpty : t.empty}</h3>
          {isFiltered ? <><p className="tool-muted">{t.noMatchesDetail}</p>
            <button type="button" className="tool-button" onClick={() => { setCategoryFilter('all'); clearSearch() }}>{t.reset}</button>
          </> : statusFilter === 'active' && <p className="tool-muted">{t.emptyDetail}</p>}
        </div>}
      </section>

      {selectedId && <NoteReaderModal key={selectedId} active={active} noteId={selectedId} onTrashed={setUndoId} onClose={() => { setSelectedId(null); restoreListFocus() }} />}
      {composer && <AddNoteModal open active={active} initialType={composer === 'choose' ? undefined : composer} onClose={() => { setComposer(null); restoreListFocus() }} />}
    </div>
  )
}
