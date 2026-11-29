import { gmailAuth, type MailAccount } from './gmailAuth'
import { gmailRequest, GmailResponseTooLarge } from './gmailRequest'
import { isCurrentMailDetail, type MailDetail } from './mailbox'

export type ComposeSeed = { kind: 'new' } | { kind: 'reply' | 'forward'; message: MailDetail } | { kind: 'draft'; id: string }
export type LetterFields = { to: string; cc: string; bcc: string; subject: string; body: string }
export const letterLimits = { addresses: 4096, subject: 500, body: 64_000, recipients: 50 } as const
export const draftPageSize = 12

const problems = {
  address: ['Enter complete email addresses, separated by commas. Put names with commas in double quotes.', 'কমা দিয়ে আলাদা করে সম্পূর্ণ ইমেইল ঠিকানা লিখুন। নামে কমা থাকলে নামটি ডাবল কোটেশনে রাখুন।'],
  duplicate: ['A recipient appears more than once. Check To, Cc and Bcc.', 'একই প্রাপকের ঠিকানা একাধিকবার আছে। প্রাপক, অনুলিপি ও গোপন অনুলিপির ঠিকানাগুলো দেখুন।'],
  recipient: ['Add at least one recipient before sending.', 'পাঠানোর আগে অন্তত একজন প্রাপকের ঠিকানা দিন।'],
  limit: ['This letter exceeds the editor’s size limit. Shorten the text or recipient list.', 'এই চিঠিটি সম্পাদনার সীমা ছাড়িয়েছে। লেখা বা প্রাপকের তালিকা ছোট করুন।'],
  header: ['A name, address or subject contains an invalid character or line break.', 'নাম, ঠিকানা বা বিষয়ে অবৈধ অক্ষর বা লাইন বিরতি আছে।'],
  thread: ['The original thread or its message headers could not be verified. Start a new letter instead.', 'মূল কথোপকথন বা বার্তার হেডার যাচাই করা যায়নি। পরিবর্তে নতুন চিঠি লিখুন।'],
  session: ['This editing session has ended. Reopen the letter from the active mailbox.', 'এই সম্পাদনা সেশনটি শেষ হয়েছে। সক্রিয় ডাকবাক্স থেকে চিঠিটি আবার খুলুন।'],
  changed: ['This draft changed or disappeared in Gmail. Close it and reopen the latest version before editing.', 'Gmail-এ খসড়াটি বদলেছে বা আর নেই। সম্পাদনার আগে এটি বন্ধ করে সর্বশেষ সংস্করণটি খুলুন।'],
  readonly: ['Read-only draft. Its formatting, attachments, sender or other message details cannot be preserved here. Edit it in Gmail.', 'খসড়াটি এখানে শুধু পড়া যাবে। এর বিন্যাস, সংযুক্তি, প্রেরক বা অন্য তথ্য অক্ষুণ্ণ রাখা সম্ভব নয়। সম্পাদনার জন্য Gmail ব্যবহার করুন।'],
  busy: ['An action is already in progress or has finished. No second request was made.', 'একটি কাজ চলছে বা ইতিমধ্যে শেষ হয়েছে। দ্বিতীয় কোনো অনুরোধ পাঠানো হয়নি।'],
  invalid: ['Gmail returned information that could not be verified.', 'Gmail থেকে পাওয়া তথ্য যাচাই করা যায়নি।'],
  unavailable: ['Could not reach or verify this mailbox. Check your connection and Gmail access.', 'ডাকবাক্সের সঙ্গে সংযোগ বা এর তথ্য যাচাই করা যায়নি। ইন্টারনেট সংযোগ ও Gmail ব্যবহারের অনুমতি পরীক্ষা করুন।'],
  rejected: ['Gmail refused the request. Review the addresses and your Gmail access.', 'Gmail অনুরোধটি গ্রহণ করেনি। ঠিকানা ও Gmail ব্যবহারের অনুমতি পরীক্ষা করুন।'],
} as const

class ComposeProblem extends Error {
  constructor(readonly code: keyof typeof problems) { super(problems[code][0]) }
}
function fail(code: keyof typeof problems): never { throw new ComposeProblem(code) }
export function composeNotice(error: unknown, bn: boolean) {
  const code = error instanceof ComposeProblem ? error.code : 'unavailable'
  return problems[code][bn ? 1 : 0]
}

const blank = (): LetterFields => ({ to: '', cc: '', bcc: '', subject: '', body: '' })
const idOK = (id: unknown): id is string => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,200}$/.test(id)
const tokenOK = (v: unknown): v is string => typeof v === 'string' && /^[!-~]{1,2048}$/.test(v)
const wireHeaderLimit = 32_768 // RFC 2047 words and folding may considerably expand a valid display name.
const utf8 = new TextEncoder()
const decoder = () => new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
const unsafeHeader = /[\x00-\x1f\x7f-\x9f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069\ud800-\udfff]/u
const unsafeBody = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\ud800-\udfff]/u

function verify(account: MailAccount, lease: AbortSignal, signal?: AbortSignal) {
  if (signal?.aborted || lease.aborted || gmailAuth.signalFor(account) !== lease) fail('session')
  gmailAuth.credential(account)
}

function base64(bytes: Uint8Array) {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(binary)
}

function from64(data: string, url = false) {
  if (url ? !/^[\w-]*={0,2}$/.test(data) : !/^[A-Za-z0-9+/]*={0,2}$/.test(data)) fail('invalid')
  const bytes = atob(url ? data.replace(/-/g, '+').replace(/_/g, '/') : data)
  return Uint8Array.from(bytes, c => c.charCodeAt(0))
}

// Encoded words may not exceed 75 characters, nor split a UTF-8 code point.
function words(value: string) {
  if (unsafeHeader.test(value)) fail('header')
  const chunks: string[] = []
  let chunk = '', size = 0
  for (const c of value) {
    const n = utf8.encode(c).length
    if (size + n > 42) { chunks.push(chunk); size = 0; chunk = '' }
    size += n; chunk += c
  }
  if (chunk) chunks.push(chunk)
  return chunks.map(s => `=?UTF-8?B?${base64(utf8.encode(s))}?=`).join('\r\n ')
}

function decodedWords(raw: string) {
  if (!raw.includes('=?')) return raw
  const joined = raw.replace(/(\?=) +(?==\?)/g, '$1')
  let last = 0, decoded = ''
  for (const match of joined.matchAll(/=\?([\w-]+)\?([bq])\?([^\s?]+)\?=/gi)) {
    const plain = joined.slice(last, match.index)
    if (plain.includes('=?') || !/^(utf-8|us-ascii|iso-8859-1|windows-1252)$/i.test(match[1])) fail('readonly')
    const data = match[3]
    if (match[2].toLowerCase() === 'q' && (/[^!-~]/.test(data) || /=(?![0-9a-f]{2})/i.test(data))) fail('readonly')
    const bytes = match[2].toLowerCase() === 'b' ? from64(data) : Uint8Array.from(
      data.replace(/_/g, ' ').replace(/=([0-9a-f]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16))), c => c.charCodeAt(0))
    decoded += plain + new TextDecoder(match[1], { fatal: true }).decode(bytes)
    last = match.index! + match[0].length
  }
  if (joined.slice(last).includes('=?')) fail('readonly')
  decoded += joined.slice(last)
  if (unsafeHeader.test(decoded)) fail('header')
  return decoded
}

type Address = { name: string; email: string }
function addressList(raw: string, fromProvider = false): Address[] {
  if (typeof raw !== 'string' || raw.length > (fromProvider ? wireHeaderLimit : letterLimits.addresses)) fail('limit')
  if (unsafeHeader.test(raw)) fail('header')
  if (!raw.trim()) return []
  let quoted = false, start = 0
  const tokens: string[] = []
  for (let i = 0; i < raw.length; i++) {
    if (quoted && raw[i] === '\\') i++
    else if (raw[i] === '"') quoted = !quoted
    else if (!quoted && raw[i] === ',') { tokens.push(raw.slice(start, i).trim()); start = i + 1 }
  }
  if (quoted) fail('address')
  tokens.push(raw.slice(start).trim())
  if (tokens.length > letterLimits.recipients) fail('limit')
  return tokens.map(token => {
    const angle = token.match(/^(.*?)\s*<([^<>]+)>$/u)
    let name = angle?.[1].trim() || ''
    if (name.startsWith('"')) {
      if (!/^"(?:[^"\\]|\\["\\])*"$/u.test(name)) fail('address')
      name = name.slice(1, -1).replace(/\\(["\\])/g, '$1')
    } else if (/[<>:;"(),@\\]/.test(name)) fail('address')
    if (fromProvider) name = decodedWords(name)
    const parts = (angle ? angle[2] : token).split('@')
    if (parts.length !== 2 || !parts[0] || utf8.encode(parts[0]).length > 64 || !parts[1]) fail('address')
    // SMTPUTF8 local parts stay UTF-8; never put an RFC 2047 encoded word into an addr-spec.
    if (!parts[0].split('.').every(p => /^[\p{L}\p{M}\p{N}!#$%&'*+/=?^_`{|}~-]+$/u.test(p))
      || !/^[\p{L}\p{M}\p{N}.\-]+$/u.test(parts[1])) fail('address')
    let domain: string
    try { domain = new URL(`https://${parts[1]}`).hostname } catch { return fail('address') }
    if ((!/[^\x00-\x7f]/.test(parts[1]) && parts[1].toLowerCase() !== domain) || !domain.includes('.')
      || !domain.split('.').every(p => /^[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/.test(p))) fail('address')
    const email = `${parts[0]}@${domain}`
    if (utf8.encode(email).length > 254 || name.length > 200) fail('address')
    return { name, email }
  })
}

const displayAddress = (a: Address) => a.name ? `"${a.name.replace(/["\\]/g, '\\$&')}" <${a.email}>` : a.email
const wireAddress = (a: Address) => a.name ? `${words(a.name)}\r\n <${a.email}>` : a.email
function recipients(fields: LetterFields, sending: boolean) {
  const lists = [addressList(fields.to), addressList(fields.cc), addressList(fields.bcc)]
  if (lists.some(list => list.map(displayAddress).join(', ').length > letterLimits.addresses)) fail('limit')
  const emails = lists.flat().map(r => r.email.normalize('NFC').toLowerCase())
  if (new Set(emails).size !== emails.length) fail('duplicate')
  if (emails.length > letterLimits.recipients) fail('limit')
  if (sending && !emails.length) fail('recipient')
  return lists
}

type Thread = { id: string; parent: string; references: string[]; subject: string }
function validRfcId(s: string) {
  const parts = typeof s === 'string' && s.length <= 255 && /^<([^@<>]+)@([^@<>]+)>$/.exec(s)
  return Boolean(parts && parts[1].split('.').every(a => /^[A-Z0-9!#$%&'*+\-/=?^_`{|}~]+$/i.test(a))
    && parts[2].split('.').every(a => /^[A-Z0-9-]+$/i.test(a)))
}
function threadOf(id: string, parent: string, refs: string, subject: string): Thread {
  if (!idOK(id) || !validRfcId(parent) || typeof refs !== 'string' || refs.length > 8192 || unsafeHeader.test(refs)
    || unsafeHeader.test(subject) || subject.length > letterLimits.subject) fail('thread')
  const ids = refs.trim() ? refs.trim().split(/ +/) : []
  if (ids.length > 64 || !ids.every(validRfcId)) fail('thread')
  const references = [...new Set(ids.filter(ref => ref !== parent)), parent]
  if (references.length > 64 || references.join(' ').length > 8192) fail('thread')
  return { id, parent, references, subject }
}

function wireLetter(from: Address, fields: LetterFields, thread: Thread | null, sending: boolean, marker: string) {
  if (typeof fields.body !== 'string' || typeof fields.subject !== 'string' || fields.body.length > letterLimits.body
    || fields.subject.length > letterLimits.subject || unsafeBody.test(fields.body)) fail('limit')
  if (thread && fields.subject !== thread.subject) fail('thread')
  const headers = [`From: ${wireAddress(from)}`]
  recipients(fields, sending).forEach((list, i) => { if (list.length) headers.push(`${['To', 'Cc', 'Bcc'][i]}: ${list.map(wireAddress).join(',\r\n ')}`) })
  headers.push(`Subject: ${words(fields.subject)}`, `Date: ${new Date().toUTCString().replace(/GMT$/, '+0000')}`, `Message-ID: ${marker}`)
  if (thread) headers.push(`In-Reply-To: ${thread.parent}`, `References: ${thread.references.join('\r\n ')}`)
  headers.push('MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64')
  const text = fields.body.replace(/\r\n?|\n/g, '\r\n')
  const lines = base64(utf8.encode(text)).match(/.{1,76}/g) || []
  const mime = `${headers.join('\r\n')}\r\n\r\n${lines.join('\r\n')}\r\n`
  return { raw: base64(utf8.encode(mime)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''), ...(thread && { threadId: thread.id }) }
}

type Header = { name: string; value: string }
type GmailMessage = { id?: string; threadId?: string; labelIds?: string[]; internalDate?: string; payload?: {
  mimeType?: string; headers?: Header[]; filename?: string; parts?: unknown[]; body?: { size?: number; data?: string; attachmentId?: string }
} }
type Draft = { id?: string; message?: GmailMessage }
type DraftVersion = { id: string; version: string }
const draftLabel = (m?: GmailMessage) => Array.isArray(m?.labelIds) && m.labelIds.includes('DRAFT') && !m.labelIds.includes('SENT') && !m.labelIds.includes('TRASH')

function headerMap(headers: Header[] | undefined, editing = false) {
  if (!Array.isArray(headers) || headers.length > 128) fail('invalid')
  const map = new Map<string, string>()
  for (const h of headers) {
    if (!h || typeof h.name !== 'string' || typeof h.value !== 'string' || h.value.length > wireHeaderLimit) fail('invalid')
    const key = h.name.toLowerCase()
    if (['received', 'x-received', 'x-google-smtp-source'].includes(key)) continue
    if (editing && !['from', 'to', 'cc', 'bcc', 'subject', 'date', 'message-id', 'in-reply-to', 'references', 'mime-version', 'content-type', 'content-transfer-encoding'].includes(key)) fail('readonly')
    const value = h.value.replace(/\r?\n[ \t]+/g, ' ').replace(/\t/g, ' ').trim()
    if (unsafeHeader.test(value) || map.has(key)) fail('invalid')
    map.set(key, value)
  }
  return map
}

function readPlain(draft: Draft, account: MailAccount, wantBody: boolean) {
  const m = draft.message, p = m?.payload, h = headerMap(p?.headers, true)
  if (p?.mimeType?.toLowerCase() !== 'text/plain' || p.filename || p.parts !== undefined && (!Array.isArray(p.parts) || p.parts.length)
    || !p.body || p.body.attachmentId || !Number.isInteger(p.body.size) || p.body.size! < 0 || p.body.size! > letterLimits.body * 4
    || !/^text\/plain(?:\s*;\s*charset\s*=\s*(?:"(?:utf-8|us-ascii)"|utf-8|us-ascii))?$/i.test(h.get('content-type') ?? 'text/plain')
    || !/^(base64|quoted-printable|7bit|8bit)$/i.test(h.get('content-transfer-encoding') ?? '7bit')
    || (h.has('mime-version') && h.get('mime-version') !== '1.0')) fail('readonly')
  const owners = addressList(h.get('from') || '', true)
  if (owners.length !== 1 || owners[0].email.toLowerCase() !== account.email.toLowerCase()) fail('readonly')
  const fields = blank()
  for (const k of ['to', 'cc', 'bcc'] as const) fields[k] = addressList(h.get(k) || '', true).map(displayAddress).join(', ')
  fields.subject = decodedWords(h.get('subject') || '')
  recipients(fields, false)
  const thread = h.has('in-reply-to') || h.has('references') ? threadOf(m!.threadId || '', h.get('in-reply-to') || '', h.get('references') || '', fields.subject) : null
  if (wantBody) {
    const data = p.body.data ?? (p.body.size === 0 ? '' : null)
    if (typeof data !== 'string' || data.length > Math.ceil(p.body.size! / 3) * 4) fail('readonly')
    const bytes = from64(data, true)
    if (bytes.length !== p.body.size) fail('readonly')
    fields.body = decoder().decode(bytes).replace(/\r\n/g, '\n')
    if (fields.body.includes('\r') || unsafeBody.test(fields.body)) fail('readonly')
  }
  if (fields.subject.length > letterLimits.subject || fields.body.length > letterLimits.body) fail('readonly')
  return { fields, from: owners[0], thread }
}

async function openDraft(account: MailAccount, id: string, lease: AbortSignal, signal?: AbortSignal) {
  if (!idOK(id)) fail('invalid')
  const fetchDraft = async (withBody: boolean) => {
    verify(account, lease, signal)
    const fields = `id,message(id,threadId,labelIds,payload(mimeType,filename,headers(name,value),parts(partId),body(size,attachmentId${withBody ? ',data' : ''})))`
    const draft = await gmailRequest<Draft>(account, `/drafts/${id}?${new URLSearchParams({ format: 'full', fields })}`, { signal })
    verify(account, lease, signal)
    if (draft?.id !== id || !idOK(draft.message?.id) || !draftLabel(draft.message)) fail('changed')
    return draft
  }
  // Inspect the structure first. Never fetch rich/attachment data just to discover that it is read-only.
  const shape = await fetchDraft(false), version = shape.message!.id!
  const protectedDraft = () => {
    const fields = blank()
    try {
      const h = headerMap(shape.message?.payload?.headers)
      fields.subject = decodedWords(h.get('subject') || '').slice(0, letterLimits.subject)
      fields.to = decodedWords(h.get('to') || '').slice(0, letterLimits.addresses)
    } catch { /* Even an unreadable header must not expose write actions. */ }
    return { fields, readOnly: true as const }
  }
  try { readPlain(shape, account, false) } catch { return protectedDraft() }
  const full = await fetchDraft(true)
  if (full.message!.id !== version) fail('changed')
  try { return { ...readPlain(full, account, true), draft: { id, version }, readOnly: false as const } } catch { return protectedDraft() }
}

type Action = 'save' | 'send'
const metadataQuery = (names: string[]) => {
  const query = new URLSearchParams({ format: 'metadata', fields: 'id,threadId,labelIds,internalDate,payload(headers(name,value))' })
  for (const name of names) query.append('metadataHeaders', name)
  return query
}

export async function openLetter(account: MailAccount, seed: ComposeSeed, signal?: AbortSignal, bn = false) {
  const lease = gmailAuth.signalFor(account)
  const check = () => verify(account, lease, signal)
  check()
  let fields = blank(), thread: Thread | null = null, draft: DraftVersion | null = null, readOnly = false
  const owners = addressList(account.email)
  if (owners.length !== 1 || owners[0].name || owners[0].email.toLowerCase() !== account.email.toLowerCase()) fail('session')
  let from = owners[0]
  if (seed.kind === 'draft') {
    try {
      const opened = await openDraft(account, seed.id, lease, signal)
      fields = opened.fields; readOnly = opened.readOnly
      if (!opened.readOnly) { thread = opened.thread; draft = opened.draft; from = opened.from }
    } catch (err) {
      check()
      if (!(err instanceof GmailResponseTooLarge)) throw err
      readOnly = true
    }
  } else if (seed.kind !== 'new') {
    const m = seed.message
    if (!isCurrentMailDetail(account, m)) fail('session')
    if (seed.kind === 'reply') {
      // A decoded display name can itself contain commas/addresses. Parse the wire envelope, never the reader's display text.
      const meta = metadataQuery(['From', 'To', 'Reply-To', 'Message-ID', 'In-Reply-To', 'References', 'Subject'])
      const original = await gmailRequest<GmailMessage>(account, `/messages/${m.id}?${meta}`, { signal })
      check()
      if (original?.id !== m.id || original.threadId !== m.threadId) fail('thread')
      const h = headerMap(original.payload?.headers), ancestor = h.get('in-reply-to') || ''
      thread = threadOf(m.threadId, h.get('message-id') || '', h.get('references') ?? (validRfcId(ancestor) ? ancestor : ''), decodedWords(h.get('subject') || ''))
      fields.subject = thread.subject
      const reply = addressList(h.get('reply-to') ?? h.get('from') ?? '', true)
      if (!reply.length || !h.has('reply-to') && reply.length !== 1) fail('address')
      const toOriginalRecipients = !h.has('reply-to') && original.labelIds?.includes('SENT') && reply[0].email.toLowerCase() === from.email.toLowerCase()
      const targets = toOriginalRecipients ? addressList(h.get('to') || '', true).filter(a => a.email.toLowerCase() !== from.email.toLowerCase()) : reply
      fields.to = targets.map(displayAddress).join(', ')
    } else {
      fields.subject = `Fwd: ${m.subject}`
      const date = m.date ? new Date(m.date).toLocaleString(bn ? 'bn-BD' : 'en') : ''
      const labels = bn ? ['মূল চিঠি', 'প্রেরক', 'তারিখ', 'প্রাপক', 'বিষয়'] : ['Forwarded message', 'From', 'Date', 'To', 'Subject']
      fields.body = `\n\n----- ${labels[0]} -----\n${labels[1]}: ${m.from}\n${date ? `${labels[2]}: ${date}\n` : ''}${labels[3]}: ${m.to}\n${labels[4]}: ${m.subject}\n\n${m.body}`
      if (fields.body.length > letterLimits.body || fields.subject.length > letterLimits.subject) fail('limit')
    }
  }
  check()
  let state: 'ready' | 'working' | 'unknown' | 'finished' = 'ready'
  let pending: { marker: string; action: Action } | null = null

  // Both the editor and this session lock synchronously. A lost response is not permission to send again.
  async function submit(action: Action, input: LetterFields): Promise<'accepted' | 'unknown'> {
    check()
    if (readOnly) fail('readonly')
    if (state !== 'ready' || action !== 'save' && action !== 'send') fail('busy')
    const nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('')
    const marker = `<postroom.${nonce}@${from.email.split('@')[1]}>`
    const message = wireLetter(from, input, thread, action === 'send', marker)
    state = 'working'
    try {
      if (draft) {
        const fresh = await gmailRequest<Draft>(account, `/drafts/${draft.id}?format=minimal&fields=id,message(id,threadId,labelIds)`, { signal })
        check()
        // Replacing a draft preserves its draft ID but Gmail assigns a new immutable message ID.
        if (fresh?.id !== draft.id || fresh.message?.id !== draft.version || !draftLabel(fresh.message)) fail('changed')
      }
      check()
    } catch (err) { state = 'ready'; if ((err as { status?: number })?.status === 404) fail('changed'); throw err }
    const saving = action === 'save'
    const endpoint = saving ? (draft ? `/drafts/${draft.id}` : '/drafts') : (draft ? '/drafts/send' : '/messages/send')
    const select = saving ? 'id,message(id,threadId,labelIds)' : 'id,threadId,labelIds'
    const body = saving || draft ? { ...(draft && { id: draft.id }), message } : message
    pending = { marker, action }
    try {
      const result = await gmailRequest<Draft & GmailMessage>(account, `${endpoint}?fields=${select}`, {
        method: saving && draft ? 'PUT' : 'POST', body, signal,
      })
      check()
      const m = saving ? result?.message : result
      if (!idOK(m?.id) || (draft && m.id === draft.version) || !idOK(m.threadId) || thread && m.threadId !== thread.id
        || (saving ? (!idOK(result?.id) || draft && result.id !== draft.id || !draftLabel(m))
          : (!Array.isArray(m.labelIds) || !m.labelIds.includes('SENT') || m.labelIds.includes('DRAFT')))) fail('invalid')
      state = 'finished'; pending = null
      return 'accepted'
    } catch (err) {
      const refusal = err as { ambiguous?: boolean }
      if (refusal?.ambiguous === false) {
        state = 'ready'; pending = null; fail('rejected')
      }
      state = 'unknown'
      return 'unknown'
    }
  }

  async function reconcile() {
    check()
    if (state !== 'unknown' || !pending) fail('busy')
    const { action, marker } = pending, label = action === 'send' ? 'SENT' : 'DRAFT'
    const query = new URLSearchParams({ labelIds: label, q: `rfc822msgid:${marker.slice(1, -1)}`, maxResults: '2', fields: 'messages(id),nextPageToken' })
    const found = await gmailRequest<{ messages?: GmailMessage[]; nextPageToken?: string }>(account, `/messages?${query}`, { signal })
    check()
    if (!found || found.messages !== undefined && !Array.isArray(found.messages)) fail('invalid')
    if (found.nextPageToken || found.messages?.length !== 1 || !idOK(found.messages[0]?.id)) return false
    const id = found.messages[0].id
    const m = await gmailRequest<GmailMessage>(account, `/messages/${id}?${metadataQuery(['From', 'Message-ID'])}`, { signal })
    check()
    if (m?.id !== id || !Array.isArray(m.labelIds) || !m.labelIds.includes(label) || (action === 'save' ? !draftLabel(m) : m.labelIds.includes('DRAFT'))
      || (thread && m.threadId !== thread.id)) return false
    const h = headerMap(m.payload?.headers), sender = addressList(h.get('from') || '', true)
    if (h.get('message-id') !== marker || sender.length !== 1 || sender[0].email.toLowerCase() !== from.email.toLowerCase()) return false
    state = 'finished'; pending = null
    return true
  }
  function review(input: LetterFields) {
    check()
    recipients(input, true)
    if (unsafeHeader.test(input.subject)) fail('header')
  }
  return Object.freeze({ fields: Object.freeze(fields), threaded: Boolean(thread), readOnly, lease, submit, reconcile, review })
}
export type LetterSession = Awaited<ReturnType<typeof openLetter>>

export type DraftRow = { id: string; subject: string; to: string; date: number | null }
export async function listDrafts(account: MailAccount, pageToken?: string, signal?: AbortSignal) {
  const lease = gmailAuth.signalFor(account)
  const check = () => verify(account, lease, signal)
  check()
  const q = new URLSearchParams({ maxResults: String(draftPageSize), fields: 'drafts(id,message(id)),nextPageToken' })
  if (pageToken !== undefined) { if (!tokenOK(pageToken)) fail('invalid'); q.set('pageToken', pageToken) }
  const page = await gmailRequest<{ drafts?: Draft[]; nextPageToken?: string }>(account, `/drafts?${q}`, { signal })
  check()
  if (!page || typeof page !== 'object' || Array.isArray(page) || page.drafts !== undefined && !Array.isArray(page.drafts)
    || (page.nextPageToken !== undefined && (!tokenOK(page.nextPageToken) || page.nextPageToken === pageToken))) fail('invalid')
  const refs = page.drafts || []
  if (refs.length > draftPageSize || refs.some(d => !idOK(d?.id) || !idOK(d.message?.id))
    || new Set(refs.map(d => d.id)).size !== refs.length || new Set(refs.map(d => d.message!.id)).size !== refs.length) fail('invalid')
  const items: DraftRow[] = []
  const meta = metadataQuery(['Subject', 'To'])
  for (let i = 0; i < refs.length; i += 4) {
    check()
    const batch = await Promise.all(refs.slice(i, i + 4).map(async d => {
      const id = d.message!.id!
      let m: GmailMessage
      try { m = await gmailRequest<GmailMessage>(account, `/messages/${id}?${meta}`, { signal }) }
      catch (err) { if ((err as { status?: number })?.status === 404) return null; throw err }
      check()
      if (m?.id !== id) fail('invalid')
      if (!draftLabel(m)) return null
      const h = headerMap(m.payload?.headers || [])
      const preview = (key: string) => { const raw = h.get(key) || ''; try { return decodedWords(raw).slice(0, 250) } catch { return raw.slice(0, 250) } }
      const date = Number(m.internalDate)
      return { id: d.id!, subject: preview('subject'), to: preview('to'), date: Number.isSafeInteger(date) && date > 0 && date <= 8.64e15 ? date : null }
    }))
    for (const row of batch) if (row) items.push(row)
  }
  check()
  return { items, next: page.nextPageToken }
}
