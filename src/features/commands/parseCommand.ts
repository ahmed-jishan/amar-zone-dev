import { cents, parseMoneyInput, validDate } from '@/features/money/ledger'

type ParseFailure = { ok: false; reason: 'empty' | 'unsupported' | 'ambiguous' | 'amount' | 'date' | 'currency' }

export type CommandParseResult = ParseFailure | {
  ok: true
  command: { kind: 'income'; amount: string; currency?: string; date: string } | { kind: 'spam'; email?: string }
}

const today = 'today ajke aj aajke aaj আজকে আজ'.split(' ')
const yesterday = [...'yesterday gotokalke gotokal gatokal গতকালকে গতকাল'.split(' '), 'গত কাল']
const day = String.raw`(?:${today.join('|')}|${yesterday.join('|')}|\d{4}-\d{2}-\d{2})`
const start = `(?:please )?(?:(?:on )?(?<leading>${day}),? )?`
const middle = `(?:(?:on )?(?<middle>${day}) )?`
const end = `(?:,? (?:on )?(?<trailing>${day}))?(?: please)?`
const amountSlot = '(?<value>.+?)'
const add = '(?:add|log|record|যোগ করো|যোগ করুন|add koro|add korun)'
const income = '(?:income|ইনকাম|আয়|ay|aay)'
const earned = '(?:হয়েছে|হইছে|করেছি|hoyechhe|hoyeche|hoyece|hoyese|hoise|hoiche|korechi)'
const save = '(?:add (?:it|this)|(?:eta|eita|এটা|এইটা|এটি) (?:add (?:koro|korun)|(?:যোগ|অ্যাড|এড) (?:করো|করুন))|যোগ (?:করো|করুন))'
const statement = `${amountSlot} (?:as )?${income}(?: ${earned})?${end}(?:,? (?<save>${save}))?`
const incomeForms = [
  new RegExp(`^${start}(?:${add} )?${income}(?: ${middle}${amountSlot}${end})?$`),
  new RegExp(`^(?:ami|আমি) ${start}${statement}$`),
  new RegExp(`^${start}(?:(?<verb>${add}) |(?:ami|আমি) )?${statement}$`),
  new RegExp(`^${start}(?:i )?earned ${middle}${amountSlot}${end}$`),
]

const folder = '(?:spam|স্প্যাম)(?: (?:folder|ফোল্ডার))?'
const ownMail = '(?:e-?mail|gmail)(?: address| account)?'
const localOwner = `(?:amar(?: ${ownMail} er)?|আমার(?: (?:ইমেইল|ইমেল|জিমেইল|মেইল)(?:ের| এর| (?:ঠিকানার|অ্যাড্রেসের|এড্রেসের|অ্যাকাউন্টের)))?)`
const addressSlot = String.raw`(?<email>[^ ]+@[^ ]+)`
const spamForms = [
  new RegExp(`^(?:please )?(?:clean(?: up)?|clear) (?:my (?:${ownMail} )?${folder}|(?:the )?${folder}(?: (?:for|in) (?:my ${ownMail}|${addressSlot}))?)(?: please)?$`, 'i'),
  new RegExp(`^(?:(?:${localOwner}|${addressSlot} (?:er|এর)) )?${folder} (?:(?:clean|clear) (?:koro|kor|koren|korun)|(?:পরিষ্কার|পরিস্কার|ক্লিন) (?:করো|করুন|কর|করে দাও))$`, 'i'),
]

const currencies = new Map('bdt usd eur gbp inr cad aud jpy sgd aed sar cny'.split(' ').map(code => [code, code.toUpperCase()]))
for (const taka of ['taka', 'tk', 'টাকা', '\u09f3']) currencies.set(taka, 'BDT')

const ones = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ')
const tens = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ')
const bangla = [
  'শূন্য এক দুই তিন চার পাঁচ ছয় সাত আট নয়',
  'দশ এগারো বারো তেরো চৌদ্দ পনেরো ষোলো সতেরো আঠারো উনিশ',
  'বিশ একুশ বাইশ তেইশ চব্বিশ পঁচিশ ছাব্বিশ সাতাশ আটাশ ঊনত্রিশ',
  'ত্রিশ একত্রিশ বত্রিশ তেত্রিশ চৌত্রিশ পঁয়ত্রিশ ছত্রিশ সাঁইত্রিশ আটত্রিশ ঊনচল্লিশ',
  'চল্লিশ একচল্লিশ বিয়াল্লিশ তেতাল্লিশ চুয়াল্লিশ পঁয়তাল্লিশ ছেচল্লিশ সাতচল্লিশ আটচল্লিশ ঊনপঞ্চাশ',
  'পঞ্চাশ একান্ন বাহান্ন তিপ্পান্ন চুয়ান্ন পঞ্চান্ন ছাপ্পান্ন সাতান্ন আটান্ন ঊনষাট',
  'ষাট একষট্টি বাষট্টি তেষট্টি চৌষট্টি পঁয়ষট্টি ছেষট্টি সাতষট্টি আটষট্টি ঊনসত্তর',
  'সত্তর একাত্তর বাহাত্তর তিয়াত্তর চুয়াত্তর পঁচাত্তর ছিয়াত্তর সাতাত্তর আটাত্তর ঊনআশি',
  'আশি একাশি বিরাশি তিরাশি চুরাশি পঁচাশি ছিয়াশি সাতাশি আটাশি ঊননব্বই',
  'নব্বই একানব্বই বিরানব্বই তিরানব্বই চুরানব্বই পঁচানব্বই ছিয়ানব্বই সাতানব্বই আটানব্বই নিরানব্বই',
].join(' ').split(' ')
const banglish = ['shunno', 'ek', 'dui', 'tin', 'char', 'pach panch', 'choy', 'shat', 'aat', 'noy', 'dosh']
const numbers = new Map<string, number>()
ones.forEach((word, i) => numbers.set(word, i))
bangla.forEach((word, i) => numbers.set(word.normalize('NFC'), i))
numbers.set('দু', 2)
banglish.forEach((words, i) => words.split(' ').forEach(word => numbers.set(word, i)))
tens.forEach((word, i) => {
  const value = (i + 2) * 10
  numbers.set(word, value)
  for (let j = 1; j <= 9; j++) {
    numbers.set(`${word} ${ones[j]}`, value + j)
    numbers.set(`${word}-${ones[j]}`, value + j)
  }
})
const scales = new Map<string, number>()
for (const [scale, words] of [
  [100, 'hundred sho shoto শ শো শত'],
  [1000, 'thousand hajar hazar হাজার'],
  [100000, 'lakh lac lokkho lakhho লাখ লক্ষ'],
  [10000000, 'crore koti কোটি'],
] as const) words.split(' ').forEach(word => scales.set(word, scale))

function cardinal(text: string): string | undefined {
  const parts = text.split(' ').flatMap(word => {
    const attached = /^(.+?)(?:শত|শো|শ|sho)$/.exec(word)?.[1]
    if (!attached) return [word]
    const unit = numbers.get(attached) ?? (/^\d$/.test(attached) ? Number(attached) : 0)
    return unit > 0 && unit < 10 ? [attached, 'hundred'] : [word]
  })
  const small = (words: string[]) => {
    const part = words.join(' ')
    return numbers.get(part) ?? (/^\d{1,3}$/.test(part) ? Number(part) : NaN)
  }
  let start = 0, total = 0, previous = Infinity
  // Each term must fit below the previous scale, rather than sum independent amounts.
  for (let i = 0; i < parts.length; i++) {
    const scale = scales.get(parts[i])
    if (!scale) continue
    const factor = small(parts.slice(start, i)), segment = factor * scale
    if (!(factor > 0 && factor < (scale === 100 ? 10 : 1000) && scale < previous && segment < previous)) return
    total += segment
    start = i + 1
    previous = scale
  }
  if (start < parts.length) {
    const rest = small(parts.slice(start))
    if (!(rest >= 0 && rest < previous) || (start > 0 && rest === 0)) return
    total += rest
  }
  return String(total)
}

const validDecimal = /^(?:(\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})+,\d{3})(?:\.(\d{1,2}))?|\.(\d{1,2}))$/
const incomeHint = new RegExp(`(?:^|[ ,;])(?:${income}|earned)(?=$|[ ,;])`, 'g')
const spamHint = /(?:^|[ ,;])(?:spam|স্প্যাম)(?=$|[ ,;])/g
const dateHint = new RegExp(String.raw`(?:^|[ ,;])(?:${day}|kal(?:ke)?|কাল(?:কে)?|tomorrow|agamikal|আগামী(?:কাল(?:কে)?)?|পরশু|porshu|last|next|on|ago|date|তারিখ|গত|monday|tuesday|wednesday|thursday|friday|saturday|sunday|\d{1,4}[-/]\d{1,2}(?:[-/]\d{1,4})?)(?=$|[ ,;])`)

export function parseCommand(input: string): CommandParseResult {
  if (!input.trim()) return { ok: false, reason: 'empty' }
  if (input.length > 512) return { ok: false, reason: 'unsupported' }
  // Normalize Bengali spellings, not the characters of a named mailbox.
  const text = input.trim().replace(/\s+/g, ' ').replace(/[.!\u0964]$/, '').trimEnd()
    .replace(/[\u0980-\u09ff]+/g, word => word.normalize('NFC'))
  for (const form of spamForms) {
    const match = form.exec(text)
    if (!match) continue
    const email = match.groups?.email
    if (!email) return { ok: true, command: { kind: 'spam' } }
    if ((email.match(/@/g)?.length ?? 0) > 1) return { ok: false, reason: 'ambiguous' }
    if (email.length > 254 || !/^(?=[^@]{1,64}@)[a-z0-9_%+-]+(?:\.[a-z0-9_%+-]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(email)) {
      return { ok: false, reason: 'unsupported' }
    }
    return { ok: true, command: { kind: 'spam', email } }
  }

  const line = text.replace(/[A-Z]/g, letter => letter.toLowerCase())
    .replace(/[\u09e6-\u09ef]/g, digit => String(digit.charCodeAt(0) - 0x09e6))
  const hints = line.match(incomeHint) ?? []
  if (hints.length + (line.match(spamHint)?.length ?? 0) > 1) return { ok: false, reason: 'ambiguous' }

  // Only these whole-transcript frames may carry an amount and a date.
  let fields: RegExpExecArray['groups']
  for (const form of incomeForms) {
    fields = form.exec(line)?.groups
    if (fields) break
  }
  if (!fields) return { ok: false, reason: hints.length && dateHint.test(line) ? 'date' : 'unsupported' }
  if (fields.verb && fields.save) return { ok: false, reason: 'ambiguous' }
  const dates = [fields.leading, fields.middle, fields.trailing].filter(Boolean)
  if (dates.length > 1) return { ok: false, reason: 'ambiguous' }
  const tag = dates[0] ?? 'today'
  const date = today.includes(tag) ? 'today' : yesterday.includes(tag) ? 'yesterday' : tag
  if (date !== 'today' && date !== 'yesterday' && !validDate(date)) return { ok: false, reason: 'date' }

  const value = fields.value ?? ''
  if (dateHint.test(value)) return { ok: false, reason: 'date' }
  const tokens = value.replace(/\u09f3/g, ' \u09f3 ').trim().replace(/ +/g, ' ').split(' ')
  const explicit = tokens.map(token => currencies.get(token)).filter(Boolean)
  if (explicit.length > 1) return { ok: false, reason: 'currency' }
  const currency = explicit[0]
  if (currency) {
    if (currencies.has(tokens[0])) tokens.shift()
    else if (currencies.has(tokens[tokens.length - 1])) tokens.pop()
    else return { ok: false, reason: 'currency' }
  }
  const raw = tokens.join(' ')
  if (/[$\u20ac\u00a3\u00a5\u20b9]|(?:^| )(?:dollars?|euros?|rupees?|pounds?|dinar|ডলার|রুপি)(?= |$)/.test(raw)) return { ok: false, reason: 'currency' }
  const decimal = validDecimal.exec(raw) ?? validDecimal.exec(cardinal(raw) ?? '')
  if (!decimal) {
    if (tokens.filter(token => validDecimal.test(token.replace(/,$/, ''))).length > 1) return { ok: false, reason: 'ambiguous' }
    if (tokens.length === 2 && tokens.some(token => /^[a-z]{3}$/.test(token)) && tokens.some(token => validDecimal.test(token))) {
      return { ok: false, reason: 'currency' }
    }
    return { ok: false, reason: 'amount' }
  }
  const whole = (decimal[1] ?? '0').replace(/,/g, '').replace(/^0+(?=\d)/, '')
  const fraction = (decimal[2] ?? decimal[3] ?? '').replace(/0+$/, '')
  const amount = fraction ? `${whole}.${fraction}` : whole
  const minor = Number(`${whole}${fraction.padEnd(2, '0')}`)
  if (!(minor > 0 && Number.isSafeInteger(minor) && cents(parseMoneyInput(amount)) === minor)) return { ok: false, reason: 'amount' }
  return { ok: true, command: { kind: 'income', amount, ...(currency ? { currency } : {}), date } }
}
