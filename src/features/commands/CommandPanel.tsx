'use client'

import { useId, useLayoutEffect, useEffect, useRef, useState, type FormEvent } from 'react'
import { Capacitor } from '@capacitor/core'
import { ArrowRight, Check, Command, Keyboard, Mic, Settings2, X } from 'lucide-react'
import { cancelCommandVoice, commandVoiceAvailability, listenForCommandVoice, openCommandVoiceSettings, recognizeCommandVoice, type CommandVoiceMode, type CommandVoicePhase } from '@/lib/native/commandVoice'
import { generateId } from '@/lib/utils/helpers'
import { parseCommand } from './parseCommand'
import IncomeCommandReview from './IncomeCommandReview'
import SpamCommandReview from './SpamCommandReview'
import './commands.css'

type ParsedCommand = Extract<ReturnType<typeof parseCommand>, { ok: true }>['command']
type VoicePhase = 'idle' | 'stopping' | CommandVoicePhase

export default function CommandPanel({ bn, initialInput, onDismiss }: { bn: boolean; initialInput: 'text' | 'voice'; onDismiss: () => void }) {
  const t = (en: string, bengali: string) => bn ? bengali : en
  const titleId = useId(), textId = useId(), hintId = useId(), voiceId = useId()
  const android = Capacitor.getPlatform() === 'android'
  const [input, setInput] = useState('')
  const [method, setMethod] = useState(initialInput)
  const [command, setCommand] = useState<ParsedCommand | null>(null)
  const [applied, setApplied] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [voice, setVoice] = useState<Awaited<ReturnType<typeof commandVoiceAvailability>> | null>(null)
  const [voiceLanguage, setVoiceLanguage] = useState<'bn' | 'en'>(bn ? 'bn' : 'en')
  const [phase, setPhase] = useState<VoicePhase>('idle')
  const [transcribed, setTranscribed] = useState(false)
  const [voiceIssue, setVoiceIssue] = useState<'permission-denied' | 'unavailable' | null>(null)
  const request = useRef<string | null>(null)
  const cancelling = useRef(false)
  const mounted = useRef(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const header = useRef<HTMLElement>(null)
  const close = useRef<HTMLButtonElement>(null)
  const voiceTab = useRef<HTMLButtonElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const refocus = useRef(false)
  const voiceBusy = phase !== 'idle'

  useLayoutEffect(() => {
    const node = dialog.current
    if (!node) return
    mounted.current = true
    const restore = document.activeElement
    const view = window.visualViewport
    const measure = () => {
      const height = view?.height ?? innerHeight, top = view?.offsetTop ?? 0
      const width = view?.width ?? innerWidth, left = view?.offsetLeft ?? 0
      node.style.setProperty('--cmd-view-height', `${height}px`)
      node.style.setProperty('--cmd-view-top', `${top}px`)
      node.style.setProperty('--cmd-view-bottom', `${Math.max(0, innerHeight - height - top)}px`)
      node.style.setProperty('--cmd-view-width', `${width}px`)
      node.style.setProperty('--cmd-view-left', `${left}px`)
      node.style.setProperty('--cmd-view-right', `${Math.max(0, innerWidth - width - left)}px`)
      node.toggleAttribute('data-compact', height < 480)
    }
    measure()
    node.showModal()
    const focus = initialInput === 'voice' ? voiceTab.current : android ? close.current : field.current
    focus?.focus({ preventScroll: true })
    const heading = header.current
    const measureHeading = () => { if (heading) node.style.setProperty('--cmd-head-height', `${Math.ceil(heading.getBoundingClientRect().height)}px`) }
    measureHeading()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measureHeading)
    if (heading) observer?.observe(heading, { box: 'border-box' })
    view?.addEventListener('resize', measure)
    view?.addEventListener('scroll', measure)
    window.addEventListener('resize', measure)
    return () => {
      mounted.current = false
      observer?.disconnect()
      view?.removeEventListener('resize', measure)
      view?.removeEventListener('scroll', measure)
      window.removeEventListener('resize', measure)
      if (request.current) { request.current = null; void cancelCommandVoice().catch(() => {}) }
      if (node.open) node.close()
      queueMicrotask(() => {
        if (!document.querySelector('dialog[open]') && document.activeElement === document.body && restore instanceof HTMLElement && restore.isConnected) restore.focus({ preventScroll: true })
      })
    }
  }, [android, initialInput])

  useEffect(() => {
    let active = true
    let revision = 0
    let subscription: Awaited<ReturnType<typeof listenForCommandVoice>>
    const refresh = () => {
      if (document.hidden) return
      const version = ++revision
      void commandVoiceAvailability().then(result => { if (active && version === revision) setVoice(result) })
    }
    void listenForCommandVoice(event => {
      if (active && event.requestId === request.current) setPhase(event.phase)
    }).then(handle => {
      if (active) subscription = handle
      else void handle?.remove().catch(() => {})
    })
    refresh()
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      active = false
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('focus', refresh)
      void subscription?.remove().catch(() => {})
    }
  }, [])

  useLayoutEffect(() => {
    if (!command && refocus.current) {
      refocus.current = false
      field.current?.focus()
    }
  }, [command])

  function editInput(value: string) { setInput(value); setError(''); setNotice('') }

  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (request.current || cancelling.current) return
    const result = parseCommand(input)
    if (!result.ok) {
      const messages = {
        empty: t('Write or speak a command first.', 'আগে একটি কমান্ড লিখুন বা বলুন।'),
        unsupported: t('Try one income entry or one Spam cleanup. No action was taken.', 'একটি আয় বা Spam পরিষ্কারের কমান্ড দিন। কোনো কাজ করা হয়নি।'),
        ambiguous: t('This could mean more than one action. Write one clear command at a time.', 'একাধিক কাজ বোঝা যাচ্ছে। একবারে একটি স্পষ্ট কমান্ড লিখুন।'),
        amount: t('Use one clear amount, for example 1,000 taka.', 'একটি স্পষ্ট পরিমাণ লিখুন, যেমন ১,০০০ টাকা।'),
        date: t('Use today, yesterday or an exact date.', 'আজ, গতকাল বা নির্দিষ্ট তারিখ লিখুন।'),
        currency: t('Use one currency. No conversion will be applied.', 'একটি মুদ্রা লিখুন। মুদ্রা রূপান্তর হবে না।'),
      }
      setError(messages[result.reason] ?? messages.unsupported)
      return
    }
    setError(''); setNotice(''); setApplied(false); setCommand(result.command)
    dialog.current?.scrollTo({ top: 0 })
  }

  function compose(clear = false) {
    if (clear) { setInput(''); setTranscribed(false) }
    setError(''); setNotice(''); setApplied(false); refocus.current = true; setCommand(null)
    dialog.current?.scrollTo({ top: 0 })
  }

  async function speak(mode: CommandVoiceMode) {
    if (request.current || cancelling.current || command) return
    const ticket = generateId(); request.current = ticket
    setError(''); setNotice(''); setTranscribed(false); setVoiceIssue(null)
    setPhase(mode === 'system' ? 'system' : 'starting')
    const result = await recognizeCommandVoice(voiceLanguage, mode, ticket)
    if (request.current !== ticket || !mounted.current) return
    request.current = null; setPhase('idle')
    if (result.status === 'ok') {
      setInput(result.text)
      setTranscribed(true)
      setNotice(t('Check what was heard, then tap Review command. Nothing has been saved.', 'যা শোনা হয়েছে তা মিলিয়ে দেখে যাচাই করুন। এখনও কিছু সেভ হয়নি।'))
    } else if (result.status !== 'cancelled') {
      if (result.status === 'permission-denied' || result.status === 'unavailable') setVoiceIssue(result.status)
      setError(result.status === 'permission-denied'
        ? t('Microphone permission was not granted. You can still type.', 'মাইকের অনুমতি পাওয়া যায়নি। লিখে কমান্ড দিতে পারবেন।')
        : result.status === 'unavailable'
          ? t('Speech recognition is unavailable for this language or device. Type instead or use Android voice if shown below.', 'এই ভাষা বা ডিভাইসে ভয়েস চালু নেই। লিখুন অথবা নিচে Android ভয়েস থাকলে ব্যবহার করুন।')
          : t('No clear speech was received. Try again or type your command.', 'কথা স্পষ্ট শোনা যায়নি। আবার বলুন অথবা লিখুন।'))
    } else setNotice(t('Voice input ended. No command was sent.', 'ভয়েস ইনপুট শেষ হয়েছে। কোনো কমান্ড পাঠানো হয়নি।'))
  }

  async function stopListening() {
    if (!request.current || cancelling.current) return
    request.current = null; cancelling.current = true
    setPhase('stopping')
    await cancelCommandVoice().catch(() => {})
    cancelling.current = false
    if (mounted.current) {
      setPhase('idle')
      setNotice(t('Voice stopped. No command was sent.', 'শোনা বন্ধ হয়েছে। কোনো কমান্ড পাঠানো হয়নি।'))
    }
  }

  async function settings(target: 'microphone' | 'voice') {
    const opened = await openCommandVoiceSettings(target)
    if (!opened && mounted.current) setNotice(target === 'microphone'
      ? t('Allow Microphone in Android Settings → Apps → SelfSync → Permissions.', 'Android Settings → Apps → SelfSync → Permissions থেকে মাইকের অনুমতি দিন।')
      : t('Open Android keyboard settings and enable voice typing if your keyboard supports it.', 'Android-এর কিবোর্ড সেটিংসে ভয়েস টাইপিং সমর্থিত হলে চালু করুন।'))
  }

  const systemVoice = <div className="cmd-system-voice">
    <p>{t('Your phone’s speech service may process audio online according to its settings. SelfSync receives only the transcript.', 'ফোনের সেটিংস অনুযায়ী Android ভয়েস সেবা অনলাইনে অডিও প্রক্রিয়া করতে পারে। SelfSync শুধু শোনা লেখাটি পায়।')}</p>
    <button type="button" className={`cmd-button${voice?.onDevice ? '' : ' cmd-primary'}`} disabled={voiceBusy} onClick={() => void speak('system')}>
      <Mic size={17} aria-hidden="true" />{t('Use Android voice', 'Android ভয়েস ব্যবহার করুন')}
    </button>
  </div>
  const examples = [t('Add 1,000 taka income today', 'আজকে ১,০০০ টাকা আয় যোগ করো'), t('Clean my spam folder', 'আমার স্প্যাম ফোল্ডার পরিষ্কার করো')]
  const voiceTitle = phase === 'starting' ? t('Preparing microphone…', 'মাইক প্রস্তুত হচ্ছে…')
    : phase === 'permission' ? t('Waiting for microphone permission…', 'মাইকের অনুমতির অপেক্ষায়…')
    : phase === 'listening' ? t('Listening…', 'শুনছি…')
    : phase === 'processing' ? t('Processing speech…', 'কথা থেকে লেখা তৈরি হচ্ছে…')
    : phase === 'system' ? t('Waiting for Android voice…', 'Android ভয়েসের অপেক্ষায়…')
    : phase === 'stopping' ? t('Stopping voice input…', 'শোনা বন্ধ হচ্ছে…')
    : transcribed ? t('Transcript ready', 'শোনা লেখা প্রস্তুত')
    : !voice ? t('Checking voice availability…', 'ভয়েস সুবিধা যাচাই হচ্ছে…')
    : voiceIssue === 'permission-denied' ? t('Microphone permission needed', 'মাইকের অনুমতি প্রয়োজন')
    : voiceIssue === 'unavailable' ? t('This voice method is unavailable', 'এই ভয়েস পদ্ধতিটি পাওয়া যাচ্ছে না')
    : voice.onDevice || voice.system ? t('Voice is ready', 'ভয়েস প্রস্তুত') : t('Use your keyboard microphone', 'কিবোর্ডের মাইক ব্যবহার করুন')
  const step = applied ? 2 : command ? 1 : 0

  return <dialog ref={dialog} className="command-panel" aria-modal="true" aria-labelledby={titleId}
    onCancel={event => { event.preventDefault(); onDismiss() }}
    onKeyDown={event => {
      if (event.key !== 'Tab' || event.defaultPrevented) return
      const controls = [...event.currentTarget.querySelectorAll<HTMLElement>('button, a[href], input, textarea, select, summary')]
        .filter(element => element.tabIndex >= 0 && !element.matches(':disabled') && !element.closest('[hidden], [inert]') && element.getClientRects().length)
      const first = controls[0], last = controls.at(-1), focused = document.activeElement
      if (event.shiftKey && (focused === first || !controls.includes(focused as HTMLElement))) { event.preventDefault(); last?.focus() }
      else if (!event.shiftKey && focused === last) { event.preventDefault(); first?.focus() }
    }}>
    <header ref={header} className="cmd-header">
      <span className="cmd-mark" aria-hidden="true"><Command size={22} /></span>
      <div><h2 id={titleId}>{t('Command', 'কমান্ড')}</h2><p>{t('Write or speak. Review before any change.', 'লিখুন বা বলুন। বদলানোর আগে যাচাই করুন।')}</p></div>
      <button ref={close} type="button" data-back-dismiss className="cmd-button cmd-icon" onClick={onDismiss} aria-label={t('Close command', 'কমান্ড বন্ধ করুন')}><X size={19} aria-hidden="true" /></button>
    </header>
    <ol className="cmd-workflow" aria-label={t('Command progress', 'কমান্ডের অগ্রগতি')}>
      {[t('Input', 'ইনপুট'), t('Review', 'যাচাই'), t('Result', 'ফলাফল')].map((label, index) => <li key={label}
        data-state={index < step ? 'complete' : index === step ? 'current' : 'waiting'} aria-current={index === step ? 'step' : undefined}>
        <span aria-hidden="true">{index < step || (index === 2 && applied) ? <Check size={13} /> : index + 1}</span>{label}
      </li>)}
    </ol>

    {!command ? <div className="cmd-body cmd-stage">
      <div className="cmd-input-method" role="group" aria-label={t('Input method', 'ইনপুট পদ্ধতি')}>
        <button type="button" className="cmd-button" disabled={voiceBusy} aria-pressed={method === 'text'} onClick={() => setMethod('text')}>
          <Keyboard size={17} aria-hidden="true" />{t('Type', 'লিখুন')}</button>
        <button ref={voiceTab} type="button" className="cmd-button" disabled={voiceBusy} aria-pressed={method === 'voice'} onClick={() => setMethod('voice')}>
          <Mic size={17} aria-hidden="true" />{t('Voice', 'ভয়েস')}</button>
      </div>
      {method === 'voice' && <section className="cmd-voice" data-phase={phase} aria-label={t('Voice input', 'ভয়েস ইনপুট')}>
        <div className="cmd-voice-heading">
          <span className="cmd-voice-orb" aria-hidden="true">{transcribed && phase === 'idle' ? <Check size={22} /> : <Mic size={22} />}</span>
          <div className="cmd-voice-status" role="status" aria-atomic="true"><strong>{voiceTitle}</strong><p className="cmd-muted">
            {phase === 'listening' ? t('Speak one command, then pause.', 'একটি কমান্ড বলে থামুন।')
              : phase === 'system' ? t('Use the Android voice dialog to speak or cancel.', 'বলতে বা বাতিল করতে Android-এর ভয়েস ডায়ালগ ব্যবহার করুন।')
              : transcribed && !voiceBusy ? t('Read or edit the transcript below before reviewing.', 'যাচাইয়ের আগে নিচের লেখা মিলিয়ে দেখুন।')
              : t('The microphone only starts when you tap a listening button.', 'শোনার বাটনে চাপলেই শুধু মাইক চালু হয়।')}</p></div>
          {phase === 'listening' && <span className="cmd-voice-wave" aria-hidden="true"><i /><i /><i /><i /></span>}
        </div>
        {voiceBusy ? (phase !== 'stopping' && <button type="button" className="cmd-button" onClick={() => void stopListening()}>{t('Cancel voice', 'ভয়েস বাতিল করুন')}</button>) : <>
          {(voice?.onDevice || voice?.system) && <div className="cmd-voice-language"><label htmlFor={voiceId}>{t('Speech language', 'কথার ভাষা')}</label>
            <select id={voiceId} className="cmd-field" value={voiceLanguage} onChange={event => setVoiceLanguage(event.target.value === 'bn' ? 'bn' : 'en')}>
              <option value="bn" lang="bn">বাংলা</option><option value="en" lang="en">English</option>
            </select>
          </div>}
          {voice?.onDevice && <button type="button" className="cmd-button cmd-primary" onClick={() => void speak('on-device')}>
            <Mic size={18} aria-hidden="true" />{t('Start listening', 'শোনা শুরু করুন')}</button>}
          {voice?.system && (voice.onDevice ? <details><summary>{t('Other voice option', 'অন্য ভয়েস পদ্ধতি')}</summary>{systemVoice}</details> : systemVoice)}
          {voiceIssue === 'permission-denied' && android && <button type="button" className="cmd-button" onClick={() => void settings('microphone')}>
            <Settings2 size={16} aria-hidden="true" />{t('Microphone settings', 'মাইকের সেটিংস')}</button>}
          {voice && ((!voice.onDevice && !voice.system) || voiceIssue === 'unavailable') && <div className="cmd-stack">
            <p className="cmd-muted">{t('You can also tap the microphone on your keyboard, or type below.', 'কিবোর্ডের মাইকও ব্যবহার করতে পারেন, অথবা নিচে লিখুন।')}</p>
            <div className="cmd-examples">
              <button type="button" className="cmd-button" onClick={() => field.current?.focus()}><Keyboard size={17} aria-hidden="true" />{t('Open keyboard', 'কিবোর্ড খুলুন')}</button>
              {android && <button type="button" className="cmd-button" onClick={() => void settings('voice')}><Settings2 size={17} aria-hidden="true" />{t('Voice settings', 'ভয়েস সেটিংস')}</button>}
            </div>
          </div>}
        </>}
        {error && <p role="alert" className="cmd-feedback">{error}</p>}
      </section>}
      <form className="cmd-stack" onSubmit={review}>
        <label className="cmd-field-label" htmlFor={textId}>{t('Command text', 'কমান্ড লিখুন')}</label>
        <textarea id={textId} ref={field} value={input} onChange={event => editInput(event.target.value)} rows={3} maxLength={400} autoComplete="off"
          className="cmd-field" aria-describedby={hintId} disabled={voiceBusy} placeholder={examples[0]} />
        <p className="cmd-muted" id={hintId}>{t('Income and Spam cleanup are supported. Commands are understood on this device, without an AI account.', 'আয় যোগ করা ও Spam পরিষ্কার করা যায়। কমান্ড বুঝতে AI অ্যাকাউন্ট লাগে না; এই ডিভাইসেই যাচাই হয়।')}</p>
        {method === 'text' && <div className="cmd-examples" aria-label={t('Examples', 'উদাহরণ')}>
          {examples.map(example => <button className="cmd-example" type="button" key={example} onClick={() => { editInput(example); field.current?.focus() }}>{example}</button>)}
        </div>}
        {method === 'text' && error && <p role="alert" className="cmd-feedback">{error}</p>}
        {notice && <p role="status" className="cmd-feedback">{notice}</p>}
        <button type="submit" className="cmd-button cmd-primary" disabled={voiceBusy}>
          {t('Review command', 'কমান্ড যাচাই করুন')}<ArrowRight size={16} aria-hidden="true" />
        </button>
      </form>
    </div> : command.kind === 'income'
      ? <IncomeCommandReview bn={bn} command={command} onEdit={() => compose()} onNext={() => compose(true)} onDismiss={onDismiss} onApplied={() => setApplied(true)} />
      : <SpamCommandReview bn={bn} email={command.email} onEdit={() => compose()} onDismiss={onDismiss} />}
  </dialog>
}
