'use client';

import { useId } from 'react';
import { Calculator } from 'lucide-react';
import { useSettingsStore } from '@/features/settings/store/settingsStore';
import methods from '../../data/calculationMethods.json';
import { usePrefsStore } from '../../store/prefsStore';
import type { Madhab } from '../../types/prayer.types';
import { PreferenceChoices, PreferenceHeading } from './PreferenceControls';

const METHODS_BN: Record<number, { name: string; description: string }> = {
  1: { name: 'মুসলিম ওয়ার্ল্ড লিগ', description: 'বিশ্বজুড়ে বহুল ব্যবহৃত হিসাবের পদ্ধতি।' },
  2: { name: 'ইসলামিক সোসাইটি অব নর্থ আমেরিকা', description: 'উত্তর আমেরিকায় প্রচলিত।' },
  3: { name: 'মিশরের জরিপ কর্তৃপক্ষ', description: 'মিশর ও আফ্রিকার কিছু অঞ্চলে প্রচলিত।' },
  4: { name: 'উম্ম আল-কুরা বিশ্ববিদ্যালয়, মক্কা', description: 'সৌদি আরবে ব্যবহৃত সরকারি পদ্ধতি।' },
  5: { name: 'ইউনিভার্সিটি অব ইসলামিক সায়েন্সেস, করাচি', description: 'বাংলাদেশ, পাকিস্তান ও ভারতে বহুল ব্যবহৃত।' },
};

export default function CalculationMethod() {
  const calculationMethod = usePrefsStore(s => s.calculationMethod);
  const madhab = usePrefsStore(s => s.madhab);
  const setCalculationMethod = usePrefsStore(s => s.setCalculationMethod);
  const setMadhab = usePrefsStore(s => s.setMadhab);
  const bn = useSettingsStore(s => s.language === 'bn');
  const id = useId();
  const currentMethod = methods.find(method => method.id === calculationMethod);

  return <section className="nprefs-card prayer-glass" aria-labelledby={id}>
    <PreferenceHeading id={id} icon={Calculator} title={bn ? 'ওয়াক্তের হিসাব' : 'Prayer calculation'}
      description={bn ? 'এই পছন্দগুলো আপনার লোকেশনের নামাজের সময় নির্ধারণ করে।' : 'These settings determine prayer times for your saved location.'} />
    <div className="nprefs-field">
      <label htmlFor={`${id}-method`}>{bn ? 'গণনা পদ্ধতি' : 'Calculation method'}</label>
      <select id={`${id}-method`} className="prayer-field" aria-describedby={`${id}-method-description`}
        value={currentMethod?.id ?? ''} onChange={event => {
          const value = Number(event.target.value);
          if (methods.some(method => method.id === value)) setCalculationMethod(value);
        }}>
        {!currentMethod && <option value="" disabled>{bn ? 'পদ্ধতি বেছে নিন' : 'Choose a method'}</option>}
        {methods.map(method => <option key={method.id} value={method.id}>
          {bn ? METHODS_BN[method.id]?.name ?? method.name : method.name}
        </option>)}
      </select>
      <p id={`${id}-method-description`} className="prayer-muted">
        {currentMethod ? (bn ? METHODS_BN[currentMethod.id]?.description ?? currentMethod.description : currentMethod.description)
          : (bn ? 'নামাজের সময় পেতে একটি পদ্ধতি বেছে নিন।' : 'Choose a supported method to calculate prayer times.')}
      </p>
    </div>

    <PreferenceChoices<Madhab> label={bn ? 'আসরের মাযহাব' : 'Asr school'} value={madhab} onChange={setMadhab}
      description={bn ? 'হানাফি পদ্ধতিতে সাধারণত আসরের সময় পরে শুরু হয়।' : 'Hanafi Asr usually starts later than Standard Asr.'}
      options={[
        { value: 'shafi', label: bn ? 'স্ট্যান্ডার্ড (শাফিঈ)' : "Standard (Shafi'i)" },
        { value: 'hanafi', label: bn ? 'হানাফি' : 'Hanafi' },
      ]} />
  </section>;
}
