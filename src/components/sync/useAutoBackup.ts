import { useSyncExternalStore } from 'react'
import { autoBackup, type CloudStatus } from '@/lib/sync/auto-backup'

const none: CloudStatus = { enabled: false, account: '', saving: false }
export const useAutoBackup = () => useSyncExternalStore(autoBackup.subscribe, autoBackup.getStatus, () => none)

export function backupProblem({ problem, detail, account }: CloudStatus, bn: boolean): string {
  switch (problem) {
    case 'offline': return bn ? 'ইন্টারনেট নেই। সংযোগ এলে নিজে থেকেই ব্যাকআপ হবে।' : 'No internet. The backup runs by itself once you are back online.'
    case 'signin': return bn ? `ব্যাকআপ থেমে আছে। ${account} দিয়ে আবার সংযোগ করুন।` : `Backup is paused. Reconnect ${account} to continue.`
    case 'password': return bn ? 'এই ফোনে ব্যাকআপের চাবি পাওয়া যায়নি। পাসওয়ার্ড আবার সেট করুন।' : 'The backup key is missing on this phone. Set the password again.'
    case 'quota': return bn ? 'গুগল ড্রাইভে জায়গা নেই। জায়গা খালি করে আবার চেষ্টা করুন।' : 'Google Drive is full. Free some space, then try again.'
    case 'local': return `${bn ? 'এই ফোনের কিছু তথ্য পড়া যাচ্ছে না, তাই ব্যাকআপ হয়নি। ড্রাইভের আগের কপি ঠিক আছে।' : 'Some data on this phone could not be read, so no backup was made. Earlier copies in Drive are intact.'}${detail ? ` (${detail})` : ''}`
    case 'failed': return bn ? 'এবার ব্যাকআপ হয়নি। কিছুক্ষণ পরে নিজে থেকেই আবার চেষ্টা হবে।' : 'The last backup did not complete. It will be tried again automatically.'
    default: return ''
  }
}
