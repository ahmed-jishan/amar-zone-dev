import { GMAIL_BASE, gmailAuth, type MailAccount } from './gmailAuth'

type RequestOptions = { method?: 'GET' | 'POST' | 'PUT'; body?: object; signal?: AbortSignal }
const id = '[A-Za-z0-9_-]{1,200}'
const routes = {
  GET: new RegExp(`^/(?:messages(?:/${id}(?:/attachments/[A-Za-z0-9_-]{1,2048})?)?|drafts(?:/${id})?|threads/${id}|profile|history)$`),
  POST: new RegExp(`^/(?:messages/(?:send|batchModify|batchDelete|${id}/(?:modify|untrash))|drafts(?:/send)?)$`),
  PUT: new RegExp(`^/drafts/${id}$`),
}
const readParams = new Set(['fields', 'q', 'labelIds', 'includeSpamTrash', 'maxResults', 'pageToken', 'format', 'metadataHeaders'])
const historyParams = new Set(['fields', 'startHistoryId', 'maxResults', 'pageToken'])

export class GmailRequestError extends Error {
  constructor(message: string, readonly status: number | null, readonly ambiguous: boolean) { super(message) }
}
export class GmailResponseTooLarge extends Error {}

// Pin the activation, not just the address or bearer: both may be identical after A -> B -> A.
export function gmailGuard(account: MailAccount, signal?: AbortSignal) {
  const lease = gmailAuth.signalFor(account), token = gmailAuth.credential(account)
  const check = () => {
    if (signal?.aborted || lease.aborted || gmailAuth.signalFor(account) !== lease || gmailAuth.credential(account) !== token) {
      throw new DOMException('Stopped. The request or the active Gmail mailbox changed.', 'AbortError')
    }
  }
  check()
  return { check, lease, token }
}

export async function gmailRequest<T>(account: MailAccount, path: string, { method = 'GET', body, signal }: RequestOptions = {}): Promise<T> {
  const { check, lease, token } = gmailGuard(account, signal)
  const write = method !== 'GET'
  const endpoint = typeof path === 'string' && path.length <= 20_000 ? path.split('?', 1)[0] : ''
  if (!endpoint || /[\s\\#\u0000-\u001f\u007f]/u.test(path)
    || typeof method !== 'string' || !Object.prototype.hasOwnProperty.call(routes, method) || !routes[method].test(endpoint) || (!write && body !== undefined)
    || (endpoint === '/messages/batchDelete' && !gmailAuth.canDeleteForever(account))) {
    throw new Error('Unsupported Gmail request.')
  }
  const url = new URL(`${GMAIL_BASE}${path}`)
  const params = endpoint === '/history' ? historyParams : readParams
  for (const key of url.searchParams.keys()) {
    if ((write || endpoint === '/profile') ? key !== 'fields' : !params.has(key)) throw new Error('Unsupported Gmail request parameter.')
  }
  const data = body === undefined ? undefined : JSON.stringify(body)
  const controller = new AbortController(), abort = () => controller.abort()
  const timer = setTimeout(abort, 30_000)
  signal?.addEventListener('abort', abort, { once: true }); lease.addEventListener('abort', abort, { once: true })
  const active = () => {
    check()
    if (controller.signal.aborted) throw new DOMException('Gmail did not respond in time.', 'TimeoutError')
  }
  let dispatched = false, status: number | null = null
  try {
    active()
    dispatched = true
    const response = await fetch(url.href, {
      method, headers: { Authorization: `Bearer ${token}`, ...(data !== undefined && { 'Content-Type': 'application/json' }) },
      body: data, signal: controller.signal, credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer',
    })
    status = response.status
    try { active() } finally { if (status === 401) gmailAuth.invalidate(token, lease) }
    if (!response.ok) {
      const ambiguous = write && (status === 408 || status >= 500)
      const hint = status === 401 ? 'Reconnect this mailbox.' : ambiguous ? 'Check this mailbox before trying again.' : 'Check the mailbox and Gmail permissions.'
      throw new GmailRequestError(`Gmail request failed (${status}). ${hint}`, status, ambiguous)
    }
    if (status === 204 || endpoint.startsWith('/messages/batch')) return undefined as T // Batches answer with an empty body.

    // Count decompressed bytes as they arrive; Content-Length may be compressed, absent, or inaccurate.
    const limit = url.searchParams.get('format') === 'full' ? 2 * 1024 * 1024 : 256 * 1024
    const tooLarge = () => new GmailResponseTooLarge('Gmail returned more data than can be safely opened here.')
    if (Number(response.headers.get('Content-Length')) > limit) throw tooLarge()
    if (!response.body) throw new Error('Gmail returned no response body.')
    const reader = response.body.getReader(), decoder = new TextDecoder('utf-8', { fatal: true })
    let bytes = 0, text = ''
    try {
      for (;;) {
        const chunk = await reader.read()
        active()
        if (chunk.done) break
        bytes += chunk.value.byteLength
        if (bytes > limit) throw tooLarge()
        text += decoder.decode(chunk.value, { stream: true })
      }
    } finally { reader.releaseLock() }
    try { return JSON.parse(text + decoder.decode()) as T }
    catch { throw new Error('Gmail returned an unreadable response.') }
  } catch (error) {
    if (error instanceof GmailRequestError) throw error
    if (write && dispatched && (status === null || status === 408 || status >= 500 || (status >= 200 && status < 300))) {
      throw new GmailRequestError('Gmail may have received the change. Check this mailbox before trying again.', status, true)
    }
    check()
    throw error
  } finally {
    clearTimeout(timer); signal?.removeEventListener('abort', abort); lease.removeEventListener('abort', abort)
    controller.abort()
  }
}
