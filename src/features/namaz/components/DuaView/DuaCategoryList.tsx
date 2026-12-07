import type { RefObject } from 'react';
import { BookOpen, Bookmark, Compass, Moon, Sunrise } from 'lucide-react';
import type { DuaCategory } from '../../store/duaStore';

const ICONS = { morning: Sunrise, evening: Moon, travel: Compass, 'custom-duas': Bookmark } as const;

interface Props {
  categories: DuaCategory[];
  active: DuaCategory;
  readCount: number;
  picker: RefObject<HTMLSelectElement>;
  bn: boolean;
  onSelect: (id: string) => void;
}

export default function DuaCategoryList({ categories, active, readCount, picker, bn, onSelect }: Props) {
  const name = (category: DuaCategory) => bn ? category.nameBn : category.name;
  const Icon = ICONS[active.id as keyof typeof ICONS] ?? BookOpen;
  const total = active.duas.length;
  const number = (value: number) => value.toLocaleString(bn ? 'bn-BD' : 'en-US');

  return <section className="prayer-glass dua-shelf" aria-labelledby="dua-shelf-title">
    <div className="dua-shelf-summary">
      <span className="dua-shelf-icon"><Icon aria-hidden="true" size={23} /></span>
      <div>
        <h2 className="prayer-title" id="dua-shelf-title">{name(active)}</h2>
        <p className="prayer-muted" role="status">{bn ? `${number(total)}টির মধ্যে ${number(readCount)}টি পড়া হয়েছে` : `${number(readCount)} of ${number(total)} read`}</p>
      </div>
    </div>
    <div className="dua-field">
      <label htmlFor="dua-picker">{bn ? 'দোয়ার বিভাগ' : 'Dua category'}</label>
      <select id="dua-picker" ref={picker} className="prayer-field" value={active.id} onChange={(event) => onSelect(event.target.value)}>
        {categories.map((category) => <option key={category.id} value={category.id}>{name(category)}</option>)}
      </select>
    </div>
  </section>;
}
