import type { MailAccount } from './gmailAuth'
import { gmailGuard, gmailRequest } from './gmailRequest'
import { decodeMailHeader, validMailId } from './mailbox'

export type ReplyMessage = { id: string; date: number; kind: 'sent' | 'reply' | 'ignored' }
export class InvalidReplyThread extends Error {
  constructor() { super('Gmail returned invalid reply thread metadata.') }
}

const metadata = new URLSearchParams({ format: 'metadata', fields: 'id,messages(id,threadId,internalDate,labelIds,payload(headers(name,value)))' })
const names = ['From', 'Subject', 'Auto-Submitted', 'X-Autoreply', 'X-Autorespond', 'Precedence', 'Content-Type', 'Return-Path']
for (const name of names) metadata.append('metadataHeaders', name)
const scopedHeaders = new Set(names.map(name => name.toLowerCase()))
const excluded = new Set(['DRAFT', 'SPAM', 'TRASH'])

const isRecord = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value)

function readHeaders(payload: unknown) {
  if (!isRecord(payload) || !Array.isArray(payload.headers) || payload.headers.length > 256) return null
  const headers = new Map<string, string>()
  for (const header of payload.headers) {
    if (!isRecord(header) || typeof header.name !== 'string' || !/^[!-9;-~]{1,128}$/.test(header.name)) return null
    const name = header.name.toLowerCase()
    if (!scopedHeaders.has(name)) continue
    if (headers.has(name) || typeof header.value !== 'string' || header.value.length > 16_384) return null
    const value = header.value.replace(/\r?\n[ \t]+/g, ' ')
    if (/[\u0000-\u0008\u000a-\u001f\u007f]/u.test(value)) return null
    headers.set(name, value.trim())
  }
  return headers
}

function mailboxKey(address: string) {
  const lower = address.toLowerCase()
  // Only consumer Gmail treats dots, plus tags and googlemail.com as aliases.
  const gmail = /^([a-z\d]+(?:\.[a-z\d]+)*)(?:\+[^@]+)?@(?:gmail|googlemail)\.com$/.exec(lower)
  return gmail ? `${gmail[1].replace(/\./g, '')}@gmail.com` : lower
}

function senderOf(from: string) {
  // Require one complete mailbox, never search a list or display name for an address.
  const named = /^(?:[^"(),:;<>@[\]\\]|"(?:[^"\\]|\\.)*")*<([^<>]+)>$/u.exec(from)
  const address = named?.[1].trim() ?? from
  if (address.length > 254) return ''
  const at = address.indexOf('@'), local = address.slice(0, at), domain = address.slice(at + 1)
  if (at < 1 || at > 64 || !/^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/i.test(local)
    || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(domain)) return ''
  return mailboxKey(address)
}

const reportType = /^(?:global-)?(?:delivery-status|disposition-notification)$/i
function deliveryReport(value: string) {
  const media = value.split(';', 1)[0].trim().toLowerCase()
  if (media.startsWith('message/') && reportType.test(media.slice('message/'.length))) return true
  if (media !== 'multipart/report') return false
  // Read only the outer header parameters, not MIME parts or a quoted boundary's text.
  for (const [, name, quoted, token] of value.matchAll(/;[ \t]*([\w-]+)[ \t]*=[ \t]*(?:"((?:[^"\\]|\\.)*)"|([^"; \t]+))/g)) {
    if (name.toLowerCase() === 'report-type' && reportType.test(quoted ?? token)) return true
  }
  return false
}

const autoPrefix = /^(?:auto(?:matic |[ -]?)(?:reply|response)|out of (?:the )?office|vacation (?:reply|response)|respuesta autom[\u00e1a]tica|autorespuesta|r[\u00e9e]ponse automatique|automatische antwort|abwesenheitsnotiz)$/i
// Bengali equivalents of "automatic reply" and "out of office" (NFC).
const bnAutoPrefix = /^(?:\u09b8\u09cd\u09ac\u09af\u09bc\u0982\u0995\u09cd\u09b0\u09bf\u09af\u09bc (?:\u0989\u09a4\u09cd\u09a4\u09b0|\u099c\u09ac\u09be\u09ac)|\u0985\u09ab\u09bf\u09b8\u09c7\u09b0 \u09ac\u09be\u0987\u09b0\u09c7)$/u
const deliverySubject = /^(?:delivery status notification \((?:failure|delay|success|warning)\)|undelivered mail returned to sender|mail delivery failed: returning message to sender)(?:$| ?[:\uff1a])/i
const bouncePrefix = /^(?:undeliverable|delivery fail(?:ed|ure)|mail delivery failed|zustellung fehlgeschlagen|no se pudo entregar|message non remis)$/i

function incomingKind(payload: unknown, own: string): 'reply' | 'ignored' {
  const headers = readHeaders(payload)
  if (!headers) return 'ignored'
  const sender = senderOf(headers.get('from') ?? '')
  if (!sender || sender === own || sender.startsWith('mailer-daemon@')) return 'ignored'
  if (/^auto-(?:replied|generated|notified)(?:[ \t]*;|$)/i.test(headers.get('auto-submitted') ?? '')
    || ['x-autoreply', 'x-autorespond'].some(name => /^(?:yes|true|1)$/i.test(headers.get(name) ?? ''))
    || /^auto[_-]reply$/i.test(headers.get('precedence') ?? '')
    || deliveryReport(headers.get('content-type') ?? '')) return 'ignored'

  const subject = decodeMailHeader(headers.get('subject') ?? '').normalize('NFC').trim().replace(/\s+/g, ' ')
  if (deliverySubject.test(subject)) return 'ignored'
  const [prefix, context] = subject.split(/ ?[:\uff1a]| [-\u2013\u2014] /u, 2)
  const systemEnvelope = sender.startsWith('postmaster@') || /^<\s*>$/.test(headers.get('return-path') ?? '')
  return context !== undefined && (autoPrefix.test(prefix) || bnAutoPrefix.test(prefix) || (systemEnvelope && bouncePrefix.test(prefix))) ? 'ignored' : 'reply'
}

export async function readReplyThread(account: MailAccount, threadId: string, signal: AbortSignal): Promise<ReplyMessage[]> {
  const { check } = gmailGuard(account, signal)
  if (!validMailId(threadId)) throw new Error('Invalid Gmail thread ID.')
  const thread = await gmailRequest<unknown>(account, `/threads/${threadId}?${metadata}`, { signal })
  check()
  if (!isRecord(thread) || 'error' in thread || thread.id !== threadId || !Array.isArray(thread.messages) || thread.messages.length > 2048) throw new InvalidReplyThread()

  const seen = new Set<string>(), messages: ReplyMessage[] = [], own = mailboxKey(account.email)
  for (const row of thread.messages) {
    if (!isRecord(row) || 'error' in row || !validMailId(row.id) || row.threadId !== threadId || seen.has(row.id)) throw new InvalidReplyThread()
    seen.add(row.id)
    const labels = row.labelIds === undefined ? [] : row.labelIds
    if (!Array.isArray(labels) || labels.length > 10_000 || !labels.every(validMailId)) throw new InvalidReplyThread()
    if (labels.some(label => excluded.has(label))) continue
    // Ignore RFC Date entirely, including when Gmail's internal timestamp cannot be verified.
    const date = typeof row.internalDate === 'string' && /^\d{1,16}$/.test(row.internalDate) ? Number(row.internalDate) : NaN
    if (!Number.isSafeInteger(date) || date > 8.64e15) throw new InvalidReplyThread()
    messages.push({ id: row.id, date, kind: labels.includes('SENT') ? 'sent' : incomingKind(row.payload, own) })
  }
  messages.sort((a, b) => a.date - b.date) // Preserves Gmail's order when timestamps are equal.
  check()
  return messages
}
