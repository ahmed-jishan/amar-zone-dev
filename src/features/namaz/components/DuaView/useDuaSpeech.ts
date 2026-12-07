import { useEffect, useRef, useState } from 'react';
import type { DuaItem } from '../../store/duaStore';

type SpeechNotice = 'unsupported' | 'no-voices' | 'no-arabic' | 'no-translation' | 'blocked' | 'failed' | 'translation-failed';
type SpeechState = { id: string; playing: boolean; notice: SpeechNotice | null };
type Session = {
  id: string;
  arabic: string;
  meaning: ReturnType<typeof duaMeaning>;
  synth: SpeechSynthesis;
  utterance?: SpeechSynthesisUtterance;
  timer?: number;
};

export function duaMeaning(dua: DuaItem, bn: boolean): { text: string; lang?: 'bn' | 'en' } {
  if (bn && dua.translationBn) return { text: dua.translationBn, lang: 'bn' };
  const text = dua.translation;
  const lang = !dua.isCustom ? 'en' : /[\u0980-\u09ff]/.test(text) ? 'bn'
    : /[a-z]/i.test(text) && !/[\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff]/.test(text) ? 'en' : undefined;
  return { text, lang };
}

function cancel(ref: { current: Session | null }) {
  const session = ref.current;
  if (!session) return;
  ref.current = null;
  window.clearTimeout(session.timer);
  try { session.synth.cancel(); } catch { /* The device engine can disappear when the app loses focus. */ }
}

export function useDuaSpeech(duas: DuaItem[], bn: boolean) {
  const active = useRef<Session | null>(null);
  const [speech, setSpeech] = useState<SpeechState | null>(null);

  useEffect(() => {
    // Query once to let engines start loading voice inventory, but retry on each press.
    try { window.speechSynthesis?.getVoices(); } catch { /* Report an error only when Listen is requested. */ }
    const onVisibility = () => {
      if (document.hidden && active.current) {
        cancel(active);
        setSpeech(null);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      cancel(active);
    };
  }, []);

  useEffect(() => {
    const session = active.current;
    if (!session) return;
    const row = duas.find((dua) => dua.id === session.id);
    const meaning = row && duaMeaning(row, bn);
    if (!row || row.arabic !== session.arabic || meaning?.text !== session.meaning.text || meaning.lang !== session.meaning.lang) {
      cancel(active);
      setSpeech(null);
    }
  }, [duas, bn]);

  function stop() {
    cancel(active);
    setSpeech(null);
  }

  function listen(dua: DuaItem) {
    if (active.current?.id === dua.id) {
      stop();
      return;
    }
    cancel(active);
    const { id, arabic } = dua;
    const fail = (notice: SpeechNotice) => setSpeech({ id, playing: false, notice });
    const synth = window.speechSynthesis;
    if (!synth || typeof window.SpeechSynthesisUtterance !== 'function') return fail('unsupported');
    if (!arabic.trim()) return fail('failed');

    let voices: SpeechSynthesisVoice[];
    try { voices = synth.getVoices(); } catch { return fail('unsupported'); }
    if (!voices.length) return fail('no-voices');
    const voiceFor = (lang: string, preferred: string) => voices.find((voice) => voice.lang.toLowerCase() === preferred)
      ?? voices.find((voice) => voice.lang.toLowerCase().split(/[-_]/)[0] === lang);
    const arabicVoice = voiceFor('ar', 'ar-sa');
    if (!arabicVoice) return fail('no-arabic');

    const meaning = duaMeaning(dua, bn);
    const meaningVoice = meaning.lang && voiceFor(meaning.lang, meaning.lang === 'bn' ? 'bn-bd' : 'en-us');
    const translationWarning = meaning.text.trim() && !meaningVoice ? 'no-translation' : null;
    const session: Session = { id, arabic, meaning, synth };
    active.current = session;
    setSpeech({ id, playing: true, notice: translationWarning });

    function speak(text: string, voice: SpeechSynthesisVoice, isTranslation: boolean) {
      const failed = isTranslation ? 'translation-failed' : 'failed';
      let utterance: SpeechSynthesisUtterance;
      try { utterance = new SpeechSynthesisUtterance(text); } catch {
        cancel(active);
        fail(failed);
        return;
      }
      utterance.voice = voice;
      utterance.lang = voice.lang;
      utterance.rate = isTranslation ? .92 : .86;
      session.utterance = utterance;
      const isCurrent = () => active.current === session && session.utterance === utterance;
      const finish = (notice: SpeechNotice | null) => {
        window.clearTimeout(session.timer);
        active.current = null;
        setSpeech(notice ? { id, playing: false, notice } : null);
      };
      utterance.onstart = () => { if (isCurrent()) window.clearTimeout(session.timer); };
      utterance.onend = () => {
        if (!isCurrent()) return;
        window.clearTimeout(session.timer);
        if (!isTranslation && meaningVoice && meaning.text.trim()) speak(meaning.text, meaningVoice, true);
        else finish(translationWarning);
      };
      utterance.onerror = (event) => {
        if (!isCurrent()) return;
        finish(event.error === 'interrupted' || event.error === 'canceled' ? null : event.error === 'not-allowed' ? 'blocked' : failed);
      };
      session.timer = window.setTimeout(() => {
        if (!isCurrent()) return;
        cancel(active);
        fail(failed);
      }, 8000);
      try {
        if (synth.paused) synth.resume();
        synth.speak(utterance);
      } catch {
        if (!isCurrent()) return;
        cancel(active);
        fail(failed);
      }
    }

    // The first utterance starts inside the user's tap, without a delayed autoplay attempt.
    speak(arabic, arabicVoice, false);
  }

  return { speech, listen, stop };
}
