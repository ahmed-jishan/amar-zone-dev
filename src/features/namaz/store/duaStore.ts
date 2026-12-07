import { create } from 'zustand';
import duas from '../data/duas.json';
import { NAMAZ_STORAGE_KEYS } from '../constants/storageKeys';

export interface DuaItem {
  id: string;
  arabic: string;
  transliteration: string;
  translation: string;
  translationBn?: string;
  reference?: string;
  isCustom?: boolean;
}

export interface DuaCategory {
  id: string;
  name: string;
  nameBn: string;
  duas: DuaItem[];
}

type DuaDraft = Pick<DuaItem, 'arabic' | 'transliteration' | 'translation' | 'reference'>;
type Marks = Record<string, boolean>;
type DuaData = { customDuas: DuaItem[]; read: Marks; favorites: Marks };
type DuaStorageError = 'read' | 'write' | 'changed' | 'invalid';

interface DuaStore extends DuaData {
  categories: DuaCategory[];
  storageError: DuaStorageError | null;
  addCustomDua: (dua: DuaDraft) => boolean;
  deleteCustomDua: (id: string, expected?: DuaItem) => boolean;
  toggleRead: (id: string) => boolean;
  toggleFavorite: (id: string) => boolean;
}

const DEFAULT_CATEGORIES: DuaCategory[] = duas;
export const CUSTOM_CATEGORY_ID = 'custom-duas';
const DUPLICATE_MORNING_ID = 'morning-3';
const MORNING_ID = 'morning-2';
const BUILT_IN_IDS = new Set([...duas.flatMap((category) => category.duas.map((dua) => dua.id)), DUPLICATE_MORNING_ID]);
const EMPTY: DuaData = { customDuas: [], read: {}, favorites: {} };
const key = NAMAZ_STORAGE_KEYS.dua;
let loadedRaw: string | null | undefined;

export function isDuaMarked(marks: Marks, id: string) {
  if (id === MORNING_ID || id === DUPLICATE_MORNING_ID) return marks[MORNING_ID] === true || marks[DUPLICATE_MORNING_ID] === true;
  return marks[id] === true;
}

function buildCategories(customDuas: DuaItem[]): DuaCategory[] {
  return customDuas.length ? [{ id: CUSTOM_CATEGORY_ID, name: 'My Duas & Zikr', nameBn: 'আমার দোয়া ও যিকির', duas: customDuas }, ...DEFAULT_CATEGORIES] : DEFAULT_CATEGORIES;
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function parseDuaData(raw: string | null): DuaData {
  if (raw === null) return EMPTY;
  const parsed: unknown = JSON.parse(raw);
  if (!record(parsed) || ('state' in parsed && 'version' in parsed && parsed.version !== 0)) throw new Error('Invalid dua storage');
  const saved = 'state' in parsed ? parsed.state : parsed;
  if (!record(saved)) throw new Error('Invalid dua state');

  const custom = saved.customDuas === undefined ? [] : saved.customDuas;
  if (!Array.isArray(custom)) throw new Error('Invalid custom duas');
  const ids = new Set(BUILT_IN_IDS);
  const customDuas = custom.map((item: unknown) => {
    if (!record(item) || typeof item.id !== 'string' || !item.id.trim() || ids.has(item.id) || typeof item.arabic !== 'string'
      || ['transliteration', 'translation', 'reference', 'translationBn'].some((field) => field in item && typeof item[field] !== 'string')) {
      throw new Error('Invalid custom dua');
    }
    ids.add(item.id);
    return { transliteration: '', translation: '', ...item, id: item.id, arabic: item.arabic, isCustom: true };
  });
  function marks(value: unknown): Marks {
    if (value === undefined) return {};
    if (!record(value) || !Object.values(value).every((mark) => typeof mark === 'boolean')) throw new Error('Invalid dua marks');
    return value as Marks;
  }
  return { customDuas, read: marks(saved.read), favorites: marks(saved.favorites) };
}

const duaStore = create<DuaStore>((set, get) => {
  function commit(patch: Partial<DuaData>) {
    let raw: string | null;
    try { raw = localStorage.getItem(key); } catch {
      set({ storageError: 'read' });
      return false;
    }
    if (raw !== loadedRaw) {
      if (rehydrateDuas()) set({ storageError: 'changed' });
      return false;
    }

    const { customDuas, read, favorites } = get();
    const state = { customDuas, read, favorites, ...patch };
    const serialized = JSON.stringify({ state, version: 0 });
    try { localStorage.setItem(key, serialized); } catch {
      set({ storageError: 'write' });
      return false;
    }
    loadedRaw = serialized;
    set({ ...state, categories: buildCategories(state.customDuas), storageError: null });
    return true;
  }

  function toggle(field: 'read' | 'favorites', id: string) {
    if (!BUILT_IN_IDS.has(id) && !get().customDuas.some((dua) => dua.id === id)) {
      set({ storageError: 'changed' });
      return false;
    }
    const key = id === DUPLICATE_MORNING_ID ? MORNING_ID : id;
    const marks = get()[field];
    const next = { ...marks, [key]: !isDuaMarked(marks, id) };
    if (key === MORNING_ID) delete next[DUPLICATE_MORNING_ID];
    return commit({ [field]: next });
  }

  return {
    ...EMPTY,
    categories: DEFAULT_CATEGORIES,
    storageError: null,
    addCustomDua(dua) {
      if (!dua.arabic.trim() || !dua.translation.trim()) {
        set({ storageError: 'invalid' });
        return false;
      }
      const item = { ...dua, id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, isCustom: true };
      return commit({ customDuas: [item, ...get().customDuas] });
    },
    deleteCustomDua(id, expected) {
      const state = get();
      const found = state.customDuas.find((dua) => dua.id === id);
      if (!found || (expected && (found.arabic !== expected.arabic || found.transliteration !== expected.transliteration
        || found.translation !== expected.translation || found.reference !== expected.reference))) {
        set({ storageError: 'changed' });
        return false;
      }
      const { [id]: _read, ...read } = state.read;
      const { [id]: _favorite, ...favorites } = state.favorites;
      return commit({ customDuas: state.customDuas.filter((dua) => dua.id !== id), read, favorites });
    },
    toggleRead: (id) => toggle('read', id),
    toggleFavorite: (id) => toggle('favorites', id),
  };
});

function rehydrateDuas() {
  try {
    const raw = localStorage.getItem(key);
    const state = parseDuaData(raw);
    loadedRaw = raw;
    duaStore.setState({ ...state, categories: buildCategories(state.customDuas), storageError: null });
    return true;
  } catch {
    duaStore.setState({ storageError: 'read' });
    return false;
  }
}

// Keep the version-0 backup envelope and the app's post-restore rehydration entry point.
export const useDuaStore = Object.assign(duaStore, { persist: { rehydrate: rehydrateDuas } });
