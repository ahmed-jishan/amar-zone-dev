# SelfSync

SelfSync is a local-first productivity app for Android. Start in **Today** to capture a task, record an expense, write a note, or choose a short focus session. No account is required. The APK contains the web app and Bengali font; it does not download the interface on startup.

| Area | What to expect |
|---|---|
| Tasks and focus | Lists, recurring tasks, check-ins, focus sessions, local-day reporting and reminders. A saved time, a scheduled Android alarm and confirmed delivery are different states. |
| Money | Wallets, income, expenses, loans, repayments and reports. Transfers and loan principal are not ordinary spending. A daily allowance is an estimate for one wallet and currency, based on the bills, reserve and horizon you enter. |
| Market prices | Today and Money link to Bangladesh retail reports, gold and silver sources, a local shopping budget, and jewellery quote tools. A saved report is not a shop price or a live quote. |
| Prayer and Quran | Prayer times are calculated locally for the configured location and method. Check the location, calculation settings and device notification permissions. On Android, up to 366 days of alerts are saved and re-armed while the app is closed; force-stop, battery limits, muted channels and Do Not Disturb can still interrupt them. New Quran text/audio, reverse geocoding and nearby lookups may require internet. |
| Notes, health and Zakat | Notes use Trash before permanent deletion. Previously stored password notes are not an encrypted vault. BMI handles metric and imperial measurements; Zakat distinguishes manual, online, cached and unavailable rates. |
| Backup and privacy | Preview a versioned file before restore. An Android build without Drive sign-in can save an encrypted backup through the system file picker; this does not verify a cloud upload. Device credentials and password notes are not portable. The app PIN guards the interface, not the underlying record storage. Keep a verified backup before replacing an installation. |
| Postroom / ডাকঘর | Read and write across Gmail accounts. Track selected conversations in Today's mail, set bill reminders, or review a paid receipt before adding an expense. Gmail permission is separate from Drive. |
| Optional connections | With a signed production build, automatic backup saves a new encrypted copy to Drive after changes and reads it back to check it. It is one-way: phones are never merged without the restore preview. Forgetting the backup password makes the copies unreadable. Optical QR and internet-assisted peer transfer have different requirements. Older local-only APKs do not acquire a connection when Cloud settings change. |

See the [Bengali audit and verification notes](SELFSYNC_AUDIT_BN.md). The original findings refer to commit `4913131`; check the implementation update for current results and outstanding device tests.

## Using Postroom

Open **Mail → Connect Gmail**. Use the active address or **Accounts → Add Gmail account** to add another mailbox. Switching between valid sessions does not prompt Google again. SelfSync remembers verified identities on this device, not bearer tokens; expired sessions or a reload require reconnecting. Removing a remembered address is not Google-wide revocation.

Opening a readable message requests its body and marks it read. Remote images are not loaded. **Follow up** and **Remind me later** create local tasks. Pick who needs to reply and a due day; add a time for a task alert. In **Today → Today's mail**, complete or snooze due and overdue follow-ups without connecting Gmail. A new reply does not silently complete a task.

Choose **Keep a conversation link on this device** to reopen the same task from the thread, or its latest non-draft message from Today or Tasks. An expired mailbox must be reconnected; a different account is never searched. The link is off by default and can be removed in Task details. Portable backups can contain the approved task and its reminder, but never the Gmail routing IDs, body, or addresses from the message.

In the reader's **More actions**, an **unpaid bill** creates a timed task without changing your balance. A **paid receipt** opens an editable draft: check the amount, date and matching-currency wallet and confirm you have paid before saving to Money. Opening or cancelling the draft records nothing. Full mail contents are not copied to the ledger.

Compose always shows the sender; saving a draft and confirming a send are separate, explicit actions. If authorization expires before submission, unsent edits can be recovered as a new letter after reconnecting the **same** account while this unlocked Mail screen remains open. Leaving or locking the app can discard this memory-only copy. Forwards are text only. Drafts containing unsupported formatting or attachments are not silently overwritten. If the result of sending is unknown, check Sent instead of sending another copy.

Tap a message to read it. Use the bin beside it, or **Delete** in the reader, to move it to Trash; **Undo** puts it back where it was. To handle several at once, tap the sender circles (or hold a message on a phone) and use the bar at the top. A selection can span pages. SelfSync asks first when it includes starred mail or a protected sender. Drafts are not included.

Open **Trash** to restore messages, delete them forever, or empty it. Permanent deletion cannot be undone and always asks for confirmation. Gmail allows it only with the `https://mail.google.com/` permission, which SelfSync requests the first time you choose it in a session, not at sign-in. The OAuth consent screen in Google Cloud must list that scope as well as `gmail.modify`; both are [restricted scopes](https://developers.google.com/workspace/gmail/api/auth/scopes), so a public app needs Google's verification. Messages that have left Trash in the meantime are skipped. Gmail normally empties Trash after 30 days.

**Cleanup** reviews a preset such as Spam. Confirm the **mailbox and eligible count** before moving to Trash. Starred, Important, protected senders, sent mail and drafts are excluded there. If an older cleanup stopped while verifying its Undo label, use **Recovery ledger → Retry remaining** in the same mailbox. Do not clear app data.

### Replies received

Open **Postroom → Replies received → Enable reply checks** for the active Gmail account. The check reads headers only, and only for active **Waiting for reply** tasks that have a saved conversation link, even if their reminder is still in the future. It looks for incoming messages after the linked mail or a newer Sent message. Known auto-replies, delivery reports and your own messages are excluded. There is no inbox-wide scan, background polling, message-body download or read-marking during the check. Use **Check replies now**, or return to Postroom while the account is connected.

**Open reply** opens the newest detected message, not a later out-of-office message in the same conversation. **Keep waiting** acknowledges the replies shown without moving or rescheduling the task. **My reply is due** moves it to the other lane of Today's mail and leaves its due date and reminder alone. **Finish follow-up** requires confirmation and follows the normal Task dependency rules. Reviewed message routing stays on this device, not in portable backups. Turning checks off clears the displayed results without deleting tasks or their links.

### Job applications

Open **Postroom → Job applications → Enable job tracking** for each mailbox you want to track. The first sync checks the last 90 days, including Sent and archived mail. Applying from the Gmail app or web works because both write to the same mailbox. Later syncs use [Gmail history](https://developers.google.com/workspace/gmail/api/guides/sync) when opening Postroom or returning to it; use **Sync applications** to refresh immediately. There is no tracking while the app is closed. An expired Gmail session must reconnect. An interrupted scan keeps the last successful results.

English and Bengali rules use message direction, headers and a short Gmail preview on-device. Scans never mark messages read, open CVs, move messages, or contact an AI service. Each application gets a card with its evidence, dates and stages; **Application received** means the employer got it, not that you were hired. A reply in the same thread belongs to that card. Separate threads need unambiguous matching details; neither a sender nor an employer alone merges two roles. Unknown details stay blank. Review recruiter outreach under **Needs review**. Confirm, dismiss or edit a card locally; sync respects those decisions.

For a missed application, open the message and choose **More actions → Track as job application**. This does not enable automatic scanning. **Follow up in 5 days** creates a local waiting task for 09:00 on the chosen relative day, not an email to the recruiter. The tracker stays out of portable backups; actual Tasks have their usual backup and optional device-link rules. Disabling and erasing tracking, or forgetting the mailbox, removes its local index without deleting Gmail messages or your saved Tasks.

## Market prices

Open **Today → Open market** or **Money → Market prices**. Browse categories, choose a covered market, save watchlist items and plan purchases with the shopping list. Cards identify publisher-supplied images separately from bundled illustrations. Reported prices are not shop inventory or checkout prices. When a price is unavailable, enter a shop quote yourself. Totals distinguish incomplete lists and personal quotes; there are no automatic ledger writes. Jewellery quote tools are independent of the feed. The watchlist and shopping list stay on the device and are excluded from portable backups.

The bundled price snapshot is empty by design. [DAM's report](https://market.dam.gov.bd/market_daily_price_report) supports browser viewing, but an authorized reusable feed has not been verified. [BAJUS](https://www.bajus.org/gold-price) lists BDT/gram rates, but its [policy](https://www.bajus.org/privacy-policy) limits content to reading for personal information. [WFP/HDX historical observations](https://data.humdata.org/dataset/wfp-food-prices-for-bangladesh) are monthly commodity prices, not live prices, inventory or product photos. No live publisher is configured in the default build. The app does not scrape sources or substitute historical observations or Zakat spot rates as current retail prices.

**Publishing an authorized feed**

1. Obtain the publisher's permission and sample reports first. Start with one or two markets and only the covered commodities. Before public rollout, compare at least seven days of source and app data; match every district and market, observation day, product/variety, retail price/range and exact unit. For metals, verify the announcement and review time separately. Keep the underlying report for each release.
2. Publish a snapshot defined in [`feed.ts`](src/features/market/feed.ts). Version 1 supports the existing product IDs in [`catalog.ts`](src/features/market/catalog.ts). Version 2 also accepts `categories: [{ id, bn, en }]` and `products: [{ id, bn, en, categoryId, units, imageUrl? }]`; new product IDs begin with `item-`, and each declared unit must use the documented unit keys. Keep IDs stable across publications and give a different product or variety a different ID. For retail, set `kind: "retail"`, `observedOn` in Bangladesh time (`YYYY-MM-DD`), and `sourceUrl` to the DAM report or, in v2, a report on the explicitly configured publisher origin. Optionally include a precise UTC `observedAt` matching that Bangladesh date; omit it if the source only gives a date. Prices are integer **paisa**, with equal low and high for a single quoted amount. Comparisons use earlier reports with the same market, product, unit and publisher. Unreported items stay absent. Metals use `paisaPerGram`; set `effectiveOn: null` when unknown and `verifiedAt` to the actual UTC source review time. Do not use retrieval as observation or effective time.
3. Validate a candidate with `npm run market:validate -- path/to/market-prices.json --require-rates`. This is a schema check, not a substitute for source review. Use an increasing UTC `publishedAt` on each revision, including corrections and withdrawals. A withdrawal is a newer, dated snapshot with the withdrawn rows removed; the unversioned-in-time bootstrap must not silently replace a saved release.
4. Configure `NEXT_PUBLIC_MARKET_FEED_URL` at build time for a public, direct HTTPS JSON URL without authentication, redirects or secrets. Allow the deployed web origin and Capacitor origin (`https://localhost`) via CORS. For optional `imageUrl`, publish authorized, direct bitmap files on the same HTTPS origin or include a vetted image under `/market-images/` in the app. Photo rights are separate from price reuse permission. Serve online images with CORS for those same app origins; unavailable images fall back to local illustrations. Host subsequent validated snapshots at the same feed URL to update installed clients without rebuilding. Without an external URL, the APK uses its bundled `public/market-prices.json`. The Market page checks approximately every five minutes while actively open and online, rechecks on resume/reconnect, and backs off after errors. The app check time does not replace observation time. Today reads only the cache. Test a failed update and cold offline APK navigation before distributing.

### Run the Market provider

The separate Node.js and SQLite provider uses the same v2 validation as the APK. The private command line stages reports, shows a diff, and publishes after review. The public service consists of read-only `/market-prices.json` and `/healthz` endpoints. It never collects prices or writes to the database, and the app does not ship sample prices.

Build with Node 22.13 or later and the project dependencies installed. Replace the example origin with the public HTTPS origin you control. Run these commands in order, using the draft ID and token printed during your own review:

```sh
npm run market:provider:build
npm run market:provider -- init --origin https://prices.example.com
npm run market:provider -- template
npm run market:provider -- stage authorized-retail.csv --rights-ref ACTUAL_PERMISSION_REFERENCE
npm run market:provider -- review 1
npm run market:provider -- publish 1 REVIEW_TOKEN_FROM_REVIEW
npm run market:provider -- status
npm run market:provider -- serve
```

- **CSV:** Use the `template` header in a UTF-8 CSV; BOM and CRLF are supported. Each row is an authorized retail observation for a specific market and product. Use `kind=retail`, the built-in product IDs and exact unit from [`catalog.ts`](src/features/market/catalog.ts), positive BDT amounts (Bangla or Latin digits, e.g. `৫০.২৫`, no separators or currency signs), and the actual source URL and observation date. Leave `observed_at` blank when the source has no exact time. CSV corrections update only the matching market/date/time/source product rows, retain other products and markets, and keep up to 31 days of observations per updated market relative to its newest observation. The review shows expired rows before approval. PDF reports must be transcribed and checked against the source; there is no unreviewed OCR import.
- **JSON:** Stage a full v2 snapshot to add a custom catalogue, publish source images, or deliberately withdraw a report. This mode replaces the public snapshot, so review removed rows too. The provider assigns `publishedAt` at publication; original observation dates remain unchanged. The permission reference stays private and documents the operator's approval; the software cannot establish a source's legal permission. Use the existing approved retail origins (DAM or your explicitly configured publisher origin).
- **Public access:** Set `MARKET_PROVIDER_DB` to a persistent private SQLite path in production; it defaults to `market-data/prices.sqlite`. Keep the database directory accessible only to the service and trusted operators, with a proper SQLite backup that includes committed WAL changes. The service binds to `127.0.0.1`, port `3131` by default (`MARKET_PROVIDER_PORT` overrides it). Put an HTTPS reverse proxy on the same host in front of the read-only routes, serving the exact configured URL without a redirect. The built `.market-provider-build/` directory runs with Node alone: `node .market-provider-build/services/market-provider/cli.cjs serve`. Drafts and staging commands stay on the host, not behind the proxy.
- **APK and third-party clients:** After verifying the served JSON, set the app's `NEXT_PUBLIC_MARKET_FEED_URL` to the published HTTPS URL and build the APK once. Afterward new approved revisions are available at the same URL. Other clients can use `GET /market-prices.json` with `ETag`/`If-None-Match`; empty or stale observations are not live stock or transaction prices.

### Daily Dhaka Metropolitan retail collection

The optional collector reads the dated **Dhaka Metropolitan City retail** bulletin on [DAM's public homepage](https://dam.gov.bd/). It does not read the wholesale bulletin or collect other districts. It keeps distinct records for variants such as loose and bottled soybean oil. The report date remains the source's date; the time of download is printed separately with a source checksum and is not treated as an observation time.

```sh
npm run market:provider:build
npm run market:provider -- dhaka-preview
npm run market:provider -- dhaka-sync --rights-ref ACTUAL_PERMISSION_REFERENCE
```

`dhaka-preview` is a one-off read and does not open SQLite. After obtaining authorization for repeated collection and publication, run `dhaka-sync` on an initialized Dhaka-only provider database. For a current Bangladesh-date bulletin it stages a draft with up to 31 calendar days of Dhaka observations. Review and publish that draft with the commands above. Repeating an unchanged collection reuses the pending draft or makes no change. Old dates return `state: stale` without writing, and a different market, a conflicting timed observation, or an invalid bulletin cannot silently overwrite the existing feed.

For automatic staging, schedule the one-shot command on your host. For example, on a server whose cron runs in UTC, `30 8 * * *` is 14:30 in Dhaka:

```cron
30 8 * * * MARKET_PROVIDER_DB=/var/lib/selfsync-market/prices.sqlite /usr/bin/node /srv/selfsync/.market-provider-build/services/market-provider/cli.cjs dhaka-sync --rights-ref ACTUAL_PERMISSION_REFERENCE
```

On Windows, give Task Scheduler the full paths to `node.exe` and the built `cli.cjs`, the same arguments, and a daily trigger adjusted to the host time zone. Use the same `MARKET_PROVIDER_DB` as the read-only feed service. The scheduled host must be running. If DAM posts late, a second authorized check (for example `30 8,11 * * *` on a UTC cron host) can collect it without duplicating a draft. Keep the command's output so stale or invalid source reports can be investigated.

After confirming licensing and manually reviewing and publishing at least seven distinct complete, comparable DAM observation dates within the retention window, an operator can append `--publish` to the scheduled command. This opt-in publishes only a complete **new** observation date. Partial product coverage, a same-day correction, or a range endpoint changing by more than 50% from the last comparable bulletin stays in review. Collection errors leave the last published feed untouched. These checks do not authorize collection or establish publisher rights. The APK refreshes from the public feed only after a revision is published.

## Develop and verify

Use Node 22.13 or newer, npm and the committed lockfile. Android builds need the Android SDK (platform 34) and a compatible JDK (CI uses 17). The project uses Next.js static export and Capacitor, not Flutter. `npm run dev` starts the development server; `npm run build` produces the self-contained `out/` directory.

```sh
npm ci
npm test
npm run lint
npm run typecheck
npm run build
npx playwright-core install --only-shell chromium
npm run test:browser
npm run test:postroom
```

The browser suites serve **the production export** on localhost and use fresh profiles. The Postroom runner intercepts Google sign-in and Gmail with synthetic mailboxes, never a live account. For a configured web build, `npm run test:postroom -- --require-connected` makes the connected account-switching, draft, sending and Trash/Undo checks mandatory. `SELFSYNC_BENCH_RUNS=20` with `test:browser` additionally measures navigation-to-ready with 500 tasks and 2,000 transactions. This is a desktop-browser measurement, not Android launch time or a comparison to Flutter.

## Build an APK

The Android launcher uses `slogo.jpeg`. Run `npm run icons -- --android-only` to regenerate the legacy, round and adaptive resources without changing the web icons.

```sh
npm run build
npm run cap:sync
```

From `android/`, run `bash gradlew :app:testDebugUnitTest :app:assemblePreview` on Linux/macOS or `.\gradlew.bat :app:testDebugUnitTest :app:assemblePreview` on Windows. The output is `android/app/build/outputs/apk/preview/app-preview.apk`.

**Preview** is optimized and signed with a development key under `com.selfsync.app.preview`. It installs beside the original and **does not upgrade it or copy its data**. This package is not the registered Android Gmail client: live Gmail sign-in requires the registered production package and signer. Development keys may differ between machines or CI runs. Do not uninstall an existing app to fix a signature mismatch. To bring portable records across, export and verify a backup in the original app first.

**Production** retains `com.selfsync.app` and uses version code `4` (`1.2.1`). Set `ANDROID_KEYSTORE_PATH`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD` privately, then run `:app:assembleRelease :app:bundleRelease`. Use the same signing identity as the previously distributed app (or the existing Play App Signing/upload arrangement). The production build rejects missing signing configuration; it never substitutes a debug key. In GitHub Actions pushes build a preview; production requires an explicit workflow dispatch with `production` selected and signing secrets configured.

Google client IDs are optional: leave **both** unset for a local-only build. The official Android Gmail registration is recorded in [`android/gmail-registration.json`](android/gmail-registration.json), not in the preview signing configuration. Confirm its Cloud project, set the public Android ID, and run `npm run google:check:android` before building a connected release. A Web ID is not needed for Android Gmail alone. Web Gmail uses a Web client; Android Drive requires both types. See [project and signer checks](GOOGLE_AUTH_FIX.md). Never bundle a client secret, private key or keystore password.

## Device acceptance

With a dedicated test device connected, run `:app:connectedDebugAndroidTest` after syncing the web export. CI also offers `device_tests` on a fresh API 34 emulator; an explicit production CI build runs this gate. Before public distribution, test on actual target devices: same-signer upgrade with retained records, offline first launch, Bengali keyboard and TalkBack, lock/resume, notification and exact-alarm denial/regrant, normal reboot, widget/share, Quran playback controls, file saving and two-device transfer. Confirm Android target/API and Google consent requirements for the intended distribution channel. A successful build or simulated response is not evidence of real delivery, Google approval or 60 fps on a phone.
