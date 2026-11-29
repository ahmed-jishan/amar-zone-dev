# SelfSync: Gmail সেটআপ

অফিসিয়াল Android registration-এর উৎস [`android/gmail-registration.json`](android/gmail-registration.json)। এগুলো পাবলিক পরিচয়, Google লগইন বা ব্যক্তিগত signing key নয়।

| Google Console-এর ঘর | ব্যবহারকারীর দেওয়া মান |
|---|---|
| Cloud Project ID | `total-casing-357211` |
| দুই Client ID-এর সাধারণ সংখ্যার অংশ | `1015865101368` |
| Android client name | `SelfSync` |
| Package name | `com.selfsync.app` |
| ইনস্টল হওয়া APK-এর signing certificate SHA-1 | `74:84:95:F9:3D:C7:1F:1A:DF:BB:46:27:31:88:A2:83:3C:1D:CA:A4` |
| Android OAuth Client ID | `1015865101368-3dj3bdaikbr2a58kmg5jespf17f607qi.apps.googleusercontent.com` |
| Web OAuth Client ID | `1015865101368-f64lta5461e0ns0m2mj0mtejaqqugodh.apps.googleusercontent.com` |

এটি ব্যবহারকারীর নিশ্চিত করা [OAuth প্রজেক্ট](https://console.cloud.google.com/home/dashboard?project=total-casing-357211)। [Clients](https://console.cloud.google.com/auth/clients?project=total-casing-357211)-এ Android ও Web registration আলাদা। অ্যাপের কনফিগারেশন মেলা Google Cloud-এ API চালু থাকা, consent verification বা কোনো Gmail অ্যাকাউন্ট সংযুক্ত হওয়ার প্রমাণ নয়।

## Cloud Console

1. প্রজেক্ট পরিচালনার অনুমতি আছে এমন Google অ্যাকাউন্টে [Gmail API](https://console.cloud.google.com/apis/library/gmail.googleapis.com?project=total-casing-357211) খুলুন। `total-casing-357211` দেখা গেলেই **Enable** চাপুন; **Manage** দেখালে API আগেই চালু। Gmail Cleaner-এর জন্য Drive API দরকার নেই। Cloud Shell-এ শুধু বর্তমান অবস্থা দেখতে `gcloud services list --enabled --project=total-casing-357211 --filter="config.name=gmail.googleapis.com" --format="value(config.name)"` ব্যবহার করুন।
2. [Branding](https://console.cloud.google.com/auth/branding?project=total-casing-357211)-এ আগে সেটআপ না থাকলে নাম `SelfSync`, নিজের support ও contact email দিন। ব্যক্তিগত `@gmail.com` দিয়ে পরীক্ষার জন্য [Audience](https://console.cloud.google.com/auth/audience?project=total-casing-357211)-এ **External / Testing** রেখে **Test users**-এ পরীক্ষার অ্যাকাউন্ট যোগ করুন। চলতি প্রকাশিত অ্যাপের audience বা publishing status অকারণে বদলাবেন না।
3. [Data Access](https://console.cloud.google.com/auth/scopes?project=total-casing-357211)-এ `openid`, `https://www.googleapis.com/auth/userinfo.email` এবং `https://www.googleapis.com/auth/gmail.modify` অনুমতিগুলো নির্বাচন করুন। Gmail ও Drive আলাদা অনুমতি চায়। পূর্ণ `mail.google.com` scope বা service-account key তৈরি করবেন না। `gmail.modify` একটি [restricted scope](https://developers.google.com/workspace/gmail/api/auth/scopes); ব্যক্তিগত পরীক্ষা পাস মানেই গণপ্রকাশের অনুমোদন নয়।
4. [Clients](https://console.cloud.google.com/auth/clients?project=total-casing-357211)-এ অফিসিয়াল APK-এর **বিদ্যমান Android client**-এর package ও SHA-1 মিলিয়ে নিন। তার জায়গায় `.preview` package বা ডেভেলপমেন্ট সার্টিফিকেট বসাবেন না।

এই কম্পিউটারে `apksigner verify --print-certs` দিয়ে দেখা গেছে, স্থানীয় debug (`com.selfsync.app`) ও Preview (`com.selfsync.app.preview`) দুটোই **`79:8F:D9:E2:BE:C1:A7:85:91:A9:06:AE:04:46:05:6E:F9:F8:79:14`** দিয়ে signed। কোনোটিই অফিসিয়াল OAuth signer নয়। শুধু Gradle বা Console-এ SHA-1 লেখায় APK-এর স্বাক্ষর বদলায় না। আগের ইনস্টল মুছে ফেলাও কোনো সমাধান নয়।

## কোন ID কোথায়

| ব্যবহার | `.env.local` বা সংশ্লিষ্ট build environment |
|---|---|
| অফিসিয়াল Android Gmail build | `NEXT_PUBLIC_GOOGLE_ANDROID_CLIENT_ID` = উপরের পুরো Android পাবলিক ID। শুধু Gmail-এর জন্য Web client, redirect URI বা client secret লাগে না। |
| ব্রাউজারে Gmail বা Drive | `NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID` = **Web application** client-এর ID। Authorized JavaScript origins-এ `http://localhost:3000` অথবা আসল HTTPS origin দিন, `/mail/` পথ নয়। |
| Android-এ Drive backup-ও চাইলে | Android ও Web দুই ধরনের আলাদা client ID, আর [Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com?project=total-casing-357211)। |
| Google ছাড়া ব্যবহার | দুটি মানই খালি রাখুন। স্থানীয় ফিচার ও ফাইল ব্যাকআপ চালু থাকে। |

## বিল্ড ও পরীক্ষা

প্রকল্পের মূল থেকে `npm run google:check:android` চালান। এটি রেকর্ড করা client, লক্ষ্য project ও সক্রিয় বিল্ড configuration মিলিয়ে দেখে; Google-এ লগইন বা API চালু করে না। পাশ করলে `npm run build` এবং `npm run cap:sync` চালান। সরাসরি বিতরণের APK বানাতে বিদ্যমান release signing পরিবেশে `android/` থেকে `.\gradlew.bat :app:assembleRelease` (Linux/macOS-এ `bash gradlew :app:assembleRelease`) চালান। `apksigner verify --print-certs <release.apk>` দিয়ে **ফাইলের বাস্তব signer** মিলিয়ে নিন।

Play App Signing হলে upload key দিয়ে AAB বানানো স্বাভাবিক; OAuth-এর জন্য মিলতে হবে Play থেকে **ফোনে ইনস্টল হওয়া APK-এর app-signing certificate**, AAB-এর upload certificate নয়। এর জন্য Play Console-এর App integrity দেখুন। কোনো পাসওয়ার্ড, OTP, OAuth JSON, keystore বা private key চ্যাটে দেওয়ার দরকার নেই। আগের local-only APK অপরিবর্তিত থাকে।

Production CI রেকর্ড থেকে দুই public client ID নেয়; OAuth-এর জন্য আলাদা GitHub secret লাগে না। Signing keystore ও তার পাসওয়ার্ড অবশ্যই আগের মতো ব্যক্তিগত CI secrets থাকবে। অফিসিয়াল SHA-1 না মিললে সরাসরি ইনস্টলের APK প্রকাশ করে না; Play App Signing-এর জন্য যাচাই করা upload-signed AAB রাখা হয়। সাধারণ push-এর Preview-তে production registration সক্রিয় করা হয় না।

বাস্তব পরীক্ষায় Google Play services-সহ ফোনে সঠিক signer-এর নতুন APK খুলুন। **মেইল → ডাকঘর → Gmail যুক্ত করুন** থেকে অনুমতি নিজে দিন। **অ্যাকাউন্ট → Gmail অ্যাকাউন্ট যোগ করুন** থেকে দ্বিতীয় টেস্ট ঠিকানা যুক্ত করুন। সক্রিয় ঠিকানা বদলালে ইনবক্স, ড্রাফট, নির্বাচন ও পুনরুদ্ধারের খাতা যে সেই মেইলবক্সের তা মিলিয়ে নিন। সংযোগ যাচাইয়ের জন্য আসল মেইল পাঠানো বা মুছতে হয় না।

ডাকঘর খুলে পড়ার সময় চিঠির লেখা আনে; **পাঠানো নিশ্চিত করুন** না চাপলে মেইল পাঠায় না। পুরোনো শুধু Cleaner-এর বর্ণনা এখন আর যথেষ্ট নয়: গণপ্রকাশের আগে প্রযোজ্য Google consent ও privacy policy-তে পড়া, লেখা, ড্রাফট, Trash/Undo এবং ডিভাইসে যাচাই করা ঠিকানা মনে রাখার বিষয়গুলো সঠিকভাবে বর্ণনা করুন। এই পরিবর্তনে পূর্ণ `mail.google.com` scope নেওয়া হয়নি। টোকেন শুধু চলতি সেশনের মেমরিতে থাকে। ডিভাইস থেকে একটি ঠিকানা সরালেও Google Account-এর পূর্বের সম্মতি বাতিল হয় না।

## পড়া ও ট্র্যাশ

চিঠি পড়তে **বিষয় বা প্রেরকের নাম** চাপুন; চেকবক্স শুধু বাছাই করে। একটি চিঠি সরাতে পাঠকের বিষয়ের পাশের Trash পর্যালোচনা ব্যবহার করুন। একসঙ্গে সরাতে তালিকায় চেকবক্স দিয়ে চিঠিগুলো বেছে যাচাই করুন। উভয় ক্ষেত্রেই সক্রিয় ঠিকানা ও চিঠি মিলিয়ে **ট্র্যাশে সরানো নিশ্চিত করুন** চাপতে হয়। বাতিল করলে কিছু সরবে না।

আগের সংস্করণে `Gmail did not verify the recovery label` দেখিয়ে থামলে আপডেটের পরে একই মেইলবক্সে **পরিষ্কার → পুনরুদ্ধার খাতা → বাকি চিঠি আবার যাচাই** ব্যবহার করুন। এতে আগের বাছাই করা ID-গুলোই যাচাই হয়, নতুন করে পুরো ইনবক্স খোঁজা হয় না। ইতিমধ্যে সরানো চিঠি ফেরাতে **ফেরান / যাচাই** ব্যবহার করুন। ডিভাইসের ডেটা বা Gmail-এর recovery label মুছবেন না। এই সমস্যার জন্য নতুন OAuth client বানানোর দরকার নেই।
