import type { ReadingTheme } from '../../store/quranStore';
import type { QuranReciter } from '../../store/prefsStore';

export type Language = 'en' | 'bn';

export const quranCopy = {
  en: {
    title: 'Quran', eyebrow: 'Quran library', description: 'Read or listen, ayah by ayah.',
    lastRead: 'Your last reading position', firstRead: 'Begin with Al-Fatihah',
    start: 'Start Reading', continue: 'Continue Reading',
    surahs: 'Surahs', bookmarks: 'Bookmarks', allSurahs: 'All surahs',
    search: 'Search surahs', searchHint: 'Name, meaning, or number', clear: 'Clear search',
    noResults: 'No surahs match this search.',
    offline: 'Previously verified text can be read offline. New text and audio need a connection.',
    savedSurahs: 'Saved surahs', savedAyahs: 'Bookmarked ayahs',
    noSavedSurahs: 'Save a surah to find it here later.', noSavedAyahs: 'Bookmark an ayah in the reader to return to it here.',
    invalidBookmark: 'This bookmark does not match an ayah.',
    read: 'Read', play: 'Play',
    saveSurah: 'Save surah', removeSurah: 'Remove saved surah', removeBookmark: 'Remove bookmark',
    bookmarkAyah: 'Bookmark ayah', playAyah: 'Play ayah', pauseAyah: 'Pause ayah',
    ayah: 'Ayah', ayahs: 'ayahs', makkah: 'Makkah', madinah: 'Madinah',
    position: (ayah: string, total: string) => `Ayah ${ayah} of ${total}`,
    back: 'Back to Surah list', options: 'Reading options', progress: 'Reading progress',
    optionsIntro: 'These preferences apply as you change them.', theme: 'Reading theme', done: 'Done',
    calm: 'Calm reading mode', follow: 'Follow recitation',
    followHint: 'Scroll to the ayah as it plays. This does not change your saved reading position.',
    showTranslation: 'Show Bangla translation', showPronunciation: 'Show Bangla pronunciation',
    translation: 'Bangla translation', pronunciation: 'Bangla pronunciation aid',
    loading: 'Loading surah...', loadError: 'Verified text for this surah is unavailable. Connect to load it.', retry: 'Retry',
    recitation: 'Recitation controls', starting: 'Loading audio...', playing: 'Playing', paused: 'Paused', failed: 'Audio unavailable',
    audioError: 'Recitation could not play. Check your connection and try again.',
    retryAudio: 'Retry audio', resumeAudio: 'Resume recitation', pauseAudio: 'Pause recitation', stopAudio: 'Stop recitation',
    previous: 'Previous ayah', next: 'Next ayah', nextSurah: 'Next surah',
  },
  bn: {
    title: 'কুরআন', eyebrow: 'কুরআন পাঠাগার', description: 'আয়াত ধরে পড়ুন বা তিলাওয়াত শুনুন।',
    lastRead: 'সর্বশেষ পাঠের অবস্থান', firstRead: 'সূরা আল-ফাতিহা দিয়ে শুরু করুন',
    start: 'পড়া শুরু করুন', continue: 'পড়া চালিয়ে যান',
    surahs: 'সূরা', bookmarks: 'বুকমার্ক', allSurahs: 'সব সূরা',
    search: 'সূরা খুঁজুন', searchHint: 'নাম, অর্থ বা নম্বর', clear: 'অনুসন্ধান মুছুন',
    noResults: 'এই অনুসন্ধানে কোনো সূরা পাওয়া যায়নি।',
    offline: 'আগে যাচাই করা পাঠ অফলাইনেও পড়া যায়। নতুন পাঠ ও তিলাওয়াতের জন্য ইন্টারনেট প্রয়োজন।',
    savedSurahs: 'সংরক্ষিত সূরা', savedAyahs: 'বুকমার্ক করা আয়াত',
    noSavedSurahs: 'কোনো সূরা সংরক্ষণ করলে তা এখানে পাবেন।', noSavedAyahs: 'পড়ার সময় কোনো আয়াত বুকমার্ক করলে পরে এখান থেকে খুলতে পারবেন।',
    invalidBookmark: 'এই বুকমার্কটি কোনো আয়াতের সঙ্গে মেলে না।',
    read: 'পড়ুন', play: 'শুনুন',
    saveSurah: 'সূরা সংরক্ষণ করুন', removeSurah: 'সংরক্ষিত সূরা সরান', removeBookmark: 'বুকমার্ক সরান',
    bookmarkAyah: 'আয়াত বুকমার্ক করুন:', playAyah: 'আয়াত শুনুন:', pauseAyah: 'আয়াত থামান:',
    ayah: 'আয়াত', ayahs: 'আয়াত', makkah: 'মক্কা', madinah: 'মদিনা',
    position: (ayah: string, total: string) => `আয়াত ${ayah} / ${total}`,
    back: 'সূরার তালিকায় ফিরুন', options: 'পাঠের বিকল্প', progress: 'পাঠের অগ্রগতি',
    optionsIntro: 'বিকল্প বদলালেই তা প্রয়োগ হবে।', theme: 'পাঠের রঙ', done: 'সম্পন্ন',
    calm: 'সরল পাঠের ধরন', follow: 'তিলাওয়াত অনুসরণ করুন',
    followHint: 'তিলাওয়াতের সঙ্গে সংশ্লিষ্ট আয়াতে যান। এতে সংরক্ষিত পাঠের অবস্থান বদলাবে না।',
    showTranslation: 'বাংলা অনুবাদ দেখান', showPronunciation: 'বাংলা উচ্চারণ দেখান',
    translation: 'বাংলা অনুবাদ', pronunciation: 'বাংলা উচ্চারণ সহায়িকা',
    loading: 'সূরা খোলা হচ্ছে...', loadError: 'এই সূরার যাচাই করা পাঠ পাওয়া যায়নি। ইন্টারনেটে সংযুক্ত হয়ে চেষ্টা করুন।', retry: 'আবার চেষ্টা করুন',
    recitation: 'তিলাওয়াত নিয়ন্ত্রণ', starting: 'অডিও লোড হচ্ছে...', playing: 'চলছে', paused: 'বিরতিতে', failed: 'অডিও পাওয়া যায়নি',
    audioError: 'তিলাওয়াত চালানো যায়নি। ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।',
    retryAudio: 'অডিও আবার চালান', resumeAudio: 'তিলাওয়াত চালিয়ে যান', pauseAudio: 'তিলাওয়াতে বিরতি দিন', stopAudio: 'তিলাওয়াত বন্ধ করুন',
    previous: 'আগের আয়াত', next: 'পরের আয়াত', nextSurah: 'পরের সূরা',
  },
};

export const themeLabels: Record<ReadingTheme, Record<Language, string>> = {
  default: { en: 'Default', bn: 'অ্যাপের রঙ' },
  warm: { en: 'Parchment', bn: 'উষ্ণ কাগজ' },
  cool: { en: 'Calm Blue', bn: 'শান্ত নীল' },
  night: { en: 'Night Mode', bn: 'রাতের রঙ' },
};

export const reciterNames: Record<QuranReciter, Record<Language, string>> = {
  alafasy: { en: 'Mishary Alafasy', bn: 'মিশারি আল-আফাসি' },
  husary: { en: 'Mahmoud Khalil Al-Husary', bn: 'মাহমুদ খলিল আল-হুসারি' },
  sudais: { en: 'Abdul Rahman Al-Sudais', bn: 'আব্দুর রহমান আস-সুদাইস' },
};

export const quranNumber = {
  en: new Intl.NumberFormat('en-US', { useGrouping: false }).format,
  bn: new Intl.NumberFormat('bn-BD', { useGrouping: false }).format,
};
