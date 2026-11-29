'use client';

export default function EmptyState() {
  return <div className="rounded-2xl border border-[var(--az-border)] p-6 text-center">
    <p className="font-semibold text-[var(--az-text-1)]">No tasks in this view</p>
    <p className="mt-1 text-sm text-[var(--az-text-3)]">Change the filter or add a task to get started.</p>
    <button type="button" className="az-control mt-3" onClick={() => window.dispatchEvent(new Event('az:open-quick-add'))}>Add task</button>
  </div>;
}
