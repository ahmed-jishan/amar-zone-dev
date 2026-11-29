'use client'

import { useState, useEffect } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import {
  Search,
  Plus,
  Pin,
  X,
  Link as LinkIcon,
  FileText,
  Lock,
  Image as ImageIcon,
  LayoutGrid,
  List,
  Sparkles,
  Globe,
  ImagePlus,
  Type,
} from 'lucide-react'
import { selectVisibleNotes, useNotesStore } from '../store/notesStore'
import { Note, NOTE_CATEGORY_COLORS, NOTE_CATEGORIES, NoteCategory, NewNoteType, noteStatus } from '../types'
import AddNoteModal from './AddNoteModal'
import NoteReaderModal from './NoteReaderModal'

type ViewMode = 'list' | 'grid'

function getNoteTypeDetails(type: string) {
  switch (type) {
    case 'link': return LinkIcon
    case 'password': return Lock
    case 'image': return ImageIcon
    default: return FileText
  }
}

function getPreview(note: Note): string {
  switch (note.type) {
    case 'text': return note.body?.slice(0, 80) || 'No content'
    case 'link': return note.url || 'No URL'
    case 'password': return 'Legacy password note (unencrypted)'
    case 'image': return note.caption || 'No caption'
  }
}

function formatRelativeTime(ts: number): string {
  const diff = Date.now() - ts
  const mins = Math.floor(diff / 60000)
  if (mins < 1) return 'Now'
  if (mins < 60) return `${mins}m`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `${hrs}h`
  const days = Math.floor(hrs / 24)
  if (days < 7) return `${days}d`
  return new Date(ts).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

const CATEGORY_LIST = ['all', 'personal', 'work', 'finance', 'social', 'education', 'health', 'other'] as const

function getCategoryEmoji(cat: string): string {
  const found = NOTE_CATEGORIES.find((c) => c.value === cat)
  return found?.emoji || '📌'
}

const QUICK_TYPES: { type: NewNoteType; icon: typeof Type; label: string; color: string }[] = [
  { type: 'text', icon: Type, label: 'Text', color: '#6366f1' },
  { type: 'link', icon: Globe, label: 'Link', color: '#3b82f6' },
  { type: 'image', icon: ImagePlus, label: 'Image', color: '#ec4899' },
]

export default function NotesList({ initialAction, initialNoteId }: { initialAction?: 'add' | null; initialNoteId?: string | null } = {}) {
  const state = useNotesStore()
  const { notes, searchQuery, setSearchQuery, statusFilter, setStatusFilter, categoryFilter, setCategoryFilter, restoreNote, storageError } = state
  const [composer, setComposer] = useState<NewNoteType | 'choose' | null>(initialAction === 'add' ? 'text' : null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [undoId, setUndoId] = useState<string | null>(null)
  const [viewMode, setViewMode] = useState<ViewMode>('list')
  useEffect(() => {
    if (initialAction === 'add') setComposer('text')
    if (initialNoteId && useNotesStore.getState().notes.some(n => n.id === initialNoteId && noteStatus(n) === 'active' && n.type !== 'password')) {
      setSelectedId(initialNoteId)
    }
  }, [initialAction, initialNoteId])
  const filtered = selectVisibleNotes(state)
  const undoNote = notes.find(n => n.id === undoId && noteStatus(n) === 'trashed')
  const hasSearchResults = searchQuery.trim().length > 0 && filtered.length > 0
  const isSearching = searchQuery.trim().length > 0

  const renderCardContent = (note: Note) => {
    const noteColor = NOTE_CATEGORY_COLORS[note.category]
    const TypeIcon = getNoteTypeDetails(note.type)
    const isGrid = viewMode === 'grid'

    return (
      <>
        <div className="hm-note-accent" style={{ background: noteColor }} />
        <div className="hm-note-card-inner">
          <div className="hm-note-top-row">
            <div className="hm-note-type-icon" style={{ background: `${noteColor}14`, color: noteColor }}>
              <TypeIcon size={isGrid ? 16 : 14} />
            </div>
            <div className="hm-note-type-label" style={{ color: noteColor }}>
              {note.type}
            </div>
            {note.pinned && (
              <div className="hm-note-pin-badge" style={{ background: `${noteColor}14`, color: noteColor }}>
                <Pin size={10} />
              </div>
            )}
            <span className="hm-note-time">{formatRelativeTime(note.updatedAt)}</span>
          </div>
          <h3 className="hm-note-title">{note.title}</h3>
           {!isGrid && <p className="hm-note-preview">{getPreview(note)}</p>}
          {!isGrid && note.tags.length > 0 && (
            <div className="hm-note-tags">
              {note.tags.slice(0, 3).map((tag) => <span key={tag} className="hm-note-tag">#{tag}</span>)}
              {note.tags.length > 3 && <span className="hm-note-tag-more">+{note.tags.length - 3}</span>}
            </div>
          )}
        </div>
      </>
    )
  }

  const renderNoteCard = (note: Note) => {
    const noteColor = NOTE_CATEGORY_COLORS[note.category]
    return (
      <motion.div
        key={note.id}
        layout
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95 }}
        transition={{ duration: 0.2 }}
        className={`hm-note-card ${viewMode === 'grid' ? 'hm-note-card-grid' : ''}`}
        style={{ borderLeftColor: noteColor }}
        role="button" tabIndex={0}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelectedId(note.id) } }}
        onClick={() => setSelectedId(note.id)}
      >
        {renderCardContent(note)}
      </motion.div>
    )
  }

  return (
    <div className="notes-list-root">
      {/* ===== PREMIUM SEARCH BAR + QUICK ACTIONS TOOLBAR ===== */}
      <div className="hm-search-container">
        <div className={`hm-search-bar ${isSearching ? 'has-results' : ''}`}>
          <div className="hm-search-icon-wrap">
            <Search size={15} className="hm-search-icon" />
          </div>
          <input
            aria-label="Search notes"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder='Search notes...'
            className="hm-search-input"
            autoComplete="off"
          />
          {isSearching && (
            <button onClick={() => setSearchQuery('')} className="hm-search-clear">
              <X size={14} />
            </button>
          )}
          {hasSearchResults && (
            <div className="hm-search-count">
              <span className="hm-search-count-dot" />
              {filtered.length}
            </div>
          )}
        </div>
        {isSearching && hasSearchResults && (
          <div className="hm-search-hint">
            Found in {filtered.length} note{filtered.length !== 1 ? 's' : ''}
          </div>
        )}
        {isSearching && !hasSearchResults && (
          <div className="hm-search-hint no-results">
            No notes found matching &ldquo;{searchQuery}&rdquo;
          </div>
        )}
      </div>

      {/* ===== FLOATING + BUTTON (below notifications in header) ===== */}
      <motion.button
        initial={{ scale: 0, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        whileHover={{ scale: 1.06 }}
        whileTap={{ scale: 0.92 }}
        onClick={() => setComposer('choose')}
        className="hm-notes-float-add"
        title="Create note"
      >
        <Plus size={16} strokeWidth={2.5} />
      </motion.button>

      {/* ===== QUICK CREATE STRIP (below search, with space) ===== */}
      <div className="hm-quick-strip">
        <div className="hm-quick-strip-label">Quick create</div>
        <div className="hm-quick-strip-actions">
          {QUICK_TYPES.map(({ type, icon: Icon, label, color }) => (
            <button
              key={type}
              onClick={() => setComposer(type)}
              className="hm-quick-strip-btn"
              title={`Create ${label} note`}
              style={{ '--btn-color': color } as React.CSSProperties}
            >
              <div className="hm-quick-strip-icon" style={{ background: `${color}14`, color }}>
                <Icon size={14} />
              </div>
              <span className="hm-quick-strip-label-text">{label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* ===== CATEGORY FILTER + VIEW TOGGLE ===== */}
      <div className="hm-category-scroll" role="group" aria-label="Note folders">
        {(['active', 'archived', 'trashed'] as const).map(status => (
          <button key={status} aria-pressed={statusFilter === status} className={`hm-cat-chip ${statusFilter === status ? 'active' : ''}`}
            onClick={() => { setStatusFilter(status); setCategoryFilter('all'); setSearchQuery('') }}>
            {status === 'active' ? 'Active' : status === 'archived' ? 'Archive' : 'Trash'}
          </button>
        ))}
      </div>
      {undoNote && <div role="status" className="hm-search-hint">Moved to Trash.
        <button className="underline ml-2" onClick={() => { if (restoreNote(undoNote.id)) setUndoId(null) }}>Undo</button>
      </div>}
      {storageError && <p role="alert">{storageError}</p>}
      <div className="hm-notes-toolbar">
        <div className="hm-category-scroll">
          {CATEGORY_LIST.map((cat) => {
            const isActive = categoryFilter === cat
            const color = cat === 'all' ? 'var(--hm-accent)' : NOTE_CATEGORY_COLORS[cat as NoteCategory]
            return (
              <button
                key={cat}
                onClick={() => setCategoryFilter(cat)}
                className={`hm-cat-chip ${isActive ? 'active' : ''}`}
                style={isActive ? { background: color, color: '#fff' } : undefined}
              >
                {cat !== 'all' && <span className="hm-cat-emoji">{getCategoryEmoji(cat)}</span>}
                {cat === 'all' ? 'All' : cat.charAt(0).toUpperCase() + cat.slice(1)}
                {isActive && filtered.length > 0 && (
                  <span className="hm-cat-count">{filtered.length}</span>
                )}
              </button>
            )
          })}
        </div>
        <div className="hm-view-toggle">
          <button onClick={() => setViewMode('list')} className={`hm-view-btn ${viewMode === 'list' ? 'active' : ''}`} title="List view">
            <List size={14} />
          </button>
          <button onClick={() => setViewMode('grid')} className={`hm-view-btn ${viewMode === 'grid' ? 'active' : ''}`} title="Grid view">
            <LayoutGrid size={14} />
          </button>
        </div>
      </div>

      {/* ===== NOTES LIST / GRID ===== */}
      <div className={`${viewMode === 'grid' ? 'hm-notes-grid' : 'hm-notes-list'} hm-notes-scroll`}>
        <AnimatePresence>
          {filtered.map(renderNoteCard)}
        </AnimatePresence>

        {/* Empty State */}
        {filtered.length === 0 && !searchQuery && (
          <motion.div className="hm-notes-empty" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }}>
            <div className="hm-notes-empty-icon">
              <Sparkles size={32} strokeWidth={1.2} />
              <div className="hm-notes-empty-emoji">📝</div>
            </div>
            <h3 className="hm-notes-empty-title">{statusFilter === 'trashed' ? 'Trash is empty' : statusFilter === 'archived' ? 'No archived notes' : 'No notes here yet'}</h3>
            {statusFilter === 'active' && <button onClick={() => setComposer('choose')} className="hm-notes-empty-btn">
              <Plus size={16} /> Create Note
            </button>}
          </motion.div>
        )}

        {/* Empty Search */}
        {filtered.length === 0 && searchQuery && (
          <motion.div className="hm-notes-empty" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}>
            <div className="hm-notes-empty-icon">
              <Search size={28} strokeWidth={1.2} className="hm-search-noresult" />
            </div>
            <h3 className="hm-notes-empty-title">No results found</h3>
            <p className="hm-notes-empty-desc">No notes match &ldquo;{searchQuery}&rdquo;</p>
            <button onClick={() => setSearchQuery('')} className="hm-notes-empty-btn secondary">Clear search</button>
          </motion.div>
        )}
      </div>

      {/* ===== MODALS ===== */}
      {composer && <AddNoteModal open initialType={composer === 'choose' ? undefined : composer} onClose={() => setComposer(null)} />}
      {selectedId && <NoteReaderModal key={selectedId} noteId={selectedId} onTrashed={setUndoId} onClose={() => setSelectedId(null)} />}
    </div>
  )
}
