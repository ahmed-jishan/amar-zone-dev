import type { Task } from '../types';
import { isActive } from './taskFilters';
import { isWithinQuietHours } from '@/lib/native/notifications';

export interface DeviceNotice {
  tag: string; title: string; body: string; at: number; category: 'tasks' | 'money';
  taskId?: string; reminderId?: string; remindAt?: string; alertId?: string; triggered?: boolean;
}
export interface DevicePolicy {
  enabled: boolean; tasks: boolean; money: boolean; quiet: boolean; start: string; end: string;
}
export const SCHEDULE_KEY = 'selfsync-task-schedule-v1';

export function taskNotices(tasks: Task[]): DeviceNotice[] {
  return tasks.filter(isActive).flatMap((task) => (task.reminders || []).flatMap((r) => {
    const at = Date.parse(r.remindAt);
    if (!Number.isFinite(at) || r.dismissed) return [];
    return [{ tag: `task-v2:${encodeURIComponent(task.id)}:${encodeURIComponent(r.id)}:${at}`, category: 'tasks' as const,
      at, taskId: task.id, reminderId: r.id, remindAt: r.remindAt, title: task.title, body: r.message || 'Task reminder', triggered: r.triggered }];
  })).sort((a, b) => a.at - b.at);
}

export function isQuiet(at: number, p: DevicePolicy) {
  return p.quiet && isWithinQuietHours(new Date(at), p.start, p.end);
}

export function allowed(n: DeviceNotice, p: DevicePolicy, now: number) {
  return !n.triggered && p.enabled && p[n.category] && !isQuiet(n.category === 'tasks' ? n.at : now, p);
}

type Pending = { id: number; title: string; body: string; extra?: { tag?: string; category?: string }; schedule?: { at?: string | Date } };
type Receipt = { id: number; title?: string; body?: string; extra?: { tag?: string } };
export interface DeviceQueue {
  pending: () => Promise<Pending[]>;
  delivered: () => Promise<Receipt[]>;
  idFor: (tag: string) => number;
  cancel: (id: number) => Promise<void>;
  schedule: (notice: DeviceNotice, at: Date) => Promise<boolean>;
  fired: (notice: DeviceNotice) => void;
}

export async function reconcileDeviceQueue(notices: DeviceNotice[], p: DevicePolicy, accepted: Record<string, number>, port: DeviceQueue,
  now = Date.now(), current = () => true) {
  const desired = new Map(notices.filter((n) => allowed(n, p, now)).map((n) => [n.tag, n]));
  const pending = await port.pending();
  const occupied = new Map(pending.map((n) => [n.id, n.extra]));
  const owns = (tag: string, category?: string) => (tag.startsWith('task-v2:') && (!category || category === 'tasks')) ||
    (/^(subscription|recurring|loan|goal|budget)-.*:center-v2:/.test(tag) && (!category || category === 'money'));
  // Only IDs obtained from a pending entry with OUR tag may ever be cancelled.
  for (const n of pending) {
    if (!current()) return;
    const tag = n.extra?.tag;
    if (tag && owns(tag, n.extra?.category) && !desired.has(tag)) {
      await port.cancel(n.id);
      occupied.delete(n.id);
    }
  }
  for (const tag of Object.keys(accepted)) if (!desired.has(tag)) delete accepted[tag];
  const receipts = [...desired.values()].some((n) => n.at <= now) ? await port.delivered().catch(() => []) : [];
  for (const n of desired.values()) {
    if (!current()) return;
    const id = port.idFor(n.tag);
    const owner = occupied.get(id);
    if (occupied.has(id) && (owner?.tag !== n.tag || (owner.category && owner.category !== n.category))) continue;
    if (n.at <= now && receipts.some((r) => r.extra?.tag === n.tag ||
        (accepted[n.tag] === r.id && r.id === id && r.title === n.title && r.body === n.body))) {
      port.fired(n);
      continue;
    }
    // A missing past alarm could have been delivered and dismissed. Do not replay or claim it fired.
    if (n.at <= now && (n.category === 'tasks' || accepted[n.tag] === id)) continue;
    const old = pending.find((entry) => entry.extra?.tag === n.tag);
    if (old && old.title === n.title && old.body === n.body && (n.category === 'money' || Number(new Date(old.schedule?.at || 0)) === n.at)) {
      accepted[n.tag] = old.id;
      continue;
    }
    if (await port.schedule(n, new Date(n.category === 'tasks' ? n.at : now + 500))) {
      accepted[n.tag] = id;
      occupied.set(id, { tag: n.tag, category: n.category });
    }
  }
}
