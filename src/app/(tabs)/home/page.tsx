'use client'

import { Suspense, useEffect, useState } from 'react'
import dynamic from 'next/dynamic'
import { usePathname, useSearchParams } from 'next/navigation'
import HomeTabs, { homePanels, type HomeSubTab } from '@/features/home/components/HomeTabs'
import DashboardView from '@/features/home/components/DashboardView'
import { useSettingsStore } from '@/features/settings/store/settingsStore'
import TabErrorBoundary from '@/components/shared/TabErrorBoundary'
import '@/features/home/today.css'
import '@/features/home/today-dayline.css'

function PanelLoading() {
  const bn = useSettingsStore((s) => s.language === 'bn')
  return <p className="today-loading" role="status">{bn ? 'খোলা হচ্ছে…' : 'Loading…'}</p>
}

const NotesList = dynamic(() => import('@/features/home/components/HomeNotesPanel'), { loading: PanelLoading })
const BMICalculator = dynamic(() => import('@/features/home/components/HomeHealthPanel'), { loading: PanelLoading })
const ZakatWizard = dynamic(() => import('@/features/zakat/components/ZakatWizard'), { loading: PanelLoading })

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
  const heading = homePanels[active][bn ? 'bn' : 'en']
  return (
    <div className="home-root" data-dayline={active === 'dashboard' || undefined}>
      <div className="today-sheet">
        <HomeTabs active={active} path={path} bn={bn} />
        {active !== 'dashboard' && <h1 className="today-heading">{heading}</h1>}
        {active === 'dashboard' && <DashboardView bn={bn} path={path} />}
        <DraftPanel active={active === 'notes'}>
          <TabErrorBoundary fallbackTitle={bn ? 'নোট খোলা যায়নি' : 'Notes unavailable'}>
            <NotesList initialAction={active === 'notes' && params.get('action') === 'add' ? 'add' : null} initialNoteId={active === 'notes' ? params.get('note') : null} />
          </TabErrorBoundary>
        </DraftPanel>
        <DraftPanel active={active === 'health'}>
          <TabErrorBoundary fallbackTitle={bn ? 'স্বাস্থ্যের হিসাব খোলা যায়নি' : 'Health unavailable'}><BMICalculator /></TabErrorBoundary>
        </DraftPanel>
        {active === 'zakat' && <TabErrorBoundary fallbackTitle={bn ? 'যাকাতের হিসাব খোলা যায়নি' : 'Zakat unavailable'}><ZakatWizard /></TabErrorBoundary>}
      </div>
    </div>
  )
}

export default function HomePage() {
  return <Suspense fallback={<PanelLoading />}><HomeWorkspace /></Suspense>
}
