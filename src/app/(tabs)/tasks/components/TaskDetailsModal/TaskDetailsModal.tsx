'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Bell, Clock3, Trash2 } from 'lucide-react';
import { useHaptics } from '@/hooks/useHaptics';
import { useSettingsStore } from '@/features/settings/store/settingsStore';
import { DurableStorageError } from '@/lib/store/durablePersist';
import { useTaskStore } from '@/lib/store/taskStore';
import { generateId, localDayKey, offsetDay, todayISO } from '@/lib/utils/helpers';
import { CATEGORIES } from '../../constants/categories';
import { PRIORITIES } from '../../constants/priorities';
import type { Subtask, Task, TaskReminder } from '../../types';
import TaskDialog from '../TaskDialog/TaskDialog';
import { draftPatch, editDraft, editorValues, sameMailSource, sameTaskStatus, type EditorField, type TaskDetailsDraft } from './taskDetailsDraft';

const panels = [
  ['details', 'Details', 'বিস্তারিত'], ['subtasks', 'Subtasks', 'উপকাজ'], ['reminders', 'Reminders', 'রিমাইন্ডার'],
  ['sessions', 'Sessions', 'সেশন'], ['notes', 'Notes', 'নোট'],
] as const;
const statuses = {
  inbox: ['Inbox', 'ইনবক্স'], today: ['Today', 'আজ'], 'in-progress': ['In Progress', 'চলছে'], upcoming: ['Upcoming', 'আসন্ন'],
  completed: ['Completed', 'সম্পন্ন'], overdue: ['Overdue', 'সময় পেরিয়েছে'], archived: ['Archived', 'আর্কাইভে'],
} as const;
const repeats = { none: ['none', 'পুনরাবৃত্তি নেই'], daily: ['daily', 'প্রতিদিন'], weekly: ['weekly', 'প্রতি সপ্তাহে'], monthly: ['monthly', 'প্রতি মাসে'] } as const;
const priorityBn = { critical: 'জরুরি', high: 'উচ্চ', medium: 'মাঝারি', low: 'কম' };
const categoryBn = { work: 'কাজ', study: 'পড়াশোনা', health: 'স্বাস্থ্য', personal: 'ব্যক্তিগত', finance: 'অর্থ', prayer: 'নামাজ' };
const label = 'az-dialog-field';
const field = 'az-control w-full min-w-0 font-normal placeholder:text-[var(--az-text-3)]';
const card = 'min-w-0 rounded-xl border border-[var(--az-border)] bg-[var(--az-surface-2)] p-3';
const hint = 'az-dialog-detail';
const pair = 'az-dialog-fields';
const incompleteDate = '-';

type Panel = (typeof panels)[number][0];
type Exit = 'close' | 'done' | 'undo' | 'archive' | 'delete' | 'alerts' | 'mail';
type Review = { action: Exit; target: Task };
type EditorError = { text: string; field?: EditorField; conflict?: boolean };

interface Props {
  task: Task;
  onClose: () => void;
}

const wallTime = (at: Date) => `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
const choice = (selected: boolean) => `min-h-11 rounded-lg border px-3 text-sm font-semibold ${selected
  ? 'border-[var(--az-accent-border)] bg-[var(--az-accent-bg)] text-[var(--az-accent)]'
  : 'border-[var(--az-border)] bg-[var(--az-surface-2)] text-[var(--az-text-2)] hover:border-[var(--az-border-hover)]'}`;

export default function TaskDetailsModal({ task, onClose }: Props) {
  const bn = useSettingsStore((s) => s.language === 'bn');
  const blocked = useTaskStore((s) => !task.completed && !s.canComplete(task.id));
  const router = useRouter();
  const haptics = useHaptics();
  const id = useId();
  const tabId = (panel: Panel) => `${id}-${panel}`;
  const errorId = `${id}-error`;
  const t = (en: string, bangla: string) => bn ? bangla : en;
  const locale = bn ? 'bn-BD' : 'en-US';
  const displayDate = (value: string) => new Date(value).toLocaleString(locale, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const duration = (seconds: number) => t(`${Math.floor(seconds / 60)}m ${seconds % 60}s`,
    `${Math.floor(seconds / 60).toLocaleString(locale)} মিনিট ${(seconds % 60).toLocaleString(locale)} সেকেন্ড`);
  const mailHref = `/mail/?followUp=${encodeURIComponent(task.id)}`;

  const [draft, setDraft] = useState<TaskDetailsDraft>({});
  const [activePanel, setActivePanel] = useState<Panel>('details');
  const [review, setReview] = useState<Review | null>(null);
  const [error, setError] = useState<EditorError | null>(null);
  const [newSubtask, setNewSubtask] = useState('');
  const [reminderDate, setReminderDate] = useState(() => localDayKey(task.dueDate));
  const [reminderTime, setReminderTime] = useState('09:00');
  const [reminderMessage, setReminderMessage] = useState('');
  const [editingReminder, setEditingReminder] = useState<TaskReminder | null>(null);
  const reminderInput = useRef<HTMLInputElement>(null);
  const errorText = useRef<HTMLParagraphElement>(null);

  const dirty = Object.keys(draft).length > 0;
  const values = editorValues(task, draft);
  const subtasks = task.subtasks ?? [];
  const reminders = task.reminders;
  const activeTask = !task.completed && task.status !== 'archived';
  const getLatest = () => useTaskStore.getState().tasks.find((row) => row.id === task.id);
  const missingTask = t('This task is no longer available.', 'এই কাজটি আর পাওয়া যাচ্ছে না।');
  const dependencyWarning = t('Complete required tasks first.', 'আগে পূর্বশর্তের কাজগুলো সম্পন্ন করুন।');
  const activeReminderWarning = t('Reopen this task to add or edit reminders.', 'রিমাইন্ডার যোগ বা সম্পাদনা করতে কাজটি আবার খুলুন।');
  const reminderTimeWarning = t('Choose a future date and time that exists in your local time zone.', 'স্থানীয় সময় অনুযায়ী ভবিষ্যতের একটি বৈধ তারিখ ও সময় বেছে নিন।');
  const labels = {
    title: t('Title', 'শিরোনাম'), description: t('Description', 'বিবরণ'), priority: t('Priority', 'অগ্রাধিকার'),
    category: t('Category', 'বিভাগ'), status: t('Status', 'অবস্থা'), dueDate: t('Due date', 'শেষ তারিখ'),
    timeEstimate: t('Estimated minutes', 'আনুমানিক সময় (মিনিট)'), energyLevel: t('Energy level', 'শক্তির মাত্রা'),
    recurring: t('Repeat', 'পুনরাবৃত্তি'), tags: t('Tags', 'ট্যাগ'), notes: t('Notes', 'নোট'),
    mailLane: t('Follow-up lane', 'ফলো-আপ তালিকা'), unlinkMail: t('Conversation link', 'কথোপকথনের লিংক'),
  };

  useEffect(() => {
    if (!dirty) return;
    const protect = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', protect);
    return () => window.removeEventListener('beforeunload', protect);
  }, [dirty]);

  useEffect(() => { if (error) errorText.current?.focus(); }, [error]);

  function changeField<K extends EditorField>(key: K, value: (typeof values)[K]) {
    setDraft((previous) => editDraft(previous, task, key, value));
    setError(null);
  }

  function write(action: () => void) {
    try {
      action();
      setError(null);
      return true;
    } catch (error) {
      if (!(error instanceof DurableStorageError)) throw error;
      setError({ text: t(error.message, 'পরিবর্তন সংরক্ষিত হয়নি। ডিভাইসের স্টোরেজ পরীক্ষা করুন এবং আবার চেষ্টা করুন।') });
      return false;
    }
  }

  function save() {
    const latest = getLatest();
    if (!latest) { setError({ text: missingTask }); return; }
    const store = useTaskStore.getState();
    const result = draftPatch(draft, latest, store.canComplete(task.id));
    if ('issue' in result) {
      const { issue, field } = result;
      const text = issue === 'conflict'
        ? t(`${labels[field]} changed while you were editing. Use the saved value before trying again.`, `${labels[field]} সম্পাদনার সময় বদলেছে। আবার চেষ্টা করার আগে সংরক্ষিত মানটি নিন।`)
        : issue === 'blocked' ? dependencyWarning
        : field === 'title' ? t('Enter a task title.', 'কাজের শিরোনাম লিখুন।')
        : field === 'dueDate' ? t('Enter a valid due date or clear it.', 'বৈধ শেষ তারিখ দিন অথবা ঘরটি খালি করুন।')
        : t('Enter a positive whole number of minutes or leave the estimate blank.', 'মিনিটের জন্য ধনাত্মক পূর্ণসংখ্যা দিন অথবা ঘরটি খালি রাখুন।');
      setActivePanel(field === 'notes' ? 'notes' : 'details');
      setError({ text, field, conflict: issue === 'conflict' });
      return;
    }
    if (Object.keys(result.updates).length) {
      if (!write(() => store.updateTask(task.id, result.updates))) return;
      haptics.success();
    }
    onClose();
  }

  function runExit(action: Exit, target: Task) {
    if (action === 'alerts') {
      // The notification center opens a separate native dialog.
      flushSync(onClose);
      window.dispatchEvent(new Event('selfsync-open-notifications'));
      return;
    }
    if (action === 'close') { onClose(); return; }

    const latest = getLatest();
    if (!latest) { setError({ text: missingTask }); return; }
    if (action === 'mail') {
      if (!latest.mailFollowUp?.source || !sameMailSource(target.mailFollowUp?.source, latest.mailFollowUp.source)) {
        setError({ text: t('The conversation link has changed. Return to Details and open the current link.', 'কথোপকথনের লিংক বদলেছে। বিস্তারিত থেকে বর্তমান লিংকটি খুলুন।') });
        return;
      }
      onClose();
      router.push(mailHref);
      return;
    }
    if (action === 'delete' ? latest !== target : !sameTaskStatus(target, latest)) {
      setError({ text: t('This task changed. Review the current task before trying again.', 'কাজটি বদলেছে। আবার চেষ্টা করার আগে বর্তমান কাজটি দেখুন।') });
      return;
    }
    const store = useTaskStore.getState();
    if (action === 'done' && !store.canComplete(task.id)) { setError({ text: dependencyWarning }); return; }
    if (!write(() => {
      if (action === 'delete') store.deleteTask(task.id);
      else if (action === 'archive') store.archiveTask(task.id);
      else store.toggleComplete(task.id);
    })) return;
    if (action === 'delete' || action === 'archive') haptics.heavy();
    else haptics.tap();
    onClose();
  }

  function requestExit(action: Exit) {
    setError(null);
    if (dirty || action === 'delete') setReview({ action, target: task });
    else runExit(action, task);
  }

  function cancelReview() {
    setReview(null);
    setError(null);
  }

  function changeSubtasks(apply: (subtasks: Subtask[]) => Subtask[], target?: string) {
    const latest = getLatest();
    if (!latest) { setError({ text: missingTask }); return false; }
    const current = latest.subtasks ?? [];
    if (target && !current.some((subtask) => subtask.id === target)) {
      setError({ text: t('This subtask is no longer available.', 'এই উপকাজটি আর পাওয়া যাচ্ছে না।') });
      return false;
    }
    const next = apply(current);
    if (next.length === current.length && next.every((item, index) => item === current[index])) return true;
    return write(() => useTaskStore.getState().updateTask(task.id, { subtasks: next.length ? next : undefined }));
  }

  function addSubtask() {
    const title = newSubtask.trim();
    if (!title) return;
    const now = new Date().toISOString();
    if (changeSubtasks((rows) => [...rows, { id: generateId(), title, completed: false, createdAt: now, updatedAt: now }])) {
      haptics.tap();
      setNewSubtask('');
    }
  }

  function saveReminder() {
    const latest = getLatest();
    if (!latest) { setError({ text: missingTask }); return; }
    if (latest.completed || latest.status === 'archived') {
      setError({ text: activeReminderWarning });
      return;
    }
    const previous = editingReminder && latest.reminders.find((item) => item.id === editingReminder.id);
    if (editingReminder && (!previous || previous.remindAt !== editingReminder.remindAt || previous.message !== editingReminder.message)) {
      setError({ text: t('This reminder changed. Cancel editing and choose it again.', 'রিমাইন্ডারটি বদলেছে। সম্পাদনা বাতিল করে আবার বেছে নিন।') });
      return;
    }
    const sameMinute = previous && localDayKey(previous.remindAt) === reminderDate && wallTime(new Date(previous.remindAt)) === reminderTime;
    const at = sameMinute ? new Date(previous.remindAt) : new Date(`${reminderDate}T${reminderTime}:00`);
    if (!(at.getTime() > Date.now()) || localDayKey(at) !== reminderDate || wallTime(at) !== reminderTime) {
      setError({ text: reminderTimeWarning });
      return;
    }
    const remindAt = at.toISOString();
    const message = reminderMessage.trim() || undefined;
    const store = useTaskStore.getState();
    if (previous) {
      if (previous.remindAt !== remindAt || previous.message !== message) {
        const next = { ...previous, remindAt, message, ...(!sameMinute && { triggered: false, dismissed: false }) };
        if (!write(() => store.updateTask(task.id, { reminders: latest.reminders.map((r) => r.id === previous.id ? next : r) }))) return;
      }
    } else {
      if (!write(() => store.addReminder(task.id, { remindAt, message, dismissed: false }))) return;
      if (getLatest() === latest) { setError({ text: reminderTimeWarning }); return; }
    }
    setEditingReminder(null);
    setReminderMessage('');
    setError(null);
  }

  function editReminder(reminder: TaskReminder) {
    setEditingReminder(reminder);
    setReminderDate(localDayKey(reminder.remindAt));
    setReminderTime(wallTime(new Date(reminder.remindAt)));
    setReminderMessage(reminder.message ?? '');
    setError(null);
    reminderInput.current?.focus();
  }

  function cancelReminderEdit() {
    setEditingReminder(null);
    setReminderDate(localDayKey(task.dueDate));
    setReminderTime('09:00');
    setReminderMessage('');
    setError(null);
  }

  function removeReminder(reminder: TaskReminder) {
    if (getLatest()?.reminders.find((r) => r.id === reminder.id) !== reminder) {
      setError({ text: t('This reminder changed. Review it before removing it.', 'রিমাইন্ডারটি বদলেছে। সরানোর আগে দেখে নিন।') });
      return;
    }
    if (!write(() => useTaskStore.getState().removeReminder(task.id, reminder.id))) return;
    haptics.heavy();
    if (editingReminder?.id === reminder.id) cancelReminderEdit();
  }

  const reviewCopy = {
    close: [t('Discard unsaved changes?', 'সংরক্ষণ না করে বন্ধ করবেন?'), t('Discard changes', 'পরিবর্তন বাতিল করুন')],
    done: [t('Mark done without saving?', 'সংরক্ষণ না করে সম্পন্ন করবেন?'), t('Discard and mark done', 'বাতিল করে সম্পন্ন করুন')],
    undo: [t('Reopen without saving?', 'সংরক্ষণ না করে কাজটি আবার খুলবেন?'), t('Discard and reopen', 'বাতিল করে আবার খুলুন')],
    archive: [t('Archive without saving?', 'সংরক্ষণ না করে আর্কাইভ করবেন?'), t('Discard and archive', 'বাতিল করে আর্কাইভ করুন')],
    delete: [t('Delete task?', 'কাজটি মুছে ফেলবেন?'), t('Delete task', 'কাজ মুছুন')],
    alerts: [t('Open device alert settings without saving?', 'সংরক্ষণ না করে ডিভাইসের সতর্কতা সেটিংস খুলবেন?'), t('Discard and open settings', 'বাতিল করে সেটিংস খুলুন')],
    mail: [t('Open Postroom without saving?', 'সংরক্ষণ না করে ডাকঘর খুলবেন?'), t('Discard and open Postroom', 'বাতিল করে ডাকঘর খুলুন')],
  };
  const footer = review ? <div className="flex w-full flex-wrap justify-end gap-2">
      <button type="button" className="az-dialog-secondary" data-task-cancel onClick={cancelReview}>{t('Cancel', 'বাতিল')}</button>
      <button type="button" className={review.action === 'delete' || review.action === 'close' ? 'az-dialog-danger' : 'az-dialog-primary'}
        onClick={() => runExit(review.action, review.target)}>{reviewCopy[review.action][1]}</button>
    </div> : <div className="grid w-full grid-cols-2 gap-2 min-[510px]:flex min-[510px]:flex-wrap">
      <button type="button" className="az-dialog-secondary" disabled={blocked || task.status === 'archived'}
        title={blocked ? dependencyWarning : undefined} onClick={() => requestExit(task.completed ? 'undo' : 'done')}>
        {task.completed ? t('Undo', 'অসম্পন্ন করুন') : t('Done', 'সম্পন্ন করুন')}
      </button>
      <button type="button" className="az-dialog-secondary" disabled={task.status === 'archived'} onClick={() => requestExit('archive')}>{t('Archive', 'আর্কাইভ করুন')}</button>
      <button type="button" className="az-dialog-secondary min-[510px]:ml-auto" onClick={() => requestExit('delete')}>{t('Delete', 'মুছুন')}</button>
      <button type="button" className="az-dialog-primary" onClick={save}>{t('Save', 'সংরক্ষণ করুন')}</button>
    </div>;
  const subtitle = task.title.length > 96 ? `${task.title.slice(0, 96)}...` : task.title;

  return <TaskDialog title={review ? reviewCopy[review.action][0] : t('Task details', 'কাজের বিস্তারিত')}
    subtitle={review ? undefined : subtitle} kind={review ? 'alert' : 'editor'} footer={footer}
    initialFocus={review ? '[data-task-cancel]' : '[data-task-panel][aria-pressed="true"]'}
    onDismiss={review ? cancelReview : () => requestExit('close')}>
    {error && <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-[var(--az-danger-border)] bg-[var(--az-danger-bg)] px-3 py-2">
      <p id={errorId} ref={errorText} role="alert" tabIndex={-1} className="text-sm text-[var(--az-text-1)]">{error.text}</p>
      {error.conflict && <button type="button" className="az-dialog-secondary" onClick={() => {
        const key = error.field;
        if (key) setDraft((previous) => { const next = { ...previous }; delete next[key]; return next; });
        setError(null);
        document.getElementById(tabId(activePanel))?.focus();
      }}>{t('Use saved value', 'সংরক্ষিত মানটি নিন')}</button>}
    </div>}
    {review ? <div className="space-y-3">
      <p className={`${card} [overflow-wrap:anywhere] font-semibold text-[var(--az-text-1)]`}>{review.target.title}</p>
      {review.action === 'delete' ? <p className={hint}>{t(
        'The task, its subtasks, reminders, and session history will be removed. Undo is only available during this session.',
        'কাজটি এবং এর উপকাজ, রিমাইন্ডার ও সেশনের ইতিহাস মুছে যাবে। শুধু এই সেশনেই মুছে ফেলা ফেরানো যাবে।',
      )}</p> : null}
      {dirty && <p className={hint}>{review.action === 'delete'
        ? t('Unsaved edits will be discarded as well.', 'অসংরক্ষিত পরিবর্তনও বাদ যাবে।')
        : t('Unsaved edits to Details and Notes will be discarded. Already saved subtask and reminder changes will stay.', 'বিস্তারিত ও নোটের অসংরক্ষিত পরিবর্তন বাদ যাবে। উপকাজ ও রিমাইন্ডারের সংরক্ষিত পরিবর্তন থাকবে।')}</p>}
    </div> : <>
      <nav aria-label={t('Task detail panels', 'কাজের বিস্তারিত বিভাগ')} className="mb-4 flex flex-wrap gap-1.5 rounded-xl border border-[var(--az-border)] bg-[var(--az-surface-2)] p-1.5">
        {panels.map(([key, en, bangla]) => <button type="button" key={key} id={tabId(key)} data-task-panel
          aria-pressed={activePanel === key} aria-controls={activePanel === key ? `${id}-panel` : undefined}
          className={`min-h-11 flex-[1_1_29%] rounded-lg px-2 text-sm font-semibold min-[510px]:flex-1 ${activePanel === key
            ? 'bg-[var(--az-surface-1)] text-[var(--az-accent)] shadow-[var(--az-shadow-sm)]'
            : 'text-[var(--az-text-2)] hover:bg-[var(--az-surface-hover)]'}`}
          onClick={() => { haptics.tap(); setActivePanel(key); setError(null); }}>{t(en, bangla)}</button>)}
      </nav>

      <section id={`${id}-panel`} aria-labelledby={tabId(activePanel)} className="min-w-0 space-y-4">
        {activePanel === 'details' && <>
          <label className={label}>{labels.title}
            <input value={values.title} aria-label={t('Task title', 'কাজের শিরোনাম')} aria-required="true" className={`${field} text-base font-semibold`}
              aria-invalid={error?.field === 'title' || undefined} aria-describedby={error?.field === 'title' ? errorId : undefined}
              onChange={(e) => changeField('title', e.target.value)} />
          </label>
          <label className={label}>{labels.description}
            <textarea value={values.description} rows={2} className={field} placeholder={t('Add a description...', 'বিবরণ যোগ করুন...')}
              onChange={(e) => changeField('description', e.target.value)} />
          </label>

          {task.mailFollowUp && <fieldset className={card}>
            <legend className="px-1 text-sm font-semibold text-[var(--az-text-1)]">{t('Mail follow-up', 'মেইল ফলো-আপ')}</legend>
            <label className={label}>{labels.mailLane}
              <select className={field} value={values.mailLane} onChange={(e) => changeField('mailLane', e.target.value as typeof values.mailLane)}>
                <option value="reply">{t('Needs reply', 'উত্তর দিতে হবে')}</option>
                <option value="waiting">{t('Waiting for reply', 'উত্তরের অপেক্ষায়')}</option>
              </select>
            </label>
            {task.mailFollowUp.source && <>
              <Link className="inline-flex min-h-11 items-center text-sm font-semibold text-[var(--az-accent)] underline underline-offset-2" prefetch={false}
                href={mailHref} onNavigate={(event) => { event.preventDefault(); requestExit('mail'); }}>{t('Open conversation in Postroom', 'ডাকঘরে কথোপকথন খুলুন')}</Link>
              <label className="flex min-h-11 items-center gap-2 text-sm text-[var(--az-text-2)]">
                <input type="checkbox" className="h-4 w-4 shrink-0 accent-[var(--az-accent)]" checked={values.unlinkMail} onChange={(e) => changeField('unlinkMail', e.target.checked)} />
                {t('Remove the conversation link from this device on save', 'সংরক্ষণের সময় এই ডিভাইস থেকে কথোপকথনের লিংকটি সরান')}
              </label>
            </>}
          </fieldset>}

          <fieldset className="min-w-0">
            <legend className={`${label} mb-1.5`}>{labels.priority}</legend>
            <div className="flex flex-wrap gap-1.5">
              {(Object.keys(PRIORITIES) as Task['priority'][]).map((priority) => <button type="button" key={priority} className={choice(values.priority === priority)}
                aria-pressed={values.priority === priority} onClick={() => changeField('priority', priority)}>{t(PRIORITIES[priority].label, priorityBn[priority])}</button>)}
            </div>
          </fieldset>

          <div className={pair}>
            <label className={label}>{labels.category}
              <select className={field} value={values.category} onChange={(e) => changeField('category', e.target.value as Task['category'])}>
                {(Object.keys(categoryBn) as Task['category'][]).map((category) => <option key={category} value={category}>{t(CATEGORIES[category].label, categoryBn[category])}</option>)}
              </select>
            </label>
            <label className={label}>{labels.status}
              <select className={field} value={values.status} aria-label={t('Task status', 'কাজের অবস্থা')}
                aria-describedby={error?.field === 'status' ? errorId : blocked ? `${id}-blocked` : undefined}
                onChange={(e) => changeField('status', e.target.value as Task['status'])}>
                {Object.entries(statuses).map(([key, [en, bangla]]) => <option key={key} value={key} disabled={key === 'completed' && blocked}>{t(en, bangla)}</option>)}
              </select>
            </label>
          </div>
          {blocked && <p id={`${id}-blocked`} className={hint}>{dependencyWarning}</p>}

          <div className={pair}>
            <label className={label}>{labels.dueDate}
              <input type="date" className={field} value={values.dueDate === incompleteDate ? '' : values.dueDate}
                aria-invalid={error?.field === 'dueDate' || undefined} aria-describedby={error?.field === 'dueDate' ? errorId : undefined}
                onChange={(e) => changeField('dueDate', e.target.validity.badInput ? incompleteDate : e.target.value)} />
            </label>
            <label className={label}>{labels.timeEstimate}
              <input inputMode="numeric" className={field} value={values.timeEstimate} placeholder={t('e.g. 30', 'যেমন ৩০')}
                aria-invalid={error?.field === 'timeEstimate' || undefined} aria-describedby={error?.field === 'timeEstimate' ? errorId : undefined}
                onChange={(e) => changeField('timeEstimate', e.target.value)} />
            </label>
          </div>
          <div className={`${pair} items-end`}>
            <label className={label}>{labels.recurring}
              <select className={`${field} capitalize`} value={values.recurring} onChange={(e) => changeField('recurring', e.target.value as Task['recurring'])}>
                {Object.entries(repeats).map(([key, [en, bangla]]) => <option key={key} value={key}>{t(en, bangla)}</option>)}
              </select>
            </label>
            {activeTask && localDayKey(task.dueDate) <= todayISO() && <button type="button" className="az-dialog-secondary" onClick={() => {
              setDraft((previous) => editDraft(editDraft(previous, task, 'dueDate', offsetDay(todayISO(), 1)), task, 'status', 'upcoming'));
              setError(null);
            }}>{t('Plan for tomorrow', 'আগামীকালের জন্য রাখুন')}</button>}
          </div>

          <fieldset className="min-w-0">
            <legend className={`${label} mb-1.5`}>{labels.energyLevel}</legend>
            <div className="flex flex-wrap gap-1.5">
              {(['low', 'medium', 'high'] as const).map((energy) => <button type="button" key={energy} className={`${choice(values.energyLevel === energy)} capitalize`}
                aria-pressed={values.energyLevel === energy} onClick={() => changeField('energyLevel', values.energyLevel === energy ? '' : energy)}>{t(energy, priorityBn[energy])}</button>)}
            </div>
          </fieldset>
          <label className={label}>{t('Tags (comma separated)', 'ট্যাগ (কমা দিয়ে আলাদা করুন)')}
            <input className={field} value={values.tags} placeholder={t('design, urgent, client-a', 'নকশা, জরুরি')}
              onChange={(e) => changeField('tags', e.target.value)} />
          </label>
        </>}

        {activePanel === 'subtasks' && <>
          <p className={hint}>{t('Subtask changes save immediately.', 'উপকাজের পরিবর্তন সঙ্গে সঙ্গে সংরক্ষিত হয়।')}</p>
          <form className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2" onSubmit={(e) => { e.preventDefault(); addSubtask(); }}>
            <label className={label}>{t('New subtask', 'নতুন উপকাজ')}
              <input className={field} value={newSubtask} onChange={(e) => setNewSubtask(e.target.value)} placeholder={t('Add a subtask...', 'উপকাজ যোগ করুন...')} />
            </label>
            <button type="submit" className="az-dialog-primary" disabled={!newSubtask.trim()}>{t('Add', 'যোগ করুন')}</button>
          </form>
          {subtasks.length ? <ul className="space-y-2">{subtasks.map((sub) => <li key={sub.id} className={card}>
            <div className="mb-2 flex items-start gap-2">
              <label className="flex min-h-11 min-w-0 flex-1 items-center gap-2 text-sm text-[var(--az-text-1)]">
                <input type="checkbox" className="h-4 w-4 shrink-0 accent-[var(--az-accent)]" checked={sub.completed} onChange={(e) => {
                  const completed = e.target.checked;
                  if (changeSubtasks((rows) => rows.map((item) => item.id === sub.id && item.completed !== completed
                    ? { ...item, completed, updatedAt: new Date().toISOString() } : item), sub.id)) haptics.tap();
                }} />
                <span className={`[overflow-wrap:anywhere] ${sub.completed ? 'line-through' : ''}`}>{sub.title}</span>
              </label>
              <button type="button" className="az-dialog-secondary shrink-0" aria-label={t(`Remove subtask: ${sub.title}`, `উপকাজ সরান: ${sub.title}`)}
                onClick={() => {
                  if (getLatest()?.subtasks?.find((item) => item.id === sub.id) !== sub) {
                    setError({ text: t('This subtask changed. Review it before removing it.', 'উপকাজটি বদলেছে। সরানোর আগে দেখে নিন।') });
                    return;
                  }
                  if (changeSubtasks((rows) => rows.filter((item) => item.id !== sub.id), sub.id)) haptics.heavy();
                }}><Trash2 size={16} aria-hidden="true" /></button>
            </div>
            <label className={label}>{t('Subtask notes', 'উপকাজের নোট')}
              <textarea className={field} value={sub.notes ?? ''} rows={2} aria-label={t(`Subtask notes: ${sub.title}`, `উপকাজের নোট: ${sub.title}`)}
                onChange={(e) => {
                  const notes = e.target.value.trim() ? e.target.value : undefined;
                  changeSubtasks((rows) => rows.map((item) => item.id === sub.id && item.notes !== notes
                    ? { ...item, notes, updatedAt: new Date().toISOString() } : item), sub.id);
                }} />
            </label>
          </li>)}</ul> : <p className={hint}>{t('No subtasks yet. Add one above.', 'এখনো উপকাজ নেই। উপরে একটি যোগ করুন।')}</p>}
        </>}

        {activePanel === 'reminders' && <>
          <p className={hint}>{t('Reminder changes save immediately. Due reminders appear in the in-app notification center. Device alerts need permission and obey quiet hours. In a browser, keep the app open.',
            'রিমাইন্ডারের পরিবর্তন সঙ্গে সঙ্গে সংরক্ষিত হয়। সময় হলে রিমাইন্ডার অ্যাপের বিজ্ঞপ্তি কেন্দ্রে দেখা যায়। ডিভাইসের সতর্কতার জন্য অনুমতি লাগে এবং নীরব সময় প্রযোজ্য। ব্রাউজারে অ্যাপটি খোলা রাখুন।')}</p>
          <button type="button" className="az-dialog-secondary" onClick={() => requestExit('alerts')}>{t('Device alert settings', 'ডিভাইসের সতর্কতা সেটিংস')}</button>
          {!activeTask && <p className={hint}>{activeReminderWarning}</p>}
          {activeTask && <form className={`${card} space-y-3`} onSubmit={(e) => { e.preventDefault(); saveReminder(); }} noValidate>
            <div className={pair}>
              <label className={label}>{t('Date', 'তারিখ')}
                <input ref={reminderInput} className={field} type="date" aria-label={t('Reminder date', 'রিমাইন্ডারের তারিখ')} min={todayISO()}
                  value={reminderDate} onChange={(e) => setReminderDate(e.target.value)} />
              </label>
              <label className={label}>{t('Time', 'সময়')}
                <input className={field} type="time" aria-label={t('Reminder time', 'রিমাইন্ডারের সময়')} value={reminderTime} onChange={(e) => setReminderTime(e.target.value)} />
              </label>
            </div>
            <label className={label}>{t('Message', 'বার্তা')}
              <input className={field} aria-label={t('Reminder message', 'রিমাইন্ডারের বার্তা')} value={reminderMessage}
                placeholder={t('Optional reminder note...', 'ঐচ্ছিক বার্তা...')} onChange={(e) => setReminderMessage(e.target.value)} />
            </label>
            <div className="flex flex-wrap gap-2">
              {editingReminder && <button type="button" className="az-dialog-secondary" onClick={cancelReminderEdit}>{t('Cancel editing', 'সম্পাদনা বাতিল করুন')}</button>}
              <button type="submit" className="az-dialog-primary">{editingReminder ? t('Update reminder', 'রিমাইন্ডার হালনাগাদ করুন') : t('Add reminder', 'রিমাইন্ডার যোগ করুন')}</button>
            </div>
          </form>}
          {reminders.length ? <ul className="space-y-2">{[...reminders].sort((a, b) => Date.parse(a.remindAt) - Date.parse(b.remindAt)).map((reminder) => <li key={reminder.id} className={`${card} flex flex-wrap items-start gap-x-3 gap-y-2`}>
            <Bell size={17} aria-hidden="true" className="mt-0.5 shrink-0 text-[var(--az-accent)]" />
            <div className="min-w-0 flex-1 basis-36 [overflow-wrap:anywhere]">
              <p id={`${id}-reminder-${reminder.id}`} className="text-sm font-semibold text-[var(--az-text-1)]">{displayDate(reminder.remindAt)}</p>
              <p className={hint}>{reminder.message || t('Task reminder', 'কাজের রিমাইন্ডার')}
                {reminder.triggered && t(' (device delivery confirmed)', ' (ডিভাইসে পৌঁছানো নিশ্চিত)')}
                {reminder.dismissed && t(' (dismissed in app)', ' (অ্যাপে সরানো হয়েছে)')}
              </p>
            </div>
            <div className="ml-auto flex gap-1.5">
              <button type="button" className="az-dialog-secondary" disabled={!activeTask} aria-describedby={`${id}-reminder-${reminder.id}`} onClick={() => editReminder(reminder)}>{t('Edit', 'সম্পাদনা')}</button>
              <button type="button" className="az-dialog-secondary" aria-label={t('Remove reminder', 'রিমাইন্ডার সরান')} aria-describedby={`${id}-reminder-${reminder.id}`}
                onClick={() => removeReminder(reminder)}><Trash2 size={16} aria-hidden="true" /></button>
            </div>
          </li>)}</ul> : <p className={hint}>{activeTask ? t('No reminders yet. Add one above.', 'এখনো রিমাইন্ডার নেই। উপরে একটি যোগ করুন।') : t('No reminders yet.', 'এখনো রিমাইন্ডার নেই।')}</p>}
        </>}

        {activePanel === 'sessions' && <>
          <div className="flex flex-wrap justify-between gap-2 text-sm text-[var(--az-text-2)]">
            <strong>{t('Total Time:', 'মোট সময়:')} {duration(task.sessions.reduce((total, session) => total + (session.durationSeconds || 0), 0))}</strong>
            {task.timeEstimate ? <span>{t(`Estimated: ${task.timeEstimate}m`, `আনুমানিক: ${task.timeEstimate.toLocaleString(locale)} মিনিট`)}</span> : null}
          </div>
          {task.sessions.length ? <ul className="space-y-2">{[...task.sessions].reverse().map((session) => <li key={session.id} className={`${card} flex items-start gap-3`}>
            <Clock3 size={18} aria-hidden="true" className="mt-0.5 shrink-0 text-[var(--az-accent)]" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-[var(--az-text-1)]">{session.type === 'focus' ? t('Focus', 'ফোকাস') : session.type === 'pomodoro' ? t('Pomodoro', 'পোমোডোরো') : t('Deep work', 'গভীর মনোযোগ')}</p>
              <p className={hint}>{displayDate(session.startedAt)}{session.endedAt ? ` (${duration(session.durationSeconds)})` : ''}</p>
            </div>
            {!session.endedAt && <span className="rounded-full bg-[var(--az-accent-bg)] px-2 py-0.5 text-xs font-semibold text-[var(--az-accent)]">
              {session.runningSince ? t('Active', 'চলছে') : t('Paused', 'বিরতিতে')}
            </span>}
          </li>)}</ul> : <p className={hint}>{t('No focus sessions recorded yet.', 'এখনো কোনো ফোকাস সেশন রেকর্ড হয়নি।')}</p>}
        </>}

        {activePanel === 'notes' && <div className={label}>
          <label htmlFor={`${id}-notes`}>{labels.notes}</label>
          <textarea id={`${id}-notes`} className={field} rows={8} value={values.notes} aria-describedby={error?.field === 'notes' ? errorId : `${id}-notes-hint`}
            placeholder={t('Add notes, links, ideas...', 'নোট, লিংক বা ধারণা যোগ করুন...')} onChange={(e) => changeField('notes', e.target.value)} />
          <span id={`${id}-notes-hint`} className={hint}>{t('Notes are applied when you select Save.', 'সংরক্ষণ নির্বাচন করলে নোট সংরক্ষিত হবে।')}</span>
        </div>}
      </section>
    </>}
  </TaskDialog>;
}
