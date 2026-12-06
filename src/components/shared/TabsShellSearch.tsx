'use client'

import Link from 'next/link'
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { useNotesStore } from '@/features/notes/store/notesStore'
import { useTaskStore } from '@/lib/store/taskStore'
import { searchTitles } from './TabsShellSearchData'
import './TabsShellSearch.css'

export default function TabsShellSearch({ bn, onClose, onNavigate }: { bn: boolean; onClose: () => void; onNavigate: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const deferred = useDeferredValue(query)
  const tasks = useTaskStore((s) => s.tasks)
  const notes = useNotesStore((s) => s.notes)
  const hits = useMemo(() => searchTitles(deferred, tasks, notes, bn), [deferred, tasks, notes, bn])
  useEffect(() => {
    const el = dialog.current
    el?.showModal()
    input.current?.focus()
    return () => { el?.close() }
  }, [])

  const dismiss = () => { dialog.current?.close(); onClose() }

  const groups = [
    { title: bn ? 'কাজ' : 'Open tasks', results: hits.tasks },
    { title: bn ? 'নোট' : 'Text notes', results: hits.notes },
    { title: bn ? 'বিভাগ' : 'Sections', results: hits.pages },
  ]
  return (
    <dialog className="shell-search" id="shell-app-search" ref={dialog} aria-labelledby="shell-search-title" onCancel={(e) => { e.preventDefault(); dismiss() }} onClick={(e) => { if (e.target === e.currentTarget) dismiss() }}>
      <div className="shell-search-inner">
        <header><h2 id="shell-search-title">{bn ? 'অ্যাপে খুঁজুন' : 'Search the app'}</h2><button className="shell-tool" type="button" data-back-dismiss aria-label={bn ? 'বন্ধ করুন' : 'Close'} onClick={dismiss}><X size={20} aria-hidden="true" /></button></header>
        <input ref={input} type="search" autoComplete="off" spellCheck={false} autoCapitalize="off" aria-label={bn ? 'কাজ, নোট বা বিভাগ খুঁজুন' : 'Find a task, note or section'} placeholder={bn ? 'কাজ, নোট বা বিভাগের নাম' : 'Task, note or section name'} value={query} onChange={(e) => setQuery(e.target.value)} />
        <p>{bn ? 'শুধু খোলা কাজ ও সক্রিয় টেক্সট নোটের শিরোনাম খোঁজা হয়। নোটের লেখা বা পাসওয়ার্ড নয়।' : 'Searches open task and active text-note titles, not note content or passwords.'}</p>
        <div className="shell-search-results" aria-busy={query !== deferred}>
          {groups.map(({ title, results }) => results.length > 0 && <section key={title}>
            <h3>{title}</h3><ul>{results.map((r) => <li key={r.href}><Link replace href={r.href} prefetch={false} onClick={(e) => { if (!(e.ctrlKey || e.metaKey || e.shiftKey || e.altKey)) onNavigate() }}>{r.title}<span aria-hidden="true">→</span></Link></li>)}</ul>
          </section>)}
          {groups.every((g) => !g.results.length) && <p role="status">{bn ? 'কোনো মিল পাওয়া যায়নি।' : 'No matches.'}</p>}
        </div>
      </div>
    </dialog>
  )
}
