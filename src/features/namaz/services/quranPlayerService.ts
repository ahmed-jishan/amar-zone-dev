import { SURAHS, type SurahMeta } from '../data/surahs';
import type { QuranReciter } from '../store/prefsStore';
import { fetchSurahAyahs, getAyahAudioUrl, type QuranAyah } from '../utils/quranApi';

interface ReaderState {
  surah: SurahMeta | null;
  ayahs: QuranAyah[];
  loading: boolean;
  error: string | null;
  audioError: string | null;
  ayah: number | null;
  playbackId: string | null;
  playing: boolean;
}

const empty: ReaderState = { surah: null, ayahs: [], loading: false, error: null, audioError: null, ayah: null, playbackId: null, playing: false };

// Per mounted reader. A selection owns both its fetch and its audio; neither can outlive it.
export class QuranReader {
  private state = empty;
  private listeners = new Set<() => void>();
  private request?: AbortController;
  private audio?: HTMLAudioElement;
  private attempt = 0;

  constructor(private load = fetchSurahAyahs, private newAudio = (url: string) => new Audio(url), private reciter: QuranReciter = 'alafasy') {}
  snapshot = () => this.state;
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  private update(patch: Partial<ReaderState>) { this.state = { ...this.state, ...patch }; this.listeners.forEach(fn => fn()); }

  private release() {
    this.attempt++;
    const audio = this.audio;
    this.audio = undefined;
    if (audio) {
      audio.onended = audio.onerror = audio.onpause = null;
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    }
  }

  setReciter(reciter: QuranReciter) {
    if (reciter === this.reciter) return;
    this.reciter = reciter;
    this.stop();
  }

  stop = () => { this.release(); this.update({ playing: false, playbackId: null, audioError: null }); };
  close = () => { this.request?.abort(); this.request = undefined; this.release(); this.update(empty); };

  async select(surah: SurahMeta, ayah = 1, autoplay = false) {
    this.request?.abort();
    this.release();
    const request = new AbortController();
    this.request = request;
    this.update({ ...empty, surah, loading: true, ayah: Number.isInteger(ayah) && ayah >= 1 && ayah <= surah.verses ? ayah : 1 });
    try {
      const ayahs = await this.load(surah.number, request.signal);
      if (request.signal.aborted) return;
      this.update({ ayahs, loading: false });
      if (autoplay) await this.play(this.state.ayah!);
    } catch {
      if (!request.signal.aborted) this.update({ ayahs: [], error: 'Verified text for this surah is unavailable. Connect to load it.', loading: false });
    }
  }

  async play(ayah: number) {
    const { surah, ayahs } = this.state;
    if (!surah || !ayahs.some(a => a.numberInSurah === ayah)) return;
    if (this.audio && this.state.ayah === ayah) { if (this.state.playing) this.pause(); else await this.resume(); return; }
    this.release();
    let audio: HTMLAudioElement;
    try { audio = this.newAudio(getAyahAudioUrl(surah.number, ayah, this.reciter)); }
    catch { this.failAudio(); return; }
    this.audio = audio;
    const playbackId = globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${this.attempt}`;
    this.update({ ayah, playing: false, playbackId, audioError: null });
    audio.onpause = () => { if (this.audio === audio) this.update({ playing: false }); };
    audio.onerror = () => { if (this.audio === audio) this.failAudio(); };
    audio.onended = () => {
      if (this.audio !== audio) return;
      if (ayah < surah.verses) void this.play(ayah + 1);
      else this.stop();
    };
    await this.resume();
  }

  private failAudio() {
    this.release();
    this.update({ playing: false, playbackId: null, audioError: 'Recitation could not play. Audio is streamed; check your connection and sound settings.' });
  }
  resume = async () => {
    const audio = this.audio;
    if (!audio) return;
    const attempt = ++this.attempt;
    try {
      await audio.play();
      if (this.audio === audio && attempt === this.attempt) this.update({ playing: true, audioError: null });
    } catch { if (this.audio === audio && attempt === this.attempt) this.failAudio(); }
  };
  pause = () => { this.attempt++; this.audio?.pause(); this.update({ playing: false }); };
  mediaAction = (event: { playbackId?: string; action: 'playPause' | 'stop' | 'next' | 'previous'; playing?: boolean }) => {
    if (!this.audio || !event.playbackId || event.playbackId !== this.state.playbackId) return;
    if (event.action === 'next') this.adjacent(1);
    else if (event.action === 'previous') this.adjacent(-1);
    else if (event.action === 'stop') this.stop();
    else if (event.playing === true) void this.resume();
    else if (event.playing === false) this.pause();
  };
  adjacent = (offset: -1 | 1) => {
    const { surah, ayah } = this.state;
    if (!surah || !ayah || !this.audio) return;
    const n = ayah + offset;
    if (n >= 1 && n <= surah.verses) { void this.play(n); return; }
    const neighbor = SURAHS.find(s => s.number === surah.number + offset);
    if (neighbor) void this.select(neighbor, offset === 1 ? 1 : neighbor.verses, true);
  };
}
