import { normalizePayload } from '@/lib/backup/inventory';
import type { Task } from '../types';

export function createArchiveExport(tasks: readonly Task[], now = new Date()) {
  // Match backup's JSON input: in-memory optional fields can be present as undefined.
  const portable = normalizePayload({ tasks: { tasks: JSON.parse(JSON.stringify(tasks)) } }).tasks?.tasks;
  if (!portable) throw new Error('Could not project archived tasks.');
  return JSON.stringify({ exportedAt: now.toISOString(), count: portable.length, tasks: portable }, null, 2);
}
