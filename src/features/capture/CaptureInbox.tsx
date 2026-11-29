'use client'

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import { useRouter } from 'next/navigation'
import { useSettingsStore } from '@/features/settings/store/settingsStore'
import { openCaptureInbox, type Destination, type SharePreview } from './capture'
import { captureWriter } from './save'

const native = registerPlugin<{
  take(): Promise<unknown>
  closePreview(options: { id: number }): Promise<void>
  addListener(event: 'pending', wake: () => void): Promise<PluginListenerHandle>
}>('CaptureInbox')

const labels = {
  en: { heading: 'Review shared text', hint: 'This will be saved as ordinary text on this device. Do not save passwords or one-time codes.',
    clipped: 'Only the beginning of this text fits. Review the part shown below.', task: 'Add task', note: 'Add note', cancel: 'Cancel',
    taskSaved: 'Task added to Inbox.', noteSaved: 'Text note added.', failed: 'Save could not be confirmed. Check your list before trying again.',
    refused: 'Nothing was saved. You can retry while this preview is open.',
    unavailable: 'Private capture is unavailable. The shared text was not saved.' },
  bn: { heading: 'শেয়ার করা লেখা দেখুন', hint: 'এটি এই ডিভাইসে সাধারণ লেখা হিসেবে রাখা হবে। পাসওয়ার্ড বা একবারের কোড রাখবেন না।',
    clipped: 'লেখাটি বড়। নিচে দেখানো অংশটুকুই রাখা যাবে।', task: 'কাজ যোগ করুন', note: 'নোট যোগ করুন', cancel: 'বাতিল',
    taskSaved: 'ইনবক্সে কাজ যোগ হয়েছে।', noteSaved: 'নোট যোগ হয়েছে।', failed: 'সংরক্ষণ নিশ্চিত হয়নি। আবার চেষ্টা করার আগে তালিকা দেখুন।',
    refused: 'কিছু সংরক্ষণ হয়নি। এই পাতা খোলা থাকলে আবার চেষ্টা করতে পারেন।',
    unavailable: 'এখন নিরাপদে লেখাটি নেওয়া যাচ্ছে না। এটি সংরক্ষণ করা হয়নি।' },
}

export default function CaptureInbox() {
  const router = useRouter()
  const lang = useSettingsStore(s => s.language === 'bn' ? 'bn' : 'en')
  const t = labels[lang]
  const [draft, setDraft] = useState<SharePreview | null>(null)
  const [notice, setNotice] = useState<'taskSaved' | 'noteSaved' | 'failed' | 'refused' | 'unavailable' | null>(null)
  const [saving, setSaving] = useState(false)
  const pendingSave = useRef(false)
  const session = useRef<ReturnType<typeof openCaptureInbox> | null>(null)
  const dialog = useRef<HTMLDialogElement>(null)

  useLayoutEffect(() => {
    if (Capacitor.getPlatform() !== 'android' || !Capacitor.isPluginAvailable('CaptureInbox')) return
    let active = true
    let frame = 0
    let listener: PluginListenerHandle | undefined
    const inbox = openCaptureInbox({
      take: () => native.take(), now: Date.now, visible: () => !document.hidden,
      preview: value => {
        if (!value) dialog.current?.close()
        else setNotice(null)
        setDraft(value)
      },
      navigate: route => router.push(route),
      // Keep Android's snapshot protection until a frame with the dialog closed.
      release: id => { requestAnimationFrame(() => { void native.closePreview({ id }).catch(() => {}) }) },
      unavailable: () => setNotice('unavailable'),
    })
    session.current = inbox
    const wake = () => {
      if (!active || document.hidden) return
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => { void inbox.pull() })
    }
    const onVisibility = () => { if (document.hidden) inbox.discard(); else wake() }
    document.addEventListener('visibilitychange', onVisibility)
    void native.addListener('pending', wake).then(handle => {
      if (!active) { void handle.remove(); return }
      listener = handle
      wake() // subscribe first so a warm intent racing the initial pull is not lost
    }).catch(() => { if (active) setNotice('unavailable') })
    return () => {
      active = false
      session.current = null
      inbox.close()
      cancelAnimationFrame(frame)
      document.removeEventListener('visibilitychange', onVisibility)
      void listener?.remove()
    }
  }, [router])

  useLayoutEffect(() => {
    if (!draft) return
    const node = dialog.current
    node?.showModal()
    const timer = window.setTimeout(() => session.current?.cancel(draft), Math.max(0, draft.expiresAt - Date.now()))
    return () => { window.clearTimeout(timer); node?.close() }
  }, [draft])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(null), 6000)
    return () => window.clearTimeout(timer)
  }, [notice])

  async function save(id: number, choice: Destination) {
    const inbox = session.current
    if (!inbox || pendingSave.current) return
    pendingSave.current = true
    setSaving(true)
    try {
      const write = await captureWriter(choice)
      const result = inbox.confirm(id, write)
      if (result !== 'stale') setNotice(result === 'saved' ? (choice === 'task' ? 'taskSaved' : 'noteSaved') : result)
    } catch {
      if (inbox.confirm(id, () => false) === 'refused') setNotice('refused')
    } finally {
      pendingSave.current = false
      if (session.current) setSaving(false)
    }
  }

  return <>
    {draft && <dialog ref={dialog} aria-labelledby="capture-heading" aria-describedby="capture-hint"
      onCancel={event => { event.preventDefault(); session.current?.cancel(draft) }}
      className="m-auto max-h-[85dvh] w-[min(92vw,28rem)] overflow-auto rounded-2xl border border-[rgb(var(--border))] bg-[rgb(var(--bg))] p-5 text-[rgb(var(--fg))] shadow-xl backdrop:bg-black/60">
      <h2 id="capture-heading" className="text-lg font-semibold">{t.heading}</h2>
      <p id="capture-hint" className="mt-2 text-sm text-[rgb(var(--muted))]">{t.hint}</p>
      {draft.truncated && <p className="mt-2 text-sm font-semibold">{t.clipped}</p>}
      <p dir="auto" className="my-4 max-h-[36dvh] overflow-auto whitespace-pre-wrap break-words rounded-lg bg-[rgb(var(--card))] p-3">{draft.text}</p>
      {notice === 'refused' && <p role="alert" className="mb-3 text-sm">{t.refused}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" data-back-dismiss autoFocus className="btn-ghost min-h-12" onClick={() => session.current?.cancel(draft)}>{t.cancel}</button>
        <button type="button" className="btn-primary min-h-12" disabled={saving} onClick={() => void save(draft.id, 'task')}>{t.task}</button>
        <button type="button" className="btn-primary min-h-12" disabled={saving} onClick={() => void save(draft.id, 'note')}>{t.note}</button>
      </div>
    </dialog>}
    {notice && notice !== 'refused' && <p role="status" className="fixed inset-x-4 bottom-24 z-50 mx-auto w-fit max-w-md rounded-xl border bg-[rgb(var(--bg))] px-4 py-3 text-sm text-[rgb(var(--fg))] shadow-lg">{t[notice]}</p>}
  </>
}
