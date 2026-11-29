import { Capacitor } from '@capacitor/core'
import { googleIdentity, hasWebOAuthConfig, requestGoogleWebGrant, timedGoogleCall } from '@/lib/sync/gdrive-auth'

export type MailAccount = Readonly<{ id: string; email: string }>
export const GMAIL_BASE = 'https://gmail.googleapis.com/gmail/v1/users/me'
const MODIFY = 'https://www.googleapis.com/auth/gmail.modify'

export function gmailUnavailable(): string | null {
  if (Capacitor.isNativePlatform()) return 'This native app cannot request Gmail permission separately. Use the web app for Mail Cleaner. Drive backup does not need Gmail.'
  if (!hasWebOAuthConfig()) return 'Gmail is not configured in this build. Your local features do not need a Google account.'
  return null
}

class GmailAuth {
  private session: { account: MailAccount; accessToken: string; expiresAt: number } | null = null
  private generation = 0

  async connect(): Promise<MailAccount> {
    this.disconnect()
    const generation = this.generation
    const unavailable = gmailUnavailable()
    if (unavailable) throw new Error(unavailable)
    const stillConnecting = () => { if (generation !== this.generation) throw new Error('Gmail sign-in was cancelled.') }
    const grant = await requestGoogleWebGrant(MODIFY)
    stillConnecting()
    const identity = await googleIdentity(grant.accessToken)
    stillConnecting()
    const mailbox = await timedGoogleCall(async signal => {
      const response = await fetch(`${GMAIL_BASE}/profile?fields=emailAddress`, {
        headers: { Authorization: `Bearer ${grant.accessToken}` }, cache: 'no-store', signal,
      })
      return response.ok ? (await response.json()).emailAddress : null
    })
    if (typeof mailbox !== 'string' || mailbox.toLowerCase() !== identity.email) {
      throw new Error('Could not verify the selected Gmail mailbox. No cleaner session was opened.')
    }
    stillConnecting()
    const account = Object.freeze({ id: identity.sub, email: identity.email })
    this.session = { ...grant, account }
    return account
  }

  current(): MailAccount | null {
    return this.session && this.session.expiresAt > Date.now() && !gmailUnavailable() ? this.session.account : null
  }

  expiresAt() { return this.session?.expiresAt ?? 0 }

  credential(expected: MailAccount): string {
    const current = this.current()
    if (!current || current.id !== expected.id || current.email !== expected.email) {
      throw new Error('The Gmail account changed or the grant expired. Reconnect the same account to continue.')
    }
    return this.session!.accessToken
  }

  invalidate(token: string) { if (this.session?.accessToken === token) this.disconnect() }

  disconnect() { this.generation++; this.session = null }
}

export const gmailAuth = new GmailAuth()
