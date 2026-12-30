'use client';
import { ListPlus } from 'lucide-react';
import { useSettingsStore } from '@/features/settings/store/settingsStore';

export default function EmptyState() {
  const bn = useSettingsStore(s => s.language === 'bn');
  return <div className="az-first-task">
    <span className="az-first-task-mark" aria-hidden="true"><ListPlus size={26} /></span>
    <p className="az-first-task-title">{bn ? 'প্রথম কাজটি লিখে রাখুন' : 'Add your first task'}</p>
    <p className="az-first-task-copy">{bn ? 'ছোট একটি কাজ দিয়ে শুরু করুন। তারিখ, সময় বা রিমাইন্ডার পরে যোগ করতে পারবেন।' : 'Start with something small. You can add a date, time or reminder later.'}</p>
    <button type="button" className="az-dialog-primary" onClick={() => window.dispatchEvent(new Event('az:open-quick-add'))}>{bn ? 'কাজ যোগ করুন' : 'Add task'}</button>
  </div>;
}
