'use client'

import { useEffect, useRef, useState } from 'react'
import Image from 'next/image'
import { FileText, Loader2, QrCode, Radio } from 'lucide-react'
import type { IScannerControls } from '@zxing/browser'
import { Modal } from '@/components/shared/Modal'
import { useSettingsStore } from '@/features/settings/store/settingsStore'
import type { BackupModule } from '@/lib/backup'
import { buildTransfer, FAST_PROTOCOL_VERSION, handshakePeerId, MAX_TRANSFER_BYTES, opticalFrames, OpticalReceiver, previewTransfer } from '@/lib/sync/peer-payload'
import { reviewRestore, type ApplyStrategy, type RestoreReview } from '@/lib/sync/restore-review'
import RestoreReviewPanel, { sectionNames } from './RestoreReviewPanel'

type Mode = 'optical' | 'fast'
type Step = 'home' | 'select' | 'prepare' | 'frames' | 'scan' | 'connect' | 'read' | 'sent' | 'review' | 'failed'
const sections = Object.keys(sectionNames) as BackupModule[]

export default function QuickTransferDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return open ? <TransferSession onClose={onClose} /> : null
}

function TransferSession({ onClose }: { onClose: () => void }) {
  const bn = useSettingsStore(s => s.language === 'bn')
  const [step, setStep] = useState<Step>('home')
  const [mode, setMode] = useState<Mode>('optical')
  const [password, setPassword] = useState('')
  const [selected, setSelected] = useState<Partial<Record<BackupModule, boolean>>>({ tasks: true })
  const [error, setError] = useState('')
  const [progress, setProgress] = useState('')
  const [frames, setFrames] = useState<string[]>([])
  const [frame, setFrame] = useState(0)
  const [playing, setPlaying] = useState(true)
  const [handshake, setHandshake] = useState('')
  const [qrImage, setQrImage] = useState('')
  const [review, setReview] = useState<RestoreReview | null>(null)
  const [applying, setApplying] = useState(false)
  const operation = useRef<AbortController | null>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const begin = () => {
    operation.current?.abort()
    operation.current = new AbortController()
    setError(''); setProgress('')
    return operation.current.signal
  }
  useEffect(() => () => operation.current?.abort(), [])

  const cancel = () => {
    operation.current?.abort(); review?.cancel()
    setReview(null); setPassword(''); setFrames([]); setFrame(0); setHandshake(''); setQrImage('')
    setProgress(''); setError(''); setSelected({ tasks: true }); setPlaying(true); setStep('home')
  }
  const close = () => { if (!applying) { cancel(); onClose() } }

  const choose = (transport: Mode, sending: boolean) => {
    if (password.trim().length < 8) { setError(bn ? 'অন্তত ৮ অক্ষরের পাসওয়ার্ড লিখুন।' : 'Enter a transfer password of at least 8 characters.'); return }
    if (transport === 'fast' && navigator.onLine === false) { setError(bn ? 'ফাস্ট ট্রান্সফারে ইন্টারনেট প্রয়োজন। অপটিক্যাল QR অফলাইনে চলে।' : 'Fast Transfer needs internet. Use optical QR offline.'); return }
    begin(); setMode(transport); setStep(sending ? 'select' : 'scan')
  }

  const send = async () => {
    const signal = begin()
    setStep('prepare')
    try {
      // Both wires use exactly the same reviewed selection, encrypted before connecting.
      const raw = await buildTransfer(selected, password)
      signal.throwIfAborted(); setPassword('')
      if (mode === 'optical') {
        setFrames(opticalFrames(raw)); setFrame(0); setStep('frames')
      } else {
        setStep('connect')
        const { sendFast } = await import('@/lib/sync/webrtc-transfer')
        await sendFast(raw, signal, peerId => {
          if (!signal.aborted) setHandshake(JSON.stringify({ type: 'webrtc-handshake', protocolVersion: FAST_PROTOCOL_VERSION, peerId }))
        }, (bytes, total) => {
          if (!signal.aborted) { setHandshake(''); setProgress(`${Math.floor(100 * bytes / total)}%`) }
        })
        if (!signal.aborted) setStep('sent')
      }
    } catch (err) {
      if (!signal.aborted) { setError(err instanceof Error ? err.message : 'Transfer failed.'); setStep('failed') }
    }
  }

  const qrText = step === 'frames' ? frames[frame] : step === 'connect' ? handshake : ''
  useEffect(() => {
    let active = true
    setQrImage('')
    if (qrText) void import('qrcode').then(qr => qr.toDataURL(qrText, { errorCorrectionLevel: 'L', margin: 4, width: 480 })).then((url: string) => {
      if (active) setQrImage(url)
    }).catch(() => {
      if (active) { operation.current?.abort(); setError('Could not display this QR code.'); setStep('failed') }
    })
    return () => { active = false }
  }, [qrText])
  useEffect(() => {
    if (step !== 'frames' || !playing || frames.length < 2) return
    const interval = window.setInterval(() => setFrame(value => (value + 1) % frames.length), 3000)
    return () => window.clearInterval(interval)
  }, [step, playing, frames.length])

  useEffect(() => {
    const video = videoRef.current
    const signal = operation.current?.signal
    if (step !== 'scan' || !signal || !video) return
    let stream: MediaStream | undefined
    let controls: IScannerControls | undefined
    let stopped = false, claimed = false
    const optical = new OpticalReceiver()
    const stopCamera = () => {
      stopped = true
      controls?.stop(); stream?.getTracks().forEach(track => track.stop())
      video.srcObject = null
    }
    const fail = (err: unknown) => {
      if (signal.aborted) return
      setError(err instanceof Error ? err.message : 'Could not read the transfer.'); setStep('failed')
    }
    const receive = async (text: string) => {
      if (stopped || claimed || signal.aborted) return
      let raw: string
      if (mode === 'optical') {
        // A handshake scanned in optical mode must never initiate a network connection.
        const part = optical.read(text)
        if (!part) return
        setProgress(`${part.received} / ${part.total}`)
        if (!part.raw) return
        raw = part.raw; claimed = true; stopCamera()
      } else {
        const id = handshakePeerId(text)
        if (!id) return
        claimed = true; stopCamera(); setStep('connect')
        const { receiveFast } = await import('@/lib/sync/webrtc-transfer')
        raw = await receiveFast(id, signal, (bytes, total) => {
          if (!signal.aborted) setProgress(`${Math.floor(100 * bytes / total)}%`)
        })
      }
      signal.throwIfAborted(); setStep('read'); setProgress('')
      const next = await previewTransfer(raw, password, signal)
      if (!signal.aborted) { setReview(next); setPassword(''); setStep('review') }
    }
    const scan = async () => {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera unavailable. Use a backup file instead.')
      const { BrowserQRCodeReader } = await import('@zxing/browser')
      if (stopped) return
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
      if (stopped) { stopCamera(); return }
      controls = await new BrowserQRCodeReader().decodeFromStream(stream, video, result => {
        if (result) void receive(result.getText()).catch(fail)
      })
      if (stopped) controls.stop()
    }
    signal.addEventListener('abort', stopCamera, { once: true })
    void scan().catch(err => { if (!stopped) fail(err) })
    return () => { signal.removeEventListener('abort', stopCamera); stopCamera() }
  }, [step, mode, password])

  const readFile = async (file: File | undefined) => {
    if (!file) return
    const signal = begin(); setStep('read')
    try {
      if (file.size > MAX_TRANSFER_BYTES) throw new Error('File exceeds the transfer size limit.')
      const raw = await file.text()
      signal.throwIfAborted()
      let input
      try { input = JSON.parse(raw) } catch { throw new Error('Not a JSON backup file.') }
      let next: RestoreReview
      if (input?.schema === 'amar-zone.cloud-backup') {
        const { openCloudBackup } = await import('@/lib/sync/sync-manager')
        next = await reviewRestore(await openCloudBackup(input, password), signal)
      } else if (input?.kdf === 'PBKDF2') {
        if (input.compressed) next = await previewTransfer(raw, password, signal)
        else {
          const { decryptBackup } = await import('@/lib/utils/encryptedBackup')
          next = await reviewRestore(await decryptBackup(password, input), signal)
        }
      } else {
        next = await reviewRestore(input, signal)
      }
      if (!signal.aborted) { setPassword(''); setReview(next); setStep('review') }
    } catch (err) {
      if (!signal.aborted) { setError(err instanceof Error ? err.message : 'File could not be opened.'); setStep('failed') }
    }
  }

  const apply = async (strategy: ApplyStrategy) => {
    if (!review || applying) return
    setApplying(true)
    try {
      await review.confirm(strategy)
      window.location.reload()
    } catch (err) {
      if (!operation.current?.signal.aborted) { setError(err instanceof Error ? err.message : 'Restore did not complete.'); setReview(null); setStep('failed') }
    } finally { setApplying(false) }
  }

  return <Modal open onClose={close} title={bn ? 'ডিভাইস ট্রান্সফার' : 'Device Transfer'}>
    <div className="space-y-4 text-sm" data-modal-open="true">
      {error && <p role="alert" className="st-cloud-error">{error}</p>}
      {step === 'home' && <>
        <label className="block font-semibold">{bn ? 'ট্রান্সফারের পাসওয়ার্ড' : 'Transfer password'}
          <input type="password" autoComplete="off" className="input mt-1" value={password} onChange={e => setPassword(e.target.value)} placeholder={bn ? 'অন্তত ৮ অক্ষর' : 'At least 8 characters'} />
        </label>
        <p className="st-cloud-sub">{bn ? 'দুই ডিভাইসে একই পাসওয়ার্ড লিখুন। এটি পাঠানো হয় না। নতুন ট্রান্সফার নিতে প্রিভিউ সমর্থিত সংস্করণ লাগবে।' : 'Enter the same password on both devices; it is not sent. Receiving a new transfer requires a version with restore previews.'}</p>
        {(['optical', 'fast'] as const).map(transport => <div key={transport} className="rounded-2xl border border-[var(--st-border-strong)] p-3.5 space-y-2">
          <h3 className="flex items-center gap-2 font-bold">{transport === 'optical' ? <QrCode size={18} /> : <Radio size={18} />}{transport === 'optical' ? (bn ? 'অপটিক্যাল QR' : 'Optical QR') : (bn ? 'ফাস্ট ট্রান্সফার' : 'Fast Transfer')}</h3>
          <p className="st-cloud-sub">{transport === 'optical'
            ? (bn ? 'QR ফ্রেমেই এনক্রিপ্টেড ডেটা থাকে। অ্যাপ খোলা থাকলে ইন্টারনেট প্রয়োজন নেই।' : 'The QR frames carry the encrypted data. No internet is needed once the app is loaded.')
            : (bn ? 'ইন্টারনেটে পাবলিক সার্ভিস দিয়ে ডিভাইস খোঁজে। সরাসরি সংযোগ হলেই ডেটা যায়। রিলে নেই; কিছু নেটওয়ার্কে অপটিক্যাল QR লাগবে।' : 'Uses public internet signaling and STUN to find the other device. Data needs a direct connection; there is no relay. Use optical QR if your network blocks it.')}</p>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="btn-primary" onClick={() => choose(transport, true)}>{bn ? 'পাঠান' : 'Send'}</button>
            <button type="button" className="btn-ghost" onClick={() => choose(transport, false)}>{bn ? 'স্ক্যান করে নিন' : 'Scan to Receive'}</button>
          </div>
        </div>)}
        <button type="button" onClick={() => fileRef.current?.click()} className="btn-ghost flex items-center gap-2"><FileText size={17} />{bn ? 'ব্যাকআপ ফাইলের প্রিভিউ' : 'Preview Backup File'}</button>
        <p className="st-cloud-sub">{bn ? 'সাধারণ JSON-এ পাসওয়ার্ড লাগে না। এনক্রিপ্টেড ফাইলের জন্য উপরে মূল পাসওয়ার্ড লিখুন।' : 'Plain JSON needs no password. For an encrypted file, enter its original password above.'}</p>
        <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={e => { void readFile(e.target.files?.[0]); e.target.value = '' }} />
      </>}
      {step === 'select' && <>
        <h3 className="font-bold">{bn ? 'পাঠানোর অংশ বেছে নিন' : 'Select Sections to Send'}</h3>
        <p className="st-cloud-sub">{bn ? 'শুধু নির্বাচিত অংশ যাবে। ডিভাইসের লক, অ্যাকাউন্ট, পাসওয়ার্ড নোট, অবস্থান ও নির্ধারিত ডিভাইস অ্যালার্ম পাঠানো হয় না।' : 'Only checked sections are sent. Device locks, account access, password notes, location and scheduled device alerts are excluded.'}</p>
        <div className="rounded-xl border border-[var(--st-border)] divide-y divide-[var(--st-border)]">
          {sections.map(key => <label key={key} className="flex items-center gap-3 p-2.5"><input type="checkbox" checked={!!selected[key]} onChange={() => setSelected(current => ({ ...current, [key]: !current[key] }))} />{sectionNames[key][bn ? 1 : 0]}</label>)}
        </div>
        <button type="button" className="btn-primary w-full" disabled={!Object.values(selected).some(Boolean)} onClick={send}>{bn ? 'নির্বাচিত অংশ এনক্রিপ্ট করে পাঠান' : 'Encrypt and Send Selected Sections'}</button>
      </>}
      {(step === 'prepare' || step === 'read') && <p role="status" className="flex gap-2"><Loader2 size={18} className="animate-spin" />{step === 'prepare' ? (bn ? 'নির্বাচিত অংশ এনক্রিপ্ট হচ্ছে…' : 'Encrypting selected sections...') : (bn ? 'যাচাই হচ্ছে। এখনও কিছু লেখা হয়নি।' : 'Checking the snapshot. Nothing has been applied.')}</p>}
      {step === 'scan' && <>
        <p>{mode === 'optical' ? (bn ? 'অন্য ডিভাইসের সব অপটিক্যাল ফ্রেম স্ক্যান করুন।' : 'Scan all optical frames from the other device.') : (bn ? 'অন্য ডিভাইসের ফাস্ট ট্রান্সফার QR স্ক্যান করুন।' : 'Scan the Fast Transfer connection code from the other device.')}</p>
        <video ref={videoRef} className="w-full aspect-square rounded-xl bg-black object-cover" muted playsInline autoPlay />
        <p role="status">{progress}</p>
      </>}
      {step === 'connect' && <p role="status">{progress ? `${bn ? 'ডেটা ট্রান্সফার' : 'Transferring bytes'}: ${progress}` : handshake ? (bn ? 'অন্য ডিভাইসের ফাস্ট স্ক্যানার দিয়ে এই QR স্ক্যান করুন।' : 'Use the Fast scanner on the receiving device to scan this code.') : (bn ? 'সরাসরি সংযোগ হচ্ছে…' : 'Connecting the devices...')}</p>}
      {qrText && qrImage && <Image unoptimized src={qrImage} width={480} height={480} alt={mode === 'optical' ? 'Encrypted optical frame' : 'Fast Transfer connection code'} className="mx-auto block h-auto w-full max-w-[360px] rounded-xl" style={{ imageRendering: 'pixelated' }} />}
      {step === 'frames' && <>
        <p className="text-center" role="status">{bn ? 'ফ্রেম' : 'Frame'} {frame + 1} / {frames.length}</p>
        {frames.length > 1 && <div className="flex justify-between gap-2">
          <button type="button" className="btn-ghost" onClick={() => { setPlaying(false); setFrame(i => (i + frames.length - 1) % frames.length) }}>{bn ? 'আগের' : 'Previous'}</button>
          <button type="button" className="btn-ghost" onClick={() => setPlaying(v => !v)}>{playing ? (bn ? 'থামান' : 'Pause') : (bn ? 'চালান' : 'Play')}</button>
          <button type="button" className="btn-ghost" onClick={() => { setPlaying(false); setFrame(i => (i + 1) % frames.length) }}>{bn ? 'পরের' : 'Next'}</button>
        </div>}
        <p className="st-cloud-sub">{bn ? 'গ্রহণকারী সব ফ্রেম স্ক্যান করে প্রিভিউ দেখে রিস্টোর নিশ্চিত করবেন।' : 'The recipient must scan every frame, review the preview and confirm on their device.'}</p>
      </>}
      {step === 'sent' && <p role="status">{bn ? 'এনক্রিপ্টেড ডেটা পাঠানো হয়েছে। অপর ডিভাইসে প্রিভিউ দেখে নিশ্চিত না করা পর্যন্ত কিছু রিস্টোর হবে না।' : 'Encrypted data sent. This does not mean it was restored. The recipient must review and confirm on their device.'}</p>}
      {step === 'review' && review && <RestoreReviewPanel review={review} busy={applying} onConfirm={apply} onCancel={cancel} />}
      {step !== 'home' && step !== 'review' && <button type="button" data-back-dismiss className="btn-ghost w-full" onClick={cancel}>{step === 'sent' || step === 'failed' ? (bn ? 'ফিরে যান' : 'Back') : (bn ? 'বাতিল' : 'Cancel')}</button>}
    </div>
  </Modal>
}
