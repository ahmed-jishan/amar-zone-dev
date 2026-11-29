'use client'

import { type ReactNode, useEffect, useRef, useState } from 'react'
import { Fingerprint, Lock, Unlock } from 'lucide-react'
import { Capacitor } from '@capacitor/core'
import { useSettingsStore } from '@/features/settings/store/settingsStore'
import { verifyDeviceBiometric } from '@/features/settings/utils/biometricAuth'
import { checkPinAttempt, hashPin, isLegacyPinHash, normalizePin, pinRetryUntil, resetPinRetries, validPin } from '@/features/settings/utils/security'

export default function AppLockGate({ children, fallback }: { children: ReactNode; fallback?: ReactNode }) {
  const bn = useSettingsStore(s => s.language === 'bn')
  const pinEnabled = useSettingsStore(s => s.pinEnabled)
  const pinHash = useSettingsStore(s => s.pinHash)
  const biometric = useSettingsStore(s => s.biometricLockEnabled)
  const autoLock = useSettingsStore(s => s.autoLockEnabled)
  const minutes = useSettingsStore(s => s.autoLockMinutes)
  const hydrated = useSettingsStore(s => s._hydrated)
  const [mounted, setMounted] = useState(false)
  const [unlockedFor, setUnlockedFor] = useState<string | null>(null)
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const locked = pinEnabled && (!pinHash || unlockedFor !== pinHash)

  useEffect(() => {
    setMounted(true)
    if (!Capacitor.isNativePlatform()) return
    const frame = requestAnimationFrame(() => {
      void import('@capacitor/splash-screen').then(({ SplashScreen }) => SplashScreen.hide({ fadeOutDuration: 100 })).catch(() => undefined)
    })
    return () => cancelAnimationFrame(frame)
  }, [])

  useEffect(() => {
    if (!pinEnabled || locked || !autoLock) return
    const duration = (Number.isFinite(minutes) ? Math.max(1, Math.min(60, minutes)) : 5) * 60000
    let deadline = Date.now() + duration
    const lock = () => { setUnlockedFor(null); setPin(''); setError('') }
    let timer = window.setTimeout(lock, duration)
    const onActivity = () => {
      if (Date.now() >= deadline) { lock(); return }
      deadline = Date.now() + duration
      window.clearTimeout(timer)
      timer = window.setTimeout(lock, duration)
    }
    const checkOnReturn = () => { if (!document.hidden && Date.now() >= deadline) lock() }
    document.addEventListener('pointerdown', onActivity, { passive: true })
    document.addEventListener('keydown', onActivity)
    document.addEventListener('wheel', onActivity, { passive: true })
    document.addEventListener('visibilitychange', checkOnReturn)
    window.addEventListener('pageshow', checkOnReturn)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('pointerdown', onActivity)
      document.removeEventListener('keydown', onActivity)
      document.removeEventListener('wheel', onActivity)
      document.removeEventListener('visibilitychange', checkOnReturn)
      window.removeEventListener('pageshow', checkOnReturn)
    }
  }, [autoLock, locked, minutes, pinEnabled])

  if (!mounted) return <>{fallback ?? <div role="status">SelfSync</div>}</>
  if (!hydrated) return <div role="alert" className="grid min-h-[100dvh] place-content-center gap-4 p-6 text-center">
    <p>{bn ? 'লক সেটিংস পড়া যায়নি। আপনার তথ্য মুছে ফেলা হয়নি।' : 'Lock settings could not be read. Your data has not been erased.'}</p>
    <p>{bn ? 'ফোনে জায়গা আছে কি না দেখুন। একমাত্র কপি থাকলে অ্যাপ মুছবেন না বা স্টোরেজ খালি করবেন না।' : 'Check device storage and the app version. Do not uninstall or clear app data if this is your only copy.'}</p>
    <button onClick={() => window.location.reload()}>{bn ? 'আবার চেষ্টা করুন' : 'Retry'}</button>
  </div>
  if (!locked) return <>{children}</>

  async function unlock(device = false) {
    if (pending.current || !pinHash) return
    pending.current = true
    setBusy(true)
    try {
      if (device) {
        if (!biometric || !await verifyDeviceBiometric()) {
          setError(bn ? 'ফোন লক দিয়ে যাচাই হয়নি। PIN ব্যবহার করুন।' : 'Device authentication did not complete. Use your app PIN.')
          return
        }
        resetPinRetries()
      } else {
        const result = await checkPinAttempt(pin, pinHash)
        if (result !== 'ok') {
          const seconds = Math.max(1, Math.ceil((pinRetryUntil() - Date.now()) / 1000))
          setError(result === 'wait' ? (bn ? `${seconds} সেকেন্ড পরে চেষ্টা করুন।` : `Try again in ${seconds} seconds.`) : (bn ? 'ভুল PIN' : 'Incorrect PIN'))
          setPin('')
          return
        }
      }
      const upgraded = !device && isLegacyPinHash(pinHash) && validPin(pin) ? await hashPin(pin) : pinHash
      if (useSettingsStore.getState().pinHash !== pinHash) return
      if (upgraded !== pinHash) useSettingsStore.getState().update({ pinHash: upgraded })
      setPin(''); setError(''); setUnlockedFor(upgraded)
    } catch {
      setError(bn ? 'PIN যাচাই করা যায়নি। আবার চেষ্টা করুন।' : 'Could not verify the PIN. Try again.')
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  return (
    <div className="app-lock-backdrop" role="dialog" aria-modal="true" aria-labelledby="app-lock-title">
      <div className="app-lock-card">
        <div className="app-lock-icon">
          <Lock size={24} />
        </div>
        <h2 id="app-lock-title" className="app-lock-title">{bn ? 'অ্যাপ লক করা আছে' : 'App locked'}</h2>
        <p className="app-lock-sub">{!pinHash ? (bn ? 'PIN সেটিংস অসম্পূর্ণ। সংরক্ষিত তথ্য পরিবর্তন করা হয়নি।' : 'Incomplete PIN settings. Stored data has not been changed.') : (bn ? 'চালু করতে আপনার PIN দিন।' : 'Enter your app PIN to continue.')}</p>

        {biometric && pinHash && (
          <button className="app-lock-biometric" onClick={() => void unlock(true)} disabled={busy}>
            <Fingerprint size={18} />
            {bn ? 'ফোন লক ব্যবহার করুন' : 'Use device authentication'}
          </button>
        )}

        <form className="app-lock-pin-row" onSubmit={e => { e.preventDefault(); void unlock() }}>
          <input
            className="app-lock-pin"
            type="password"
            inputMode={isLegacyPinHash(pinHash) ? 'text' : 'numeric'}
            maxLength={8}
            aria-label={bn ? 'অ্যাপ PIN' : 'App PIN'}
            autoComplete="current-password"
            value={pin}
            onChange={(event) => {
              setError('')
              setPin(isLegacyPinHash(pinHash) ? event.target.value : normalizePin(event.target.value))
            }}
            autoFocus
          />
          <button type="submit" className="app-lock-unlock" disabled={busy || !pinHash || !pin} aria-label={bn ? 'আনলক' : 'Unlock'}>
            <Unlock size={18} />
          </button>
        </form>
        {error && <p role="alert" className="app-lock-error">{error}</p>}
      </div>

      <style>{`
        .app-lock-backdrop {
          position: fixed;
          inset: 0;
          z-index: 1000;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 20px;
          background: radial-gradient(circle at 50% 0%, rgba(99, 102, 241, 0.18), transparent 35%), rgba(6, 8, 13, 0.92);
        }
        .app-lock-card {
          width: min(100%, 360px);
          border-radius: 22px;
          border: 1px solid rgba(255,255,255,0.1);
          background: linear-gradient(180deg, rgba(18, 23, 34, 0.96), rgba(9, 13, 22, 0.96));
          box-shadow: 0 24px 80px rgba(0,0,0,0.45);
          padding: 24px;
          color: #eef2ff;
          text-align: center;
        }
        .app-lock-icon {
          width: 54px;
          height: 54px;
          margin: 0 auto 14px;
          display: flex;
          align-items: center;
          justify-content: center;
          border-radius: 18px;
          color: #8b5cf6;
          background: rgba(139, 92, 246, 0.14);
          border: 1px solid rgba(139, 92, 246, 0.28);
        }
        .app-lock-title {
          font-size: 20px;
          font-weight: 800;
          margin: 0;
        }
        .app-lock-sub {
          margin: 8px 0 18px;
          color: rgba(226, 232, 240, 0.66);
          font-size: 13px;
          line-height: 1.45;
        }
        .app-lock-biometric {
          width: 100%;
          min-height: 44px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 9px;
          border-radius: 14px;
          border: 1px solid rgba(99, 102, 241, 0.34);
          background: rgba(99, 102, 241, 0.16);
          color: #c7d2fe;
          font-size: 13px;
          font-weight: 700;
          margin-bottom: 12px;
        }
        .app-lock-pin-row {
          display: grid;
          grid-template-columns: 1fr 46px;
          gap: 10px;
        }
        .app-lock-pin {
          height: 46px;
          border-radius: 14px;
          border: 1px solid rgba(255,255,255,0.1);
          background: rgba(15, 23, 42, 0.72);
          color: #f8fafc;
          padding: 0 14px;
          outline: none;
          letter-spacing: 5px;
          font-size: 20px;
          text-align: center;
        }
        .app-lock-pin:focus {
          border-color: rgba(99, 102, 241, 0.58);
          box-shadow: 0 0 0 3px rgba(99, 102, 241, 0.16);
        }
        .app-lock-unlock {
          height: 46px;
          border-radius: 14px;
          border: 1px solid rgba(34, 197, 94, 0.3);
          background: rgba(34, 197, 94, 0.14);
          color: #86efac;
          display: inline-flex;
          align-items: center;
          justify-content: center;
        }
        .app-lock-error {
          margin: 10px 0 0;
          color: #fca5a5;
          font-size: 12px;
          font-weight: 600;
        }
      `}</style>
    </div>
  )
}
