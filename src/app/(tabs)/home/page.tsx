'use client'

import { Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import { usePathname, useSearchParams } from 'next/navigation'
import { HeartPulse, NotebookPen, Scale } from 'lucide-react'
import HomeTabs, { homePanels, type HomeSubTab } from '@/features/home/components/HomeTabs'
import DashboardView from '@/features/home/components/DashboardView'
import { useSettingsStore } from '@/features/settings/store/settingsStore'
import TabErrorBoundary from '@/components/shared/TabErrorBoundary'
import '@/features/home/today.css'
import '@/features/home/today-dayline.css'
import '@/features/home/personal-tools.css'
import '@/features/setup/setup.css'

function PanelLoading() {
  const bn = useSettingsStore((s) => s.language === 'bn')
  return <p className="today-loading" role="status">{bn ? 'খোলা হচ্ছে…' : 'Loading…'}</p>
}

const NotesList = dynamic(() => import('@/features/home/components/HomeNotesPanel'), { loading: PanelLoading })
const BMICalculator = dynamic(() => import('@/features/health/components/BMICalculator'), { loading: PanelLoading })
const ZakatWizard = dynamic(() => import('@/features/zakat/components/ZakatWizard'), { loading: PanelLoading })

const toolIntroductions = {
  notes: {
    icon: NotebookPen,
    en: ['Notebook', 'A place to keep the ideas, links, and images you want to find again.'],
    bn: ['নোটবুক', 'ভাবনা, লিংক আর ছবি এক জায়গায় রাখুন, পরে সহজে খুঁজে নিন।'],
  },
  health: {
    icon: HeartPulse,
    en: ['Measurements', 'Check your BMI and keep a record of your measurements over time.'],
    bn: ['শরীরের পরিমাপ', 'বিএমআই দেখুন আর সময়ের সঙ্গে আপনার পরিমাপের রেকর্ড রাখুন।'],
  },
  zakat: {
    icon: Scale,
    en: ['Guided estimate', 'Review your nisab, assets, and liabilities before estimating your zakat.'],
    bn: ['ধাপে ধাপে হিসাব', 'নিসাব, সম্পদ ও দায় দেখে আপনার যাকাতের আনুমানিক হিসাব করুন।'],
  },
}

function ToolIntro({ tool, bn }: { tool: Exclude<HomeSubTab, 'dashboard'>; bn: boolean }) {
  const { icon: Icon } = toolIntroductions[tool]
  const lang = bn ? 'bn' : 'en'
  const [label, description] = toolIntroductions[tool][lang]
  return (
    <header className="tool-hero">
      <svg viewBox="0 0 320 176" className="tool-hero-etching" aria-hidden="true" focusable="false">
        {tool === 'notes' && <>
          <rect className="tool-etch-fill" x="112" y="29" width="134" height="118" rx="24" transform="rotate(-16 179 88)" />
          <rect className="tool-etch-fill" x="142" y="28" width="134" height="118" rx="24" transform="rotate(12 209 87)" />
          <rect className="tool-etch-front" x="126" y="25" width="144" height="124" rx="24" />
          <path d="M151 58h67m-67 18h91m-91 18h91m-91 18h47M240 113l12 12m-9-16 12 12" />
          <path className="tool-etch-glint" d="M148 26h40m-60 25v23m111 73h9a21 21 0 0 0 21-21v-10" />
        </>}
        {tool === 'health' && <>
          <circle className="tool-etch-fill" cx="206" cy="91" r="79" />
          <circle className="tool-etch-front" cx="206" cy="91" r="60" />
          <circle cx="206" cy="91" r="70" strokeDasharray="2 7" />
          <path d="M104 94h56l14-22 16 37 18-56 16 41h70" strokeWidth="2.1" />
          <path className="tool-etch-glint" d="M157 57a60 60 0 0 1 59-25m32 19a60 60 0 0 1 17 35" />
        </>}
        {tool === 'zakat' && <>
          <path className="tool-etch-fill" d="m207 6 31 42 52 7-18 49 18 49-52 7-31 42-31-42-52-7 18-49-18-49 52-7Z" transform="translate(0 -14)" />
          <rect className="tool-etch-front" x="149" y="32" width="116" height="116" rx="17" transform="rotate(45 207 90)" />
          <rect x="149" y="32" width="116" height="116" rx="17" />
          <circle cx="207" cy="90" r="38" />
          <path d="M207 67v45m-19 0h38m-42-34h46m-35 0-12 21h24l-12-21Zm24 0-12 21h24l-12-21Z" />
          <path className="tool-etch-glint" d="M172 33h37m44 0a16 16 0 0 1 11 14v19" />
        </>}
      </svg>
      <div className="tool-hero-copy">
        <p className="tool-overline"><Icon size={15} aria-hidden="true" />{label}</p>
        <h1 tabIndex={-1}>{homePanels[tool][lang]}</h1>
        <p className="tool-hero-description">{description}</p>
      </div>
    </header>
  )
}

function DraftPanel({ active, children }: { active: boolean; children: React.ReactNode }) {
  const [visited, setVisited] = useState(active)
  useEffect(() => { if (active) setVisited(true) }, [active])
  if (!active && !visited) return null
  return <div className="home-draft-panel" hidden={!active}>{children}</div>
}

function HomeWorkspace() {
  const params = useSearchParams()
  const path = usePathname() === '/' ? '/' : '/home/'
  const panel = params.get('panel')
  const active: HomeSubTab = panel === 'notes' || panel === 'health' || panel === 'zakat' ? panel : 'dashboard'
  const bn = useSettingsStore((s) => s.language === 'bn')
  const workspace = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    workspace.current?.closest('.shell-content')?.scrollTo({ top: 0 })
  }, [active])
  return (
    <div className="home-root" ref={workspace} data-dayline={active === 'dashboard' || undefined} data-tool={active === 'dashboard' ? undefined : active}>
      <div className="today-sheet">
        <HomeTabs active={active} path={path} bn={bn} />
        {active !== 'dashboard' && <ToolIntro key={active} tool={active} bn={bn} />}
        {active === 'dashboard' && <DashboardView bn={bn} path={path} />}
        <DraftPanel active={active === 'notes'}>
          <TabErrorBoundary fallbackTitle={bn ? 'নোট খোলা যায়নি' : 'Notes unavailable'}>
            <NotesList active={active === 'notes'} initialAction={active === 'notes' && params.get('action') === 'add' ? 'add' : null} initialNoteId={active === 'notes' ? params.get('note') : null} />
          </TabErrorBoundary>
        </DraftPanel>
        <DraftPanel active={active === 'health'}>
          <TabErrorBoundary fallbackTitle={bn ? 'স্বাস্থ্যের হিসাব খোলা যায়নি' : 'Health unavailable'}><BMICalculator /></TabErrorBoundary>
        </DraftPanel>
        <DraftPanel active={active === 'zakat'}>
          <TabErrorBoundary fallbackTitle={bn ? 'যাকাতের হিসাব খোলা যায়নি' : 'Zakat unavailable'}><ZakatWizard active={active === 'zakat'} /></TabErrorBoundary>
        </DraftPanel>
      </div>
    </div>
  )
}

export default function HomePage() {
  return <Suspense fallback={<PanelLoading />}><HomeWorkspace /></Suspense>
}
