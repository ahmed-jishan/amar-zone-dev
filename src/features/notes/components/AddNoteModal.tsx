'use client'

import { useEffect, useId, useLayoutEffect, useRef, useState, type ChangeEvent } from 'react'
import { X, Type, Image as ImageIcon, Link, Plus, Upload, Save, Bell } from 'lucide-react'
import { useNotesStore } from '../store/notesStore'
import { NewNoteType, NoteCategory, Note, NOTE_CATEGORIES, NOTE_CATEGORY_COLORS, NoteTemplate, isNoteImage, noteWebUrl } from '../types'
import MarkdownEditor from './MarkdownEditor'
import NoteTemplates from './NoteTemplates'
import useNotesDialog from './useNotesDialog'

interface AddNoteModalProps {
  open: boolean
  onClose: () => void
  editNote?: Exclude<Note, { type: 'password' }>
  initialType?: NewNoteType
  active?: boolean
}

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif']

type ImageDraft = {
  request: AbortController | null
  lastValid: { name: string; dataUrl: string } | null
  pending: boolean
  name: string
  error: string
}

export default function AddNoteModal({ open, onClose, editNote, initialType, active = true }: AddNoteModalProps) {
  const addNote = useNotesStore((s) => s.addNote)
  const updateNote = useNotesStore((s) => s.updateNote)
  const storageError = useNotesStore(s => s.storageError)
  const [original] = useState(editNote)
  const isEditing = !!original
  const prefix = useId()

  const [step, setStep] = useState<'choose' | 'fill'>(editNote || initialType ? 'fill' : 'choose')
  const [selectedType, setSelectedType] = useState<NewNoteType>(editNote?.type ?? initialType ?? 'text')
  const [title, setTitle] = useState(editNote?.title || '')
  const [category, setCategory] = useState<NoteCategory>(editNote?.category || 'personal')
  const [tags, setTags] = useState(editNote?.tags?.join(', ') || '')
  const [body, setBody] = useState(editNote?.type === 'text' ? editNote.body || '' : '')
  const [url, setUrl] = useState(editNote?.type === 'link' ? editNote.url || '' : '')
  const [description, setDescription] = useState(editNote?.type === 'link' ? editNote.description || '' : '')
  const [caption, setCaption] = useState(editNote?.type === 'image' ? editNote.caption || '' : '')
  const initialImage = original?.type === 'image' && isNoteImage(original.dataUrl) ? original.dataUrl : ''
  const [image, setImage] = useState<ImageDraft>(() => ({
    request: null, lastValid: initialImage ? { name: '', dataUrl: initialImage } : null, pending: false, name: '', error: '',
  }))
  const imageRequest = useRef<AbortController | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [templateId, setTemplateId] = useState(editNote?.templateId || '')
  // Reminder
  const reminder = original?.reminderAt != null ? new Date(original.reminderAt) : null
  const initialReminder = reminder && Number.isFinite(reminder.getTime())
    ? new Date(reminder.getTime() - reminder.getTimezoneOffset() * 60000).toISOString() : ''
  const [reminderDate, setReminderDate] = useState(initialReminder.slice(0, 10))
  const [reminderTime, setReminderTime] = useState(initialReminder.slice(11, 16))
  const [error, setError] = useState('')
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const editorBody = useRef<HTMLDivElement>(null)
  const submitFeedback = useRef<HTMLDivElement>(null)
  const resumeFocus = useRef<{ target: HTMLElement | null; scrollTop: number } | null>(null)
  const attachment = !image.pending && !image.error ? image.lastValid : null
  const dirty = title !== (original?.title || '') || category !== (original?.category || 'personal') ||
    tags !== (original?.tags?.join(', ') || '') || body !== (original?.type === 'text' ? original.body || '' : '') ||
    url !== (original?.type === 'link' ? original.url || '' : '') || description !== (original?.type === 'link' ? original.description || '' : '') ||
    caption !== (original?.type === 'image' ? original.caption || '' : '') || (image.lastValid?.dataUrl || '') !== initialImage ||
    image.pending || Boolean(image.error) || templateId !== (original?.templateId || '') ||
    reminderDate !== initialReminder.slice(0, 10) || reminderTime !== initialReminder.slice(11, 16)

  function dismiss() {
    if (confirmDiscard) setConfirmDiscard(false)
    else if (!dirty) onClose()
    else {
      const root = dialog.current
      const focused = document.activeElement
      const target = focused instanceof HTMLElement && focused !== root && root?.contains(focused)
        ? focused : root?.querySelector<HTMLElement>('[data-notes-dialog-focus]') ?? root?.querySelector<HTMLElement>('[data-back-dismiss]') ?? null
      resumeFocus.current = { target, scrollTop: editorBody.current?.scrollTop ?? 0 }
      setConfirmDiscard(true)
    }
  }

  const visible = open && active
  const { dialog, dialogProps } = useNotesDialog(visible, dismiss)

  useLayoutEffect(() => {
    const node = dialog.current
    const viewport = window.visualViewport
    if (!visible || !node?.open || !viewport) return

    const clear = () => {
      for (const property of ['--notes-visible-height', '--notes-visible-top', '--notes-visible-bottom']) node.style.removeProperty(property)
    }
    const measure = () => {
      // IME resize/pan can change the visual viewport without changing dvh.
      const { height, offsetTop, scale } = viewport
      if (scale !== 1) return clear()
      node.style.setProperty('--notes-visible-height', `${height}px`)
      node.style.setProperty('--notes-visible-top', `${offsetTop}px`)
      node.style.setProperty('--notes-visible-bottom', `${Math.max(0, window.innerHeight - height - offsetTop)}px`)
    }
    measure()
    viewport.addEventListener('resize', measure)
    viewport.addEventListener('scroll', measure)
    return () => {
      viewport.removeEventListener('resize', measure)
      viewport.removeEventListener('scroll', measure)
      clear()
    }
  }, [dialog, visible])

  useEffect(() => {
    if (!confirmDiscard && resumeFocus.current && dialog.current?.open) {
      const { target, scrollTop } = resumeFocus.current
      if (editorBody.current) editorBody.current.scrollTop = scrollTop
      target?.focus({ preventScroll: true })
      resumeFocus.current = null
    }
  }, [confirmDiscard, dialog, visible])

  useEffect(() => {
    if (visible && !confirmDiscard && (error || storageError)) submitFeedback.current?.scrollIntoView({ block: 'nearest' })
  }, [confirmDiscard, error, storageError, visible])

  useEffect(() => () => imageRequest.current?.abort(), [])

  async function handleImageUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0]
    if (!file) return
    event.currentTarget.value = ''
    imageRequest.current?.abort()
    const request = new AbortController()
    imageRequest.current = request
    setError('')
    const finish = (dataUrl: string, error = '') => {
      if (request.signal.aborted) return
      setImage(previous => ({
        request, name: file.name, pending: false, error,
        lastValid: dataUrl ? { name: file.name, dataUrl } : previous.lastValid,
      }))
    }
    if (!IMAGE_TYPES.includes(file.type)) {
      finish('', 'Choose a JPEG, PNG, WebP, or GIF image.')
      return
    }
    setImage(previous => ({ ...previous, request, name: file.name, pending: true, error: '' }))

    const img = new Image()
    let objectUrl = ''
    const release = () => {
      if (!objectUrl) return
      img.removeAttribute('src')
      URL.revokeObjectURL(objectUrl)
      objectUrl = ''
    }
    try {
      objectUrl = URL.createObjectURL(file)
      request.signal.addEventListener('abort', release, { once: true })
      img.src = objectUrl
      await img.decode()
      if (request.signal.aborted) return
      const { naturalWidth, naturalHeight } = img
      if (!naturalWidth || !naturalHeight) throw new Error('Empty image')
      const scale = Math.min(1, 800 / Math.max(naturalWidth, naturalHeight))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(naturalWidth * scale))
      canvas.height = Math.max(1, Math.round(naturalHeight * scale))
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('Image processing unavailable')
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
      const dataUrl = canvas.toDataURL('image/jpeg', 0.7)
      if (!isNoteImage(dataUrl)) throw new Error('Invalid image output')
      finish(dataUrl)
    } catch {
      finish('', 'Could not read that image. Choose another image.')
    } finally {
      request.signal.removeEventListener('abort', release)
      release()
    }
  }

  function handleTemplateSelect(template: NoteTemplate) {
    setSelectedType(template.type)
    setCategory(template.category)
    if (template.presetBody) setBody(template.presetBody)
    if (template.presetTags) setTags(template.presetTags.join(', '))
    setTemplateId(template.id)
    setStep('fill')
  }

  const handleSubmit = () => {
    if (!dialog.current?.open || confirmDiscard || !title.trim()) return
    if (selectedType === 'image' && (!attachment || image.request !== imageRequest.current)) return
    if (original) {
      const current = useNotesStore.getState().notes.find(note => note.id === original.id)
      if (editNote?.id !== original.id || !current || (current !== original && JSON.stringify(current) !== JSON.stringify(original))) {
        setError('This note changed while you were editing. Close the editor and reopen the current note.')
        return
      }
    }

    const tagList = tags
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)

    // Calculate reminder timestamp
    let reminderAt: number | undefined
    if (reminderDate) {
      const dateStr = reminderTime ? `${reminderDate}T${reminderTime}` : `${reminderDate}T09:00`
      const parsed = Date.parse(dateStr)
      if (!isNaN(parsed)) reminderAt = parsed
    }

    if (selectedType === 'link' && !noteWebUrl(url.trim(), true)) {
      setError('Enter a web address without a username or password.')
      return
    }
    const data = { title, category, tags: tagList, templateId: templateId || undefined, body,
      reminderAt: initialReminder && reminderDate === initialReminder.slice(0, 10) && reminderTime === initialReminder.slice(11, 16)
        ? original?.reminderAt : reminderAt,
      dataUrl: attachment?.dataUrl, caption, url: url.trim(), description }
    if (original ? updateNote(original.id, data) : addNote(selectedType, data)) onClose()
    else setError(useNotesStore.getState().storageError ? '' : 'This note was not saved.')
  }

  const typeOptions: { type: NewNoteType; icon: typeof Type; label: string; color: string }[] = [
    { type: 'text', icon: Type, label: 'Text', color: '#6366f1' },
    { type: 'image', icon: ImageIcon, label: 'Image', color: '#ec4899' },
    { type: 'link', icon: Link, label: 'Link', color: '#3b82f6' },
  ]

  if (!open) return null

  const formVisibility = confirmDiscard ? { display: 'none' } : undefined
  return (
    <dialog {...dialogProps} className="tool-dialog notes-editor-dialog" aria-label={isEditing ? 'Edit note' : 'New note'}>
      <div ref={editorBody} className="notes-editor-body hm-modal-body">
        <header className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-bold text-[var(--hm-text)]">
            {isEditing ? 'Edit Note' : 'New Note'}
          </h2>
          <button
            type="button" onClick={dismiss} data-back-dismiss aria-label="Close"
            className="w-11 h-11 shrink-0 rounded-full bg-[var(--hm-soft)] flex items-center justify-center text-[var(--hm-muted)] hover:bg-[var(--hm-border)] transition-colors"
          >
            <X size={16} />
          </button>
        </header>
        <p className="text-xs text-[var(--hm-muted)] mb-3">Notes are not encrypted. Keep credentials in a password manager.</p>
        {confirmDiscard && (
          <section className="notes-draft-confirm" aria-labelledby={`${prefix}-discard`}>
            <h3 id={`${prefix}-discard`}>Discard unsaved changes?</h3>
            <p>Your changes will not be saved.</p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button" className="notes-reader-action-btn primary" data-notes-dialog-focus autoFocus
                onClick={() => setConfirmDiscard(false)}
              >Keep editing</button>
              <button type="button" className="notes-reader-action-btn" onClick={onClose}>Discard changes</button>
            </div>
          </section>
        )}
        {!confirmDiscard && (storageError || error) && (
          <div ref={submitFeedback}>
            {storageError && <p className="notes-dialog-message" role="alert">{storageError}</p>}
            {error && <p className="notes-dialog-message" role="alert">{error}</p>}
          </div>
        )}

        {step === 'choose' && !isEditing && (
          <div className="notes-editor-fields space-y-4" style={formVisibility}>
            {/* Quick type selection */}
            <div className="grid grid-cols-2 gap-3">
              {typeOptions.map(({ type, icon: Icon, label, color }) => (
                <button
                  key={type}
                  onClick={() => {
                    setSelectedType(type)
                    setStep('fill')
                  }}
                  className="hm-action-btn py-6"
                >
                  <div className="icon-wrapper" style={{ background: `${color}20`, color }}>
                    <Icon size={20} />
                  </div>
                  <span className="font-medium text-sm text-[var(--hm-text)]">{label}</span>
                </button>
              ))}
            </div>

            {/* Divider */}
            <div className="flex items-center gap-3">
              <div className="flex-1 h-px bg-[var(--hm-border)]" />
              <span className="text-xs text-[var(--hm-muted)] font-medium">OR USE A TEMPLATE</span>
              <div className="flex-1 h-px bg-[var(--hm-border)]" />
            </div>

            <NoteTemplates onSelect={handleTemplateSelect} />
          </div>
        )}

        {step === 'fill' && (
          <div className="notes-editor-fields space-y-4" style={formVisibility}>
            {/* Title */}
            <div>
              <label htmlFor={`${prefix}-title`} className="text-xs font-semibold text-[var(--hm-muted)] uppercase tracking-wider mb-1.5 block">
                Title
              </label>
              <input
                id={`${prefix}-title`}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Enter title..."
                className="w-full bg-[var(--hm-soft)] border border-[var(--hm-border)] rounded-xl px-4 py-2.5 text-sm text-[var(--hm-text)] placeholder:text-[var(--hm-muted)] outline-none focus:border-[var(--hm-accent)] transition-colors"
                data-notes-dialog-focus={!confirmDiscard ? '' : undefined} autoFocus
              />
            </div>

            {/* Category */}
            <div>
              <label className="text-xs font-semibold text-[var(--hm-muted)] uppercase tracking-wider mb-1.5 block">
                Category
              </label>
              <div className="flex flex-wrap gap-2" role="group" aria-label="Category">
                {NOTE_CATEGORIES.map((cat) => (
                  <button
                    key={cat.value}
                    aria-pressed={category === cat.value}
                    onClick={() => setCategory(cat.value)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                      category === cat.value
                        ? 'text-white shadow-sm'
                        : 'bg-[var(--hm-soft)] text-[var(--hm-muted)] hover:bg-[var(--hm-border)]'
                    }`}
                    style={{
                      background: category === cat.value ? NOTE_CATEGORY_COLORS[cat.value] : undefined,
                    }}
                  >
                    {cat.emoji} {cat.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Tags */}
            <div>
              <label htmlFor={`${prefix}-tags`} className="text-xs font-semibold text-[var(--hm-muted)] uppercase tracking-wider mb-1.5 block">
                Tags (comma separated)
              </label>
              <input
                id={`${prefix}-tags`}
                value={tags}
                onChange={(e) => setTags(e.target.value)}
                placeholder="e.g. work, important, ideas"
                className="w-full bg-[var(--hm-soft)] border border-[var(--hm-border)] rounded-xl px-4 py-2.5 text-sm text-[var(--hm-text)] placeholder:text-[var(--hm-muted)] outline-none focus:border-[var(--hm-accent)] transition-colors"
              />
            </div>

            {/* Type-specific fields */}
            {selectedType === 'text' && (
              <div>
                <label className="text-xs font-semibold text-[var(--hm-muted)] uppercase tracking-wider mb-1.5 block">
                  Body <span className="text-[var(--hm-muted)] font-normal normal-case">(Markdown supported)</span>
                </label>
                <MarkdownEditor value={body} onChange={setBody} minRows={8} />
              </div>
            )}

            {selectedType === 'image' && (
              <>
                <div>
                  <button
                    type="button" aria-label="Attach image"
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full py-8 rounded-xl border-2 border-dashed border-[var(--hm-border)] bg-[var(--hm-soft)] hover:border-[var(--hm-accent)] transition-colors flex flex-col items-center justify-center gap-2 text-[var(--hm-muted)]"
                  >
                    <Upload size={24} />
                    <span className="text-sm font-medium">
                      {image.name || attachment?.name || 'Tap to upload image'}
                    </span>
                    {attachment && (
                      <img src={attachment.dataUrl} alt="Preview" className="w-20 h-20 object-cover rounded-lg mt-2" />
                    )}
                  </button>
                  <input ref={fileInputRef} type="file" aria-label="Image file" accept={IMAGE_TYPES.join(',')} className="hidden" onChange={handleImageUpload} />
                  {image.error && <p className="notes-dialog-message" role="alert">{image.error}</p>}
                  {image.pending && <p className="notes-dialog-message" role="status">Preparing image...</p>}
                  {!image.pending && !image.error && !attachment && <p className="notes-dialog-message">An image is required.</p>}
                  {(image.pending || image.error) && image.lastValid && (
                    <button
                      type="button" className="notes-reader-action-btn" onClick={() => {
                        imageRequest.current?.abort()
                        imageRequest.current = null
                        setImage(previous => ({ ...previous, request: null, name: '', pending: false, error: '' }))
                      }}
                    >Use previous image</button>
                  )}
                </div>
                <div>
                  <label htmlFor={`${prefix}-caption`} className="text-xs font-semibold text-[var(--hm-muted)] uppercase tracking-wider mb-1.5 block">
                    Caption
                  </label>
                  <input
                    id={`${prefix}-caption`}
                    value={caption}
                    onChange={(e) => setCaption(e.target.value)}
                    placeholder="Add a caption..."
                    className="w-full bg-[var(--hm-soft)] border border-[var(--hm-border)] rounded-xl px-4 py-2.5 text-sm text-[var(--hm-text)] placeholder:text-[var(--hm-muted)] outline-none focus:border-[var(--hm-accent)] transition-colors"
                  />
                </div>
              </>
            )}

            {selectedType === 'link' && (
              <>
                <div>
                  <label htmlFor={`${prefix}-url`} className="text-xs font-semibold text-[var(--hm-muted)] uppercase tracking-wider mb-1.5 block">
                    URL
                  </label>
                  <input
                    id={`${prefix}-url`}
                    value={url}
                    onChange={(e) => { setUrl(e.target.value); setError('') }}
                    placeholder="https://example.com"
                    className="w-full bg-[var(--hm-soft)] border border-[var(--hm-border)] rounded-xl px-4 py-2.5 text-sm text-[var(--hm-text)] placeholder:text-[var(--hm-muted)] outline-none focus:border-[var(--hm-accent)] transition-colors"
                  />
                </div>
                <div>
                  <label htmlFor={`${prefix}-description`} className="text-xs font-semibold text-[var(--hm-muted)] uppercase tracking-wider mb-1.5 block">
                    Description
                  </label>
                  <textarea
                    id={`${prefix}-description`}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Brief description..."
                    rows={2}
                    className="w-full bg-[var(--hm-soft)] border border-[var(--hm-border)] rounded-xl px-4 py-2.5 text-sm text-[var(--hm-text)] placeholder:text-[var(--hm-muted)] outline-none focus:border-[var(--hm-accent)] transition-colors resize-none"
                  />
                </div>
              </>
            )}

            {/* Reminder */}
            <div>
              <label className="text-xs font-semibold text-[var(--hm-muted)] uppercase tracking-wider mb-1.5 flex items-center gap-1">
                <Bell size={12} /> Reminder time (saved only, no alert)
              </label>
              <div className="notes-editor-reminder">
                <input
                  type="date"
                  aria-label="Reminder date"
                  value={reminderDate}
                  onChange={(e) => setReminderDate(e.target.value)}
                  className="bg-[var(--hm-soft)] border border-[var(--hm-border)] rounded-xl px-4 py-2.5 text-sm text-[var(--hm-text)] outline-none focus:border-[var(--hm-accent)] transition-colors"
                />
                <input
                  type="time"
                  aria-label="Reminder time"
                  value={reminderTime}
                  onChange={(e) => setReminderTime(e.target.value)}
                  className="bg-[var(--hm-soft)] border border-[var(--hm-border)] rounded-xl px-4 py-2.5 text-sm text-[var(--hm-text)] outline-none focus:border-[var(--hm-accent)] transition-colors"
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {step === 'fill' && (
        <footer className="notes-editor-footer" style={formVisibility}>
          {!isEditing && (
            <button
              type="button" className="tool-button" onClick={() => { setStep('choose'); setError('') }}
            >
              Cancel
            </button>
          )}
          <button
            type="button" className="tool-button tool-primary" onClick={handleSubmit}
            disabled={!title.trim() || confirmDiscard || (selectedType === 'image' && !attachment)}
          >
            {isEditing ? <><Save size={16} aria-hidden="true" /> Save Changes</> : <><Plus size={16} aria-hidden="true" /> Create</>}
          </button>
        </footer>
      )}
    </dialog>
  )
}
