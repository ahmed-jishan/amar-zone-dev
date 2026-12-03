import type { MailSource, Task } from '../../types';
import { localDayKey } from '@/lib/utils/helpers';

function fieldsFor(task: Task) {
  return {
    title: task.title,
    description: task.description ?? '',
    priority: task.priority,
    category: task.category,
    status: task.status,
    dueDate: localDayKey(task.dueDate),
    timeEstimate: task.timeEstimate?.toString() ?? '',
    energyLevel: task.energyLevel ?? ('' as const),
    recurring: task.recurring,
    tags: task.tags?.join(', ') ?? '',
    notes: task.notes ?? '',
    mailLane: task.mailFollowUp?.lane,
    unlinkMail: false as boolean,
  };
}

type Values = ReturnType<typeof fieldsFor>;
export type EditorField = keyof Values;
export type TaskDetailsDraft = { [K in EditorField]?: { before: Task; value: Values[K] } };

export function editorValues(task: Task, draft: TaskDetailsDraft) {
  return Object.assign(fieldsFor(task), Object.fromEntries(Object.entries(draft).map(([key, edit]) => [key, edit.value])));
}

export function editDraft<K extends EditorField>(draft: TaskDetailsDraft, task: Task, key: K, value: Values[K]): TaskDetailsDraft {
  // Capture the value the editor showed when this field was first touched.
  const before = draft[key]?.before ?? task;
  if (value === fieldsFor(before)[key] || value === fieldsFor(task)[key]) {
    const next = { ...draft };
    delete next[key];
    return next;
  }
  return { ...draft, [key]: { before, value } };
}

export function sameTaskStatus(a: Task, b: Task) {
  return a.status === b.status && a.completed === b.completed && a.completedAt === b.completedAt
    && a.dueDate === b.dueDate && a.recurring === b.recurring;
}

export function sameMailSource(a: MailSource | undefined, b: MailSource | undefined) {
  return a === b || Boolean(a && b && a.accountId === b.accountId && a.threadId === b.threadId && a.messageId === b.messageId);
}

function sameValue(a: unknown, b: unknown) {
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((value, index) => value === b[index]);
  return a === b || (a === undefined && (b === '' || (Array.isArray(b) && b.length === 0)))
    || (b === undefined && (a === '' || (Array.isArray(a) && a.length === 0)));
}

type PatchResult = { updates: Partial<Task> } | {
  issue: 'invalid' | 'conflict' | 'blocked';
  field: EditorField;
};

export function draftPatch(draft: TaskDetailsDraft, latest: Task, canComplete: boolean): PatchResult {
  const fields = editorValues(latest, draft);
  const minutes = fields.timeEstimate.trim().replace(/[\u09e6-\u09ef]/g, (digit) => String(digit.charCodeAt(0) - 0x09e6));
  const tags = fields.tags.split(',').map((tag) => tag.trim()).filter(Boolean);
  const normalized = {
    title: fields.title.trim(), description: fields.description.trim() || undefined,
    priority: fields.priority, category: fields.category, status: fields.status, recurring: fields.recurring,
    dueDate: fields.dueDate || undefined, timeEstimate: minutes ? Number(minutes) : undefined,
    energyLevel: fields.energyLevel || undefined, notes: fields.notes.trim() || undefined,
    tags: tags.length ? tags : undefined,
  };

  if (draft.title && !normalized.title) return { issue: 'invalid', field: 'title' };
  if (draft.timeEstimate && normalized.timeEstimate !== undefined
    && (!/^\d+$/.test(minutes) || !Number.isSafeInteger(normalized.timeEstimate) || normalized.timeEstimate < 1)) {
    return { issue: 'invalid', field: 'timeEstimate' };
  }
  if (draft.dueDate && fields.dueDate && localDayKey(fields.dueDate) !== fields.dueDate) return { issue: 'invalid', field: 'dueDate' };

  const updates: Partial<Task> = {};
  for (const field of Object.keys(normalized) as (keyof typeof normalized)[]) {
    const change = draft[field];
    const value = normalized[field];
    if (!change || sameValue(value, change.before[field]) || sameValue(value, latest[field])) continue;
    if (!sameValue(change.before[field], latest[field]) || (field === 'status' && !sameTaskStatus(change.before, latest))) {
      return { issue: 'conflict', field };
    }
    Object.assign(updates, { [field]: value });
  }
  if (updates.status === 'completed' && !latest.completed && !canComplete) return { issue: 'blocked', field: 'status' };

  const followUp = latest.mailFollowUp;
  const lane = draft.mailLane?.value;
  const changeLane = Boolean(lane && lane !== followUp?.lane);
  const removeSource = Boolean(draft.unlinkMail?.value && followUp?.source);
  if (changeLane && (!followUp || draft.mailLane?.before.mailFollowUp?.lane !== followUp.lane)) {
    return { issue: 'conflict', field: 'mailLane' };
  }
  if (removeSource && !sameMailSource(draft.unlinkMail?.before.mailFollowUp?.source, followUp?.source)) {
    return { issue: 'conflict', field: 'unlinkMail' };
  }
  if (followUp && (changeLane || removeSource)) {
    updates.mailFollowUp = { ...followUp, lane: lane ?? followUp.lane, ...(removeSource && { source: undefined }) };
  }
  return { updates };
}
