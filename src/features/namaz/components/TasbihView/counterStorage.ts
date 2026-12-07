import { NAMAZ_STORAGE_KEYS } from '../../constants/storageKeys';

export const COUNTER_KEY = 'tasbihData';
export const LEGACY_COUNTER_KEY = NAMAZ_STORAGE_KEYS.tasbih;

export interface ZikrItem {
  id: string;
  count: number;
  target: number;
  arabic?: string;
  transliteration?: string;
  bangla?: string;
  meaning?: string;
  isCustom?: boolean;
  category?: string;
}

const PRESETS: ZikrItem[] = [
  { id: 'subhanallah', arabic: 'سُبْحَانَ اللَّهِ', transliteration: 'Subhanallah', bangla: 'পবিত্রতা আল্লাহর জন্য', count: 0, target: 33 },
  { id: 'alhamdulillah', arabic: 'الْحَمْدُ لِلَّهِ', transliteration: 'Alhamdulillah', bangla: 'সকল প্রশংসা আল্লাহর জন্য', count: 0, target: 33 },
  { id: 'allahuakbar', arabic: 'اللَّهُ أَكْبَرُ', transliteration: 'Allahu Akbar', bangla: 'আল্লাহ সর্বশ্রেষ্ঠ', count: 0, target: 34 },
  { id: 'lailahaillallah', arabic: 'لَا إِلَٰهَ إِلَّا اللَّهُ', transliteration: 'La ilaha illallah', bangla: 'আল্লাহ ছাড়া কোনো ইলাহ নেই', count: 0, target: 10 },
  { id: 'darood', arabic: 'اللَّهُمَّ صَلِّ عَلَى مُحَمَّدٍ', transliteration: 'Allahumma salli ala Muhammad', bangla: 'দরুদ শরীফ', count: 0, target: 10 },
];

const ENGLISH_MEANINGS: Record<string, string> = {
  subhanallah: 'Glory be to Allah',
  alhamdulillah: 'All praise is for Allah',
  allahuakbar: 'Allah is the Greatest',
  lailahaillallah: 'There is no deity except Allah',
  darood: 'O Allah, send blessings upon Muhammad',
};

export const isCustomZikr = (item: ZikrItem) => item.isCustom === true || item.category === 'custom';
export const validCount = (value: number) => Number.isSafeInteger(value) && value >= 0;
export const validTarget = (value: number) => Number.isSafeInteger(value) && value > 0;
export const formatCount = (value: number, bn: boolean) => value.toLocaleString(bn ? 'bn-BD' : 'en-US', { maximumFractionDigits: 12 });

export function parseTarget(draft: string) {
  const digits = draft.trim().replace(/[০-৯]/g, (digit) => String(digit.charCodeAt(0) - 0x09e6));
  const target = Number(digits);
  return /^\d+$/.test(digits) && validTarget(target) ? target : null;
}

export function zikrText(item: ZikrItem, bn: boolean) {
  const preset = isCustomZikr(item) ? undefined : PRESETS.find((row) => row.id === item.id.replace(/-/g, ''));
  const arabic = item.arabic || preset?.arabic || '';
  const transliteration = item.transliteration || preset?.transliteration || '';
  const bangla = item.bangla || preset?.bangla;
  const english = item.meaning || (preset && ENGLISH_MEANINGS[preset.id]);
  return {
    arabic,
    transliteration,
    name: transliteration || arabic || item.id,
    meaning: bn ? bangla || english : english || bangla,
    meaningLang: (bn ? Boolean(bangla) : !english) ? 'bn' : 'en',
  };
}

export interface CounterSnapshot {
  raw: string | null;
  legacy: string | null;
  items: ZikrItem[];
  activeId?: string;
}

export type CounterError = 'read' | 'write' | 'changed';

function rawCounters() {
  const raw = localStorage.getItem(COUNTER_KEY);
  return { raw, legacy: raw === null ? localStorage.getItem(LEGACY_COUNTER_KEY) : null };
}

export function readCounters(): CounterSnapshot | null {
  try {
    const source = rawCounters();
    if (source.raw === null && source.legacy === null) return { ...source, items: PRESETS };

    // The mounted counter uses a plain array. Older backups also carry a Zustand snapshot.
    const saved = JSON.parse(source.raw ?? source.legacy!);
    const state = source.raw === null ? saved?.state ?? saved : saved;
    const items: unknown = source.raw === null && !Array.isArray(state) ? state?.items : state;
    const ids = new Set<string>();
    if (!Array.isArray(items) || !items.every((item) => {
      if (!item || typeof item.id !== 'string' || !item.id.trim() || ids.has(item.id)
        || !Number.isFinite(item.count) || !Number.isFinite(item.target)
        || ['arabic', 'transliteration', 'meaning', 'bangla'].some((field) => field in item && typeof item[field] !== 'string')) return false;
      ids.add(item.id);
      return true;
    })) return null;

    return { ...source, items: items.length ? items : PRESETS, activeId: typeof state.activeId === 'string' ? state.activeId : undefined };
  } catch {
    return null;
  }
}

export function saveCounters(expected: CounterSnapshot, items: ZikrItem[]): CounterSnapshot | CounterError {
  try {
    const current = rawCounters();
    if (current.raw !== expected.raw || current.legacy !== expected.legacy) return 'changed';
  } catch {
    return 'read';
  }
  try {
    const raw = JSON.stringify(items);
    localStorage.setItem(COUNTER_KEY, raw);
    return { raw, legacy: null, items: items.length ? items : PRESETS, activeId: expected.activeId };
  } catch {
    return 'write';
  }
}
