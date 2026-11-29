'use client'

import { useState, useCallback } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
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

interface NoteReaderModalProps {
  noteId: string
  onTrashed: (id: string) => void
  onClose: () => void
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

export default function NoteReaderModal({ noteId, onClose, onTrashed }: NoteReaderModalProps) {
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

  const [copied, setCopied] = useState(false)
  const [passwordVisible, setPasswordVisible] = useState(false)
  const [showEditModal, setShowEditModal] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<Note | null>(null)

  const handleCopy = useCallback(async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      const ta = document.createElement('textarea')
      ta.value = text
      document.body.appendChild(ta)
      ta.select()
      document.execCommand('copy')
      document.body.removeChild(ta)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    }
  }, [])

  const handleShare = useCallback(async () => {
    if (!note || note.type === 'password') return
    let shareText = `${note.title}\n`
    if (note.type === 'text') shareText += (note as any).body || ''
    else if (note.type === 'link') shareText += (note as any).url || ''
    else if (note.type === 'image') shareText += (note as any).caption || ''

    if (navigator.share) {
      try {
        await navigator.share({ title: note.title, text: shareText })
      } catch { /* user cancelled */ }
    } else {
      handleCopy(shareText)
    }
  }, [note, handleCopy])

  const handleEditClosed = useCallback(() => {
    setShowEditModal(false)
  }, [])

  if (!note) return null

  const categoryInfo = getCategoryInfo(note.category)
  const noteColor = NOTE_CATEGORY_COLORS[note.category]
  const TypeIcon = noteTypeIcon(note.type)
  const bodyContent = note.type === 'text' ? note.body || '' : ''
  const link = note.type === 'link' ? noteWebUrl(note.url, true) : null
  const trashed = noteStatus(note) === 'trashed'
  const showDeleteConfirm = deleteTarget === note

  return (
    <>
      <AnimatePresence>
        <motion.div
          className="hm-modal-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onClick={onClose}
        >
          <motion.div
            className="notes-reader-modal"
            role="dialog" aria-modal="true" aria-label="Read note"
            initial={{ opacity: 0, scale: 0.92, y: 24 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.92, y: 24 }}
            transition={{ type: 'spring', stiffness: 350, damping: 30 }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="notes-reader-header" style={{ borderBottomColor: `${noteColor}30` }}>
              <div className="notes-reader-header-top">
                <button
                  onClick={onClose}
                  data-back-dismiss aria-label="Close"
                  className="notes-reader-btn"
                >
                  <ChevronLeft size={18} />
                </button>
                <div className="notes-reader-header-actions">
                  {!trashed && note.type !== 'password' && <button
                    onClick={() => setShowEditModal(true)}
                    className="notes-reader-btn"
                    title="Edit"
                  >
                    <Edit3 size={15} />
                  </button>}
                  {!trashed && note.type !== 'password' && <button
                    onClick={handleShare}
                    className="notes-reader-btn"
                    title="Share"
                  >
                    <Share2 size={15} />
                  </button>}
                  {!trashed && <button
                    onClick={() => togglePin(note.id)}
                    className={`notes-reader-btn ${note.pinned ? 'active' : ''}`}
                    title={note.pinned ? 'Unpin' : 'Pin'}
                    style={note.pinned ? { color: noteColor } : undefined}
                  >
                    <Pin size={15} />
                  </button>}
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
                    <span className="notes-reader-meta-item copied">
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
                      <span className="notes-reader-link-url">{(note as any).url}</span>
                      {(note as any).description && (
                        <p className="notes-reader-link-desc">{(note as any).description}</p>
                      )}
                    </div>
                  </div>
                  <div className="notes-reader-link-actions">
                    {link && <a href={link} target="_blank" rel="noopener noreferrer" className="notes-reader-action-btn primary">
                      <ExternalLink size={14} />
                      Open Link
                    </a>}
                    <button
                      onClick={() => handleCopy((note as any).url)}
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
                  {(note as any).caption && (
                    <p className="notes-reader-image-caption">{(note as any).caption}</p>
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
                  {!trashed && <button className="notes-reader-action-btn" onClick={() => {
                    if (softDeleteNote(note.id)) { onTrashed(note.id); onClose() }
                  }}><Trash2 size={14} /> Move to Trash</button>}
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
          </motion.div>
        </motion.div>
      </AnimatePresence>

      {/* Edit Modal - Gets fresh note data from store after edit */}
      {showEditModal && !trashed && note.type !== 'password' && (
        <AddNoteModal
          open={showEditModal}
          onClose={handleEditClosed}
          editNote={note}
        />
      )}
    </>
  )
}
