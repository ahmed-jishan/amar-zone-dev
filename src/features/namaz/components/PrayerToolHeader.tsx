import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

export default function PrayerToolHeader({ title, eyebrow, description, icon: Icon, action }: {
  title: string;
  eyebrow: string;
  description?: string;
  icon: LucideIcon;
  action?: ReactNode;
}) {
  return <header className="prayer-glass prayer-tool-hero">
    <div className="prayer-hero-copy">
      <p className="prayer-hero-kicker"><Icon size={17} aria-hidden="true" />{eyebrow}</p>
      <h1>{title}</h1>
      {description && <p className="prayer-hero-description">{description}</p>}
    </div>
    {action && <div className="prayer-hero-actions">{action}</div>}
  </header>;
}
