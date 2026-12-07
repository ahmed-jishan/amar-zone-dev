'use client'

import { type ComponentProps, useEffect } from 'react'
import NotesList from '@/features/notes/components/NotesList'
import '../home.css'

export default function HomeNotesPanel({ active, initialAction, initialNoteId }: NonNullable<ComponentProps<typeof NotesList>>) {
  useEffect(() => {
    if (!initialAction && !initialNoteId) return
    const url = new URL(location.href)
    if (url.searchParams.get('panel') !== 'notes') return
    // Once the editor has mounted, refreshing or selecting the same note again
    // must not replay an obsolete compose intent or reset an in-progress draft.
    if (initialAction && url.searchParams.get('action') === initialAction) url.searchParams.delete('action')
    if (initialNoteId && url.searchParams.get('note') === initialNoteId) url.searchParams.delete('note')
    if (url.href !== location.href) history.replaceState(null, '', url)
  }, [initialAction, initialNoteId])
  return <NotesList active={active} initialAction={initialAction} initialNoteId={initialNoteId} />
}
