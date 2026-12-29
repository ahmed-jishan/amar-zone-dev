# SelfSync APK: পরিকল্পনা যাচাই ও পরবর্তী আপগ্রেড

## ডাকঘর: ১.২.১ সংশোধন

Gmail ছোট জবাবে শুধু লেবেল ID দিলেও SelfSync একই মেইলবক্স থেকে কাজটির নির্দিষ্ট recovery label পড়ে যাচাই করে। পুরোনো আটকে থাকা কাজ একই অ্যাকাউন্টের পুনরুদ্ধার খাতা থেকে আবার চালানো যায়। একটি চিঠির ক্ষেত্রে বিষয় ও প্রেরক, একাধিক চিঠির ক্ষেত্রে বাছাই ও সরানোর যোগ্য সংখ্যা দেখে নিশ্চিত করা যায়। খালি plain-text অংশের কারণে আর পাঠযোগ্য HTML অংশ বাদ পড়ে না। [পড়া, সরানো ও আগের কাজ ফেরানোর নিয়ম](GOOGLE_AUTH_FIX.md)।

যাচাই: **২২৯/২২৯** স্বয়ংক্রিয় পরীক্ষা পাস। পরিষ্কার production export-এ কাল্পনিক Gmail দিয়ে একটি খোলা চিঠি, আলাদাভাবে বাছাই করা দুটি চিঠি এবং Spam-এর জন্য Cancel, Trash ও Undo পরীক্ষা হয়েছে। Android assets-এর **১৮০/১৮০** ফাইল ওই export-এর সঙ্গে মিলেছে। বাস্তব মেইল সরানো হয়নি; অফিসিয়াল signing key কনফিগার করা না থাকায় নতুন release APK সই করা হয়নি।

## ডাকঘর: ১.২.০ আপডেট

Mail এখন বহু-অ্যাকাউন্টের **ডাকঘর**। ফোনে নিচের floating bar থেকে ইনবক্স, চিঠি লেখা, Cleanup ও অ্যাকাউন্ট বদল করা যায়। পড়া চিঠি থেকে শুধু নিজের বাছা নাম ও তারিখ দিয়ে Tasks-এ ফলো-আপ রাখা যায়; পুরো চিঠি কপি হয় না। Spam ও বাছাই করা মেইল আগে যাচাই, তারপর ঠিকানা ও সংখ্যা দেখে Trash-এ যায়। নতুন করে লিখতে বা পাঠাতে Drive-এর অনুমতি লাগে না। [মেইল ব্যবহার ও অনুমতির গাইড](GOOGLE_AUTH_FIX.md) দেখুন।

**পরের সবচেয়ে দরকারি সংযোজন:** প্রতিটি অ্যাকাউন্টের Gmail labels থেকে নিজের কাজভিত্তিক তালিকা বানানো, আর নাম ও আকার দেখে ব্যবহারকারীর অনুমতিতে attachment পাঠানো বা নামানো। বর্তমান সংস্করণে ফাইলের তথ্য দেখা যায়; পূর্ণ attachment editor বা স্থায়ীভাবে মুছার বোতাম নেই।

**এই আপডেটের যাচাই:** ২২০/২২০ স্বয়ংক্রিয় পরীক্ষা পাস। Chromium-এ ৩২০, ৩৯০, ১০২৪ ও ১৩৬৬ পিক্সেলে বাংলা/ইংরেজি এবং light/dark মিলে ১৬টি বিন্যাস পরীক্ষা হয়েছে। দুটি কাল্পনিক মেইলবক্স দিয়ে বদলানো, আগের দেরিতে আসা ফল বাতিল, ড্রাফট, নিশ্চিত Send, Spam ও নির্বাচিত চিঠির Trash/Undo এবং সেশন শেষ হওয়ার পর একই ঠিকানার অসমাপ্ত লেখা ফেরানো যাচাই করা হয়েছে। Android assets-এর ১৮০টি ফাইল web export-এর সঙ্গে মিলেছে। কোনো বাস্তব মেইল পাঠানো বা মোছা হয়নি। এখানে অফিসিয়াল signing key কনফিগার করা নেই, তাই নতুন production-signed APK প্রকাশ করা হয়নি।

নমুনা ডেটায় চূড়ান্ত ডিজাইন: [ফোনে বাংলা ডাকঘর](android/app/build/reports/postroom/mailbox-390-bn-dark.png) · [ডেস্কটপে বাংলা ডাকঘর](android/app/build/reports/postroom/mailbox-1366-bn-light.png)। স্ক্রিনশট পুনরায় তৈরির কমান্ড `npm run test:postroom -- --require-connected --screenshots`।

## আগের সংস্করণ: ১.১.০ প্রিভিউ

**অফিসিয়াল Gmail সেটআপ আলাদা:** বর্তমান সোর্সে `total-casing-357211` প্রজেক্টের `com.selfsync.app` ও তার নিবন্ধিত signing certificate ব্যবহৃত হয়। [অফিসিয়াল রেজিস্ট্রেশন ও পরীক্ষার নিয়ম](GOOGLE_AUTH_FIX.md) দেখুন। নিচের পুরোনো Preview APK এই পরিবর্তনে নতুন করে সই হয়নি এবং পুরোনো পরীক্ষার ফল কোনো live Gmail login-এর প্রমাণ নয়।

**[ইনস্টলযোগ্য SelfSync Preview APK](android/app/build/outputs/apk/preview/app-preview.apk)**। এটি ছোট ও দ্রুত করার জন্য অপ্টিমাইজ করা স্থানীয় পরীক্ষার বিল্ড। প্যাকেজ `com.selfsync.app.preview`, version code `2`; পুরোনো `com.selfsync.app`-এর পাশে ইনস্টল হয়। **পুরোনো অ্যাপ আনইনস্টল করবেন না।** প্রিভিউ নিজে থেকে আগের ডেটা পায় না। আনতে হলে পুরোনো অ্যাপে যাচাইকৃত ব্যাকআপ নিন, নতুনটিতে প্রিভিউ দেখে রিস্টোর করুন। আগের অ্যাপ বা তার স্বাক্ষরকারী কী ছাড়া প্রকাশযোগ্য ইন-প্লেস আপডেট যাচাই করা হয়নি।

| আগে যে সমস্যাটি ছিল | এই সংস্করণে যা বদলেছে |
|---|---|
| ধার আদায়, Delete ও Undo-তে ওয়ালেট ভুল | ৳১,০০০ থেকে ৳১০০ ধার দিয়ে ৳৪০ ফেরত নিলে **৳৯৪০ নগদ, ৳৬০ পাওনা**। ৳১০০ খরচ মুছে Undo করলে সারি ও **৳৯০০** দুটোই ফেরে। Dismiss হিসাব মোছে না। নিজের ওয়ালেটগুলোর মধ্যে স্থানান্তর আয়/ব্যয় নয়। |
| সফল দেখিয়েও ফজরের লগ হারাত | সক্রিয় নামাজ ও তাসবিহসহ একই বহনযোগ্য তালিকা থেকে ফাইল, Drive ও স্থানান্তর কাজ করে। রিস্টোরের আগে তালিকা ও স্থানীয় গণনা দেখা যায়। যাচাই ব্যর্থ হলে আগের মান ও আগে না-থাকা চাবিগুলোও ফেরানো হয়; তা নিশ্চিত না হলে পুনরুদ্ধারের কপি রাখা হয়। স্থানীয় JSON **এনক্রিপ্টেড নয়**; PIN, পরিচয়পত্র ও password note স্থানান্তরিত হয় না। |
| স্টোরেজ ভরা হলেও টাকা বা কাজ সেভ হয়েছে মনে হতে পারত | Tasks ও Money-তে সফল লেখা যাচাইয়ের পরই পরিবর্তন পর্দায় প্রকাশ করা হয়। পুরোনো ডেটা পড়া না গেলে সেটি মুছে নতুন খাতা শুরু হয় না। অন্য ট্যাব ডেটা বদলে থাকলে নীরবে তার ওপর লেখা হয় না। এটি পূর্ণাঙ্গ বহু-ট্যাব ডেটাবেসের বিকল্প নয়। |
| ‘আজ’ পর্দায় স্থির সময়, ভুল অগ্রগতি ও নিষ্ক্রিয় বোতাম ছিল | এখন সর্বোচ্চ তিনটি কার্যকর কাজ, কাজের ফোকাস টাইমার, প্রকৃত খরচ ও নামাজের একই লগ দেখা যায়। সময়সূচি ও কাজের আনুমানিক দৈর্ঘ্য জানা থাকলেই নামাজের আগে উপযুক্ত কাজ দেখায়। অভ্যাসের চিহ্ন ও সাপ্তাহিক লক্ষ্য Tasks-এর একই রেকর্ডে থাকে। |
| লোকেশন/নেট না পেলে নামাজের সময় বিভ্রান্তিকর ছিল | নির্ধারিত স্থান ও পদ্ধতিতে অফলাইনে প্রতিদিনের সময় গণনা হয়। নির্ভরযোগ্য সময় না থাকলে তা স্পষ্ট বলা হয়। Android সর্বোচ্চ ৩৬৬ দিনের সময়সূচি সংরক্ষণ করে এবং অ্যাপ বন্ধ থাকলেও একবারে পরের আটটি পর্যন্ত অ্যালার্ম সেট রাখে; অ্যাপ খুললে সময়সূচি নতুন করে ভরে। নামাজের সেটিংস আর বিল বা কাজের রিমাইন্ডার বাতিল করে না। নতুন সূরার নেটওয়ার্ক লোড ব্যর্থ হলে আগের সূরার পাঠ দেখায় না। |
| PIN শুধু পর্দার ওপর বসত; Cloud/Gmail অতিরিক্ত নিশ্চয়তা দিত | আনলকের আগে ব্যক্তিগত পর্দা বা widgets মাউন্ট হয় না। পুরোনো PIN যাচাইয়ের পর salted verifier-এ রূপান্তর, ভুল PIN-এ অপেক্ষা ও নিষ্ক্রিয়তায় পুনরায় লক আছে। Drive-এ নির্দিষ্ট generation যাচাই করা হয়; স্বয়ংক্রিয় two-way sync দাবি করা হয় না। **এই APK-তে Google সংযোগ কনফিগার করা নেই।** উপযুক্ত web build-এ Gmail আলাদা সম্মতি, নির্দিষ্ট মেইল ও ফেরানো যায় এমন Trash ব্যবহার করে; native Gmail bulk action বন্ধ। |
| Notes, BMI ও যাকাতে ফল অস্পষ্ট ছিল | সাধারণ Delete এখন Trash, যেখান থেকে ফেরানো যায়। Metric ও সমতুল্য Imperial input-এ একই BMI; `৭.৫ ভরি` আর `৭৫` হয় না। দর হাতের, অনলাইন, ক্যাশের নাকি অনুপলব্ধ তা আলাদা। Android Share ও Quick Actions widget দিয়ে আনলকের পর দ্রুত নোট, কাজ বা খরচ লেখা যায়। |

**যা এখনো মাঠে যাচাই বাকি:** বাস্তব মাঝারি দামের ফোনে cold start, ৬০ fps স্ক্রল, কিবোর্ড ও TalkBack, Doze/রিবুট/অনুমতি হারানোর পর অ্যালার্ম, বায়োমেট্রিক, লকস্ক্রিনে কুরআন, দুই ফোনে স্থানান্তর ও পুরোনো অফিসিয়াল APK-এর ওপর আপগ্রেড। ফোকাস টাইমার ফোনের Do Not Disturb নিজে বদলায় না। বড় ডেটার জন্য SQLite/IndexedDB-তে স্থানান্তরও করা হয়নি। ব্রাউজারের দৃশ্যমান ট্যাবের রিমাইন্ডার আর বন্ধ Android অ্যাপের অ্যালার্ম এক নয়। [বিল্ড ও যন্ত্রে পরীক্ষার নির্দেশনা](README.md) এখানে।

### এই APK-এর পরীক্ষার ফল

| কী যাচাই হয়েছে | ফল |
|---|---|
| রিগ্রেশন ও বিল্ড | **১৫১/১৫১** Node পরীক্ষা পাস, বাদ ০। `npm run typecheck` ও `npm run build` পাস। Lint-এ ত্রুটি ০, সতর্কতা ৬ (নামাজের চারটি hook, নোটের দুটি ছবি)। Android-এর **২/২** JVM পরীক্ষা পাস। Android instrumentation APK-ও কম্পাইল হয়েছে; সংযুক্ত ডিভাইস না থাকায় সেটি চালানো হয়নি। |
| স্বাভাবিক ব্যবহার | ‘আজ’ থেকে কাজ যোগের পর reload-এ কাজ থাকে। খরচ ০ প্রত্যাখ্যান করে; ৳১০০ আয় ও ৳৭০.৫০ খরচের পর ওয়ালেট **৳২৯.৫০**। অভ্যাসের চিহ্ন, লেনদেন ও ব্যালান্স ডাউনলোড করা ব্যাকআপ থেকে **অন্য খালি ব্রাউজার প্রোফাইলে** রিস্টোর করে মিলেছে। বাইরের অনুরোধ বন্ধ ছিল। |
| সীমা ও ব্যর্থতা | অসমর্থিত ব্যাকআপ বা শুধু প্রিভিউতে কোনো রেকর্ড বদলায়নি। ভরা স্টোরেজ, ব্যর্থ restore/rollback, পুরোনো ফরম্যাট, একই ID, মধ্যরাত/DST, আংশিক Gmail ব্যাচ ও Undo-তে নমুনা পরীক্ষা হয়েছে। লক করা deep link-এ ব্যক্তিগত UI আসেনি; ভুল PIN প্রত্যাখ্যান, পুরোনো PIN রূপান্তর, নিষ্ক্রিয়তায় লক এবং নষ্ট settings অপরিবর্তিত রাখা ব্রাউজারে যাচাই হয়েছে। |
| যে ফাইলটি দেওয়া হয়েছে | **৬,৪৯১,৬২৫ বাইট (৬.৪৯ MB)**। `apksigner verify`-তে development signer-এর v1 ও v2 স্বাক্ষর বৈধ; R8 mapping তৈরি হয়েছে। ওয়েব export-এর **১৬৮/১৬৮** ফাইল APK থেকে বের করে বাইটে বাইটে মিলেছে। প্রোডাকশন কী ছাড়া production build থেমেছে, পরীক্ষার কী দিয়ে সেটি বদলায়নি। |

APK ফাইলের SHA-256: `83b1ec43e0527a60b6586d74053643a9c4ca9d98aaffc7e386021926f63f630f`। এই hash **ফাইলের**, signing certificate-এর নয়।

### গতির ফল

Chromium `159.0.8154.6`, `390×844`, reduced motion, localhost: ৫০০ কাজ ও ২,০০০ লেনদেন দিয়ে **২০টি নতুন ব্রাউজার প্রোফাইল**। ‘আজ’-এর জন্য প্রকৃত কাজ ও Start বোতাম, Tasks-এর জন্য প্রথম কাজের সারি এবং শিটের জন্য সম্পাদনাযোগ্য ইনপুট দৃশ্যমান হওয়া পর্যন্ত মাপা হয়েছে। p95 মানে ২০টি নমুনার ১৯তম দ্রুততম ফল।

| ব্যবহারকারীর কাজ | মধ্যক | p95 |
|---|---:|---:|
| নতুন প্রোফাইলে ‘আজ’ ব্যবহারযোগ্য | ৬৪২ ms | ১,০৩২ ms |
| প্রথমবার Tasks ট্যাবে যাওয়া | ৩৩৯ ms | ৫১১ ms |
| নতুন কাজের শিট খোলা | ৬৩ ms | ১২১ ms |
| একবার ঘুরে আবার Tasks-এ ফেরা | ৮০ ms | ১৩০ ms |

প্রথমবার ট্যাব বদলে **১০০ ms-এর লক্ষ্য পূরণ হয়নি**। ফেরার মধ্যক ৮০ ms হলেও p95-এ সেটিও ১০০ ms ছাড়িয়েছে। এগুলো ব্রাউজার টেস্ট-ড্রাইভারের পর্যবেক্ষণ, Android process শুরু বা ফোনের GPU-র মাপ নয়। **Flutter-এর সমান গতি বা ৬০ fps প্রমাণিত নয়।**

পুরোনো অডিট → নতুন build, Next-এর `First Load JS`: root **২১৩ → ১৪৮ kB**, Home **১৯৬ → ১৪৮ kB**, Settings **২১৯ → ১৫৬ kB**। সব পেজ ছোট হয়নি: Tasks **১৬৬ → ১৭৫**, Money **১৩০ → ১৪৭**, Namaz **১৯১ → ২০৪ kB**। ফ্রেমওয়ার্ক ও ফিচারও বদলেছে; শুধু bundle-এর আকার থেকে ফোনে গতি সিদ্ধান্ত নেওয়া ঠিক নয়। পরবর্তী গতির কাজটি হওয়া উচিত আসল ফোনে প্রথম Tasks ট্যাবের route load ও প্রথম সারিগুলো আঁকার খরচ আলাদা করে মাপা।

<details>
<summary>আগের পূর্ণ অডিট ও মূল পরিকল্পনা: commit 4913131, বাস্তবায়নের আগের ফল</summary>

**রায় (২৯ নভেম্বর ২০২৬): না, পরিকল্পনার সব কাজ সম্পন্ন হয়নি।** বর্তমান `main` থেকে APK ও AAB বানানো যায়। তিনটি নিজস্ব Android প্লাগইন আছে, আজানের অডিও প্যাকেজে আছে, আর নতুন কাজ যোগ করে অ্যাপ পুনরায় খুললেও সেটি থাকে। কিন্তু নমুনা পরীক্ষায় ফজরের লগ ব্যাকআপে ওঠেনি; ধার ফেরত নিলে ওয়ালেটের টাকাও ভুল হয়েছে। পরবর্তী সংস্করণে নতুন ফিচারের আগে এই দুটির সমাধান করা উচিত।

**কোন পরিকল্পনা:** রিপোজিটরিতে হুবহু `new plan.md` নেই। একই প্রকল্পের `project-analysis-and-improvement-plan` সেশনে SelfSync-এর **“পূর্ণ বিশ্লেষণ ও উন্নয়ন পরিকল্পনা”** পাওয়া গেছে। উৎস: `%USERPROFILE%\.copilot\session-state\9382305d-6fd3-4252-bab8-da156d91ed8c\plan.md`, মূল কোড `15816fb`, নথির Git blob `d248fee05f6b0246ceb8039667a6413f18d33a20`। নিচের ধাপ ও অংশ নম্বর সেই নথির। যাচাই করা কোড **`main@4913131`**। আলাদা worktree-তে `AppShell`, `More`, বাংলা অভিধান ও `tests/date.test.mjs` নিয়ে কাজ আছে; সেগুলো এই `main`-এর APK-তে নেই, তাই সম্পন্ন ধরা হয়নি।

## পাঁচ ধাপের ফল

| পরিকল্পনা | যা পাওয়া গেছে | কেন ধাপটি সম্পূর্ণ নয় |
|---|---|---|
| ০. ভিত্তি ও রিলিজ | নেটিভ কোড Git-এ, অডিও APK-তে, স্থানীয় তারিখের সংশোধন, ESLint, release build | পরীক্ষার release স্বাক্ষরবিহীন; Linux CI-তে Gradle চালানোর অনুমতি নেই। আসল ফোনে বন্ধ অ্যাপের আজান ও ডেটা অক্ষত রেখে আপগ্রেড যাচাই বাকি। |
| ১. গতি | ভারী কয়েকটি কম্পোনেন্ট আলাদা chunk-এ; storage repair প্রতি সংস্করণে একবার; আইকন ছোট হয়েছে | মূল ট্যাব বদলালে পেজ বদলায়; প্রথম HTML-এ কার্যকর পর্দা নেই। ফোনে শুরুর সময়, ট্যাব, স্ক্রল ও শিটের চারটি লক্ষ্য মাপা হয়নি। |
| ২. নকশা ও ব্যবহার | Settings-এ অনুসন্ধান, Namaz-এ নামসহ শর্টকাট, Tasks-এ সোয়াইপ আছে | একক নকশা ও বাংলা/ইংরেজি অভিধান নেই। ফোনের মাপে ছোট বোতাম, ইংরেজি নেভিগেশন ও কিবোর্ডের ইঙ্গিত রয়ে গেছে। |
| ৩. Gmail Cleaner | Settings থেকে খোলা যায়; পাঁচটি নির্দিষ্ট অনুসন্ধান, সংখ্যা, নিশ্চিতকরণ, Trash, অগ্রগতি ও সীমিত Undo আছে | ব্যবহারকারী শুধু আনুমানিক সংখ্যা দেখেন; কোন মেইল সরানো হবে তা সম্মতির সময় স্থির হয় না। সুরক্ষিত মেইল বাদ দেওয়া, ব্যর্থতার পর ফেরানো ও আলাদা Gmail সম্মতি অসম্পূর্ণ। |
| ৪. দৈনন্দিন উৎপাদনশীলতা | কাজের ফোকাস টাইমার, বিল থেকে কাজ বানানো, সাত দিনের সারাংশ ও Money PDF আছে | একীভূত ‘আজ’, সব জায়গায় অনুসন্ধান, নির্ভরযোগ্য রিমাইন্ডার ও যাচাইকৃত পূর্ণ ব্যাকআপ নেই। নয়টি প্রস্তাবের পৃথক অবস্থা নিচে। |

## যা চালিয়ে দেখেছি

পরিষ্কার অস্থায়ী clone-এ পরীক্ষা হয়েছে; আগের `out/` বা পুরোনো APK ব্যবহার করা হয়নি। নিচের ফল **চালানো পরীক্ষার**। পরবর্তী অংশে সোর্স দেখে পাওয়া বিষয় ও প্রস্তাবিত পরীক্ষা আলাদা রাখা হয়েছে।

| পরীক্ষা | প্রত্যক্ষ ফল |
|---|---|
| নির্ভরতা, টাইপ ও lint | Node `24.14.1`-এ `npm ci --offline` ও `tsc --noEmit --incremental false` পাস। `npm run lint -- --no-cache`: ০ ত্রুটি, ২৬ সতর্কতা; প্রধানত React hook-এর dependency ও `<img>`। `npm ci` স্থির করা `next@14.2.0` নিয়ে নিরাপত্তা সতর্কতাও দিয়েছে। |
| ওয়েব ও Capacitor | OAuth client ID ছাড়া `npm run build` **prebuild-এ থামে**। শুধু পরীক্ষার জন্য অকার্যকর কিন্তু সঠিক বিন্যাসের Web ও Android ID দিলে build এবং `npm run cap:sync` পাস। এটি Google লগইন কাজ করার প্রমাণ নয়। [বিল্ডের শর্ত][env-check] |
| Android প্যাকেজ | Windows, JDK `21.0.11`, SDK 34, Gradle wrapper `8.2.1`-এ `:app:testDebugUnitTest :app:assembleDebug :app:assembleRelease :app:bundleRelease` পাস। Debug APK **১১.২৭ MB** (স্বাক্ষর যাচাই পাস); release APK **৬.৪৫ MB** ও AAB **৫.৯২ MB**। রিলিজ কী ব্যবহার করা হয়নি: `apksigner verify` release APK-কে বৈধ স্বাক্ষর দেয়নি; `jarsigner -verify` AAB-কে unsigned বলেছে। `aapt` দিয়ে release APK-তে `raw/azan1`, `assets/public/azan1.mp3` ও Mail-এর পেজ পাওয়া গেছে। |
| প্রকল্পের নিজস্ব টেস্ট | Android unit test **১/১** পাস, সেটি শুধু `2 + 2 = 4`। ডিভাইস টেস্টের নমুনাটি `com.getcapacitor.app` প্রত্যাশা করে, অ্যাপের ID `com.selfsync.app`। `main`-এ তারিখ, টাকা বা backup merge-এর regression suite বা `npm test` স্ক্রিপ্ট নেই। [unit test][unit] · [device test][instrumented] |
| পর্দা ও ব্যবহার | নতুন Chromium প্রোফাইলে `390×844` ও `1024×844` মাপে `/home/`, `/tasks/`, `/namaz/`, `/money/`, `/settings/`, `/mail/`, `/analytics/` সাতটিতেই নেভিগেশন ও পেজের লেখা এসেছে। বাইরের নেটওয়ার্ক বন্ধ এবং onboarding ইতিমধ্যে দেখা হিসেবে ধরা ছিল। ফোনের মাপে **Quick add task → `Audit task today` → Add Task → reload**: কাজটি তালিকায় ছিল। এটি পর্দা খোলার পরীক্ষা, প্রতিটি ফিচারের পরীক্ষা নয়। |

**সীমা:** `adb devices -l`-এ কোনো সংযুক্ত ফোন বা এমুলেটর ছিল না। রিবুট, স্ক্রিন লক, ব্যাটারি সাশ্রয়, বায়োমেট্রিক, বাস্তব ফোনের গতি, পুরোনো APK-এর ওপর ইনস্টল, আসল Gmail/Drive, দুই ফোনে P2P বা প্রকাশিত CI artifact পরীক্ষা করা হয়নি। ব্যক্তিগত অ্যাকাউন্ট বা ডেটা ব্যবহার করা হয়নি।

### নমুনা ডেটায় নিশ্চিত তিনটি ভুল

নিচে `main`-এর আসল store ও backup collector ব্যবহার করা হয়েছে, কিন্তু `localStorage` ছিল শুধু পরীক্ষার মেমরিতে। সংখ্যাগুলো অনুমান নয়।

| নমুনা কাজ | প্রত্যাশিত | আসলে যা হয়েছে |
|---|---|---|
| ওয়ালেটে ৳১,০০০। কাউকে ৳১০০ ধার দিয়ে ৳৪০ ফেরত নেওয়া | ওয়ালেট **৳৯৪০**, পাওনা **৳৬০** | ওয়ালেট **৳৮৬০**, পাওনা ৳৬০। ফর্ম ফেরতকে ঋণাত্মক পাঠায়, store ধার দেওয়া/নেওয়া না দেখে উভয় ক্ষেত্রেই ওয়ালেট থেকে কমায়। [ফর্ম][loan-form] · [হিসাব][loan] |
| ৳১,০০০ থেকে ৳১০০ খরচ। খরচ মুছে Undo | লেনদেন এবং আগের **৳৯০০** দুটোই ফিরবে | সারি ফিরেছে, ওয়ালেট **৳১,০০০** রয়ে গেছে। আরও জরুরি: Activity Feed-এর `Dismiss` শুধু কার্ড লুকানোর বদলে লেনদেন মোছার পথে যায়। [মুছুন][txn-delete] · [Undo][txn-undo] · [ফিডের সংযোগ][feed] |
| Namaz-এ ব্যবহৃত store দিয়ে ফজর `onTime`, তারপর Advanced backup সংগ্রহ | দিনের অগ্রগতি ২০%, ব্যাকআপে **১** ওয়াক্ত | লাইভ লগে **২০%**, ব্যাকআপে **০**। স্ক্রিন লেখে `namaz-prayer-logs`, collector পড়ে `selfsync-namaz`। বাড়তি প্রমাণ: Basic ও Drive-এর তালিকাতেও সক্রিয় লগের চাবি নেই। [লগ][logs] · [Advanced][backup-keys] · [Basic][basic] · [Drive][drive-keys] |

**আরও তিনটি সতর্কতা (কোডে পাওয়া, ফোনে পরীক্ষা নয়):**

- **মুছুন আর লুকান এক নয়।** Notes-এ [ওপরের নিশ্চিতকরণ][note-delete] স্থায়ীভাবে মোছে, [নিচেরটি][note-trash] Trash-এ রাখে। অন্যদিকে Settings-এর [Clear All Data][clear-all] ছয়টি চাবি সরায়; Notes, BMI ও সক্রিয় নামাজের লগ থেকে যায়। নোটের জন্য একটিই Trash/Restore পথ রাখুন; ডিভাইস মুছতে গেলে কী মুছবে আগেই দেখান।
- **সংযুক্ত মানেই ব্যাকআপ নেওয়া নয়।** [Cloud কার্ডে][cloud-status] `100%` ও `Never synced` একই সঙ্গে দেখা সম্ভব। Drive-এ পাঠানো কপি এনক্রিপ্টেড হলেও [Sync dialog][sync-password] পাসওয়ার্ড সাধারণ settings-এ রাখে; [Basic export][basic] সেই settings-ও সরল JSON-এ লেখে। সফল restore পরীক্ষা ছাড়া ‘সুরক্ষিত’ দেখানো উচিত নয়।
- **অফলাইন আজানের অডিও আর অফলাইন সময়সূচি এক নয়।** নতুন দিন/স্থানের ক্যাশ না থাকলে [সময়সূচি][timings] স্থানাঙ্কসহ AlAdhan থেকে আসে। নতুন সূরার [লেখা ও তিলাওয়াত][quran-net]-ও নেটওয়ার্কনির্ভর। ব্যবহারকারীকে দেখান কোন তথ্য ফোনে আছে, কোনটি পুরোনো, আর কোনটির জন্য সংযোগ বা অবস্থান দরকার।

## ভিত্তি ও গতি

| পরিকল্পনার কাজ | বর্তমান অবস্থা ও প্রমাণ |
|---|---|
| §৩.১, ৩.৫: তিন প্লাগইন ও স্থানীয় আজান | **এই উপকাজ সম্পন্ন।** [MainActivity][plugins] আজান, ফাইল সেভ ও কুরআন নোটিফিকেশন রেজিস্টার করে। [আজান রিসিভার][receiver] নিজস্ব অডিও চালায়। তবে কুরআনের [Android নোটিফিকেশন][quran-native] মূলত ট্যাপ করে অ্যাপ খোলে; প্লে/পজ/পরের আয়াতের নেটিভ বোতাম নেই। |
| §৩.২: মধ্যরাতের স্থানীয় তারিখ | **মূল সংশোধন কাজ করে, কভারেজ আংশিক।** `Asia/Dhaka`-তে `2026-11-29 02:00` দিলে [কেন্দ্রীয় helper][date] `2026-11-29` দিয়েছে; UTC অংশ `2026-11-28`। Money-তে [দ্বিতীয় helper][money-date] আছে; [task-এর আপেক্ষিক দিন][task-date] এখনো মধ্যরাতের বদলে বর্তমান মুহূর্ত থেকে পূর্ণ ২৪ ঘণ্টা গোনে। স্থায়ী regression test নেই। |
| §৩.৩: signed APK/AAB, R8 ও বিতরণ | **আংশিক।** [Gradle][gradle] minify/shrink করে, কী থাকলেই release sign করে। [Ubuntu workflow][ci] সরাসরি `./gradlew` চালায়; `git ls-files --stage -- android/gradlew`-তে mode `100644`, workflow-তে `chmod` নেই। পরিষ্কার Linux checkout-এ এই invocation-এর execute bit নেই। কী না থাকলেও unsigned ফাইল upload pattern-এ মিলে যায়। স্থানীয় Windows build পাস মানে signed CI পাস নয়। |
| §৩.৪–৩.৬: নিরাপত্তা, permission ও পরিচ্ছন্নতা | **মিশ্র ফল।** Mixed content-এর অনুমতি ও `.env.local.example`-এর Groq key সরেছে। পুরোনো voice/tasks/server কোড, উল্লিখিত পুরোনো UI ফাইল, tracked APK ও build log আর বর্তমান tree-তে নেই। কিন্তু [README][voice-doc] এখনো Voice/Groq সরবরাহের দাবি করে; [OAuth নির্দেশিকা][key-doc] এমন tracked debug key দাবি করে যা নেই। PIN ও token-এর ঝুঁকি নিচে। মাইক্রোফোন সরেছে; ক্যামেরা ও নোটিফিকেশন এখনো প্রথম পর্দায় চাওয়ার বিকল্প। [Onboarding][onboarding] |
| §৩.৫: সেটিংসের সামঞ্জস্য | [storage repair][repair-categories] `namaz/system` বসায়, [settings store][defaults] ব্যবহার করে `prayer`। Splash প্লাগইন ইনস্টল, কিন্তু `launchShowDuration: 0`, প্রথম কার্যকর পর্দার সঙ্গে hide যুক্ত নয়। Keyboard-এর config আছে, প্লাগইন dependency নেই। [Capacitor config][cap] · [dependencies][pkg] |
| §৬ ক–গ: শুরু ও ট্যাব | **আংশিক।** [repair][repair] সংস্করণ মিললে ফেরে; [প্রথম HTML][layout] ডার্ক, কিন্তু সংরক্ষিত light/system theme [পরে বসে][theme]। [TabsShell][shell] mount হওয়ার আগে শুধু ফাঁকা `main`; স্থির nav/skeleton নেই। পাঁচটি প্রধান ট্যাব আলাদা route। কেবল [Home-এর উপ-ট্যাব][home] লুকিয়ে রাখা হয় এবং idle-এ সব mount হয়; নিষ্ক্রিয় কাজ বন্ধ রাখা ও scroll/sub-tab ধরে রাখার সর্বজনীন ব্যবস্থা নয়। |
| §৬ ঘ–ঙ: আঁকা ও বারবার render | **আংশিক।** [নিচের বার][nav-css]-এ স্থায়ী `blur(32px)`, [Tasks-এর বোতামে][task-fab] idle অবস্থাতেও অসীম animation, Namaz-এ `AnimatePresence mode="wait"`। কিছু CSS reduced motion মানে, সব নয়। [Scheduler][scheduler] প্রতি সেকেন্ডে state বদলায়; এটি পাতার wrapper-এ ডাকা। [Dashboard][selectors]-এর selector নতুন array বানায়। [NotificationCenter][alerts] নির্দিষ্ট data memo করে, কিন্তু গোটা settings-এও subscribe করে এবং না খুললেও shell-এ mount হয়। |
| §৬ চ: ডেটা সংরক্ষণ | **বাকি।** বড় store, Notes ও Health এখনো `localStorage`-নির্ভর। সংস্করণযুক্ত startup repair আর পুরোনো ডেটা নিরাপদে তুলে IndexedDB/SQLite-তে স্থানান্তর এক নয়। যাচাইকৃত backup, কম ঘন ঘন লেখা এবং ব্যর্থ হলে আগের অবস্থায় ফেরার পরীক্ষা ছাড়া এ পরিবর্তন করা অনুচিত। [repair][repair] · [rollback][rollback] |
| §৬ ছ: bundle ও বড় তালিকা | **আইকন ছোট হয়েছে; বাকিটা অসম্পূর্ণ।** `public/icons/app-icon.png` আগের **১,৯৮৮,২৭৬** থেকে এখন **২৮৯,০১৬ বাইট**, তবু web assets-এ যায়। Shell-এর কিছু অংশ dynamic, কিন্তু [Settings][dialogs] QR/backup dialog সরাসরি import করে। [Tasks][task-list], [লেনদেন][tx-list] ও [কুরআনের আয়াত][ayah-list] পুরো তালিকা আঁকে। শুধু পর্দায় দেখা সারি render করার ব্যবস্থা বা bundle analyzer-এর যাচাইকৃত ফল মেলেনি। |

**বিল্ডে পাওয়া মাপ:** Next-এর `First Load JS` (kB), পরিকল্পনার পুরোনো মাপ → এই build: Home **১৯৫ → ১৯৬**, Tasks **১৬৬ → ১৬৬**, Namaz **১৯১ → ১৯১**, Money **১৩০ → ১৩০**, Settings **২১৮ → ২১৯**। নতুন Mail **১০০ kB**, root `/` **২১৩ kB**। এগুলো ফোনের startup সময় নয়। **এখনই Flutter rewrite-এর পক্ষে প্রমাণ নেই।** প্রথমে একই মাঝারি দামের ফোনে release-সমতুল্য build, একই ডেটা ও WebView সংস্করণে মাপুন: খুলে ব্যবহারযোগ্য হতে **<১.৫ সেকেন্ড**, ট্যাব **<১০০ ms** ও ফাঁকা ফ্রেম নয়, স্ক্রল **প্রায় ৬০ fps**, শিট **<১৫০ ms**। প্রতি পরিবর্তনের আগে-পরে অন্তত ২০ বার নিয়ে মধ্যক ও p95 রাখুন। তাতেও লক্ষ্য না মিললে ধীরতম একটি প্রবাহের native/React Native/Flutter নমুনার সঙ্গে তুলনা করুন।

## নকশা ও ব্যবহার

| §৭-এর চাহিদা | কী আছে, কী বাকি |
|---|---|
| একই নকশা, প্রেক্ষিত অনুযায়ী রং, দুই ভাষা | শেয়ার করা কিছু component আছে; কিন্তু Tasks `--az-*`, Money `--mon-*`, Home `--hm-*`, Settings `--st-*` আলাদা। মডিউলভিত্তিক রং ও Namaz-এর বিশেষ মোড আছে; পুরো অ্যাপে এক সেট surface/spacing/type, সময়-মোডভিত্তিক accent ও অভিন্ন state label নেই। Root font [Ubuntu Latin][layout]; নেভিগেশন ইংরেজি, অনুবাদ ছড়ানো। বাংলা ফন্ট, সংখ্যা, মুদ্রা, তারিখ ও screen-reader label-সহ দুই ভাষার পরীক্ষা বাকি। |
| ছোট ফোন, ট্যাবলেট ও Back | `390×844`-এ মাপার মুহূর্তে `main`-এর উল্লম্ব দৃশ্যসীমার মধ্যে থাকা Tasks-এর ১৯টি বোতামের **১৮টি**, Money-র ১৭টির **১৩টি** অন্তত একদিকে ৪৪ CSS px-এর কম। এটি নমুনা, পুরো অ্যাপের গণনা নয়। [Nav label][nav-label] ৯px; `1024×844`-তেও নিচের বার, প্রস্তাবিত পাশের rail নয়। Android Back dialog খুঁজে Escape পাঠায়, নইলে Home/exit; সব sheet ও উপ-পর্দার জন্য ক্রমানুসারে ফেরার ব্যবস্থা নেই। [Back handler][back] |
| নেভিগেশন, বেল ও ক্যালকুলেটর | পঞ্চম প্রধান ট্যাব **Settings**, প্রস্তাবিত **More** নয়। Mail যায় Settings থেকে; Notes/Health/Zakat Home-এ। বেল ভাসমান, ক্যালকুলেটর ডিফল্টে সক্রিয় ও বিশ্বব্যাপী। হেডারে বেল এবং শুধু টাকার ইনপুটের পাশে ক্যালকুলেটর করা বাকি। [ট্যাব ও widgets][shell] · [ডিফল্ট][defaults] |
| Home, Tasks, Namaz | Home-এ কাজ/নামাজ/টাকার কার্ড আছে, কিন্তু [নামাজের কার্ড][home-prayer] স্থির সময় ও পুরোনো লগ পড়ে। Tasks-এ সোয়াইপে [সম্পন্ন বা archive][swipe] হয়, snooze নয়; [মূল toolbar][filters]-এ দুই দলে আট filter, view ও multi-select, ফোনেও `⌘K` দৃশ্যমান। Namaz-এ নামসহ শর্টকাট আছে; ওয়াক্তের [সারি চাপলে][prayer-row] status sheet খোলে, তার পরে পছন্দ করতে হয়। |
| Money, Settings, প্রথম ব্যবহার | খরচ যোগের [শর্টকাট][expense-shortcut] ও Settings search আছে; তবে তিন ট্যাপে খরচ সেভের লক্ষ্য প্রমাণিত নয়। শুরুতে ভাষা/শহর/প্রয়োজনীয় মডিউল বেছে নেওয়ার বদলে [অনুমতির তালিকা][onboarding] আসে। QR খোলার সময় ক্যামেরা, রিমাইন্ডার যুক্ত করলে নোটিফিকেশন চাওয়া উচিত। কিছু empty state, skeleton ও Undo আছে; টাকা ফেরানোয় ব্যর্থ Undo দেখায় কেন শুধু বোতাম থাকাই যথেষ্ট নয়। |

## Gmail Cleaner

| §৮-এর প্রয়োজন | `main`-এ ফল |
|---|---|
| Preset, account ও overview | [পাঁচটি query][gmail] আছে: পুরোনো Promotions, Social, অপঠিত, ১০ MB-এর বড় মেইল ও Spam। বড়টির query আকার দেখে, attachment নিশ্চিত করে না। সময়সীমা বদল, অ্যাকাউন্ট বদল, বিভাগভিত্তিক overview, sender ধরে group/সুরক্ষা/Unsubscribe এবং বেছে নেওয়া বা ‘সব বাছুন’ নেই। [সক্রিয় পর্দা][mail-ui] |
| নিরাপদ preview ও Trash | Body ডাউনলোড বা স্থায়ী delete নেই। Preview সর্বোচ্চ ২০টি ID চায়, ব্যবহারকারী দেখেন আনুমানিক সংখ্যা; sender/বিষয়ের নমুনা দেখেন না। সম্মতির পরে query **আবার** চালিয়ে অন্য ID-ও পেতে পারে। Starred/Important বাদ দেওয়া নেই; protected-sender তালিকার ফাংশন bulk action-এ ডাকা হয় না। [Preview ও Trash][gmail] |
| বড় কাজ, ব্যর্থতা ও Undo | ৫০০ করে ID আনে, ১,০০০ করে `batchModify`, অগ্রগতি দেখায়। মাঝপথে থামানো, quota-তে অপেক্ষা করে পুনরায় চেষ্টা, বা সফল ব্যাচের স্থায়ী ইতিহাস নেই। সব ব্যাচ শেষ হলেই Undo-র ID মেমরিতে থাকে; পেজ বন্ধ বা preset বদলালে হারায়। Undo সব মেইলে `INBOX` যোগ করে, আগে archive করা মেইলেও। [ব্যাচ ও Undo][gmail] · [UI state][mail-ui] |
| অনুমতি ও প্রকাশ | Drive ও Gmail একই connect ব্যবহার করে, `drive.appdata` ও `gmail.modify` একসঙ্গে চায়; token সাধারণ `localStorage`-এ। [স্কোপ][scopes] · [token][token]। Drive-only ব্যবহারকারী Gmail অস্বীকার করেও যেন backup নিতে পারেন। `gmail.modify` restricted scope; গণপ্রকাশের আগে [Google-এর স্কোপের শর্ত](https://developers.google.com/workspace/gmail/api/auth/scopes), ব্যবহারকারীর পরিধি, privacy policy ও verification মিলিয়ে নিতে হবে। বাস্তব অনুমোদন দেখা হয়নি। Outlook, IMAP, স্বয়ংক্রিয় সাপ্তাহিক cleanup ও স্থায়ী delete মূল পরিকল্পনাতেই পরের সংস্করণ, v1-এর ব্যর্থতা নয়। |

**প্রকাশের শর্ত:** ডিফল্টে শুধু preview। পরীক্ষার ১,০০১টি মিশ্র Inbox/Archive মেইলে আলাদা protected, starred ও important নমুনা রাখুন। নিশ্চিত করা অ্যাকাউন্টের অনুমোদিত ID ছাড়া কিছু বদলাবে না; প্রথম ব্যাচের পরে ব্যর্থতা ও অ্যাপ পুনরায় খোলার পরেও কেবল সফল পরিবর্তনগুলো Undo হবে, মূল label ফিরবে। আগে স্থানীয় অনুকরণে, পরে আলাদা সম্মত পরীক্ষার অ্যাকাউন্টে যাচাই করতে হবে।

## দৈনন্দিন ফিচার

| §৯-এর প্রস্তাব | বর্তমান অবস্থা | সম্পন্ন বলার পরীক্ষা |
|---|---|---|
| ১. একীভূত ‘আজ’ | **আংশিক:** আলাদা কার্ড ও বিল থেকে task আছে; একই সময়রেখা নেই। | ফজর, সময় দেওয়া কাজ ও বিল স্থানীয় তারিখে এক তালিকায় থাকবে; একবার চিহ্নিত করলে সব পর্দায় একই ফল। |
| ২. নির্ভরযোগ্য রিমাইন্ডার | **আংশিক:** exact alarm ও [boot receiver][boot] আছে, কিন্তু শুধু আগেই রাখা ভবিষ্যৎ সময় পুনঃস্থাপন করে। Scheduler আগামী দিনের প্রকৃত ফজর আগাম রাখে না। [Preferences][prefs-reminder] সময় ছাড়া [hook][reminder-hook] ডাকে; cancel পথ [সব pending local notification][cancel-all] মুছতে পারে, শুধু নামাজেরটি নয়। | আজ ও কাল ভিন্ন ফজরের সময় দিয়ে স্ক্রিন লক, স্বাভাবিক রিবুট, quiet hours, permission হারানো/ফেরানো পরীক্ষা। ঠিক সময়ে একবার বাজবে; Namaz Settings খোলার পর task ও বিলের reminder অক্ষত থাকবে। |
| ৩. দ্রুত কাজ ধরে রাখা | **আংশিক:** অ্যাপের ভিতর Quick Add ও Quick Note আছে। [Manifest][manifest]-এ Share target, launcher widget বা notification থেকে task যোগের পূর্ণ পথ নেই। | অন্য অ্যাপের নির্বাচিত লেখা task/নোটে নেওয়া এবং widget থেকে খরচ লেখা যাবে, অ্যাকাউন্ট বা নেট ছাড়া। |
| ৪. অভ্যাস | **বাকি:** নামাজ ও task-এর streak আছে; আলাদা পুনরাবৃত্ত অভ্যাস তৈরি ও চিহ্নিত করার প্রবাহ নেই। | ‘১০ মিনিট পড়া’ সাপ্তাহিক লক্ষ্য হিসেবে রেখে দুই দিনের চিহ্ন ও বিরতির পরে সঠিক streak দেখা যাবে। |
| ৫. সর্বত্র অনুসন্ধান | **বাকি:** Tasks-এর command palette, Settings ও Notes-এর নিজস্ব অনুসন্ধান আছে। | এক অনুসন্ধানে task, note, transaction ও dua আলাদা বিভাগে আসবে; লক থাকলে ব্যক্তিগত ফল দেখা যাবে না। |
| ৬. সাপ্তাহিক পর্যালোচনা ও PDF | **আংশিক:** [Analytics][analytics] ফাঁকা নয়, চারটি কার্ড আছে; ‘আজ সম্পন্ন’-তে আগের সম্পন্ন কাজও গণনা হয় এবং নামাজ আসে পুরোনো store থেকে। [PDF][pdf] শুধু Money-তে। | একটি পরিচিত সপ্তাহের নমুনায় মূল পর্দা, সারাংশ ও PDF-এর সংখ্যা মিলবে; নিজের দুই wallet-এর transfer কখনো প্রকৃত আয়/ব্যয় হবে না। |
| ৭. বিশ্বাসযোগ্য পরামর্শ | **আংশিক:** স্থানীয় নিয়ম কারণ দেখায়, কিন্তু ইতিহাস না থাকলেও [সকাল ৯টার fallback ও ৭০ স্কোর][insight] দিতে পারে। | নতুন ইনস্টলে ‘তথ্য যথেষ্ট নয়’; পরের সুপারিশে কোন দিনের কতটি রেকর্ড থেকে সিদ্ধান্ত তা দেখা যাবে এবং প্রস্তাবিত কাজ খোলা যাবে। |
| ৮. বিশ্বাসযোগ্য ব্যাকআপ | **আংশিক:** encrypted Drive backup, ফাইল preview ও merge আছে, কিন্তু পদ্ধতিভেদে ডেটার তালিকা আলাদা। [Drive restore][drive-restore] নির্বাচিত ইতিহাসের ID নেয় না; [জরুরি snapshot][rollback] জায়গা কম হলে শুধু চাবি রাখে। | ‘কখনো ব্যাকআপ হয়নি’ ও ‘শেষ যাচাইকৃত ব্যাকআপ’ আলাদা; A ও B থেকে A বেছে A-ই ফিরবে। মাঝপথে লেখা ব্যর্থ হলে পুরোনো সব মান ও আগে না-থাকা চাবির অবস্থাও হুবহু থাকবে। |
| ৯. ফোকাস | **আংশিক:** task focus timer ও session আছে; ফোনের Do Not Disturb নিয়ন্ত্রণসহ সমাপ্তির সারাংশ নেই। | সম্মতি দেওয়া হলে সেশন সময়ে নীরবতা, শেষে আগের পছন্দ ফিরে আসবে। অনুমতি না দিলেও টাইমার ও সেশনের সারাংশ চলবে। |

## আপগ্রেডের ক্রম

| কখন ও কেন | কাজ | ছাড়ার আগে ফল |
|---|---|---|
| **পরের বাগফিক্স: টাকা ও ডেটা** | ধার দেওয়া/নেওয়া, repayment, delete/Undo ও transfer-এর জন্য একই হিসাব ব্যবহার করুন। লাইভ নামাজ, তাসবিহ, নোট, স্বাস্থ্যসহ কোন তথ্য স্থানান্তরযোগ্য তার এক তালিকা রাখুন। Basic import-এ schema/preview ছাড়া লিখবেন না; Drive, ফাইল ও P2P-তে একই রেকর্ড পরীক্ষা করুন। | উপরের তিন ব্যর্থ নমুনা পাস; পাওনা ও ওয়ালেট দুটোই মেলে; ক্ষতিগ্রস্ত ফাইল অস্বীকারে শূন্য পরিবর্তন। অন্য ফোনের PIN, বায়োমেট্রিক বা অ্যাকাউন্ট কখনো আমদানি হবে না। |
| **একই রিলিজ: গোপনীয়তা ও সঠিক তথ্য** | [PIN][pin] সাধারণ ৩২-বিট hash এবং [লক][lock] ব্যক্তিগত পর্দার ওপর আলাদা স্তর। লক খোলার আগে ব্যক্তিগত UI না দেখিয়ে native-সুরক্ষিত credential ও ভুল চেষ্টায় বিরতি দিন। Sync password/Password Note সাধারণ export থেকে বাদ দিন। নামাজের সময় ও লগের এক উৎস করুন; প্রথমবার ইন্টারনেট না থাকলে যাচাইকৃত স্থানীয় গণনা বা স্পষ্ট অনুপলব্ধতা দেখান। | অ্যাপ লক থাকলে নোটিফিকেশন প্যানেলে নাম বা টাকার অঙ্ক দেখা যাবে না। নেট বন্ধে ভুল শহর বা পুরোনো সময়কে ‘আজ’ বলা হবে না। কুরআনের [পাঠ লোড][quran-load] ব্যর্থ হলে নতুন সূরার শিরোনামে আগের আয়াত দেখা যাবে না। |
| **একই রিলিজ: নিরাপদ APK আপডেট** | `com.selfsync.app` ও প্রকাশের signing পরিচয় অপরিবর্তিত রাখুন, বর্তমান `versionCode 1` বাড়ান। Linux wrapper executable করুন; key না থাকলে release CI থামান। APK ও AAB-এর signer যাচাই এবং একই commit-এর পরীক্ষার ফল ছাড়া বিতরণ নয়। Next-এর সতর্কতার জন্য সমর্থিত patched সংস্করণ বেছে regression চালান। | আগের **একই signer**-এর সংস্করণে নমুনা তথ্য রেখে uninstall না করে নতুনটি ইনস্টল হবে; পুনরায় খোলার পরে সব রেকর্ড ও wallet balance মেলাতে হবে। Signed build-এ বন্ধ অ্যাপের আজান পরীক্ষা পাস। |
| **পরের ব্যবহারযোগ্য সংস্করণ: সকালে এক পর্দা** | ‘আজ’-এ পরের নামাজ, হাতে থাকা সময়ে করা যায় এমন সর্বোচ্চ তিনটি কাজ, আজকের খরচ ও বাকি বাজেট দিন। ‘কাজ শুরু’, ‘খরচ লিখুন’ ও ‘পরে মনে করান’ সত্যিকারের action হবে। বাংলা অঙ্ক/দশমিক গ্রহণ করুন। [যাকাতের input][weight] এখন `7.5`-কে `75` করে ফেলতে পারে; [BMI][bmi]-তে Imperial input-ও metric হিসেবে হিসাব হয়। | নেট ছাড়াই খরচ লেখা ও উপযুক্ত কাজ শুরু করা যাবে। ৭.৫ ভরি দশ গুণ হবে না; ৭০ কেজি/১৭৫ সেমি ও সমতুল্য পাউন্ড/ইঞ্চিতে একই BMI (প্রায় ২২.৯)। নতুন ব্যবহারকারীকে কাল্পনিক স্কোর দেখানো হবে না। |
| **ব্যবহার বাড়লে: দ্রুততা, ভাষা ও ফিরে আসা** | আগে Tasks-এ একই বোতাম/শিট, বাংলা ফন্ট ও ৪৪–৪৮px স্পর্শক্ষেত্র প্রয়োগ করুন; তারপর অন্য পেজে। ট্যাবের অবস্থা রাখুন, লুকানো timer বন্ধ করুন। বড় তালিকায় শুধু দৃশ্যমান সারি আঁকুন। শেয়ার থেকে note/task, লেনদেনের দ্রুত ইনপুট ও শুক্রবারের সাপ্তাহিক সারাংশকে একই ডেটার ওপর বসান। | উদাহরণ হিসেবে ৫০০ task ও ২,০০০ transaction নিয়ে আগে বলা চারটি গতির লক্ষ্য মাপুন। ট্যাব বদলে ফিরে scroll/draft থাকবে। TalkBack, বড় ফন্ট, দুই ভাষা ও tablet-এ একই মূল কাজ শেষ করা যাবে। |
| **তারপর: ঐচ্ছিক অনলাইন ফিচার** | যাচাইকৃত Undo ও আলাদা OAuth ছাড়া Gmail-এর bulk action গণপ্রকাশ নয়। P2P-তে প্রাপক কোন মডিউল পাবেন তা দেখিয়ে সম্মতি নিন। শুধু ক্যামেরার QR স্থানান্তর আর [ইন্টারনেটনির্ভর দ্রুত স্থানান্তর][p2p] আলাদা করে লিখুন। | Gmail ছাড়াই Drive চলবে। P2P-তে বাদ দেওয়া মডিউল পাঠানো হবে না, বাতিলে কোনো লেখা হবে না। ডিভাইসের বাইরে কী যায় তা ব্যবহারকারী আগেই জানবেন। |

**বিদ্যমান ফিচার মিলিয়ে দুটি নতুন সুবিধা:**

1. **নামাজের ফাঁকে ফোকাস।** পরের ওয়াক্তের আগে ২৫ মিনিট ফাঁকা থাকলে ১৫ মিনিটের একটি অসমাপ্ত কাজ দেখান। চাপলে সেই কাজের টাইমার শুরু হবে। সময়সূচি অনিশ্চিত বা কাজের সময় জানা না থাকলে অনুমানকে তথ্য হিসেবে দেখাবেন না।
2. **পরের আয় পর্যন্ত দৈনিক খরচের হিসাব।** ব্যবহারকারীর বাছা একই মুদ্রার ওয়ালেটে ৳৩,০০০ আছে, পরের ছয় দিনে নিশ্চিত বিল ৳১,২০০: সংরক্ষিত টাকা না থাকলে দৈনিক আনুমানিক ৳৩০০। অঙ্কের পাশে হিসাবটি দেখান, যেন বিল/রিজার্ভ পরিবর্তন করলে ফল বোঝা যায়। ঋণসীমা বা অন্য মুদ্রাকে খরচযোগ্য নগদ ধরবেন না।

**চূড়ান্ত সিদ্ধান্ত:** Android সোর্স উদ্ধার আর rewrite নিয়ে অপেক্ষা করার দরকার নেই। প্রথম প্রকাশের মানদণ্ড হোক **সঠিক টাকা, ফেরানো যায় এমন ডেটা, এবং সত্যিই নির্ধারিত রিমাইন্ডার**। তারপর ‘আজ’ পর্দা ও শেয়ার থেকে দ্রুত ইনপুট দৈনন্দিন ব্যবহারে সবচেয়ে বেশি লাভ দেবে। লক্ষ্য ফোন, প্রকাশ ব্যক্তিগত না Play Store-এ, Gmail ছাড়া অন্য provider এবং Settings-এর বদলে More রাখার সিদ্ধান্ত এখনো পণ্যের সিদ্ধান্ত; সেগুলোকে বাস্তবায়ন বা অনুমোদন হিসেবে ধরা হয়নি।

</details>

[env-check]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/scripts/validate-google-auth-env.cjs#L20-L55
[unit]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/android/app/src/test/java/com/getcapacitor/myapp/ExampleUnitTest.java#L12-L17
[instrumented]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/android/app/src/androidTest/java/com/getcapacitor/myapp/ExampleInstrumentedTest.java#L17-L25
[loan-form]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/features/money/components/LoanEntryModal.tsx#L28-L34
[loan]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/features/money/store/moneyStore.ts#L439-L492
[txn-delete]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/features/money/store/moneyStore.ts#L244-L257
[txn-undo]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/features/money/store/moneyStore.ts#L1020-L1031
[feed]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/features/money/components/premium/ActivityFeed.tsx#L54-L72
[logs]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/features/namaz/store/logsStore.ts#L34-L58
[backup-keys]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/lib/backup/types.ts#L22-L35
[basic]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/features/settings/components/SettingsPage.tsx#L410-L437
[drive-keys]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/lib/utils/encryptedBackup.ts#L15-L22
[note-delete]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/features/notes/components/NoteReaderModal.tsx#L136-L140
[note-trash]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/features/notes/components/NoteReaderModal.tsx#L485-L501
[clear-all]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/features/settings/components/SettingsPage.tsx#L477-L491
[cloud-status]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/components/settings/CloudSyncCard.tsx#L150-L160
[sync-password]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/components/sync/SyncDialog.tsx#L25-L42
[timings]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/features/namaz/utils/prayerTimesApi.ts#L99-L134
[quran-net]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/features/namaz/utils/quranApi.ts#L179-L220
[plugins]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/android/app/src/main/java/com/selfsync/app/MainActivity.java#L6-L13
[receiver]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/android/app/src/main/java/com/selfsync/app/AzanReceiver.java#L36-L54
[quran-native]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/android/app/src/main/java/com/selfsync/app/QuranMediaNotificationPlugin.java#L38-L66
[date]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/lib/utils/helpers.ts#L7-L17
[money-date]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/features/money/utils.ts#L5-L22
[task-date]: <https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/app/(tabs)/tasks/utils/taskDates.ts#L21-L29>
[gradle]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/android/app/build.gradle#L6-L39
[ci]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/.github/workflows/android-apk.yml#L64-L98
[voice-doc]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/README.md#L224-L242
[key-doc]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/GOOGLE_AUTH_FIX.md#L5-L10
[onboarding]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/components/shared/PermissionOnboarding.tsx#L18-L51
[repair-categories]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/lib/startup/storageRepairScript.ts#L165-L175
[defaults]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/features/settings/store/settingsStore.ts#L45-L61
[cap]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/capacitor.config.ts#L32-L79
[pkg]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/package.json#L5-L44
[repair]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/lib/startup/storageRepairScript.ts#L4-L18
[layout]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/app/layout.tsx#L2-L41
[theme]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/lib/hooks/useTheme.ts#L5-L17
[shell]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/components/shared/TabsShell.tsx#L81-L149
[home]: <https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/app/(tabs)/home/page.tsx#L14-L37>
[nav-css]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/components/shared/TabsShell.css#L3-L27
[task-fab]: <https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/app/(tabs)/tasks/page.tsx#L303-L324>
[scheduler]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/features/namaz/hooks/useAzanScheduler.ts#L50-L93
[selectors]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/features/home/components/DashboardView.tsx#L169-L176
[alerts]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/components/ui/NotificationCenter.tsx#L121-L147
[rollback]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/lib/backup/restorer.ts#L15-L66
[dialogs]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/features/settings/components/SettingsPage.tsx#L24-L29
[task-list]: <https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/app/(tabs)/tasks/components/TaskList/TaskSection.tsx#L94-L104>
[tx-list]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/features/money/components/TransactionsTab.tsx#L127-L146
[ayah-list]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/features/namaz/components/QuranView/index.tsx#L495-L531
[nav-label]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/components/shared/TabsShell.css#L132-L139
[back]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/components/shared/TabsShell.tsx#L55-L79
[home-prayer]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/features/home/components/NamazPulseCard.tsx#L29-L55
[swipe]: <https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/app/(tabs)/tasks/components/TaskCard/TaskCard.tsx#L374-L397>
[filters]: <https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/app/(tabs)/tasks/components/TaskFilters/TaskFilters.tsx#L8-L20>
[prayer-row]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/features/namaz/components/DashboardView/PrayerTimeCardList.tsx#L310-L327
[expense-shortcut]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/features/money/components/QuickTransactionWidget.tsx#L36-L48
[gmail]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/lib/mail/gmailCleaner.ts#L10-L94
[mail-ui]: <https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/app/(tabs)/mail/page.tsx#L32-L145>
[scopes]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/capacitor.config.ts#L53-L59
[token]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/lib/sync/gdrive-auth.ts#L692-L705
[boot]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/android/app/src/main/java/com/selfsync/app/AzanBootReceiver.java#L13-L43
[prefs-reminder]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/features/namaz/components/PreferencesView/index.tsx#L310-L325
[reminder-hook]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/features/namaz/hooks/useNotifications.ts#L23-L40
[cancel-all]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/lib/native/notifications.ts#L151-L159
[manifest]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/android/app/src/main/AndroidManifest.xml#L19-L55
[analytics]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/features/analytics/components/AnalyticsPage.tsx#L9-L42
[pdf]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/features/money/components/AnalyticsTab.tsx#L112-L154
[insight]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/lib/ai/orchestrator.ts#L652-L681
[drive-restore]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/lib/sync/sync-manager.ts#L32-L53
[pin]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/features/settings/utils/security.ts#L1-L13
[lock]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/components/security/AppLockGate.tsx#L19-L85
[quran-load]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/features/namaz/components/QuranView/index.tsx#L114-L131
[weight]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/features/zakat/components/ui/CurrencyInput.tsx#L30-L41
[bmi]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/features/health/components/BMICalculator.tsx#L45-L79
[p2p]: https://github.com/ahmed-jishan/amar-zone-dev/blob/4913131/src/lib/sync/webrtc-transfer.ts#L97-L126
