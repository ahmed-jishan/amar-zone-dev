import { toLocalDateISO } from '@/lib/utils/helpers';
import type { CreateTaskInput, TaskCategory, TaskPriority } from '../../types';

export const taskPriorities: Record<TaskPriority, [string, string]> = {
  critical: ['Critical', 'অতি জরুরি'], high: ['High', 'উচ্চ'], medium: ['Medium', 'মাঝারি'], low: ['Low', 'কম'],
};
export const taskCategories: Record<TaskCategory, [string, string]> = {
  work: ['Work', 'কর্মক্ষেত্র'], study: ['Study', 'পড়াশোনা'], health: ['Health', 'স্বাস্থ্য'],
  personal: ['Personal', 'ব্যক্তিগত'], finance: ['Finance', 'অর্থ'], prayer: ['Prayer', 'নামাজ'],
};

export type QuickTaskDraft = {
  text: string;
  literal?: boolean;
  dueDate?: string;
  priority?: TaskPriority;
  category?: TaskCategory;
  minutes?: string;
  tags?: string;
};

export function tomorrowFrom(day: string) {
  const date = new Date(`${day}T12:00:00`);
  date.setDate(date.getDate() + 1);
  return toLocalDateISO(date);
}

export function resolveQuickTask(draft: QuickTaskDraft, day: string) {
  let title = draft.text.trim();
  const parsed: Omit<QuickTaskDraft, 'text'> = {};
  if (!draft.literal) {
    const tags: string[] = [];
    title = title.replace(/(^|\s)#([\p{L}\p{M}\p{N}_-]+)(?=$|\s)/gu, (_, gap: string, tag: string) => { tags.push(tag); return gap; });
    if (tags.length) parsed.tags = tags.join(', ');
    const suffix = /\s+(today|tomorrow|আজ|আগামীকাল|[0-9০-৯]+[mh]|!(?:critical|high|medium|low)|@(?:work|study|health|personal|finance|prayer))\s*$/iu;
    for (let match = title.match(suffix); match; match = title.match(suffix)) {
      const token = match[1].toLowerCase();
      title = title.slice(0, match.index).trimEnd();
      if (token === 'today' || token === 'আজ') parsed.dueDate ??= day;
      else if (token === 'tomorrow' || token === 'আগামীকাল') parsed.dueDate ??= tomorrowFrom(day);
      else if (token.startsWith('!')) parsed.priority ??= token.slice(1) as TaskPriority;
      else if (token.startsWith('@')) parsed.category ??= token.slice(1) as TaskCategory;
      else parsed.minutes ??= String(Number(asciiDigits(token.slice(0, -1))) * (token.endsWith('h') ? 60 : 1));
    }
    title = title.replace(/\s+/g, ' ').trim();
  }
  const dueDate = draft.dueDate ?? parsed.dueDate;
  const minutes = asciiDigits((draft.minutes ?? parsed.minutes ?? '').trim());
  const invalidMinutes = !!minutes && (!/^\d+$/.test(minutes) || Number(minutes) < 1 || Number(minutes) > 1440);
  const fields: CreateTaskInput = {
    title, dueDate: dueDate || undefined,
    priority: draft.priority ?? parsed.priority ?? 'medium', category: draft.category ?? parsed.category ?? 'personal',
    timeEstimate: minutes && !invalidMinutes ? Number(minutes) : undefined,
    tags: [...new Set((draft.tags ?? parsed.tags ?? '').split(',').map(tag => tag.trim()).filter(Boolean))],
    completed: false, recurring: 'none', status: dueDate && dueDate <= day ? 'today' : 'inbox',
  };
  return { fields, parsed, invalidMinutes, canSave: !!title && !invalidMinutes };
}

function asciiDigits(text: string) {
  return text.replace(/[০-৯]/g, digit => String(digit.charCodeAt(0) - 0x09e6));
}
