'use client'

import dynamic from 'next/dynamic'
import { useState } from 'react'
import { Command, Mic } from 'lucide-react'
import SafeRender from '@/components/shared/SafeRender'

const CommandPanel = dynamic(() => import('./CommandPanel'), { ssr: false })

export default function CommandLauncher({ bn }: { bn: boolean }) {
  const [entry, setEntry] = useState<'text' | 'voice' | null>(null)
  return <>
    <div className="rhythm-command-launchers">
      <button type="button" className="rhythm-command-launch" onClick={() => setEntry('text')} aria-haspopup="dialog" aria-expanded={entry === 'text'}>
        <Command size={17} aria-hidden="true" />{bn ? 'কমান্ড' : 'Command'}
      </button>
      <button type="button" className="rhythm-command-launch rhythm-command-voice" onClick={() => setEntry('voice')} aria-haspopup="dialog" aria-expanded={entry === 'voice'}
        aria-label={bn ? 'ভয়েস কমান্ড' : 'Voice command'}><Mic size={17} aria-hidden="true" />{bn ? 'ভয়েস' : 'Voice'}</button>
    </div>
    {entry && <SafeRender name="Commands" fallback={<button type="button" className="rhythm-command-launch" onClick={() => setEntry(null)}>
      {bn ? 'কমান্ড বন্ধ করুন' : 'Close command panel'}
    </button>}><CommandPanel bn={bn} initialInput={entry} onDismiss={() => setEntry(null)} /></SafeRender>}
  </>
}
