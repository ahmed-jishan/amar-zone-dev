# Optional Google connections

Tasks, notes, wallets, calculations and local file backups do not need a Google account. With both `NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID` and `NEXT_PUBLIC_GOOGLE_ANDROID_CLIENT_ID` empty, SelfSync intentionally builds in local-only mode. There is no fallback account or example OAuth ID. Supplying only one client ID is a build configuration error.

For a connected build:

1. Create a Web client and an Android client in the same Google Cloud project. Register the actual Android application ID and the SHA-1 of the certificate that signs the **installed** APK. Production is `com.selfsync.app`; a deliberately configured preview requires its own `com.selfsync.app.preview` registration. With Play App Signing the installed certificate is not necessarily your upload certificate.
2. Enable the Drive API and configure consent, authorized web origins and permitted test users as appropriate. Place the two **public client IDs** in `.env.local` or the corresponding CI secrets. The Web ID is the ID-token audience; the Android OAuth registration ties the app to its signing certificate. Never put a Google client secret in this project’s client configuration.
3. Rebuild the web export, run `npm run cap:sync` and rebuild the APK. An old APK will not acquire new IDs. Use the SDK’s `apksigner verify --print-certs <apk>` to inspect what was actually built. There is no release or shared debug keystore in this repository.
4. Connect to Drive explicitly and test a small synthetic backup, readback and restore of the selected generation. A remembered profile is not a live session. Tokens are held in memory; reconnect when requested. Disconnecting locally does not revoke consent in the Google Account.

**Gmail is separate.** The configured web cleaner requests its own `gmail.modify` grant; Drive backup does not request it. Gmail’s restricted scope has separate Google verification and privacy requirements. See [Google’s published scope list](https://developers.google.com/workspace/gmail/api/auth/scopes). The native Android cleaner is intentionally unavailable rather than silently requesting broad mail access during Drive login. Do not use a personal mailbox for an acceptance test.

If a user declines permission, is not an approved test user, or is offline, local features remain usable. Check account, package, certificate and consent configuration before changing the installation. **Uninstalling or clearing storage can destroy the only copy of local records and is not an authentication fix.**
