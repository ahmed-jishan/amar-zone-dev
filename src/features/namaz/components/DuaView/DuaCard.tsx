import { useState } from 'react';
import { Check, Circle, Copy, ScrollText, Share2, Square, Trash2, Volume2 } from 'lucide-react';
import type { DuaItem } from '../../store/duaStore';
import { duaMeaning } from './useDuaSpeech';

interface DuaCardProps {
  dua: DuaItem;
  index: number;
  bn: boolean;
  isRead: boolean;
  locked: boolean;
  playing: boolean;
  speechNotice?: string;
  onToggleRead: () => void;
  onListen: () => void;
  onDelete?: () => void;
}

type ClipStatus = 'copied' | 'share-copied' | 'copy-failed' | 'share-failed';

export default function DuaCard({ dua, index, bn, isRead, locked, playing, speechNotice, onToggleRead, onListen, onDelete }: DuaCardProps) {
  const t = (en: string, bangla: string) => bn ? bangla : en;
  const [clipboardStatus, setClipboardStatus] = useState<ClipStatus | null>(null);
  const meaning = duaMeaning(dua, bn);
  const source = t('Source', 'সূত্র');
  const content = [dua.arabic, dua.transliteration, meaning.text, dua.reference && `${source}: ${dua.reference}`].filter(Boolean).join('\n\n');
  const number = index.toLocaleString(bn ? 'bn-BD' : 'en-US', { minimumIntegerDigits: 2 });

  async function copy(forShare = false) {
    setClipboardStatus(null);
    try {
      await navigator.clipboard.writeText(content);
      setClipboardStatus(forShare ? 'share-copied' : 'copied');
    } catch {
      setClipboardStatus(forShare ? 'share-failed' : 'copy-failed');
    }
  }

  async function share() {
    setClipboardStatus(null);
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: t('Dua', 'দোয়া'), text: content });
        return;
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') return;
      }
    }
    await copy(true);
  }

  const clipMessage = clipboardStatus === 'copied' ? t('Dua copied to clipboard.', 'দোয়া ক্লিপবোর্ডে কপি হয়েছে।')
    : clipboardStatus === 'share-copied' ? t('Sharing is unavailable. Dua copied to clipboard.', 'শেয়ার করা যাচ্ছে না। দোয়া ক্লিপবোর্ডে কপি হয়েছে।')
    : clipboardStatus === 'copy-failed' ? t('Could not copy. Select the text to copy it manually.', 'কপি করা যায়নি। লেখাটি নির্বাচন করে কপি করুন।')
    : clipboardStatus === 'share-failed' ? t('Could not share or copy. Select the text to copy it manually.', 'শেয়ার বা কপি করা যায়নি। লেখাটি নির্বাচন করে কপি করুন।') : '';
  const clipFailed = clipboardStatus === 'copy-failed' || clipboardStatus === 'share-failed';

  return <article className="prayer-glass dua-card" data-read={isRead}>
    <div className="dua-card-top">
      <h3 className="dua-card-number">{t(`Dua ${number}`, `দোয়া ${number}`)}</h3>
      {isRead && <span className="prayer-tag"><Check size={14} aria-hidden="true" />{t('Read', 'পড়া হয়েছে')}</span>}
    </div>

    <div className="dua-reading">
      <p className="dua-arabic" dir="rtl" lang="ar" translate="no">{dua.arabic}</p>
      {dua.transliteration && <div className="dua-gloss">
        <p className="dua-gloss-label">{t('Transliteration', 'উচ্চারণ')}</p>
        <p className="dua-transliteration" dir="auto" translate="no">{dua.transliteration}</p>
      </div>}
      {meaning.text && <div className="dua-gloss">
        <p className="dua-gloss-label">{t('Translation', 'অর্থ')}</p>
        <p className="dua-translation" dir="auto" lang={meaning.lang} translate="no">{meaning.text}</p>
      </div>}
      {dua.reference && <p className="dua-source">
        <ScrollText size={16} aria-hidden="true" /><span><strong>{source}:</strong> <bdi translate="no">{dua.reference}</bdi></span>
      </p>}
    </div>

    <div className="dua-actions">
      <button type="button" className={`prayer-button${isRead ? '' : ' prayer-primary'}`} disabled={locked} onClick={onToggleRead}>
        {isRead ? <Check size={17} aria-hidden="true" /> : <Circle size={17} aria-hidden="true" />}
        {isRead ? t('Mark as unread', 'অপঠিত করুন') : t('Mark as read', 'পড়া হয়েছে চিহ্নিত করুন')}
      </button>
      <button type="button" className="prayer-button" onClick={onListen}>
        {playing ? <Square size={16} aria-hidden="true" /> : <Volume2 size={17} aria-hidden="true" />}
        {playing ? t('Stop listening', 'শোনা বন্ধ করুন') : t('Listen', 'শুনুন')}
      </button>
      <button type="button" className="prayer-button" onClick={() => void copy()}>
        <Copy size={16} aria-hidden="true" />{t('Copy', 'কপি')}
      </button>
      <button type="button" className="prayer-button" onClick={() => void share()}>
        <Share2 size={16} aria-hidden="true" />{t('Share', 'শেয়ার')}
      </button>
      {onDelete && <button type="button" className="prayer-button" disabled={locked} onClick={onDelete}>
        <Trash2 size={16} aria-hidden="true" />{t('Remove dua', 'দোয়া মুছুন')}
      </button>}
    </div>
    {clipMessage && <p className="prayer-feedback" role={clipFailed ? 'alert' : 'status'}>{clipMessage}</p>}
    {speechNotice && <p className="prayer-feedback" role="status">{speechNotice}</p>}
  </article>;
}
