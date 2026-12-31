import { SURAHS, type SurahMeta } from '../data/surahs';
import type { QuranReciter } from '../store/prefsStore';
import { fetchSurahAyahs, getAyahAudioUrl, type QuranAyah } from '../utils/quranApi';

interface ReaderState {
  surah: SurahMeta | null;
  ayahs: QuranAyah[];
  loading: boolean;
  error: string | null;
  entry: { ayah: number; autoplay: boolean } | null;
  audioError: string | null;
  audioAyah: number | null;
  audioPending: boolean;
  playbackId: string | null;
  playing: boolean;
}

const empty: ReaderState = {
  surah: null, ayahs: [], loading: false, error: null, entry: null,
  audioAyah: null, audioPending: false, audioError: null, playbackId: null, playing: false,
};

type Track = Pick<ReaderState, 'audioAyah' | 'playbackId'>;
export type QuranMediaAction = 'playPause' | 'stop' | 'next' | 'previous' | 'nextSurah';

const newPlaybackId = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

/**
 * Per mounted reader. A selection owns its fetch. One recitation keeps one playbackId and one audio element
 * from Play until Stop, across ayahs and surahs, so the player and its notification update in place.
 */
export class QuranReader {
  private state = empty;
  private listeners = new Set<() => void>();
  private request?: AbortController;
  private audio?: HTMLAudioElement;
  private attempt = 0;
  /** Whether a surah that is still loading should start when its text arrives. */
  private startWhenLoaded = false;

  constructor(private load = fetchSurahAyahs, private newAudio = (url: string) => new Audio(url), private reciter: QuranReciter = 'alafasy', private prefetch?: (url: string) => void) {}
  snapshot = () => this.state;
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  private update(patch: Partial<ReaderState>) { this.state = { ...this.state, ...patch }; this.listeners.forEach(fn => fn()); }

  /** Silences the current track but keeps its element for the next one. */
  private hush() {
    this.attempt++;
    if (!this.audio) return;
    this.audio.onended = this.audio.onerror = this.audio.onpause = null;
    this.audio.pause();
  }

  private release() {
    this.hush();
    const audio = this.audio;
    this.audio = undefined;
    if (audio) {
      audio.removeAttribute('src');
      audio.load();
    }
  }

  setReciter(reciter: QuranReciter) {
    if (reciter === this.reciter) return;
    this.reciter = reciter;
    this.stop();
  }

  stop = () => {
    this.startWhenLoaded = false;
    this.release();
    this.update({ playing: false, playbackId: null, audioAyah: null, audioPending: false, audioError: null });
  };
  close = () => { this.request?.abort(); this.request = undefined; this.release(); this.update(empty); };

  async select(surah: SurahMeta, ayah = 1, autoplay = false) {
    this.request?.abort();
    if (autoplay) this.hush();
    else this.release();
    this.startWhenLoaded = autoplay;
    const request = new AbortController();
    this.request = request;
    const entry = { ayah: Number.isInteger(ayah) && ayah >= 1 && ayah <= surah.verses ? ayah : 1, autoplay };
    const { playbackId, playing } = this.state;
    this.update({ ...empty, surah, loading: true, entry,
      ...(autoplay && { playbackId: playbackId ?? newPlaybackId(), audioAyah: entry.ayah, audioPending: true, playing }) });
    try {
      const ayahs = await this.load(surah.number, request.signal);
      if (request.signal.aborted) return;
      this.update({ ayahs, loading: false });
    } catch {
      if (request.signal.aborted) return;
      this.release();
      this.update({ ayahs: [], playbackId: null, audioAyah: null, audioPending: false, playing: false, error: 'Verified text for this surah is unavailable. Connect to load it.', loading: false });
      return;
    }
    if (this.startWhenLoaded && !request.signal.aborted) await this.start(entry.ayah);
  }

  async play(ayah: number) {
    if (this.audio && this.state.audioAyah === ayah && !this.state.audioError) {
      if (this.state.playing) this.pause();
      else await this.resume();
      return;
    }
    await this.start(ayah);
  }

  private async start(ayah: number) {
    const { surah, ayahs } = this.state;
    if (!surah || !ayahs.some(a => a.numberInSurah === ayah)) return;
    this.hush();
    let audio: HTMLAudioElement;
    try {
      const url = getAyahAudioUrl(surah.number, ayah, this.reciter);
      if (this.audio) { audio = this.audio; audio.src = url; }
      else audio = this.newAudio(url);
    } catch { this.failAudio(ayah); return; }
    this.audio = audio;
    // An element also fires "pause" when a track simply reaches its end.
    audio.onpause = () => { if (this.audio === audio && audio.paused && !audio.ended && this.state.playing && !this.state.audioPending) this.update({ playing: false }); };
    audio.onerror = () => { if (this.audio === audio) this.failAudio(ayah); };
    audio.onended = () => {
      if (this.audio !== audio) return;
      if (ayah === surah.verses && surah.number === SURAHS.length) this.stop();
      else this.adjacent(1);
    };
    await this.startAudio(audio, { audioAyah: ayah, playbackId: this.state.playbackId ?? newPlaybackId() });
    // With the next ayah already in the HTTP cache there is almost no gap between the two.
    if (this.audio === audio && this.state.playing && this.state.audioAyah === ayah && ayah < surah.verses) {
      this.prefetch?.(getAyahAudioUrl(surah.number, ayah + 1, this.reciter));
    }
  }

  private failAudio(audioAyah: number | null) {
    this.release();
    this.update({ audioAyah, playing: false, audioPending: false, audioError: 'Recitation could not play. Audio is streamed; check your connection and sound settings.' });
  }

  private async startAudio(audio: HTMLAudioElement, track?: Track) {
    const attempt = ++this.attempt;
    // Moving on within a recitation still counts as playing, so the controls do not blink at every ayah.
    this.update({ ...track, audioPending: true, audioError: null });
    try {
      await audio.play();
      if (this.audio === audio && attempt === this.attempt) this.update({ playing: true, audioPending: false });
    } catch { if (this.audio === audio && attempt === this.attempt) this.failAudio(this.state.audioAyah); }
  }

  resume = async () => {
    const { audioAyah, audioPending, loading, playing } = this.state;
    if (playing || audioPending || !audioAyah) return;
    if (loading) { this.startWhenLoaded = true; this.update({ audioPending: true }); }
    else if (this.audio && !this.state.audioError && this.audio.onended) await this.startAudio(this.audio);
    else await this.start(audioAyah);
  };
  pause = () => {
    if (!this.state.playbackId) return;
    this.startWhenLoaded = false;
    this.attempt++;
    this.audio?.pause();
    this.update({ playing: false, audioPending: false });
  };
  toggle = () => { if (this.state.playing) this.pause(); else void this.resume(); };
  mediaAction = (event: { playbackId?: string; action: QuranMediaAction; playing?: boolean }) => {
    if (!event.playbackId || event.playbackId !== this.state.playbackId) return;
    if (event.action === 'next') this.adjacent(1);
    else if (event.action === 'previous') this.adjacent(-1);
    else if (event.action === 'nextSurah') this.nextSurah();
    else if (event.action === 'stop') this.stop();
    else if (event.playing === true) void this.resume();
    else if (event.playing === false) this.pause();
  };
  nextSurah = () => {
    const next = SURAHS.find(s => s.number === (this.state.surah?.number ?? SURAHS.length) + 1);
    if (next) void this.select(next, 1, true);
  };
  adjacent = (offset: -1 | 1) => {
    const { surah, audioAyah: ayah } = this.state;
    if (!surah || !ayah) return;
    const n = ayah + offset;
    if (n >= 1 && n <= surah.verses) { if (!this.state.loading) void this.start(n); return; }
    const neighbor = SURAHS.find(s => s.number === surah.number + offset);
    if (neighbor) void this.select(neighbor, offset === 1 ? 1 : neighbor.verses, true);
  };
}
