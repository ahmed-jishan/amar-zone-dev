import { gmailAuth, type MailAccount } from '@/lib/mail/gmailAuth'
import { gmailGuard } from '@/lib/mail/gmailRequest'
import { isCurrentMailDetail, type MailDetail } from '@/lib/mail/mailbox'
import { useTaskStore } from '@/lib/store/taskStore'
import { generateId, offsetDay, todayISO } from '@/lib/utils/helpers'
import { reminderFor } from '../followUp'
import { jobCards, mergeJobRows, threadKey, type JobBook, type ThreadEdit } from './applications'
import { jobStages, jobReasons, type JobStage, type JobCard, type JobEdit, type JobObservation } from './types'

export const jobStorageKey = (account: MailAccount) => `selfsync-gmail-jobs-v1:${encodeURIComponent(account.id)}`
const id = (v: unknown): v is string => typeof v === 'string' && /^[\w-]{1,200}$/.test(v)
const field = (v: unknown): v is string => typeof v === 'string' && v.length <= 160 && !/[\u0000-\u001f\u007f]/u.test(v)
const stamp = (v: unknown) => v === null || (typeof v === 'number' && Number.isSafeInteger(v) && Math.abs(v) <= 8.64e15)
const cursor = (v: unknown) => typeof v === 'string' && /^\d{1,20}$/.test(v)
const keys = (v: object, allowed: string[]) => Object.keys(v).every(k => allowed.includes(k))
const rowKeys = ['id','threadId','date','sent','decision','stage','reason','company','role','reference']
const validStage = (v: unknown) => jobStages.includes(v as JobStage)
function validEdit(e: ThreadEdit) {
  return !!e && id(e.key) && keys(e, ['key','stage','company','role','decision','alarmId']) && (e.alarmId === undefined || id(e.alarmId)) && (e.company === undefined || field(e.company)) && (e.role === undefined || field(e.role))
    && (e.stage === undefined || validStage(e.stage)) && (e.decision === undefined || e.decision === 'track' || e.decision === 'dismiss')
}
function validRow(r: JobObservation) {
  return !!r && keys(r,rowKeys) && id(r.id) && (r.threadId === '' || id(r.threadId)) && stamp(r.date) && typeof r.sent === 'boolean'
    && ['track','review','ignore'].includes(r.decision) && (r.stage === null || validStage(r.stage)) && (r.reason === null || jobReasons.includes(r.reason))
    && field(r.company) && field(r.role) && field(r.reference)
}
function validBook(b: JobBook) {
  return b?.version === 1 && keys(b,['version','generation','enabled','historyId','lastSync','rows','edits']) && id(b.generation) && typeof b.enabled === 'boolean'
    && (b.historyId === null || cursor(b.historyId)) && stamp(b.lastSync) && Array.isArray(b.rows) && b.rows.length <= 25000 && b.rows.every(validRow)
    && new Set(b.rows.map(r => r.id)).size === b.rows.length && Array.isArray(b.edits) && b.edits.length <= 25000 && b.edits.every(validEdit)
    && new Set(b.edits.map(e => e.key)).size === b.edits.length
}
function parse(raw: string | null): JobBook | null {
  if (raw === null) return null
  try { if (raw.length <= 5_000_000) { const b = JSON.parse(raw); if (validBook(b)) return b } } catch { /* Never repair or replace unreadable data implicitly. */ }
  throw new Error('This device’s job tracker cannot be read. Its data was left untouched.')
}
export function readJobs(account: MailAccount) {
  gmailAuth.credential(account)
  return parse(localStorage.getItem(jobStorageKey(account)))
}
const changed = () => new Error('The job tracker changed. Refresh it before retrying.')
function update(account: MailAccount, apply: (book: JobBook) => JobBook): JobBook {
  const { check } = gmailGuard(account), key = jobStorageKey(account), raw = localStorage.getItem(key)
  const next = apply(parse(raw) ?? {version:1,generation:generateId(),enabled:false,historyId:null,lastSync:null,rows:[],edits:[]})
  if (!validBook(next)) throw new Error('Could not verify the job tracking data. No changes were saved.')
  const bytes = JSON.stringify(next)
  if (bytes.length > 5_000_000) throw new Error('The local job tracker is full. No changes were saved.')
  check()
  if (localStorage.getItem(key) !== raw) throw changed()
  localStorage.setItem(key,bytes)
  if (localStorage.getItem(key) !== bytes) throw changed()
  return next
}
export const enableJobs = (account: MailAccount) => update(account, b => ({ ...b, enabled:true }))

// Also used when explicitly forgetting a disconnected, remembered account.
export function eraseJobs(account: MailAccount) {
  if (!gmailAuth.snapshot().accounts.some(e => e.account.id === account.id && e.account.email === account.email)) throw changed()
  const key = jobStorageKey(account)
  localStorage.removeItem(key)
  if (localStorage.getItem(key) !== null) throw new Error('Could not erase this mailbox’s local job tracker.')
}

export async function syncJobs(account: MailAccount, signal: AbortSignal, progress: (n:number) => void) {
  const { check } = gmailGuard(account, signal), start = readJobs(account)
  if (!start?.enabled) throw new Error('Automatic job tracking is not enabled for this mailbox.')
  const { collectJobChanges } = await import('@/lib/mail/jobSync')
  check()
  const delta = await collectJobChanges(account, start.historyId, start.rows.map(r => r.id), signal, progress)
  check()
  return update(account, latest => {
    // Edits made while reading Gmail win. A reset, newer sync or sign-out must not resurrect an old scan.
    if (!latest.enabled || latest.generation !== start.generation || latest.historyId !== start.historyId) throw changed()
    return { ...latest, rows:mergeJobRows(latest, delta.rows, delta.removed), historyId:delta.historyId, lastSync:Date.now() }
  })
}

export function currentJob(book: JobBook | null, card: JobCard) {
  const fresh = jobCards(book).find(c => c.id === card.id)
  if (!fresh || fresh.threadKeys.length !== card.threadKeys.length || !fresh.threadKeys.every(k => card.threadKeys.includes(k))) throw changed()
  return fresh
}
export function editJob(account: MailAccount, card: JobCard, patch: JobEdit) {
  return update(account, book => {
    const fresh = currentJob(book,card), targets = new Set(fresh.threadKeys), map = new Map(book.edits.map(e => [e.key,e]))
    for (const key of targets) {
      const edit = patch.decision === 'dismiss' ? { key, decision:'dismiss' as const } : { ...map.get(key), ...patch, key }
      if (!validEdit(edit)) throw new Error('Enter a short company, role and valid application stage.')
      map.set(key,edit)
    }
    return { ...book, edits:[...map.values()], rows:patch.decision === 'dismiss' ? book.rows.filter(r => !targets.has(threadKey(r))) : book.rows }
  })
}

export function trackJobMail(account: MailAccount, mail: MailDetail, input: {company:string;role:string;stage:JobStage}) {
  if (!isCurrentMailDetail(account,mail) || mail.labelIds.some(l => ['SPAM','TRASH','DRAFT'].includes(l))) throw changed()
  const company = input.company.trim(), role = input.role.trim(), key = threadKey(mail)
  return update(account, book => {
    const row: JobObservation = { id:mail.id, threadId:mail.threadId, date:mail.date, sent:mail.labelIds.includes('SENT'), decision:'track',
      stage:input.stage, reason:'manual', company, role, reference:book.rows.find(r => r.id === mail.id)?.reference || '' }
    const edit: ThreadEdit = { key, company, role, decision:'track' }
    return { ...book, rows:[...book.rows.filter(r => r.id !== mail.id), row], edits:[...book.edits.filter(e => e.key !== key), edit] }
  })
}

export function remindJob(account: MailAccount, card: JobCard, title: string, keepLink: boolean, bn: boolean) {
  const { check } = gmailGuard(account), book = readJobs(account), fresh = currentJob(book, card)
  title = title.trim()
  if (fresh.review || !field(title) || !title || title.length > 120 || !useTaskStore.persist.hasHydrated()) throw new Error(bn ? 'কাজের নাম ও স্থানীয় কাজের তালিকা যাচাই করুন।' : 'Check the task title and local task storage.')
  const store = useTaskStore.getState(), dueDate = offsetDay(todayISO(),5)
  const alarmIds = new Set(book?.edits.filter(e => e.alarmId && fresh.threadKeys.includes(e.key)).map(e => e.alarmId))
  const prior = store.tasks.find(t => !t.completed && t.status !== 'completed' && t.status !== 'archived' && t.mailFollowUp
    && ((t.mailFollowUp.reminderId && alarmIds.has(t.mailFollowUp.reminderId)) || (t.mailFollowUp.source?.accountId === account.id && fresh.threadKeys.includes(t.mailFollowUp.source.threadId || t.mailFollowUp.source.messageId))))
  const oldId = prior?.mailFollowUp?.reminderId, alarm = reminderFor(dueDate,'09:00',bn,oldId)
  const updates = { title, dueDate, reminders:[...(prior?.reminders.filter(r => r.id !== oldId) ?? []),alarm], mailFollowUp:{ lane:'waiting' as const, reminderId:alarm.id,
    ...(keepLink && {source:{accountId:account.id,messageId:fresh.messageId,threadId:fresh.threadId}}) } }
  // Reserve only the random alarm ID locally before writing Tasks. A failed task write is safe to retry,
  // and even an unlinked reminder can be updated without putting a Gmail identifier into Tasks.
  update(account, latest => {
    currentJob(latest,fresh)
    const edits = new Map(latest.edits.map(e => [e.key,e]))
    for (const key of fresh.threadKeys) edits.set(key,{...edits.get(key),key,alarmId:alarm.id})
    return {...latest,edits:[...edits.values()]}
  })
  check()
  if (prior) { store.updateTask(prior.id,updates); return prior.id }
  return store.addTask({ ...updates, category:'work', recurring:'none', priority:'medium', completed:false, status:'inbox' })
}
