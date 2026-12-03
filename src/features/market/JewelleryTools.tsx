import { useState } from 'react'
import { formatMoney, type Language } from './catalog'
import { compareDiamondQuotes, DIAMOND_CLARITIES, DIAMOND_COLORS, DIAMOND_CUTS, estimateJewelleryBill, type DiamondQuote, type JewelleryBill } from './jewellery'

const EMPTY_BILL: JewelleryBill = { weight: '', rate: '', making: '', tax: '', stone: '' }
const EMPTY_DIAMOND: DiamondQuote = { origin: '', carat: '', cut: '', color: '', clarity: '', price: '' }

function QuoteAmount({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return <label>{label}<input className="market-input" inputMode="decimal" value={value} maxLength={16} onChange={e => onChange(e.currentTarget.value)} /></label>
}

function DiamondFields({ name, lang, quote, onChange }: { name: string; lang: Language; quote: DiamondQuote; onChange: (value: DiamondQuote) => void }) {
  const bn = lang === 'bn'
  const plainOptions = (values: string[]) => values.map(value => [value, value])
  function select(field: 'origin' | 'cut' | 'color' | 'clarity', label: string, options: string[][]) {
    return <label>{label}<select className="market-input" value={quote[field]} onChange={e => onChange({ ...quote, [field]: e.currentTarget.value })}>
      <option value="">{bn ? 'বেছে নিন' : 'Select'}</option>
      {options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
    </select></label>
  }
  return <fieldset className="market-row">
    <legend>{name}</legend>
    <div className="market-fields market-diamond-fields">
      {select('origin', bn ? 'উৎপত্তি' : 'Origin', [['natural', bn ? 'প্রাকৃতিক' : 'Natural'], ['lab', bn ? 'ল্যাবে তৈরি' : 'Lab grown']])}
      <QuoteAmount label={bn ? 'ওজন (ক্যারেট)' : 'Weight (carat)'} value={quote.carat} onChange={carat => onChange({ ...quote, carat })} />
      {select('cut', bn ? 'কাট গ্রেড' : 'Cut grade', Object.entries(DIAMOND_CUTS).map(([id, label]) => [id, label[lang]]))}
      {select('color', bn ? 'রং' : 'Color', plainOptions(DIAMOND_COLORS))}
      {select('clarity', bn ? 'স্বচ্ছতা' : 'Clarity', plainOptions(DIAMOND_CLARITIES))}
      <QuoteAmount label={bn ? 'শুধু পাথরের মোট দর (৳)' : 'Stone-only total (BDT)'} value={quote.price} onChange={price => onChange({ ...quote, price })} />
    </div>
  </fieldset>
}

export default function JewelleryTools({ lang }: { lang: Language }) {
  const bn = lang === 'bn'
  const [tool, setTool] = useState<'bill' | 'diamond'>('bill')
  const [unit, setUnit] = useState<'gram' | 'vori'>('gram')
  const [bill, setBill] = useState(EMPTY_BILL)
  const [a, setA] = useState(EMPTY_DIAMOND)
  const [b, setB] = useState(EMPTY_DIAMOND)
  const estimate = estimateJewelleryBill(bill)
  const comparison = compareDiamondQuotes(a, b)
  const unitLabel = unit === 'gram' ? (bn ? 'গ্রাম' : 'gram') : (bn ? 'ভরি' : 'vori')
  function field(key: keyof JewelleryBill, label: string) {
    return <QuoteAmount label={label} value={bill[key]} onChange={value => setBill({ ...bill, [key]: value })} />
  }
  return <section className="market-panel" aria-labelledby="market-jewellery">
    <div className="market-panel-head"><div><h2 id="market-jewellery">{bn ? 'গয়নার কোটেশন' : 'Compare jewellery quotes'}</h2>
      <p>{bn ? 'দোকান থেকে পাওয়া অঙ্ক দিন। এই হিসাব বাজারদর নয় এবং স্ক্রিন ছাড়লে সেভ থাকবে না।' : 'Use figures from your jeweller. These are not market prices and are not saved after you leave.'}</p>
    </div></div>
    <div className="market-tools" role="group" aria-label={bn ? 'কোটেশনের ধরন' : 'Quote tools'}>
      <button type="button" className="market-button" aria-pressed={tool === 'bill'} onClick={() => setTool('bill')}>{bn ? 'সোনা বা রুপার বিল' : 'Gold or silver bill'}</button>
      <button type="button" className="market-button" aria-pressed={tool === 'diamond'} onClick={() => setTool('diamond')}>{bn ? 'ডায়মন্ড তুলনা' : 'Diamond comparison'}</button>
    </div>
    {tool === 'bill' ? <div className="market-stack">
      <p className="market-row-note">{bn ? 'ধাতুর ওজনে পাথরের ওজন ধরবেন না। দোকান যে মজুরি, ভ্যাট ও পাথরের দাম বলেছে তা টাকায় লিখুন; প্রযোজ্য না হলে ০ দিন।' : 'Use the metal weight alone. Enter the quoted making charge, VAT and stone charge in BDT. Use 0 only when a charge does not apply.'}</p>
      <div className="market-row market-fields">
        <label>{bn ? 'দোকানের ওজনের একক' : 'Quoted weight unit'}<select className="market-input" value={unit} onChange={e => {
          setUnit(e.currentTarget.value === 'vori' ? 'vori' : 'gram')
          setBill({ ...bill, weight: '', rate: '' })
        }}><option value="gram">{bn ? 'গ্রাম' : 'Gram'}</option><option value="vori">{bn ? 'ভরি' : 'Vori'}</option></select></label>
        {field('weight', bn ? `ধাতুর ওজন (${unitLabel})` : `Metal weight (${unitLabel})`)}
        {field('rate', bn ? `প্রতি ${unitLabel} মূল দর (৳)` : `Base price per ${unitLabel} (BDT)`)}
        {field('making', bn ? 'মজুরি (৳)' : 'Making charge (BDT)')}
        {field('tax', bn ? 'ভ্যাট (৳)' : 'VAT (BDT)')}
        {field('stone', bn ? 'পাথরের দাম (৳)' : 'Stone charge (BDT)')}
      </div>
      <div className="market-total" role="status">{estimate ? <div><p>{bn ? 'কোটেশন অনুযায়ী মোট বিল' : 'Total from your quote'}</p><strong>{formatMoney(estimate.totalPaisa, lang)}</strong>
        <p>{bn ? 'ধাতুর অংশ:' : 'Metal portion:'} {formatMoney(estimate.metalPaisa, lang)}</p></div> : (bn ? 'মোট দেখতে সব ঘরে বৈধ অঙ্ক দিন।' : 'Enter a valid amount in each field to see a total.')}</div>
    </div> : <div className="market-stack">
      <p className="market-row-note">{bn ? 'দুটির একই আকৃতি ও দরের অন্তর্ভুক্ত খরচ মিলিয়ে নিন। রিপোর্টে লেখা গ্রেড দিন। এই টুল সার্টিফিকেট যাচাই বা পাথরের মূল্য নির্ধারণ করে না।' : 'Check that the shape and included fees match. Use the report grades. This tool does not verify certificates or appraise stones.'}</p>
      <div className="market-diamonds">
        <DiamondFields name={bn ? 'কোটেশন A' : 'Quote A'} lang={lang} quote={a} onChange={setA} />
        <DiamondFields name={bn ? 'কোটেশন B' : 'Quote B'} lang={lang} quote={b} onChange={setB} />
      </div>
      <div className="market-total" role="status">
        {comparison.status === 'incomplete' ? (bn ? 'তুলনা করতে দুটো কোটেশনে সব তথ্য দিন।' : 'Complete both quotes to compare them.')
          : comparison.status === 'different' ? (bn ? 'উৎপত্তি বা ৪C মিলছে না। এই দুটি দর সরাসরি তুলনা করা ঠিক হবে না।' : 'The origin or 4Cs differ. These prices are not directly comparable.')
          : comparison.lower ? (bn ? `আপনার দেওয়া হিসাবে কোটেশন ${comparison.lower} ${formatMoney(comparison.differencePaisa, lang)} কম।` : `Quote ${comparison.lower} is ${formatMoney(comparison.differencePaisa, lang)} lower on the figures entered.`)
          : (bn ? 'আপনার দেওয়া দুই কোটেশনের দর সমান।' : 'The two prices you entered are equal.')}
      </div>
    </div>}
  </section>
}
