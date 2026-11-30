'use client'

import { useState } from 'react'
import type { MailAccount } from '@/lib/mail/gmailAuth'
import type { MailDetail } from '@/lib/mail/mailbox'
import { classifyJobMail } from './classify'
import { jobStages, type JobStage } from './types'

export default function ManualJobForm({ account, mail, bn, onSave, onClose }: { account: MailAccount; mail: MailDetail; bn:boolean
  onSave:(input:{company:string;role:string;stage:JobStage})=>void; onClose:()=>void }) {
  const [draft, setDraft] = useState(() => { const { company, role, stage } = classifyJobMail(mail,account.email,mail.body); return { company, role, stage:stage ?? 'applied' } })
  const [error,setError] = useState('')
  const stages = bn ? ['আবেদন পাঠানো','আবেদন পৌঁছেছে','ইন্টারভিউ','চাকরির প্রস্তাব','প্রত্যাখ্যাত'] : ['Applied','Application received','Interview','Offer','Rejected']
  const title = bn ? 'এই কথোপকথনটি আবেদনে রাখুন' : 'Track this conversation'
  return <form className="post-follow" aria-label={title} onSubmit={e => {
    e.preventDefault()
    try { onSave(draft) } catch (err) { setError(!bn && err instanceof Error ? err.message : bn ? 'আবেদনটি সংরক্ষিত হয়নি। আবার চেষ্টা করুন।' : 'Application not saved.') }
  }}><h4>{title}</h4>
    <label>{bn ? 'প্রতিষ্ঠান (ঐচ্ছিক)' : 'Company (optional)'}<input maxLength={120} value={draft.company} onChange={e => setDraft({...draft,company:e.target.value})} /></label>
    <label>{bn ? 'পদ (ঐচ্ছিক)' : 'Role (optional)'}<input maxLength={120} value={draft.role} onChange={e => setDraft({...draft,role:e.target.value})} /></label>
    <label>{bn ? 'আবেদনের অবস্থা' : 'Application stage'}<select value={draft.stage} onChange={e => setDraft({...draft,stage:e.target.value as JobStage})}>
      {jobStages.map((stage,i) => <option value={stage} key={stage}>{stages[i]}</option>)}
    </select></label>
    <p className="post-smallprint">{bn ? 'শুধু এই ডিভাইসে কার্ড ও চিঠির লিংক থাকবে। এটি স্বয়ংক্রিয় সিঙ্ক চালু করে না।' : 'Save a card and its conversation link on this device. This does not enable automatic scanning.'}</p>
    {error && <p role="alert" className="post-notice post-notice--error">{error}</p>}
    <div className="post-tool-row"><button type="submit" className="post-btn post-btn--ink">{bn ? 'আবেদন সংরক্ষণ' : 'Save application'}</button><button type="button" className="post-btn" onClick={onClose}>{bn ? 'বাতিল' : 'Cancel'}</button></div>
  </form>
}
