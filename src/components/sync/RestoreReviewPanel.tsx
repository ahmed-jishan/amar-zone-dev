'use client'

import { useState } from 'react'
import { useSettingsStore } from '@/features/settings/store/settingsStore'
import type { BackupModule } from '@/lib/backup'
import type { ApplyStrategy, RestoreReview } from '@/lib/sync/restore-review'

export const sectionNames: Record<BackupModule, [string, string]> = {
  tasks: ['Tasks', 'কাজ'], money: ['Money', 'অর্থ'], namaz: ['Prayer logs', 'নামাজের রেকর্ড'],
  settings: ['App preferences', 'অ্যাপ পছন্দ'], prefs: ['Prayer preferences', 'নামাজের পছন্দ'],
  market: ['Shopping list', 'বাজারের তালিকা'], calculator: ['Calculator history', 'ক্যালকুলেটরের ইতিহাস'],
  notes: ['Notes (not password notes)', 'নোট (পাসওয়ার্ড নোট ছাড়া)'], health: ['BMI history', 'বিএমআই ইতিহাস'],
  namazExtras: ['Tasbih, Dua and Quran', 'তাসবিহ, দোয়া ও কুরআন'], zakat: ['Zakat', 'যাকাত'],
}

export default function RestoreReviewPanel({ review, busy, onConfirm, onCancel }: {
  review: RestoreReview; busy: boolean; onConfirm: (strategy: ApplyStrategy) => void; onCancel: () => void
}) {
  const bn = useSettingsStore(s => s.language === 'bn')
  const [strategy, setStrategy] = useState<ApplyStrategy>(review.fresh ? 'replace' : 'merge')
  const n = (value: number) => value.toLocaleString(bn ? 'bn-BD' : 'en-US')
  const rows: [BackupModule, keyof RestoreReview['incoming'], string][] = [
    ['tasks', 'tasks', bn ? 'কাজ' : 'Tasks'], ['money', 'transactions', bn ? 'লেনদেন' : 'Transactions'],
    ['money', 'wallets', bn ? 'ওয়ালেট' : 'Wallets'], ['money', 'loans', bn ? 'ঋণ' : 'Loans'],
    ['money', 'budgets', bn ? 'বাজেট' : 'Budgets'], ['money', 'subscriptions', bn ? 'সাবস্ক্রিপশন' : 'Subscriptions'],
    ['money', 'savingsGoals', bn ? 'সঞ্চয়ের লক্ষ্য' : 'Savings goals'], ['money', 'assets', bn ? 'সম্পদ' : 'Assets'],
    ['money', 'categoryLimits', bn ? 'বিভাগের সীমা' : 'Category limits'], ['money', 'recurringTemplates', bn ? 'নিয়মিত লেনদেন' : 'Recurring templates'],
    ['namaz', 'namazDays', bn ? 'নামাজের দিন' : 'Prayer days'], ['notes', 'notes', bn ? 'নোট' : 'Notes'],
    ['health', 'bmiRecords', bn ? 'বিএমআই' : 'BMI records'], ['namazExtras', 'tasbih', bn ? 'তাসবিহ' : 'Tasbih counters'],
  ]
  const shown = rows.filter(([section, key]) => key === 'namazDays'
    ? review.fields.namaz?.some(field => field === 'records' || field === 'logs')
    : review.fields[section]?.includes(key === 'tasbih' ? 'tasbihData' : key))
  return <div className="space-y-3 text-sm">
    <h3 className="font-bold">{bn ? 'রিস্টোরের আগে দেখে নিন' : 'Review Before Restoring'}</h3>
    <p>{bn ? 'এখনও কিছু লেখা হয়নি। ব্যাকআপের সময়' : 'Nothing has been applied. Snapshot created'}: {new Date(review.createdAt).toLocaleString()}</p>
    <p><strong>{bn ? 'অন্তর্ভুক্ত অংশ' : 'Included sections'}:</strong> {review.modules.map(key => sectionNames[key][bn ? 1 : 0]).join(', ')}</p>
    {review.containsLocation && <p className="st-cloud-sub">{bn ? 'এই কপিতে সংরক্ষিত নামাজের অবস্থান আছে। রিস্টোর করলে এই ডিভাইসের অবস্থান সেটিং বদলাতে পারে।' : 'This copy includes a saved prayer location. Restoring it can change the prayer location on this device.'}</p>}
    {shown.length > 0 && <table className="w-full text-xs">
      <thead><tr><th scope="col" className="text-left">{bn ? 'রেকর্ড' : 'Record type'}</th><th scope="col">{bn ? 'ব্যাকআপ' : 'Incoming'}</th><th scope="col">{bn ? 'এই ডিভাইস' : 'On device'}</th></tr></thead>
      <tbody>{shown.map(([, key, label]) => <tr key={key} className="border-t border-[var(--st-border)]"><th scope="row" className="py-1 text-left font-normal">{label}</th><td className="text-center">{review.incoming[key]}</td><td className="text-center">{review.local[key]}</td></tr>)}</tbody>
    </table>}
    {review.fresh && <p role="status" className="cloud-warning">{bn ? 'এই ফোনে এখনও আপনার কোনো তথ্য নেই। তাই ব্যাকআপের হুবহু কপি বসানোই ঠিক।' : 'This phone has no records of yours yet, so an exact copy of the backup is the right choice.'}</p>}
    <fieldset disabled={busy} className="space-y-2">
      <legend className="font-semibold">{bn ? 'কীভাবে রিস্টোর করবেন' : 'How to apply this copy'}</legend>
      <label className="flex items-start gap-2"><input type="radio" name="restore-strategy" checked={strategy === 'merge'} onChange={() => setStrategy('merge')} /><span>{bn ? 'বর্তমান রেকর্ডের সঙ্গে মেলান। আগে মুছে ফেলা রেকর্ড ব্যাকআপে থাকলে ফিরে আসবে।' : 'Merge with records on this device. Records you deleted here come back if the backup has them.'}
        {review.different > 0 && ` ${bn ? `${n(review.different)}টি রেকর্ড দুই জায়গায় আলাদা; পরে বদলানো কপিটি থাকবে, জানা না গেলে এই ফোনেরটি।` : `${n(review.different)} records differ; the later edit is kept, or this device's version when that is unknown.`}`}</span></label>
      <label className="flex items-start gap-2"><input type="radio" name="restore-strategy" checked={strategy === 'replace'} onChange={() => setStrategy('replace')} /><span>{bn ? 'ব্যাকআপের হুবহু কপি বসান। অন্তর্ভুক্ত অংশগুলো ব্যাকআপের মতোই হবে।' : 'Replace included sections with an exact copy of the backup.'}
        {review.onlyHere > 0 && <strong>{bn ? ` শুধু এই ফোনে থাকা ${n(review.onlyHere)}টি রেকর্ড মুছে যাবে।` : ` ${n(review.onlyHere)} records that exist only on this device will be removed.`}</strong>}</span></label>
    </fieldset>
    <p className="st-cloud-sub">{bn ? 'অন্য অংশ, ডিভাইসের লক ও সংযোগ বদলাবে না। সফল হলে অ্যাপ রিলোড হবে।' : 'Other sections, device locks and account connections are not imported. The app reloads after a successful restore.'}</p>
    <button type="button" className="btn-primary w-full" disabled={busy} onClick={() => onConfirm(strategy)}>{busy ? (bn ? 'রিস্টোর হচ্ছে…' : 'Applying...') : strategy === 'merge' ? (bn ? 'এই ডিভাইসে মার্জ নিশ্চিত করুন' : 'Confirm Merge on This Device') : (bn ? 'এই ডিভাইসে প্রতিস্থাপন নিশ্চিত করুন' : 'Confirm Replacement on This Device')}</button>
    <button type="button" data-back-dismiss className="btn-ghost w-full" disabled={busy} onClick={onCancel}>{bn ? 'বাতিল' : 'Cancel'}</button>
  </div>
}
