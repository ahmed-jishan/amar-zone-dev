'use client';

import { useEffect, useId, useState, type FormEvent } from 'react';
import { ChevronDown, Plus } from 'lucide-react';
import { useTaskStore } from '@/lib/store/taskStore';
import { useSettingsStore } from '@/features/settings/store/settingsStore';
import { DurableStorageError } from '@/lib/store/durablePersist';
import { useLocalDay } from '../../hooks/useLocalDay';
import type { TaskCategory, TaskPriority } from '../../types';
import TaskDialog from '../TaskDialog/TaskDialog';
import { resolveQuickTask, taskCategories, taskPriorities, tomorrowFrom, type QuickTaskDraft } from './quickTaskDraft';

export default function QuickAddSheet({ onClose, onSaved }: { onClose: () => void; onSaved: (id: string) => void }) {
  const [draft, setDraft] = useState<QuickTaskDraft>({ text: '' });
  const [expanded, setExpanded] = useState(false);
  const [discard, setDiscard] = useState(false);
  const [failure, setFailure] = useState('');
  const form = useId();
  const settings = useId();
  const minutesError = useId();
  const day = useLocalDay();
  const bn = useSettingsStore(s => s.language === 'bn');
  const index = bn ? 1 : 0;
  const locale = bn ? 'bn-BD' : 'en-US';
  const nextDay = tomorrowFrom(day);
  const { fields, parsed, canSave, invalidMinutes } = resolveQuickTask(draft, day);
  const dirty = !!draft.text.trim() || Object.keys(draft).some(key => key !== 'text');
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  const update = (patch: Partial<QuickTaskDraft>) => { setDraft(current => ({ ...current, ...patch })); setFailure(''); };
  const dismiss = () => {
    if (discard) setDiscard(false);
    else if (dirty) setDiscard(true);
    else onClose();
  };
  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSave) return;
    try { onSaved(useTaskStore.getState().addTask(fields)); }
    catch (error) {
      setFailure(error instanceof DurableStorageError ? error.message : (bn ? 'কাজটি সেভ হয়নি। খসড়া এখানে আছে।' : 'Task not saved. Your draft is still here.'));
    }
  };

  return <TaskDialog title={discard ? (bn ? 'খসড়া বাদ দেবেন?' : 'Discard the task draft?') : (bn ? 'নতুন কাজ যোগ করুন' : 'Create new task')}
    subtitle={!discard ? (bn ? 'শিরোনাম দিন। দিন ও সময় চাইলে এখনই ঠিক করুন।' : 'Add a title, then set a date or estimate if you need one.') : undefined}
    kind={discard ? 'alert' : 'sheet'} initialFocus={discard ? '[data-task-cancel]' : '[data-quick-title]'} onDismiss={dismiss}
    footer={discard ? <>
      <button type="button" className="az-dialog-secondary" data-task-cancel onClick={() => setDiscard(false)}>{bn ? 'লেখা চালিয়ে যান' : 'Keep editing'}</button>
      <button type="button" className="az-dialog-danger" onClick={onClose}>{bn ? 'খসড়া বাদ দিন' : 'Discard draft'}</button>
    </> : <>
      <button type="button" className="az-dialog-secondary" onClick={dismiss}>{bn ? 'বাতিল' : 'Cancel'}</button>
      <button type="submit" form={form} className="az-dialog-primary" disabled={!canSave}><Plus size={18} aria-hidden="true" />{bn ? 'কাজ যোগ করুন' : 'Add Task'}</button>
    </>}>
    {discard ? <p className="az-dialog-detail">{bn ? 'সেভ না করা শিরোনাম ও অপশনগুলো হারিয়ে যাবে।' : 'The unsaved title and options will be lost.'}</p> : <form id={form} className="az-quick-form" onSubmit={save}>
      {failure && <p role="alert" className="az-dialog-error">{failure}</p>}
      <label className="az-dialog-field">{bn ? 'কাজের শিরোনাম' : 'Task title'}
        <input data-quick-title className="az-control az-quick-title" autoComplete="off" maxLength={180} required value={draft.text}
          placeholder={bn ? 'যেমন: বিল দিন আগামীকাল ১৫m #অর্থ' : 'e.g. Pay bill tomorrow 15m #finance'} onChange={event => update({ text: event.target.value })} />
      </label>
      <div className="az-quick-chips" aria-label={bn ? 'দ্রুত অপশন' : 'Quick options'}>
        <button type="button" className="az-control" aria-pressed={fields.dueDate === day} onClick={() => update({ dueDate: fields.dueDate === day ? '' : day })}>{bn ? 'আজ' : 'Today'}</button>
        <button type="button" className="az-control" aria-pressed={fields.dueDate === nextDay} onClick={() => update({ dueDate: fields.dueDate === nextDay ? '' : nextDay })}>{bn ? 'আগামীকাল' : 'Tomorrow'}</button>
        <button type="button" className="az-control" aria-pressed={fields.timeEstimate === 15} onClick={() => update({ minutes: fields.timeEstimate === 15 ? '' : '15' })}>{bn ? '১৫ মিনিট' : '15 min'}</button>
      </div>
      <div className="az-quick-options">
        <button type="button" className="az-control" aria-expanded={expanded} aria-controls={settings} onClick={() => setExpanded(!expanded)}>
          <ChevronDown size={17} aria-hidden="true" />{expanded ? (bn ? 'অপশন গুটান' : 'Less options') : (bn ? 'আরও অপশন' : 'More options')}
        </button>
        <label className="az-quick-literal"><input type="checkbox" checked={!!draft.literal} onChange={event => update({ literal: event.target.checked })} />{bn ? 'শিরোনাম যেমন লিখেছি তেমন রাখুন' : 'Keep title as typed'}</label>
      </div>
      <div id={settings} hidden={!expanded}>
        <div className="az-dialog-fields">
          <label className="az-dialog-field">{bn ? 'অগ্রাধিকার' : 'Priority'}<select className="az-control" value={fields.priority} onChange={event => update({ priority: event.target.value as TaskPriority })}>
            {Object.entries(taskPriorities).map(([key, names]) => <option key={key} value={key}>{names[index]}</option>)}
          </select></label>
          <label className="az-dialog-field">{bn ? 'বিভাগ' : 'Category'}<select className="az-control" value={fields.category} onChange={event => update({ category: event.target.value as TaskCategory })}>
            {Object.entries(taskCategories).map(([key, names]) => <option key={key} value={key}>{names[index]}</option>)}
          </select></label>
          <label className="az-dialog-field">{bn ? 'শেষ তারিখ' : 'Due date'}<input type="date" className="az-control" value={fields.dueDate || ''} onChange={event => update({ dueDate: event.target.value })} /></label>
          <label className="az-dialog-field">{bn ? 'আনুমানিক মিনিট' : 'Estimated minutes'}<input inputMode="numeric" className="az-control" value={draft.minutes ?? parsed.minutes ?? ''}
            aria-invalid={invalidMinutes || undefined} aria-describedby={invalidMinutes ? minutesError : undefined} onChange={event => update({ minutes: event.target.value })} /></label>
        </div>
        <label className="az-dialog-field mt-3">{bn ? 'ট্যাগ (কমা দিয়ে আলাদা করুন)' : 'Tags (comma separated)'}<input className="az-control" value={draft.tags ?? parsed.tags ?? ''} onChange={event => update({ tags: event.target.value })} /></label>
      </div>
      {invalidMinutes && <p id={minutesError} role="alert" className="az-dialog-error">{bn ? 'মিনিট ১ থেকে ১৪৪০-এর মধ্যে পূর্ণ সংখ্যা দিন।' : 'Enter a whole number between 1 and 1440 minutes.'}</p>}
      {fields.title && <div className="az-quick-review">
        <p>{bn ? 'যা সেভ হবে' : 'What will be saved'}</p>
        <strong dir="auto">{fields.title}</strong>
        <span>{[
          fields.dueDate ? new Date(`${fields.dueDate}T12:00:00`).toLocaleDateString(locale, { month: 'short', day: 'numeric', year: 'numeric' }) : (bn ? 'তারিখ নেই' : 'No due date'),
          taskPriorities[fields.priority][index], taskCategories[fields.category][index],
          fields.timeEstimate && `${fields.timeEstimate.toLocaleString(locale)} ${bn ? 'মিনিট' : 'min'}`,
          fields.tags?.map(tag => `#${tag}`).join(' '),
        ].filter(Boolean).join(' · ')}</span>
      </div>}
    </form>}
  </TaskDialog>;
}
