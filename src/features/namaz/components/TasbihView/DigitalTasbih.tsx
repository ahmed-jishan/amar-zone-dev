import { Check, Minus, Plus, RotateCcw, Target, Trash2, Vibrate } from 'lucide-react';
import { formatCount, isCustomZikr, validCount, validTarget, zikrText, type ZikrItem } from './counterStorage';

interface DigitalTasbihProps {
  zikr: ZikrItem;
  bn: boolean;
  locked: boolean;
  vibration: boolean;
  onIncrement: () => void;
  onDecrement: () => void;
  onReset: () => void;
  onTarget: () => void;
  onRemove: () => void;
  onVibration: () => void;
}

export default function DigitalTasbih({ zikr, bn, locked, vibration, onIncrement, onDecrement, onReset, onTarget, onRemove, onVibration }: DigitalTasbihProps) {
  const t = (en: string, bangla: string) => bn ? bangla : en;
  const { arabic, transliteration, name, meaning, meaningLang } = zikrText(zikr, bn);
  const count = formatCount(zikr.count, bn);
  const target = formatCount(zikr.target, bn);
  const countOK = validCount(zikr.count);
  const targetOK = validTarget(zikr.target);
  const progress = countOK && targetOK ? Math.min(1, zikr.count / zikr.target) : 0;
  const reached = progress === 1;
  const countLabel = t('Count +1', 'গুনুন +১');
  const status = !countOK ? t('The saved count is invalid. Reset it to start counting again.', 'সংরক্ষিত গণনা সঠিক নয়। আবার গুনতে রিসেট করুন।')
    : !targetOK ? t('The saved target is invalid. Edit the target to continue.', 'সংরক্ষিত লক্ষ্য সঠিক নয়। চালিয়ে যেতে লক্ষ্য বদলান।')
    : reached ? t('Target reached', 'লক্ষ্য পূর্ণ')
    : t(`${formatCount(zikr.target - zikr.count, bn)} remaining`, `বাকি ${formatCount(zikr.target - zikr.count, bn)}`);

  return <div className="tasbih-active">
    <div className="tasbih-invocation">
      {arabic && <p className="tasbih-arabic" lang="ar" dir="rtl" translate="no">{arabic}</p>}
      {(transliteration || !arabic) && <h2 className="prayer-title" dir="auto">{transliteration || name}</h2>}
      {meaning && <p className="prayer-muted" lang={meaningLang} dir="auto">{meaning}</p>}
    </div>

    <button type="button" className="prayer-button prayer-primary tasbih-pad" aria-label={countLabel}
      aria-disabled={locked || !countOK || !targetOK || reached} aria-describedby="tasbih-progress" onClick={onIncrement}>
      <span className="tasbih-readout" aria-hidden="true">
        <span className="tasbih-count" data-wide={count.length > 8}>{count}</span>
        <span>{t('Target', 'লক্ষ্য')} <b>{target}</b></span>
      </span>
      <span className="tasbih-gauge" aria-hidden="true">
        <svg viewBox="0 0 104 104" fill="none">
          <circle cx="52" cy="52" r="46" className="tasbih-track" strokeWidth="6" />
          <circle cx="52" cy="52" r="46" className="tasbih-arc" stroke="currentColor" strokeWidth="6" strokeLinecap="round"
            transform="rotate(-90 52 52)" pathLength="1" strokeDasharray="1" strokeDashoffset={1 - progress} opacity={progress > 0 ? 1 : 0} />
        </svg>
        {reached ? <Check size={30} /> : <Plus size={30} />}
      </span>
      <span className="tasbih-pad-caption" aria-hidden="true">{countLabel}</span>
    </button>

    <p className="prayer-muted tasbih-status" id="tasbih-progress" role="status" aria-atomic="true">
      {t(`${count} of ${target} counted`, `${target} এর মধ্যে ${count} গণনা হয়েছে`)} <span>{status}</span>
    </p>
    <div className="tasbih-adjustments">
      <button type="button" className="prayer-button" disabled={locked || !countOK || zikr.count === 0} onClick={onDecrement}>
        <Minus size={17} aria-hidden="true" />{t('Undo count', 'এক গণনা কমান')}
      </button>
      <button type="button" className="prayer-button" disabled={locked} aria-disabled={zikr.count === 0} onClick={onReset}>
        <RotateCcw size={16} aria-hidden="true" />{t('Reset count', 'গণনা রিসেট')}
      </button>
    </div>
    <div className="tasbih-options">
      <button type="button" className="prayer-button" onClick={onTarget} disabled={locked}>
        <Target size={16} aria-hidden="true" />{t('Edit target', 'লক্ষ্য বদলান')}
      </button>
      <button type="button" className="prayer-button" onClick={onVibration} aria-pressed={vibration}>
        <Vibrate size={16} aria-hidden="true" />{t('Vibration', 'কম্পন')}
      </button>
      {isCustomZikr(zikr) && <button type="button" className="prayer-button" disabled={locked} onClick={onRemove}>
        <Trash2 size={16} aria-hidden="true" />{t('Remove zikr', 'যিকির মুছুন')}
      </button>}
    </div>
  </div>;
}
