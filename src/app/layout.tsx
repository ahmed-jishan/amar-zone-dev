import type { Metadata, Viewport } from 'next'
import './globals.css'
import { storageRepairScript } from '@/lib/startup/storageRepairScript'
import TabsShell from '@/components/shared/TabsShell'

export const metadata: Metadata = {
  title: 'SelfSync',
  description: 'Your personal life management app',
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'SelfSync',
  },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#0f0f13',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="bn" suppressHydrationWarning className="dark">
      <head>
        <script dangerouslySetInnerHTML={{ __html: storageRepairScript }} />
      </head>
      <body>
        <TabsShell>{children}</TabsShell>
      </body>
    </html>
  )
}
