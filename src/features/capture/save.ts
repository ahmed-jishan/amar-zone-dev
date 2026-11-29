import { textPrefix, type Destination } from './capture'

// Import the selected domain only after an explicit tap. The caller rechecks the
// preview's identity, expiry and lock lifetime after this asynchronous boundary.
export async function captureWriter(destination: Destination): Promise<(text: string) => boolean> {
  const title = (text: string) => textPrefix(text.split('\n', 1)[0].trim(), 120)
  if (destination === 'note') {
    const { useNotesStore } = await import('@/features/notes/store/notesStore')
    return text => useNotesStore.getState().addNote('text', { title: title(text), body: text, category: 'personal' })
  }
  if (destination !== 'task') throw new Error('Unknown capture destination')
  const { useTaskStore } = await import('@/lib/store/taskStore')
  return text => {
    if (!useTaskStore.persist.hasHydrated()) return false
    const first = title(text)
    useTaskStore.getState().addTask({ title: first, description: text === first ? undefined : text,
      status: 'inbox', completed: false, recurring: 'none', priority: 'medium', category: 'personal' })
    return true
  }
}
