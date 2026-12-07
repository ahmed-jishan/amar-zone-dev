'use client'

import { useState, useCallback, useRef, memo } from 'react'
import { Bold, Italic, List, ListOrdered, Heading1, Heading2, Code, Eye, Edit3 } from 'lucide-react'
import NoteBody from './NoteBody'

interface MarkdownEditorProps {
  value: string
  onChange: (value: string) => void
  placeholder?: string
  minRows?: number
  maxRows?: number
}

const ToolbarBtn = memo(function ToolbarBtn({
  icon: Icon,
  label,
  onClick,
  active,
}: {
  icon: any
  label: string
  onClick: () => void
  active?: boolean
}) {
  return (
    <button
      onClick={onClick}
      className={`hm-md-btn ${active ? 'active' : ''}`}
      title={label}
      type="button"
    >
      <Icon size={15} aria-hidden="true" />
    </button>
  )
})

export default function MarkdownEditor({ value, onChange, placeholder, minRows = 6, maxRows = 20 }: MarkdownEditorProps) {
  const [preview, setPreview] = useState(false)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  const insertMarkdown = useCallback((before: string, after = '') => {
    const ta = textareaRef.current
    if (!ta) return
    const start = ta.selectionStart
    const end = ta.selectionEnd
    const selected = value.substring(start, end)
    const newText = value.substring(0, start) + before + selected + after + value.substring(end)
    onChange(newText)
    // Restore cursor position after React re-render
    requestAnimationFrame(() => {
      ta.focus()
      ta.setSelectionRange(start + before.length, start + before.length + selected.length)
    })
  }, [value, onChange])

  const handleBold = () => insertMarkdown('**', '**')
  const handleItalic = () => insertMarkdown('*', '*')
  const handleH1 = () => insertMarkdown('# ', '')
  const handleH2 = () => insertMarkdown('## ', '')
  const handleBulletList = () => insertMarkdown('- ', '')
  const handleNumberedList = () => insertMarkdown('1. ', '')
  const handleCode = () => insertMarkdown('`', '`')

  const wordCount = value.trim() ? value.trim().split(/\s+/).length : 0
  const charCount = value.length
  const readingTime = Math.max(1, Math.ceil(wordCount / 200))

  return (
    <div className="hm-md-editor">
      {/* Toolbar */}
      <div className="hm-md-toolbar">
        {!preview && <div className="hm-md-toolbar-group" role="group" aria-label="Text formatting">
          <ToolbarBtn icon={Bold} label="Bold" onClick={handleBold} />
          <ToolbarBtn icon={Italic} label="Italic" onClick={handleItalic} />
          <ToolbarBtn icon={Heading1} label="Heading 1" onClick={handleH1} />
          <ToolbarBtn icon={Heading2} label="Heading 2" onClick={handleH2} />
          <ToolbarBtn icon={List} label="Bullet List" onClick={handleBulletList} />
          <ToolbarBtn icon={ListOrdered} label="Numbered List" onClick={handleNumberedList} />
          <ToolbarBtn icon={Code} label="Inline Code" onClick={handleCode} />
        </div>}
        <button
          onClick={() => setPreview(!preview)}
          className={`hm-md-preview-toggle ${preview ? 'active' : ''}`}
          type="button"
          aria-pressed={preview}
        >
          {preview ? <Edit3 size={14} /> : <Eye size={14} />}
          <span>{preview ? 'Edit' : 'Preview'}</span>
        </button>
      </div>

      {/* Editor / Preview */}
      {preview ? (
        <NoteBody text={value || '*No content*'} />
      ) : (
        <textarea
          ref={textareaRef}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder || 'Write your note here...'}
          className="hm-md-textarea"
          rows={minRows}
          style={{ minHeight: `${minRows * 1.5}rem`, maxHeight: `${maxRows * 1.5}rem` }}
        />
      )}

      {/* Stats */}
      <div className="hm-md-stats">
        <span>{wordCount} words</span>
        <span>{charCount} chars</span>
        <span>{readingTime} min read</span>
      </div>
    </div>
  )
}
