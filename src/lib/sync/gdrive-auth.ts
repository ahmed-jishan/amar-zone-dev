import { Capacitor } from '@capacitor/core'
import { clientId } from './googleProject.cjs'

export type GDriveUserInfo = { email?: string; name?: string; picture?: string }
export type GDriveBackupFile = { id: string; name: string; size?: string; createdTime?: string; modifiedTime?: string }
type Token = { accessToken: string; expiresAt: number }
type TokenResponse = { access_token?: string; expires_in?: number | string; scope?: string; error?: string }

declare global {
  interface Window {
    google?: { accounts?: { oauth2?: {
      initTokenClient: (config: {
        client_id: string; scope: string; prompt: string; include_granted_scopes: boolean
        callback: (response: TokenResponse) => void; error_callback: () => void
      }) => { requestAccessToken: () => void }
    } } }
    Capacitor?: { isNativePlatform?: () => boolean; Plugins?: Record<string, any> }
  }
}

const WEB_ID = clientId(process.env.NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID, 'web')
const ANDROID_ID = clientId(process.env.NEXT_PUBLIC_GOOGLE_ANDROID_CLIENT_ID, 'android')
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.appdata'
const FILES = 'https://www.googleapis.com/drive/v3/files'
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files'
const TIMEOUT = 30000
const GIS_URL = 'https://accounts.google.com/gsi/client'
let gisLoading: Promise<void> | undefined

export function hasWebOAuthConfig() { return Boolean(WEB_ID) }
export function hasNativeOAuthConfig() { return Boolean(ANDROID_ID) }

/** auth: sign in again. quota: Drive is full. Everything else may work later. */
export class DriveError extends Error {
  constructor(message: string, readonly kind: 'auth' | 'quota' | 'other' = 'other') { super(message) }
}

export function timedGoogleCall<T>(call: (signal: AbortSignal) => Promise<T>, limit = TIMEOUT): Promise<T> {
  const controller = new AbortController()
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => { controller.abort(); reject(new Error('Google did not respond in time. Reconnect to try again.')) }, limit)
    Promise.resolve().then(() => call(controller.signal)).then(resolve, reject).finally(() => clearTimeout(timer))
  })
}

function loadGoogleIdentity(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve()
  if (gisLoading) return gisLoading
  gisLoading = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${GIS_URL}"]`)
    const script = existing || document.createElement('script')
    const finish = () => {
      clearTimeout(timer)
      script.removeEventListener('load', finish)
      script.removeEventListener('error', finish)
      if (window.google?.accounts?.oauth2) resolve()
      else {
        script.remove()
        reject(new Error('Google sign-in could not load. Check your connection and try again.'))
      }
    }
    const timer = setTimeout(finish, TIMEOUT)
    script.addEventListener('load', finish)
    script.addEventListener('error', finish)
    if (!existing) {
      script.src = GIS_URL
      script.async = true
      document.head.appendChild(script)
    }
  }).finally(() => { gisLoading = undefined })
  return gisLoading
}

// A fresh client per user gesture. Do not combine previous grants or reuse another feature's token.
export async function requestGoogleWebGrant(apiScope: string, profile = false): Promise<Token> {
  if (!WEB_ID) throw new Error('Google sign-in is not configured in this build.')
  if (typeof window === 'undefined' || Capacitor.isNativePlatform()) throw new Error('This Google sign-in requires a web browser.')
  if (!window.google?.accounts?.oauth2) await loadGoogleIdentity()
  const oauth = window.google?.accounts?.oauth2
  if (!oauth) throw new Error('Google sign-in is unavailable.')
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Google sign-in timed out. Try again.')), TIMEOUT)
    try {
      oauth.initTokenClient({
        client_id: WEB_ID,
        scope: `openid email ${profile ? 'profile ' : ''}${apiScope}`,
        include_granted_scopes: false,
        prompt: 'consent select_account',
        callback: response => {
          clearTimeout(timer)
          const granted = (response.scope || '').split(/\s+/).filter(Boolean)
          const allowed = ['openid', 'email', 'https://www.googleapis.com/auth/userinfo.email', apiScope]
          if (profile) allowed.push('profile', 'https://www.googleapis.com/auth/userinfo.profile')
          if (response.error || !response.access_token || !granted.includes(apiScope) || granted.some(scope => !allowed.includes(scope))) {
            reject(new Error('The separate permission was not granted. No account was connected.'))
            return
          }
          const lifetime = Number(response.expires_in)
          if (!Number.isFinite(lifetime) || lifetime <= 30) { reject(new Error('Google returned an expired or invalid grant.')); return }
          resolve({ accessToken: response.access_token, expiresAt: Date.now() + (lifetime - 30) * 1000 })
        },
        error_callback: () => { clearTimeout(timer); reject(new Error('Google sign-in was closed or blocked.')) },
      }).requestAccessToken()
    } catch (error) { clearTimeout(timer); reject(error) }
  })
}

export async function googleIdentity(token: string): Promise<{ sub: string; email: string; name?: string; picture?: string }> {
  const data = await timedGoogleCall(async signal => {
    const response = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store', signal })
    if (!response.ok) throw new Error('Google could not verify the selected account. Reconnect to continue.')
    return response.json()
  })
  if (typeof data.sub !== 'string' || !data.sub || typeof data.email !== 'string' || !data.email.includes('@') || data.email_verified !== true) {
    throw new Error('Google did not return a verified account identity.')
  }
  return { sub: data.sub, email: data.email.trim().toLowerCase(), name: data.name, picture: data.picture }
}

// Never import bearer tokens or a last-file pointer from the old combined Gmail/Drive login.
function discardLegacyCredentials() {
  if (typeof window === 'undefined') return
  try {
    localStorage.removeItem('amar-zone-gdrive-token')
    localStorage.removeItem('amar-zone-gdrive-backup-file-id')
  } catch { /* The old keys are never used, including when storage is inaccessible. */ }
}

async function driveResponse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const hint = response.status === 401 ? ' Reconnect your Drive account.' : response.status === 403 ? ' Check Drive permission and quota.' : ''
    const reason = response.status === 403 ? await response.text().catch(() => '') : ''
    throw new DriveError(`Google Drive request failed (${response.status}).${hint}`,
      response.status === 401 ? 'auth' : /quota/i.test(reason) ? 'quota' : 'other')
  }
  return response.json() as Promise<T>
}

export class GDriveAuth {
  private session: (Token & { profile: GDriveUserInfo }) | null = null
  private connecting = false
  private generation = 0
  private nativeInitialized = false
  private account = ''
  private resuming: Promise<GDriveUserInfo> | null = null

  constructor() { discardLegacyCredentials() }

  isConfigured(): boolean {
    if (Capacitor.isNativePlatform()) return Capacitor.getPlatform() === 'android' && Boolean(WEB_ID && ANDROID_ID)
    return Boolean(WEB_ID)
  }

  async connect(): Promise<GDriveUserInfo> {
    if (!this.isConfigured()) throw new Error('Google Drive sign-in is not configured for this build. Local data is still available.')
    if (this.connecting) throw new Error('Google Drive sign-in is already in progress.')
    this.connecting = true
    const generation = ++this.generation
    const stillConnecting = () => { if (generation !== this.generation) throw new Error('Drive sign-in was cancelled.') }
    this.session = null
    try {
      let token: Token
      let profile: GDriveUserInfo
      if (Capacitor.isNativePlatform()) {
        const { GoogleAuth } = await this.native()
        stillConnecting()
        const user = await timedGoogleCall(() => GoogleAuth.signIn())
        const auth = user.authentication as typeof user.authentication & { expires?: number }
        if (!auth?.accessToken || !user.email) throw new Error('Google did not return a Drive account and token.')
        const expiresAt = auth.expires == null ? Date.now() + 3300000 : Number(auth.expires) * 1000 - 30000
        if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) throw new Error('Google returned an expired Drive grant. Reconnect to continue.')
        token = { accessToken: auth.accessToken, expiresAt }
        profile = { email: user.email, name: user.name, picture: user.imageUrl }
      } else {
        token = await requestGoogleWebGrant(DRIVE_SCOPE, true)
        stillConnecting()
        const identity = await googleIdentity(token.accessToken)
        profile = { email: identity.email, name: identity.name, picture: identity.picture }
      }
      stillConnecting()
      await timedGoogleCall(async signal => driveResponse(await fetch(`${FILES}?spaces=appDataFolder&fields=files(id)&pageSize=1`, {
        headers: { Authorization: `Bearer ${token.accessToken}` }, signal,
      })))
      stillConnecting()
      this.session = { ...token, profile }
      this.account = profile.email ?? ''
      return profile
    } catch (error) {
      const detail = error as { code?: unknown; message?: unknown } | null
      if (Capacitor.isNativePlatform() && (/^(10|DEVELOPER_ERROR)$/.test(String(detail?.code))
        || /DEVELOPER_ERROR|(?:^|\s)10:/.test(String(detail?.message)))) {
        throw new Error('Google rejected this Android app identity. Check the registered package and signing certificate, or save an encrypted backup through Android Files.')
      }
      throw error
    } finally { this.connecting = false }
  }

  private async native() {
    const { GoogleAuth } = await import('@codetrix-studio/capacitor-google-auth')
    if (!this.nativeInitialized) {
      await timedGoogleCall(() => GoogleAuth.initialize({ clientId: WEB_ID, scopes: ['profile', 'email', DRIVE_SCOPE], grantOfflineAccess: false }))
      this.nativeInitialized = true
    }
    return { GoogleAuth } // Wrapped: awaiting the bare plugin proxy would call its missing then().
  }

  /** Android can renew the grant for the account already chosen, without a screen. A browser cannot. */
  resume(email: string): Promise<GDriveUserInfo> {
    if (this.isConnected() && this.sameAccount(email)) return this.getUserInfo()
    this.resuming ??= this.renew(email).finally(() => { this.resuming = null })
    return this.resuming
  }

  private sameAccount(email: string) { return this.session?.profile.email?.toLowerCase() === email.toLowerCase() }

  private async renew(email: string): Promise<GDriveUserInfo> {
    if (!email || !this.isConfigured() || !Capacitor.isNativePlatform()) throw new DriveError('Connect Google Drive to continue.', 'auth')
    if (this.connecting) throw new Error('Google Drive sign-in is already in progress.')
    const generation = this.generation
    const { GoogleAuth } = await this.native()
    const auth = await timedGoogleCall(() => GoogleAuth.refresh()).catch(error => {
      if (/not logged in/i.test(String(error?.message))) throw new DriveError('Connect Google Drive to continue.', 'auth')
      throw error
    }) as { accessToken?: string; expires?: number }
    if (!auth?.accessToken) throw new DriveError('Connect Google Drive to continue.', 'auth')
    // The phone may hold several accounts. Never write one person's backup into another account.
    const identity = await googleIdentity(auth.accessToken)
    if (identity.email !== email.trim().toLowerCase()) throw new DriveError('A different Google account is signed in. Reconnect the backup account.', 'auth')
    if (generation !== this.generation) throw new Error('Drive sign-in was cancelled.')
    // The plugin only returns tokens with at least a minute left.
    const expiresAt = Number.isFinite(Number(auth.expires)) && auth.expires ? Number(auth.expires) * 1000 - 30000 : Date.now() + 50000
    const profile = { email, name: identity.name, picture: identity.picture }
    this.session = { accessToken: auth.accessToken, expiresAt, profile }
    this.account = email
    return profile
  }

  async disconnect(): Promise<void> {
    ++this.generation
    this.session = null
    this.account = ''
    discardLegacyCredentials()
    // GIS revoke also revokes other grants from the same project. Disconnect only this local session.
    if (this.nativeInitialized) {
      this.nativeInitialized = false
      const { GoogleAuth } = await import('@codetrix-studio/capacitor-google-auth')
      await GoogleAuth.signOut()
    }
  }

  isConnected(): boolean { return this.isConfigured() && !!this.session && this.session.expiresAt > Date.now() }

  async getValidToken(): Promise<string> {
    if (!this.isConnected() && this.account && Capacitor.isNativePlatform()) await this.resume(this.account)
    if (!this.isConnected()) throw new DriveError('Connect Google Drive to continue. No current Drive session.', 'auth')
    return this.session!.accessToken
  }

  async getUserInfo(): Promise<GDriveUserInfo> {
    await this.getValidToken()
    return { ...this.session!.profile }
  }

  private async upload(token: string, name: string, content: string, mimeType: string) {
    if (/[\r\n]/.test(mimeType)) throw new Error('Invalid backup media type.')
    const boundary = `selfsync-${crypto.randomUUID()}`
    const metadata = JSON.stringify({ name, parents: ['appDataFolder'], mimeType })
    // Drive v3 expects multipart/related, not the multipart/form-data generated by FormData.
    const body = [
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n`,
      `--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n${content}\r\n--${boundary}--\r\n`,
    ].join('')
    return timedGoogleCall(async signal => driveResponse<GDriveBackupFile>(await fetch(`${UPLOAD}?uploadType=multipart&fields=id,name,size,createdTime,modifiedTime`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': `multipart/related; boundary=${boundary}` }, body, signal,
    })), TIMEOUT + body.length / 20) // Allow slow mobile data, about 20 KB/s.
  }

  async uploadToAppDataFolder(name: string, content: string, mimeType = 'application/json'): Promise<GDriveBackupFile> {
    return this.upload(await this.getValidToken(), name, content, mimeType)
  }

  private async backupPage(token: string, size: number, cursor?: string) {
    const params = new URLSearchParams({
      spaces: 'appDataFolder', fields: 'nextPageToken,files(id,name,size,createdTime,modifiedTime)', orderBy: 'modifiedTime desc',
      q: "(name contains 'selfsync-backup' or name contains 'amar-zone-backup') and trashed=false", pageSize: String(size),
    })
    if (cursor) params.set('pageToken', cursor)
    return timedGoogleCall(async signal => driveResponse<{ files?: GDriveBackupFile[]; nextPageToken?: string }>(await fetch(`${FILES}?${params}`, {
      headers: { Authorization: `Bearer ${token}` }, cache: 'no-store', signal,
    })))
  }

  async listBackups(): Promise<GDriveBackupFile[]> {
    const token = await this.getValidToken()
    const files: GDriveBackupFile[] = []
    const seen = new Set<string>()
    let cursor: string | undefined
    do {
      const page = await this.backupPage(token, 1000, cursor)
      files.push(...(page.files || []))
      cursor = page.nextPageToken
      if (cursor && seen.has(cursor)) throw new Error('Drive returned an inconsistent backup list. Try again.')
      if (cursor) seen.add(cursor)
    } while (cursor)
    return files
  }

  async upsertBackupFile(content: string, backupName: string, mimeType = 'application/json'): Promise<GDriveBackupFile> {
    try { JSON.parse(content) } catch { throw new Error('Backup JSON is invalid and cannot be uploaded.') }
    const token = await this.getValidToken()
    const file = (await this.backupPage(token, 1)).files?.[0]
    if (file) {
      const updated = await timedGoogleCall(async signal => {
        const response = await fetch(`${UPLOAD}/${encodeURIComponent(file.id)}?uploadType=media&fields=id,name,size,createdTime,modifiedTime`, {
          method: 'PATCH', headers: { Authorization: `Bearer ${token}`, 'Content-Type': mimeType }, body: content, signal,
        })
        return response.status === 404 ? null : driveResponse<GDriveBackupFile>(response)
      })
      if (updated) return updated
    }
    return this.upload(token, backupName, content, mimeType)
  }

  private async download(token: string, fileId: string) {
    if (!fileId) throw new Error('drive_file_missing')
    return timedGoogleCall(async signal => {
      const response = await fetch(`${FILES}/${encodeURIComponent(fileId)}?alt=media`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store', signal })
      if (!response.ok) throw new DriveError(`Drive download failed (${response.status}).`, response.status === 401 ? 'auth' : 'other')
      return response.text()
    }, TIMEOUT * 4)
  }

  async downloadBackup(): Promise<string> {
    const token = await this.getValidToken()
    const file = (await this.backupPage(token, 1)).files?.[0]
    if (!file) throw new Error('drive_file_missing')
    return this.download(token, file.id)
  }

  async downloadFile(fileId: string): Promise<string> { return this.download(await this.getValidToken(), fileId) }

  async deleteFile(fileId: string): Promise<void> {
    if (!fileId) throw new Error('drive_file_missing')
    const token = await this.getValidToken()
    const response = await fetch(`${FILES}/${encodeURIComponent(fileId)}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } })
    if (!response.ok) throw new Error(`Drive delete failed (${response.status}).`)
  }
}

export const gdriveAuth = new GDriveAuth()
