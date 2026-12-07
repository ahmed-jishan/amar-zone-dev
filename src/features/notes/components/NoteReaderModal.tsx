'use client'

import { useEffect, useRef, useState } from 'react'
import {
  Pin,
  Trash2,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Edit3,
  Share2,
  Check,
  Clock,
  Tag,
  Link as LinkIcon,
  FileText,
  Lock,
  Image as ImageIcon,
  Calendar,
  ChevronLeft,
  Archive,
  RotateCcw,
  Bell,
} from 'lucide-react'
import { Note, NOTE_CATEGORY_COLORS, NOTE_CATEGORIES, NoteCategory, isNoteImage, noteWebUrl, noteStatus } from '../types'
import { useNotesStore } from '../store/notesStore'
import AddNoteModal from './AddNoteModal'
import NoteBody from './NoteBody'
import useNotesDialog from './useNotesDialog'

interface NoteReaderModalProps {
  noteId: string
  onTrashed: (id: string) => void
  onClose: () => void
  active?: boolean
}

function formatDate(ts: number): string {
  const d = new Date(ts)
  const now = new Date()
  const diff = now.getTime() - d.getTime()
  const days = Math.floor(diff / 86400000)

  if (days === 0) {
    const hrs = Math.floor(diff / 3600000)
    if (hrs === 0) {
      const mins = Math.floor(diff / 60000)
      return `${mins} min${mins !== 1 ? 's' : ''} ago`
    }
    return `${hrs} hr${hrs !== 1 ? 's' : ''} ago`
  }
  if (days === 1) return 'Yesterday'
  if (days < 7) return `${days} days ago`

  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: d.getFullYear() !== now.getFullYear() ? 'numeric' : undefined,
  })
}

function getCategoryInfo(cat: NoteCategory) {
  return NOTE_CATEGORIES.find((c) => c.value === cat) || { label: cat, emoji: '📌' }
}

function noteTypeIcon(type: string) {
  switch (type) {
    case 'text': return FileText
    case 'password': return Lock
    case 'image': return ImageIcon
    case 'link': return LinkIcon
    default: return FileText
  }
}

function copyWithSelection(dialog: HTMLDialogElement, text: string) {
  const document = dialog.ownerDocument
  const focused = document.activeElement
  if (!dialog.contains(focused)) return false
  const textarea = document.createElement('textarea')
  textarea.value = text
  textarea.readOnly = true
  textarea.tabIndex = -1
  textarea.style.position = 'fixed'
  textarea.style.insetInlineStart = '-9999px'
  // A native modal makes nodes outside it inert, including a textarea appended to body.
  dialog.appendChild(textarea)
  try {
    textarea.focus({ preventScroll: true })
    textarea.select()
    return document.execCommand('copy')
  } catch {
    return false
  } finally {
    textarea.remove()
    if (focused instanceof HTMLElement && focused.isConnected) focused.focus({ preventScroll: true })
  }
}

type Feedback = { kind: 'copied' } | { kind: 'error'; message: string }

export default function NoteReaderModal({ noteId, onClose, onTrashed, active = true }: NoteReaderModalProps) {
  const notes = useNotesStore((s) => s.notes)
  const permanentDeleteNote = useNotesStore(s => s.permanentDeleteNote)
  const statusFilter = useNotesStore(s => s.statusFilter)
  const storageError = useNotesStore(s => s.storageError)
  const togglePin = useNotesStore((s) => s.togglePin)
  const softDeleteNote = useNotesStore((s) => s.softDeleteNote)
  const restoreNote = useNotesStore((s) => s.restoreNote)
  const archiveNote = useNotesStore((s) => s.archiveNote)
  const unarchiveNote = useNotesStore((s) => s.unarchiveNote)

  // Always get fresh note from store by ID - solves stale data after edit
  const note = noteId ? notes.find((n) => n.id === noteId) ?? null : null

  const [feedback, setFeedback] = useState<Feedback | null>(null)
  const feedbackAttempt = useRef(0)
  const [passwordVisible, setPasswordVisible] = useState(false)
  const [editNote, setEditNote] = useState<Exclude<Note, { type: 'password' }> | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Note | null>(null)
  // Keep the reader underneath an in-memory edit, even if a refresh removes the original.
  const readerNote = note ?? editNote
  const { dialog, dialogProps } = useNotesDialog(active && !!readerNote, onClose)

  useEffect(() => {
    if (feedback?.kind !== 'copied') return
    const timer = setTimeout(() => setFeedback(null), 2000)
    return () => clearTimeout(timer)
  }, [feedback])

  async function handleCopy(text: string) {
    const attempt = ++feedbackAttempt.current
    setFeedback(null)
    let copied: boolean
    try {
      await navigator.clipboard.writeText(text)
      copied = true
    } catch {
      const root = dialog.current
      if (attempt !== feedbackAttempt.current || !root?.open) return
      copied = copyWithSelection(root, text)
    }
    if (attempt === feedbackAttempt.current && dialog.current?.open) {
      setFeedback(copied ? { kind: 'copied' } : { kind: 'error', message: 'Could not copy to the clipboard.' })
    }
  }

  async function handleShare() {
    if (!note || note.type === 'password') return
    const content = note.type === 'text' ? note.body : note.type === 'link' ? note.url : note.caption
    const shareText = `${note.title}\n${content || ''}`
    if (!navigator.share) return handleCopy(shareText)
    const attempt = ++feedbackAttempt.current
    setFeedback(null)
    try {
      await navigator.share({ title: note.title, text: shareText })
    } catch (reason) {
      if ((reason as DOMException | null)?.name !== 'AbortError' && attempt === feedbackAttempt.current && dialog.current?.open) {
        setFeedback({ kind: 'error', message: 'Could not share this note.' })
      }
    }
  }

  function renderReader(note: Note) {
    const categoryInfo = getCategoryInfo(note.category)
    const noteColor = NOTE_CATEGORY_COLORS[note.category]
    const TypeIcon = noteTypeIcon(note.type)
    const bodyContent = note.type === 'text' ? note.body || '' : ''
    const link = note.type === 'link' ? noteWebUrl(note.url, true) : null
    const trashed = noteStatus(note) === 'trashed'
    const showDeleteConfirm = deleteTarget === note
    const copied = feedback?.kind === 'copied'

    return (
      <dialog {...dialogProps} className="tool-dialog notes-reader-modal" aria-label="Read note">
        {/* Header */}
        <div className="notes-reader-header" style={{ borderBottomColor: `${noteColor}30` }}>
          <div className="notes-reader-header-top">
            <button
              type="button" onClick={onClose} data-notes-dialog-focus
              data-back-dismiss aria-label="Close"
              className="notes-reader-btn"
            >
              <ChevronLeft size={18} />
            </button>
            <div className="notes-reader-header-actions">
              {!trashed && note.type !== 'password' && (
                <>
                  <button
                    onClick={event => {
                      event.currentTarget.focus({ preventScroll: true })
                      setEditNote(note)
                    }}
                    className="notes-reader-btn"
                    title="Edit"
                  >
                    <Edit3 size={15} />
                  </button>
                  <button onClick={handleShare} className="notes-reader-btn" title="Share">
                    <Share2 size={15} />
                  </button>
                </>
              )}
              {!trashed && (
                <button
                  onClick={() => togglePin(note.id)}
                  className={`notes-reader-btn ${note.pinned ? 'active' : ''}`}
                  title={note.pinned ? 'Unpin' : 'Pin'}
                  style={note.pinned ? { color: noteColor } : undefined}
                >
                  <Pin size={15} />
                </button>
              )}
            </div>
          </div>

          {/* Title & Metadata */}
          <div className="notes-reader-title-section">
            <div className="notes-reader-title-row">
              <div
                className="notes-reader-type-badge"
                style={{ background: `${noteColor}18`, color: noteColor }}
              >
                <TypeIcon size={13} />
                <span>{note.type.toUpperCase()}</span>
              </div>
              <span className="notes-reader-category-badge">
                {categoryInfo.emoji} {categoryInfo.label}
              </span>
            </div>
            <h2 className="notes-reader-title">{note.title}</h2>
            <div className="notes-reader-meta-row">
              <span className="notes-reader-meta-item">
                <Calendar size={11} />
                Created {formatDate(note.createdAt)}
              </span>
              {note.updatedAt !== note.createdAt && (
                <span className="notes-reader-meta-item">
                  <Clock size={11} />
                  Updated {formatDate(note.updatedAt)}
                </span>
              )}
              {copied && (
                <span className="notes-reader-meta-item copied" role="status">
                  <Check size={11} />
                  Copied!
                </span>
              )}
            </div>
            {note.tags.length > 0 && (
              <div className="notes-reader-tags">
                <Tag size={11} className="text-[var(--hm-muted)] flex-shrink-0" />
                {note.tags.map((tag: string) => (
                  <span key={tag} className="notes-reader-tag">
                    #{tag}
                  </span>
                ))}
              </div>
            )}
          </div>
          {feedback?.kind === 'error' && <p className="notes-dialog-message" role="alert">{feedback.message}</p>}
        </div>

        {/* Content */}
        <div className="notes-reader-content">
          {storageError && <p role="alert">{storageError}</p>}
          {note.reminderAt != null && <p className="notes-reader-footer-text"><Bell size={12} />Saved time: {new Date(note.reminderAt).toLocaleString()} (no alert)</p>}
          {/* TEXT NOTE */}
          {note.type === 'text' && (
            <div className="notes-reader-text-content">
              {bodyContent ? (
                <NoteBody text={bodyContent} />
              ) : (
                <p className="notes-reader-empty">No content</p>
              )}
              <button
                onClick={() => handleCopy(bodyContent)}
                className="notes-reader-copy-btn"
              >
                <Copy size={13} />
                Copy full text
              </button>
            </div>
          )}

          {/* LINK NOTE */}
          {note.type === 'link' && (
            <div className="notes-reader-link-content">
              <div className="notes-reader-link-card">
                <div className="notes-reader-link-icon">
                  <LinkIcon size={20} />
                </div>
                <div className="notes-reader-link-details">
                  <span className="notes-reader-link-url">{note.url}</span>
                  {note.description && (
                    <p className="notes-reader-link-desc">{note.description}</p>
                  )}
                </div>
              </div>
              <div className="notes-reader-link-actions">
                {link && <a href={link} target="_blank" rel="noopener noreferrer" className="notes-reader-action-btn primary">
                  <ExternalLink size={14} />
                  Open Link
                </a>}
                <button
                  onClick={() => handleCopy(note.url)}
                  className="notes-reader-action-btn"
                >
                  <Copy size={14} />
                  {copied ? 'Copied!' : 'Copy URL'}
                </button>
              </div>
            </div>
          )}

          {/* PASSWORD NOTE */}
          {note.type === 'password' && (
            <div className="notes-reader-password-content">
              <p>This legacy note is stored unencrypted on this device. Move its details into a password manager before deleting it. New password notes are disabled.</p>
              <button className="notes-reader-action-btn" aria-expanded={passwordVisible} onClick={() => setPasswordVisible(!passwordVisible)}>
                {passwordVisible ? <EyeOff size={14} /> : <Eye size={14} />} {passwordVisible ? 'Hide details' : 'Reveal legacy details'}
              </button>
              {passwordVisible && [['Username / Email', note.username], ['Password', note.password], ['URL', note.url]].map(([label, value]) => (
                <div className="notes-reader-password-field" key={label}>
                  <label>{label}</label>
                  <div className="notes-reader-password-value"><span>{value || 'Not set'}</span>
                    {value && <button aria-label={`Copy ${label}`} onClick={() => handleCopy(value)}><Copy size={12} /></button>}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* IMAGE NOTE */}
          {note.type === 'image' && (
            <div className="notes-reader-image-content">
              {isNoteImage(note.dataUrl) ? (
                <div className="notes-reader-image-wrapper">
                  <img
                    src={note.dataUrl}
                    alt={note.caption || 'Saved image'}
                    className="notes-reader-image"
                  />
                </div>
              ) : <p>Image preview unavailable.</p>}
              {note.caption && (
                <p className="notes-reader-image-caption">{note.caption}</p>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="notes-reader-footer" style={{ borderTopColor: `${noteColor}15` }}>
          <div className="flex items-center justify-between w-full">
            <span className="notes-reader-footer-text">
              {note.type === 'text' && `${bodyContent.length} characters`}
              {note.type === 'link' && 'Link saved'}
              {note.type === 'password' && 'Legacy, read-only'}
              {note.type === 'image' && 'Image saved'}
            </span>
            <div className="flex items-center gap-2">
              {/* Archive */}
              {noteStatus(note) === 'active' && (
                <button
                  onClick={() => { if (archiveNote(note.id)) onClose() }}
                  className="notes-reader-btn"
                  title="Archive"
                >
                  <Archive size={14} />
                </button>
              )}
              {/* Restore if trashed */}
              {trashed && (
                <button
                  onClick={() => { if (restoreNote(note.id)) onClose() }}
                  className="notes-reader-action-btn" title={note.archivedAt != null ? 'Restore to Archive' : 'Restore to Active'}
                >
                  <RotateCcw size={14} /> Restore
                </button>
              )}
              {/* Restore if archived */}
              {noteStatus(note) === 'archived' && (
                <button
                  onClick={() => { if (unarchiveNote(note.id)) onClose() }}
                  className="notes-reader-btn"
                  title="Unarchive"
                >
                  <RotateCcw size={14} />
                </button>
              )}
              {!trashed && (
                <button className="notes-reader-action-btn" onClick={() => {
                  if (softDeleteNote(note.id)) { onTrashed(note.id); onClose() }
                }}><Trash2 size={14} /> Move to Trash</button>
              )}
              {trashed && statusFilter === 'trashed' && !showDeleteConfirm &&
                <button className="notes-reader-action-btn" onClick={() => setDeleteTarget(note)}>Delete permanently</button>}
            </div>
          </div>
          {trashed && statusFilter === 'trashed' && showDeleteConfirm && (
            <div role="alert" className="text-sm p-2">
              <p>Permanently delete &ldquo;{note.title}&rdquo; from Trash? This cannot be undone.</p>
              <button className="notes-reader-action-btn" onClick={() => setDeleteTarget(null)}>Cancel</button>
              <button className="notes-reader-action-btn" onClick={() => {
                if (useNotesStore.getState().notes.includes(note) && permanentDeleteNote(note.id, true)) onClose()
              }}>Confirm permanent deletion</button>
            </div>
          )}
        </div>
      </dialog>
    )
  }

  return (
    <>
      {readerNote && renderReader(readerNote)}
      {editNote && (
        <AddNoteModal
          open
          active={active}
          onClose={() => { setEditNote(null); if (!note) onClose() }}
          editNote={editNote}
        />
      )}
    </>
  )
}
