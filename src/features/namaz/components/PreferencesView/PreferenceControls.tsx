import { useId } from 'react';
import type { LucideIcon } from 'lucide-react';

export function PreferenceHeading({ id, icon: Icon, title, description }: {
  id: string;
  icon: LucideIcon;
  title: string;
  description: string;
}) {
  return <header className="nprefs-card-head">
    <span className="nprefs-card-icon"><Icon size={19} aria-hidden="true" /></span>
    <div>
      <h2 id={id} className="prayer-title">{title}</h2>
      <p className="prayer-muted">{description}</p>
    </div>
  </header>;
}

export function PreferenceSwitch({ icon: Icon, label, description, checked, onChange, pending }: {
  icon: LucideIcon;
  label: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  pending?: boolean;
}) {
  const id = useId();
  return <label className="nprefs-switch-row" data-pending={pending || undefined}>
    <Icon size={17} aria-hidden="true" />
    <span className="nprefs-switch-copy">
      <strong id={`${id}-label`}>{label}</strong>
      <span id={`${id}-description`} className="prayer-muted">{description}</span>
    </span>
    <input type="checkbox" role="switch" className="nprefs-switch-input" checked={checked}
      aria-labelledby={`${id}-label`} aria-describedby={`${id}-description`}
      aria-disabled={pending || undefined} onChange={event => { if (!pending) onChange(event.target.checked); }} />
    <span className="nprefs-switch-track" aria-hidden="true" />
  </label>;
}

export function PreferenceChoices<T extends string>({ label, value, options, onChange, description, compact }: {
  label: string;
  value: T;
  options: readonly { value: T; label: string; icon?: LucideIcon }[];
  onChange: (value: T) => void;
  description?: string;
  compact?: boolean;
}) {
  const id = useId();
  return <fieldset className="nprefs-choice-set" aria-describedby={description ? id : undefined}>
    <legend>{label}</legend>
    <div className={compact ? 'nprefs-choices nprefs-choices-compact' : 'nprefs-choices'}>
      {options.map(({ value: option, label: text, icon: Icon }) => <label key={option} className="nprefs-choice">
        <input type="radio" name={id} value={option} checked={option === value} onChange={() => onChange(option)} />
        {Icon && <Icon size={15} aria-hidden="true" />}
        <span>{text}</span>
      </label>)}
    </div>
    {description && <p id={id} className="prayer-muted">{description}</p>}
  </fieldset>;
}
