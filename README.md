# SelfSync

SelfSync is a local-first productivity app for Android. Start in **Today** to capture a task, record an expense, write a note, or choose a short focus session. No account is required. The APK contains the web app and Bengali font; it does not download the interface on startup.

| Area | What to expect |
|---|---|
| Tasks and focus | Lists, recurring tasks, check-ins, focus sessions, local-day reporting and reminders. A saved time, a scheduled Android alarm and confirmed delivery are different states. |
| Money | Wallets, income, expenses, loans, repayments and reports. Transfers and loan principal are not ordinary spending. A daily allowance is an estimate for one wallet and currency, based on the bills, reserve and horizon you enter. |
| Prayer and Quran | Prayer times are calculated locally for the configured location and method. Check the location, calculation settings and device notification permissions. New Quran text/audio, reverse geocoding and nearby lookups may require internet. |
| Notes, health and Zakat | Notes use Trash before permanent deletion. Previously stored password notes are not an encrypted vault. BMI handles metric and imperial measurements; Zakat distinguishes manual, online, cached and unavailable rates. |
| Backup and privacy | Preview a versioned file before restore. Device credentials and password notes are not portable. The app PIN guards the interface, not the underlying record storage. Keep a verified backup before replacing an installation. |
| Optional connections | Encrypted Drive backups are manual generations, not continuous two-way sync. Optical QR and internet-assisted peer transfer have different requirements. Gmail requires its own user-initiated grant, separate from Drive. Older local-only APKs do not acquire a connection when Cloud settings change. |

See the [Bengali audit and verification notes](SELFSYNC_AUDIT_BN.md). The original findings refer to commit `4913131`; check the implementation update for current results and outstanding device tests.

## Develop and verify

Use Node 22 or newer, npm and the committed lockfile. Android builds need the Android SDK (platform 34) and a compatible JDK (CI uses 17). The project uses Next.js static export and Capacitor, not Flutter. `npm run dev` starts the development server; `npm run build` produces the self-contained `out/` directory.

```sh
npm ci
npm test
npm run lint
npm run typecheck
npm run build
npx playwright-core install --only-shell chromium
npm run test:browser
```

The browser suite serves **the production export** on localhost, blocks external requests and uses fresh profiles. `SELFSYNC_BENCH_RUNS=20` additionally measures navigation-to-ready in fresh Chromium contexts with 500 tasks and 2,000 transactions. This is a desktop-browser measurement, not Android launch time or a comparison to Flutter.

## Build an APK

```sh
npm run build
npm run cap:sync
```

From `android/`, run `bash gradlew :app:testDebugUnitTest :app:assemblePreview` on Linux/macOS or `.\gradlew.bat :app:testDebugUnitTest :app:assemblePreview` on Windows. The output is `android/app/build/outputs/apk/preview/app-preview.apk`.

**Preview** is optimized and signed with a development key under `com.selfsync.app.preview`. It installs beside the original and **does not upgrade it or copy its data**. Development keys may differ between machines or CI runs. Do not uninstall an existing app to fix a signature mismatch. To bring portable records across, export and verify a backup in the original app first.

**Production** retains `com.selfsync.app` and uses version code `2` (`1.1.0`). Set `ANDROID_KEYSTORE_PATH`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD` privately, then run `:app:assembleRelease :app:bundleRelease`. Use the same signing identity as the previously distributed app (or the existing Play App Signing/upload arrangement). The production build rejects missing signing configuration; it never substitutes a debug key. In GitHub Actions pushes build a preview; production requires an explicit workflow dispatch with `production` selected and signing secrets configured.

Google client IDs are optional: leave **both** unset for a local-only build. The official Android Gmail registration is recorded in [`android/gmail-registration.json`](android/gmail-registration.json), not in the preview signing configuration. Confirm its Cloud project, set the public Android ID, and run `npm run google:check:android` before building a connected release. A Web ID is not needed for Android Gmail alone. Web Gmail uses a Web client; Android Drive requires both types. See [project and signer checks](GOOGLE_AUTH_FIX.md). Never bundle a client secret, private key or keystore password.

## Device acceptance

With a dedicated test device connected, run `:app:connectedDebugAndroidTest` after syncing the web export. CI also offers `device_tests` on a fresh API 34 emulator; an explicit production CI build runs this gate. Before public distribution, test on actual target devices: same-signer upgrade with retained records, offline first launch, Bengali keyboard and TalkBack, lock/resume, notification and exact-alarm denial/regrant, normal reboot, widget/share, Quran playback controls, file saving and two-device transfer. Confirm Android target/API and Google consent requirements for the intended distribution channel. A successful build or simulated response is not evidence of real delivery, Google approval or 60 fps on a phone.
