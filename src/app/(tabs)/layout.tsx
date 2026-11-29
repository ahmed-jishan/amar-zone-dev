export default function TabsLayout({ children }: { children: React.ReactNode }) {
  // The root owns the lock and shell for both / and the tab routes.
  return <>{children}</>
}
