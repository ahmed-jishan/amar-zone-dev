import { Check, ChevronRight, Layers, RotateCcw } from 'lucide-react';
import { formatCount, validCount, validTarget, zikrText, type ZikrItem } from './counterStorage';

interface ZikrPresetsProps {
  items: ZikrItem[];
  activeId: string;
  bn: boolean;
  locked: boolean;
  onSelect: (id: string) => void;
  onResetAll: () => void;
}

export default function ZikrPresets({ items, activeId, bn, locked, onSelect, onResetAll }: ZikrPresetsProps) {
  const t = (en: string, bangla: string) => bn ? bangla : en;
  return <section className="prayer-glass prayer-stack tasbih-presets" aria-labelledby="tasbih-presets-title">
    <div>
      <p className="prayer-tag"><Layers size={14} aria-hidden="true" />{t('Zikr presets', 'যিকির তালিকা')}</p>
      <h2 className="prayer-title" id="tasbih-presets-title">{t('Your counters', 'আপনার গণনা')}</h2>
    </div>
    <ul className="tasbih-preset-list">
      {items.map((zikr) => {
        const { name, transliteration, arabic } = zikrText(zikr, bn);
        const reached = validTarget(zikr.target) && validCount(zikr.count) && zikr.count >= zikr.target;
        return <li key={zikr.id}>
          <button type="button" className="prayer-button tasbih-preset" aria-pressed={zikr.id === activeId} onClick={() => onSelect(zikr.id)}>
            <span className="tasbih-preset-name">
              {arabic && <span className="tasbih-arabic" lang="ar" dir="rtl" translate="no">{arabic}</span>}
              {(transliteration || !arabic) && <span dir="auto">{name}</span>}
            </span>
            <span className="tasbih-preset-progress">
              {formatCount(zikr.count, bn)} / {formatCount(zikr.target, bn)}
            </span>
            {reached ? <Check size={17} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
          </button>
        </li>;
      })}
    </ul>
    <button type="button" className="prayer-button" disabled={locked} aria-disabled={!items.some((zikr) => zikr.count !== 0)} onClick={onResetAll}>
      <RotateCcw size={16} aria-hidden="true" />{t('Reset all counts', 'সব গণনা রিসেট')}
    </button>
  </section>;
}
