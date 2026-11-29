import { Capacitor, registerPlugin } from '@capacitor/core'
import { googleIdentity, hasNativeOAuthConfig, hasWebOAuthConfig, requestGoogleWebGrant, timedGoogleCall } from '@/lib/sync/gdrive-auth'

export type MailAccount = Readonly<{ id: string; email: string }>
export const GMAIL_BASE = 'https://gmail.googleapis.com/gmail/v1/users/me'
const MODIFY = 'https://www.googleapis.com/auth/gmail.modify'
const EMAIL = 'https://www.googleapis.com/auth/userinfo.email'
const LOCAL_SESSION_LIMIT_MS = 5 * 60_000
const CANCELLED = 'Gmail sign-in was cancelled.'
const INVALID_GRANT = 'Google did not return a Gmail grant with only the required permissions. No mailbox was connected.'

type AndroidGrant = { accessToken: string; scopes: string[]; expiresIn?: number }
type GmailConsent = { authorize(): Promise<AndroidGrant> }
let consent: GmailConsent | undefined

export function gmailUnavailable(): string | null {
  if (Capacitor.isNativePlatform()) {
    if (Capacitor.getPlatform() !== 'android') return 'Mail Cleaner is unavailable in this native app. Use the web app to connect Gmail.'
    if (!hasNativeOAuthConfig()) return 'Gmail is not configured in this Android build. Your local features do not need a Google account.'
    if (!Capacitor.isPluginAvailable('GmailConsent')) return 'This Android app does not include separate Gmail consent. Use the web app to connect Gmail.'
    return null
  }
  if (!hasWebOAuthConfig()) return 'Gmail is not configured in this build. Your local features do not need a Google account.'
  return null
}

async function requestAndroidGrant() {
  let grant: AndroidGrant
  try {
    consent ??= registerPlugin<GmailConsent>('GmailConsent')
    grant = await consent.authorize()
  } catch (err) {
    const code = (err as { code?: string } | null)?.code
    if (code === 'CANCELLED') throw new Error(CANCELLED)
    if (code === 'SCOPES_REJECTED') throw new Error(INVALID_GRANT)
    if (code === 'APK_REGISTRATION_MISMATCH') throw new Error('This installation does not match the registered SelfSync Android client, package and signing certificate. No Gmail account was connected.')
    if (code === 'BUSY') throw new Error('Finish the open Gmail sign-in before trying again.')
    if (code === 'PLAY_SERVICES_UNAVAILABLE') throw new Error('Google Play services are unavailable. No mailbox was connected.')
    throw new Error('Gmail authorization did not finish. No mailbox was connected.')
  }
  const scopes = new Set(Array.isArray(grant?.scopes) ? grant.scopes.map(s => s === EMAIL ? 'email' : s) : [])
  if (typeof grant?.accessToken !== 'string' || !/^[!-~]+$/.test(grant.accessToken) || scopes.size !== 3
    || !scopes.has('openid') || !scopes.has('email') || !scopes.has(MODIFY)) throw new Error(INVALID_GRANT)

  const now = Date.now()
  // Without SDK expiry this is our local reconnect deadline, not Google's token lifetime.
  let expiresAt = now + LOCAL_SESSION_LIMIT_MS
  if (grant.expiresIn !== undefined) {
    expiresAt = now + Math.floor((grant.expiresIn - 30) * 1000)
    if (!Number.isFinite(grant.expiresIn) || !Number.isSafeInteger(expiresAt) || expiresAt <= now) {
      throw new Error('Google returned an expired or invalid Gmail grant.')
    }
  }
  return { accessToken: grant.accessToken, expiresAt }
}

class GmailAuth {
  private session: { account: MailAccount; accessToken: string; expiresAt: number } | null = null
  private generation = 0
  private cancelPending: ((reason: Error) => void) | null = null

  async connect(): Promise<MailAccount> {
    this.disconnect()
    const generation = this.generation
    const unavailable = gmailUnavailable()
    if (unavailable) throw new Error(unavailable)
    const stillConnecting = () => { if (generation !== this.generation) throw new Error(CANCELLED) }
    const cancelled = new Promise<never>((_, reject) => { this.cancelPending = reject })
    const wait = <T>(request: Promise<T>) => Promise.race([request, cancelled])
    try {
      const grant = await wait(Capacitor.isNativePlatform() ? requestAndroidGrant() : requestGoogleWebGrant(MODIFY))
      stillConnecting()
      const identity = await wait(googleIdentity(grant.accessToken))
      stillConnecting()
      const mailbox = await wait(timedGoogleCall(async signal => {
        stillConnecting()
        const response = await fetch(`${GMAIL_BASE}/profile?fields=emailAddress`, {
          headers: { Authorization: `Bearer ${grant.accessToken}` }, cache: 'no-store', redirect: 'error', signal,
        })
        return response.ok ? (await response.json()).emailAddress : null
      }))
      stillConnecting()
      if (typeof mailbox !== 'string' || mailbox.toLowerCase() !== identity.email) {
        throw new Error('Could not verify the selected Gmail mailbox. No cleaner session was opened.')
      }
      if (grant.expiresAt <= Date.now()) throw new Error('The Gmail session ended before verification finished. Reconnect to continue.')
      const account = Object.freeze({ id: identity.sub, email: identity.email })
      this.session = { ...grant, account }
      return account
    } finally { if (generation === this.generation) this.cancelPending = null }
  }

  current(): MailAccount | null {
    if (this.session && (this.session.expiresAt <= Date.now() || gmailUnavailable())) this.disconnect()
    return this.session?.account ?? null
  }

  expiresAt() { return this.session?.expiresAt ?? 0 }

  credential(expected: MailAccount): string {
    const current = this.current()
    if (!current || current.id !== expected.id || current.email !== expected.email) {
      throw new Error('The Gmail account changed or the local session ended. Reconnect the same account to continue.')
    }
    return this.session!.accessToken
  }

  invalidate(token: string) { if (this.session?.accessToken === token) this.disconnect() }

  disconnect() {
    this.generation++
    this.cancelPending?.(new Error(CANCELLED))
    this.cancelPending = null
    this.session = null
  }
}

export const gmailAuth = new GmailAuth()
