import { gmailAuth, type MailAccount } from './gmailAuth'
import { gmailGuard, gmailRequest, GmailRequestError, GmailResponseTooLarge } from './gmailRequest'
import type { MailSource } from '@/app/(tabs)/tasks/types'

export type MailFolder = 'inbox' | 'all' | 'starred' | 'sent' | 'archive' | 'spam' | 'trash'
export type MailRow = {
  id: string; threadId: string; from: string; to: string; subject: string; snippet: string
  date: number | null; labelIds: readonly string[]; historyId: string
}
export type MailDetail = MailRow & {
  body: string; replyTo: string; messageId: string; references: string; cc: string
  attachments: readonly { name: string; mimeType: string; size: number }[]; truncated: boolean
}
type Options = { signal?: AbortSignal }
type ListOptions = Options & { folder: MailFolder; query?: string; unreadOnly?: boolean; pageToken?: string }
type PartBody = { data?: string; attachmentId?: string; size?: number }
type Part = { mimeType?: string; filename?: string; headers?: { name: string; value: string }[]; body?: PartBody; parts?: Part[] }
type BodyNode = { plain: boolean; part: Part } | { plain: boolean; alternative: boolean; children: BodyNode[] }
type Message = { id: string; threadId?: string; snippet?: string; historyId?: string; internalDate?: string; labelIds?: string[]; payload?: Part }

const PAGE = 25, PARALLEL = 4, TEXT_BYTES = 96 * 1024
const ROW_FIELDS = 'id,threadId,internalDate,historyId,labelIds,snippet'
const ROW_HEADERS = ['From', 'To', 'Subject', 'Date']
const folders = { inbox: 'INBOX', all: '', starred: 'STARRED', sent: 'SENT', archive: '', spam: 'SPAM', trash: 'TRASH' } as const
const archiveExcludes = ['INBOX', 'SENT', 'DRAFT', 'SPAM', 'TRASH']
const issued = new WeakMap<MailDetail, AbortSignal>()
const validId = (id: unknown): id is string => typeof id === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(id)
const byteSize = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 0x7fffffff

function messagePath(id: string) {
  if (!validId(id)) throw new Error('Invalid Gmail message ID.')
  return `/messages/${id}`
}

function metadataQuery(headers: string[]) {
  const params = new URLSearchParams({ format: 'metadata', fields: `${ROW_FIELDS},payload(headers(name,value))` })
  for (const name of headers) params.append('metadataHeaders', name)
  return params
}

function rawHeader(part: Part | undefined, name: string) {
  if (!Array.isArray(part?.headers)) return ''
  let value: string | undefined
  for (const field of part.headers.slice(0, 256)) {
    if (typeof field?.name !== 'string' || field.name.toLowerCase() !== name) continue
    if (value !== undefined || typeof field.value !== 'string' || field.value.length > 16_384) return null
    value = field.value.replace(/\r?\n[ \t]+/g, ' ').trim()
  }
  return value === undefined ? '' : !value || /[\u0000-\u0008\u000a-\u001f\u007f]/u.test(value) ? null : value
}

function decodedHeader(value: string) {
  // RFC 2047: folding whitespace *between* encoded words is not part of the displayed text.
  const text = value.replace(/(\?=)[ \t]+(?==\?[^?\s]+\?[bq]\?)/gi, '$1')
    .replace(/=\?([\w.-]{1,40})\?([bq])\?([^?\s]{1,2048})\?=/gi, (whole, charset, encoding, encoded: string) => {
      try {
        if (encoding.toLowerCase() === 'q' && /=(?![\da-f]{2})/i.test(encoded)) return whole
        const binary: string = encoding.toLowerCase() === 'b' ? atob(encoded) : encoded.replace(/_/g, ' ')
          .replace(/=([\da-f]{2})/gi, (_, pair) => String.fromCharCode(parseInt(pair, 16)))
        return new TextDecoder(charset, { fatal: true }).decode(Uint8Array.from(binary, ch => ch.charCodeAt(0)))
      } catch { return whole }
    })
  return /[\u0000-\u0008\u000a-\u001f\u007f]/u.test(text) ? '' : text
}

function labelList(ids: unknown): readonly string[] {
  if (!Array.isArray(ids) || ids.length > 10_000 || !ids.every(id => typeof id === 'string' && id.length > 0 && id.length <= 256)) {
    throw new Error('Gmail did not return verifiable message labels.')
  }
  return Object.freeze([...ids])
}

function rowOf(message: Message, id: string): MailRow {
  if (message?.id !== id) throw new Error('Gmail returned a different message than requested.')
  const header = (name: string) => decodedHeader(rawHeader(message.payload, name) || '')
  let date = typeof message.internalDate === 'string' && /^-?\d{1,16}$/.test(message.internalDate) ? Number(message.internalDate) : NaN
  if (!Number.isSafeInteger(date) || Math.abs(date) > 8.64e15) date = Date.parse(rawHeader(message.payload, 'date') || '')
  return {
    id, threadId: validId(message.threadId) ? message.threadId : '', from: header('from'), to: header('to'), subject: header('subject'),
    snippet: typeof message.snippet === 'string' ? message.snippet.slice(0, 1024) : '', date: Number.isFinite(date) ? date : null,
    labelIds: labelList(message.labelIds === undefined ? [] : message.labelIds), historyId: validId(message.historyId) ? message.historyId : '',
  }
}

function pageCursor(value: unknown) {
  if (typeof value !== 'string' || !value || value.length > 2048 || /[\u0000-\u001f\u007f]/u.test(value)) throw new Error('Invalid Gmail page token.')
  return value
}

export { validId as validMailId, pageCursor as mailPageToken, rowOf as mailRowOf, decodedHeader as decodeMailHeader }
export type MailboxMetadata = Omit<Message, 'payload'> & { payload?: Pick<Part, 'headers'> }

export async function listMailbox(account: MailAccount, { folder, query = '', unreadOnly, pageToken, signal }: ListOptions): Promise<{ rows: MailRow[]; nextPageToken: string | null }> {
  const { check } = gmailGuard(account, signal)
  if (!Object.prototype.hasOwnProperty.call(folders, folder)) throw new Error('Unknown Gmail folder.')
  if (typeof query !== 'string' || query.length > 2048 || /[\u0000-\u001f\u007f]/u.test(query)) throw new Error('Invalid or overly long Gmail search.')
  const special = folder === 'spam' || folder === 'trash', label = folders[folder]
  const params = new URLSearchParams({ maxResults: String(PAGE), fields: 'messages(id),nextPageToken', includeSpamTrash: String(special) })
  if (label) params.append('labelIds', label)
  if (unreadOnly) params.append('labelIds', 'UNREAD')
  const search = query.trim()
  if (folder === 'archive') params.set('q', `-in:inbox -in:sent -in:drafts -in:spam -in:trash${search ? ` (${search})` : ''}`)
  else if (folder === 'all') params.set('q', `-in:drafts${search ? ` (${search})` : ''}`)
  else if (search) params.set('q', search)
  if (pageToken !== undefined) params.set('pageToken', pageCursor(pageToken))
  const page = await gmailRequest<{ messages?: { id: string }[]; nextPageToken?: string }>(account, `/messages?${params}`, { signal })
  check()
  if (!page || typeof page !== 'object' || Array.isArray(page) || (page.messages !== undefined && (!Array.isArray(page.messages) || page.messages.length > PAGE))) {
    throw new Error('Gmail returned an invalid message page.')
  }
  const nextPageToken = page.nextPageToken === undefined ? null : pageCursor(page.nextPageToken)
  if (nextPageToken && nextPageToken === pageToken) throw new Error('Gmail repeated a page token. Refresh the mailbox.')
  const ids = [...new Set((page.messages || []).map(item => {
    if (!validId(item?.id)) throw new Error('Gmail listed an invalid message ID.')
    return item.id
  }))]
  const rows: MailRow[] = [], fields = metadataQuery(ROW_HEADERS)
  for (let i = 0; i < ids.length; i += PARALLEL) {
    const batch = await Promise.all(ids.slice(i, i + PARALLEL).map(async id => {
      check()
      try {
        const message = await gmailRequest<Message>(account, `${messagePath(id)}?${fields}`, { signal })
        check()
        return rowOf(message, id)
      } catch (error) {
        if (error instanceof GmailRequestError && error.status === 404) return null // Disappeared since messages.list.
        throw error
      }
    }))
    check()
    for (const row of batch) {
      if (!row || (unreadOnly && !row.labelIds.includes('UNREAD'))) continue
      if (!special && (row.labelIds.includes('SPAM') || row.labelIds.includes('TRASH'))) continue
      if (label ? row.labelIds.includes(label) : folder === 'all' ? !row.labelIds.includes('DRAFT') : !archiveExcludes.some(id => row.labelIds.includes(id))) rows.push(row)
    }
  }
  return { rows, nextPageToken }
}

function parameter(header: string, name: string) {
  const match = new RegExp(`;\\s*${name}\\s*=\\s*(?:"([^"\\r\\n]*)"|([^;\\s]+))`, 'i').exec(header)
  return match?.[1] ?? match?.[2] ?? ''
}

function inspectMime(root?: Part) {
  const attachments: MailDetail['attachments'][number][] = []
  let truncated = false, visited = 0
  function visit(part: Part | undefined, depth: number): BodyNode | null {
    if (++visited > 160 || depth > 12 || !part || (part.headers !== undefined && (!Array.isArray(part.headers) || part.headers.length > 256
      || part.headers.some(h => typeof h?.name !== 'string' || typeof h.value !== 'string')))
      || (part.filename !== undefined && typeof part.filename !== 'string') || (part.mimeType !== undefined && typeof part.mimeType !== 'string')
      || (part.parts !== undefined && !Array.isArray(part.parts))) { truncated = true; return null }
    const content = rawHeader(part, 'content-type'), disp = rawHeader(part, 'content-disposition')
    if (content === null || disp === null) { truncated = true; return null }
    const declared = part.mimeType?.trim() || '', media = content || declared
    let type = (declared || content).split(';', 1)[0].trim().toLowerCase()
    if (content && type !== content.split(';', 1)[0].trim().toLowerCase()) { truncated = true; return null }
    // MIME defaults a leaf with no Content-Type to text/plain. Never infer a type to fetch a file or enter an envelope.
    if (!media && !part.parts?.length && part.body && part.body.attachmentId === undefined) type = 'text/plain'
    let name = part.filename || ''
    if (!name) {
      name = parameter(disp, 'filename\\*') || parameter(media, 'name\\*')
      if (/^utf-8'[^']*'/i.test(name)) {
        try { name = decodeURIComponent(name.slice(name.indexOf("'", name.indexOf("'") + 1) + 1)) } catch { /* Keep the supplied filename as text. */ }
      }
      name ||= parameter(disp, 'filename') || parameter(media, 'name')
    }
    const fileParam = /;\s*(?:filename|name)(?:\*[\d*]*)?\s*=/i
    if (name || fileParam.test(disp) || fileParam.test(content) || fileParam.test(declared) || (disp && !/^inline\s*(?:;|$)/i.test(disp))
      || type === 'multipart/digest' || (!type.startsWith('multipart/') && type !== 'text/plain' && type !== 'text/html')) {
      if (attachments.length < 32 && byteSize(part.body?.size)) {
        const safeName = decodedHeader(name.slice(0, 2048)).replace(/[\\/\u202a-\u202e\u2066-\u2069]/gu, '_') || 'Attachment'
        if (safeName.length > 200 || name.length > 2048) truncated = true
        attachments.push(Object.freeze({ name: safeName.slice(0, 200), size: part.body.size,
          mimeType: /^[\w.+-]{1,64}\/[\w.+-]{1,96}$/.test(type) ? type : 'application/octet-stream' }))
      } else truncated = true
      return null // Never enter attached messages/multiparts, even if they contain text/plain.
    }
    if (type === 'text/plain' || type === 'text/html') {
      if (part.parts?.length) { truncated = true; return null }
      return { plain: type === 'text/plain', part }
    }
    const children: BodyNode[] = [], start = parameter(media, 'start'), alternative = type === 'multipart/alternative'
    for (const [i, child] of (part.parts || []).entries()) {
      if (visited >= 160) { truncated = true; break }
      const branch = visit(child, depth + 1)
      if (type === 'multipart/related' && (start ? rawHeader(child, 'content-id') !== start : i !== 0)) continue
      if (branch) children.push(branch)
    }
    if (alternative) children.sort((a, b) => Number(b.plain) - Number(a.plain))
    return { children, alternative, plain: children.some(child => child.plain) }
  }
  const body = visit(root, 0)
  return { body, attachments: Object.freeze(attachments), truncated }
}

function plainText(data: string, size: number | undefined, charset: string, remaining: number) {
  const prefix = data.slice(0, Math.ceil(remaining / 3) * 4)
  if (!/^[A-Za-z0-9_-]*={0,2}$/.test(prefix)) throw new Error('Invalid Gmail text encoding.')
  const binary = atob(prefix.replace(/-/g, '+').replace(/_/g, '/'))
  const bytes = Uint8Array.from(binary.slice(0, remaining), c => c.charCodeAt(0))
  const cut = prefix.length < data.length || bytes.length < binary.length
  const text = new TextDecoder(charset || 'utf-8', { fatal: true }).decode(bytes, { stream: cut })
  return { text: text.replace(/\r\n?/g, '\n'), bytes: bytes.length, truncated: cut || (size !== undefined && size !== bytes.length) }
}

export async function openMail(account: MailAccount, id: string, { signal, expectedThread }: Options & { expectedThread?: string } = {}): Promise<MailDetail> {
  const { lease, check } = gmailGuard(account, signal), path = messagePath(id)
  if (expectedThread !== undefined && !validId(expectedThread)) throw new Error('Invalid reply conversation.')
  let message: Message, headersOnly = false
  try { message = await gmailRequest<Message>(account, `${path}?format=full&fields=${ROW_FIELDS},payload`, { signal }) }
  catch (error) {
    if (!(error instanceof GmailResponseTooLarge)) throw error
    check()
    headersOnly = true
    const params = metadataQuery([...ROW_HEADERS, 'Reply-To', 'Message-ID', 'References', 'Cc'])
    message = await gmailRequest<Message>(account, `${path}?${params}`, { signal })
  }
  check()
  const row = rowOf(message, id)
  if (expectedThread !== undefined && (row.threadId !== expectedThread || row.labelIds.some(label => ['SENT','DRAFT','SPAM','TRASH'].includes(label)))) {
    throw new GmailRequestError('This reply is no longer available in the linked conversation.', 404, false)
  }
  const mime = inspectMime(headersOnly ? undefined : message.payload)
  const unavailable = { text: '', truncated: true }
  let remaining = TEXT_BYTES, fetched = false
  async function read(node: BodyNode): Promise<typeof unavailable> {
    if ('children' in node) {
      const chunks: string[] = []; let truncated = !node.children.length
      // Some senders put a duplicate HTML rendition directly in multipart/mixed. Do not
      // append it to readable text (including forwarded quotes). An explicit alternative
      // still chooses its own readable rendition, even next to a separate plain afterword.
      const groups = node.alternative ? [node.children] : [
        node.children.filter(child => child.plain || 'children' in child),
        node.children.filter(child => !child.plain && 'part' in child),
      ]
      for (const group of groups) {
        for (const child of group) {
          const result = await read(child)
          if (node.alternative && result.text) return result
          if (result.text) chunks.push(result.text)
          truncated ||= result.truncated
        }
        if (chunks.length) break
      }
      return { text: chunks.join('\n'), truncated }
    }
    const part = node.part, body = part.body
    if (!body || remaining <= 0 || (body.size !== undefined && !byteSize(body.size))) return unavailable
    let data = body.data
    if (!data && body.attachmentId !== undefined) {
      // At most one Gmail-hosted, size-declared, unnamed text body. Never load file attachments or URLs.
      if (fetched || !byteSize(body.size) || body.size <= 0 || body.size > remaining || typeof body.attachmentId !== 'string' || !/^[A-Za-z0-9_-]{1,2048}$/.test(body.attachmentId)) return unavailable
      check(); fetched = true
      try {
        const result = await gmailRequest<PartBody>(account, `${path}/attachments/${body.attachmentId}?fields=size,data`, { signal })
        check()
        if (result?.size !== body.size || typeof result.data !== 'string' || result.data.length > Math.ceil(body.size / 3) * 4) return unavailable
        data = result.data
      } catch { check(); return unavailable }
    }
    if (data === undefined && body.size === 0) data = '' // Gmail can omit the bytes field for a genuinely empty part.
    if (typeof data !== 'string' || (!data && body.size)) return unavailable
    try {
      const charset = parameter(rawHeader(part, 'content-type') || part.mimeType || '', 'charset')
      const chunk = plainText(data, body.size, charset, remaining)
      if (!chunk.text.trim()) return { text: '', truncated: chunk.truncated }
      if (node.plain && /[\u0000-\u0008\u000e-\u001f\u007f]/u.test(chunk.text)) return unavailable
      const visible = node.plain ? chunk : (await import('./htmlMailText')).htmlMailText(chunk.text)
      check()
      if (!visible.text) return unavailable // For example, an image-only HTML message, not a verified empty body.
      remaining -= chunk.bytes + 1
      return { text: visible.text, truncated: chunk.truncated || visible.truncated }
    } catch { check(); return unavailable }
  }
  const body = mime.body ? await read(mime.body) : unavailable
  const header = (name: string) => decodedHeader(rawHeader(message.payload, name) || '')
  check()
  const detail = Object.freeze({ ...row, body: body.text, truncated: mime.truncated || body.truncated || (!body.text && mime.attachments.length > 0), attachments: mime.attachments,
    replyTo: header('reply-to'), messageId: header('message-id'), references: header('references'), cc: header('cc') })
  issued.set(detail, lease)
  return detail
}

export function isCurrentMailDetail(account: MailAccount, detail: MailDetail): boolean {
  const lease = issued.get(detail)
  if (!lease || lease.aborted) return false
  try { gmailAuth.credential(account); return gmailAuth.signalFor(account) === lease } catch { return false }
}

export async function openLinkedMail(account: MailAccount, source: MailSource, options: Options = {}): Promise<MailDetail> {
  const { check } = gmailGuard(account, options.signal)
  if (account.id !== source.accountId || !validId(source.messageId) || (source.threadId !== '' && !validId(source.threadId))) throw new Error('Invalid link for this mailbox.')
  if (!source.threadId) return openMail(account, source.messageId, options)
  // Fetch only routing metadata for the thread. Request a body only for the newest non-draft letter.
  const thread = await gmailRequest<{ id: string; messages: Message[] }>(account, `/threads/${source.threadId}?format=metadata&fields=id,messages(id,threadId,internalDate,labelIds)`, options)
  check()
  if (thread?.id !== source.threadId || !Array.isArray(thread.messages)) throw new Error('Gmail did not verify the linked conversation.')
  let latest: Message | undefined
  for (const row of thread.messages) {
    if (!validId(row?.id) || row.threadId !== thread.id || !/^-?\d{1,16}$/.test(row.internalDate ?? '') || !Number.isSafeInteger(Number(row.internalDate))) throw new Error('Invalid message in the linked conversation.')
    if (!labelList(row.labelIds === undefined ? [] : row.labelIds).includes('DRAFT') && (!latest || Number(row.internalDate) >= Number(latest.internalDate))) latest = row
  }
  if (!latest) throw new GmailRequestError('This conversation no longer contains a readable message.', 404, false)
  const mail = await openMail(account, latest.id, options)
  check()
  if (mail.threadId !== thread.id || mail.labelIds.includes('DRAFT')) throw new Error('The linked conversation changed while opening.')
  return mail
}

export function originalMailUrl(account: MailAccount, message: MailDetail | string): string | null {
  const active = gmailAuth.current()
  if (!active || active.id !== account.id || active.email !== account.email || (typeof message !== 'string' && !isCurrentMailDetail(active, message))) return null
  const id = typeof message === 'string' ? message : message.threadId || message.id
  if (!validId(id)) return null
  const url = new URL('https://mail.google.com/mail/')
  url.searchParams.set('authuser', active.email)
  url.hash = `all/${id}`
  return url.href
}

const changes = {
  read: [[], ['UNREAD']], unread: [['UNREAD'], []], star: [['STARRED'], []], unstar: [[], ['STARRED']],
  archive: [[], ['INBOX']], inbox: [['INBOX'], []], untrash: [[], ['TRASH']], notSpam: [['INBOX'], ['SPAM']],
} as const
export type MailAction = keyof typeof changes

export async function changeMail(account: MailAccount, id: string, action: MailAction, { signal }: Options = {}): Promise<readonly string[]> {
  const { check } = gmailGuard(account, signal), path = messagePath(id)
  if (!Object.prototype.hasOwnProperty.call(changes, action)) throw new Error('Unsupported Gmail message action.')
  const [addLabelIds, removeLabelIds] = changes[action], untrash = action === 'untrash'
  const ack = await gmailRequest<{ id: string } | undefined>(account, `${path}/${untrash ? 'untrash' : 'modify'}?fields=id`, {
    signal, method: 'POST', body: untrash ? undefined : { addLabelIds, removeLabelIds },
  })
  check()
  if (ack !== undefined && ack?.id !== id) throw new Error('Gmail did not acknowledge the selected message. Check its labels.')
  const message = await gmailRequest<Message>(account, `${path}?format=minimal&fields=id,labelIds`, { signal })
  check()
  if (message?.id !== id) throw new Error('Gmail did not verify the selected message. Refresh its labels.')
  const labels = labelList(message.labelIds)
  if (!addLabelIds.every(label => labels.includes(label)) || removeLabelIds.some(label => labels.includes(label))) {
    throw new Error('Gmail acknowledged the request but the requested labels could not be verified. Refresh this mailbox.')
  }
  return labels
}
