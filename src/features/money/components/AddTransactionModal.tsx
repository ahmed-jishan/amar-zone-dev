'use client'

import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { ArrowDownLeft, ArrowUpRight } from 'lucide-react'
import type { Transaction, TransactionType, Wallet } from '@/lib/types'
import { useSettingsStore, type Language } from '@/features/settings/store/settingsStore'
import { DurableStorageError } from '@/lib/store/durablePersist'
import { CATEGORY_META, EXPENSE_CATEGORIES, INCOME_CATEGORIES, TRANSLATIONS } from '../constants'
import type { MoneyResult, NewTransaction } from '../ledger'
import { moneyReason, shortfallWallet } from '../messages'
import { useMoneyStore } from '../store/moneyStore'
import { createTransactionDraft, entryIsDirty, transactionEditIssue, validateTransactionDraft, walletCode, type EntryIssue, type TransactionDraft } from '../transactionEntry'
import { cents, parseMoneyInput } from '../ledger'
import { formatCurrency, todayISO } from '../utils'
import MoneyDialog from './MoneyDialog'

export type AddTransactionModalProps = {
  onClose: () => void
  onAdd: (draft: NewTransaction) => MoneyResult
  wallets: readonly Wallet[]
  selectedWalletId?: string | null
  transaction?: Transaction
  initialType?: TransactionType
  language?: Language
  translations?: Pick<typeof TRANSLATIONS.en, 'addTransaction' | 'amount' | 'category' | 'date' | 'note' | 'wallet' | 'save' | 'cancel' | 'expense_type' | 'income_type'>
}

type Field = 'amount' | 'wallet' | 'category' | 'date'
const issueFields: Partial<Record<EntryIssue, Field>> = {
  amount: 'amount', currency: 'amount', wallet: 'wallet', category: 'category', date: 'date', future: 'date',
}

type Feedback = { issue: EntryIssue } | { reason: string }

export default function AddTransactionModal({ onClose, onAdd, translations, language, wallets, selectedWalletId, transaction, initialType }: AddTransactionModalProps) {
  const appLanguage = useSettingsStore(state => state.language)
  const lang = (language ?? appLanguage) === 'bn' ? 'bn' : 'en'
  const t = (en: string, bn: string) => lang === 'bn' ? bn : en
  const labels = translations ?? TRANSLATIONS[lang]
  const today = todayISO()
  const [original] = useState(transaction)
  const [initial] = useState(() => createTransactionDraft(wallets, today, selectedWalletId, original, initialType))
  const [draft, setDraft] = useState(initial)
  const [review, setReview] = useState(false)
  const [feedback, setFeedback] = useState<Feedback | null>(null)
  const form = useRef<HTMLFormElement>(null)
  const formAlert = useRef<HTMLParagraphElement>(null)
  const reviewOrigin = useRef<HTMLElement | null>(null)
  const submitted = useRef(false)
  const id = useId()
  const formId = `${id}-form`

  const liveRow = useMoneyStore(state => original ? state.transactions.find(row => row.id === original.id) : undefined)
  const editIssue = transactionEditIssue(original, transaction === original ? liveRow : undefined, initial.amountCurrency, wallets)
  const code = walletCode(wallets.find(wallet => wallet.id === draft.walletId))
  const currencyMismatch = Boolean(code && draft.amount.trim() && draft.amountCurrency !== code)
  const categories: readonly Transaction['category'][] = draft.type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES
  const issue = editIssue ?? (feedback && 'issue' in feedback ? feedback.issue : undefined)
  const field = issue ? issueFields[issue] : undefined
  const rejection = feedback && 'reason' in feedback ? feedback.reason : undefined
  const issues: Record<EntryIssue, string> = {
    stale: t('This transaction changed or was removed. Close and reopen the current record before editing.', 'এই লেনদেনটি বদলেছে বা মুছে ফেলা হয়েছে। সম্পাদনার আগে বন্ধ করে বর্তমান লেনদেনটি আবার খুলুন।'),
    linked: t('This transaction is linked to another record and cannot be edited here.', 'এই লেনদেনটি অন্য একটি রেকর্ডের সাথে যুক্ত। এখানে এটি সম্পাদনা করা যাবে না।'),
    originalWallet: t('The original wallet or its currency is no longer available. This record cannot be moved safely.', 'মূল ওয়ালেট বা তার মুদ্রা আর পাওয়া যাচ্ছে না। এই লেনদেনটি নিরাপদে সরানো যাবে না।'),
    wallet: t('Choose an available wallet with a valid currency.', 'সঠিক মুদ্রাসহ একটি চালু ওয়ালেট বেছে নিন।'),
    amount: t('Enter a positive amount with at most two decimal places.', 'দশমিকের পর সর্বোচ্চ দুই ঘরসহ শূন্যের চেয়ে বেশি পরিমাণ লিখুন।'),
    currency: t('Review the amount in the selected currency before saving. No conversion is applied.', 'সংরক্ষণের আগে বেছে নেওয়া মুদ্রায় পরিমাণটি যাচাই করুন। মুদ্রা রূপান্তর করা হবে না।'),
    category: t('Choose a category for this transaction type.', 'লেনদেনের এই ধরনের জন্য একটি বিভাগ বেছে নিন।'),
    date: t('Choose a valid transaction date.', 'লেনদেনের একটি সঠিক তারিখ বেছে নিন।'),
    future: t('Recorded transactions must be dated today or earlier. Use Planning for a future payment.', 'নথিভুক্ত লেনদেনের তারিখ আজ বা তার আগের হতে হবে। ভবিষ্যতের লেনদেনের জন্য পরিকল্পনা ব্যবহার করুন।'),
  }

  useEffect(() => {
    if (!feedback || review) return
    const control = field && form.current?.elements.namedItem(field)
    if (control instanceof HTMLElement && !control.matches(':disabled')) control.focus()
    else formAlert.current?.focus()
  }, [feedback, field, review])

  useEffect(() => {
    if (review) return
    const previous = reviewOrigin.current
    reviewOrigin.current = null
    if (previous?.isConnected) previous.focus()
  }, [review])

  function revise(patch: Partial<TransactionDraft>, changedField?: Field) {
    setDraft(current => ({ ...current, ...patch }))
    if (changedField && field === changedField && feedback && 'issue' in feedback) setFeedback(null)
  }

  function dismiss() {
    if (review) { setReview(false); return }
    if (!entryIsDirty(draft, initial)) { onClose(); return }
    reviewOrigin.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setReview(true)
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (review || submitted.current) return
    const live = useMoneyStore.getState()
    const currentRow = original && transaction === original ? live.transactions.find(row => row.id === original.id) : undefined
    const currentIssue = transactionEditIssue(original, currentRow, initial.amountCurrency, live.wallets)
    if (currentIssue) { setFeedback({ issue: currentIssue }); return }
    const result = validateTransactionDraft(draft, live.wallets, todayISO(), original)
    if ('issue' in result) { setFeedback(result); return }
    submitted.current = true
    let reason: MoneyResult
    try { reason = onAdd(result.value) }
    catch (error) {
      if (!(error instanceof DurableStorageError)) throw error
      reason = error.message
    }
    if (reason !== null) {
      submitted.current = false
      setFeedback({ reason })
    } else onClose()
  }

  function errorProps(name: Field, hint?: string) {
    return {
      'aria-invalid': field === name || undefined,
      'aria-describedby': [hint, field === name ? `${id}-${name}-error` : undefined].filter(Boolean).join(' ') || undefined,
    }
  }

  function fieldAlert(name: Field) {
    return issue && field === name && <p id={`${id}-${name}-error`} className="mon-entry-error" role="alert">{issues[issue]}</p>
  }

  const missingWallet = !code && Boolean(draft.walletId) && field !== 'wallet' && !editIssue
  const displayedCode = currencyMismatch ? draft.amountCurrency : code
  const amountHelp = code
    ? t(`Selected wallet currency: ${code}.`, `বেছে নেওয়া ওয়ালেটের মুদ্রা: ${code}।`)
    : t('Choose a wallet to set the currency.', 'মুদ্রা ঠিক করতে একটি ওয়ালেট বেছে নিন।')
  const wallet = wallets.find(item => item.id === draft.walletId)
  const money = (value: number) => formatCurrency(value, `${code} `, lang === 'bn')
  const entered = cents(parseMoneyInput(draft.amount))
  const after = wallet && !original && entered > 0 && !currencyMismatch ? (cents(wallet.balance) + (draft.type === 'income' ? entered : -entered)) / 100 : NaN
  // A new wallet starts at zero, so the first expense needs a way to say what was really there.
  const fixBalance = Boolean(!original && wallet && code && rejection && shortfallWallet(rejection))
  const [counted, setCounted] = useState('')
  const [countedError, setCountedError] = useState('')

  function correctBalance() {
    if (!wallet) return
    const actual = parseMoneyInput(counted)
    if (!(cents(actual) >= entered)) { setCountedError(t(`Enter what was there before this expense, at least ${money(entered / 100)}.`, `এই খরচের আগে যত ছিল তা লিখুন, অন্তত ${money(entered / 100)}।`)); return }
    const reason = useMoneyStore.getState().reconcileWalletBalance(wallet.id, actual)
    if (reason) { setCountedError(moneyReason(reason, lang === 'bn')); return }
    setCounted(''); setCountedError(''); setFeedback(null)
  }

  return (
    <MoneyDialog title={original ? t('Edit Transaction', 'লেনদেন সম্পাদনা করুন') : labels.addTransaction}
      subtitle={t('Record money already paid or received.', 'শুধু পরিশোধ বা গ্রহণ করা টাকা লিখুন।')}
      initialFocus={review ? '[data-entry-keep]' : editIssue ? '[data-entry-error]' : initial.amountCurrency ? '[data-entry-amount]' : '[data-entry-wallet]'}
      onDismiss={dismiss}
      footer={review ? <>
        <p className="mon-entry-review" id={`${id}-review`}>{t('Discard unsaved changes?', 'অসংরক্ষিত পরিবর্তন বাদ দেবেন?')}</p>
        <button type="button" className="mon-dialog-neutral" data-entry-keep aria-describedby={`${id}-review`} onClick={() => setReview(false)}>{t('Keep editing', 'সম্পাদনা চালিয়ে যান')}</button>
        <button type="button" className="mon-dialog-danger" aria-describedby={`${id}-review`} onClick={onClose}>{t('Discard changes', 'পরিবর্তন বাদ দিন')}</button>
      </> : <>
        <button type="button" className="mon-dialog-neutral" onClick={dismiss}>{labels.cancel}</button>
        <button type="submit" form={formId} className="mon-dialog-primary mon-entry-save" disabled={Boolean(editIssue)}>{original ? t('Save Changes', 'পরিবর্তন সংরক্ষণ করুন') : labels.save}</button>
      </>}>
      <form id={formId} lang={lang} ref={form} onSubmit={save} noValidate>
        {(issue && !field || rejection !== undefined) && <p ref={formAlert} className="mon-entry-error mon-entry-banner" data-entry-error tabIndex={-1} role="alert">
          {issue && !field ? issues[issue] : <>
            {t('Not saved. Your draft is still here.', 'সংরক্ষণ হয়নি। আপনার খসড়া এখানেই আছে।')}
            {rejection && <span>{fixBalance && wallet ? t(`${wallet.name} has only ${money(wallet.balance)} recorded.`, `${wallet.name} ওয়ালেটে রেকর্ড করা আছে মাত্র ${money(wallet.balance)}।`) : moneyReason(rejection, lang === 'bn')}</span>}
          </>}
        </p>}
        {fixBalance && <div className="mon-entry-amount mon-entry-fix">
          <label className="mon-dialog-field" htmlFor={`${id}-counted`}>{t('How much was really there before this expense?', 'এই খরচের আগে আসলে কত ছিল?')} ({code})
            <input id={`${id}-counted`} data-entry-counted inputMode="decimal" value={counted} disabled={review} onChange={event => { setCounted(event.target.value); setCountedError('') }}
              onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); correctBalance() } }} /></label>
          <p className="mon-entry-hint">{t('The balance is corrected first. It is not counted as income. Then save your expense.', 'আগে ব্যালান্স ঠিক হবে, এটি আয় হিসেবে ধরা হবে না। তারপর খরচটি সেভ করুন।')}</p>
          {countedError && <p role="alert" className="mon-entry-error">{countedError}</p>}
          <button type="button" className="mon-dialog-neutral justify-self-start" disabled={review} onClick={correctBalance}>{t('Correct balance', 'ব্যালান্স ঠিক করুন')}</button>
        </div>}
        <fieldset className="mon-entry-form" disabled={review}>
          <div role="group" aria-label={t('Transaction type', 'লেনদেনের ধরন')} className="mon-entry-type">
            {(['expense', 'income'] as const).map(type => {
              const Icon = type === 'expense' ? ArrowUpRight : ArrowDownLeft
              return <button key={type} type="button" aria-pressed={draft.type === type}
                onClick={() => { if (draft.type !== type) revise({ type, category: type === 'income' ? 'other-income' : 'other' }, 'category') }}>
                <Icon size={17} aria-hidden="true" />{type === 'expense' ? labels.expense_type : labels.income_type}
              </button>
            })}
          </div>

          <div className="mon-entry-amount">
            <div className="mon-entry-amount-label">
              <label htmlFor={`${id}-amount`}>{labels.amount}</label>
              {displayedCode && <span className="mon-entry-code" lang="en" aria-hidden="true">{displayedCode}</span>}
            </div>
            <input className="mon-dialog-field" id={`${id}-amount`} name="amount" type="text" inputMode="decimal" data-entry-amount
              required disabled={!code} value={draft.amount} aria-label={labels.amount} {...errorProps('amount', `${id}-amount-help`)}
              onChange={event => {
                const amount = event.target.value
                revise({ amount, amountCurrency: draft.amount.trim() && amount.trim() ? draft.amountCurrency : code }, 'amount')
              }} />
            <p className="mon-entry-hint" id={`${id}-amount-help`}>{amountHelp}</p>
            {fieldAlert('amount')}
            {currencyMismatch && <div className="mon-entry-currency">
              <p className="mon-entry-hint" role="status">{t(`This draft amount was entered in ${draft.amountCurrency ?? 'a different currency'}. No conversion is applied.`, `খসড়ায় পরিমাণটি ${draft.amountCurrency ?? 'অন্য মুদ্রায়'} লেখা হয়েছিল। মুদ্রা রূপান্তর করা হবে না।`)}</p>
              <button type="button" className="mon-dialog-neutral" onClick={() => revise({ amountCurrency: code }, 'amount')}>{t(`Use amount in ${code}`, `পরিমাণটি ${code} হিসেবে নিন`)}</button>
            </div>}
          </div>

          <label className="mon-dialog-field" htmlFor={`${id}-wallet`}>{labels.wallet}
            <select id={`${id}-wallet`} name="wallet" data-entry-wallet required value={code ? draft.walletId : ''}
              onChange={event => revise({ walletId: event.target.value }, 'wallet')}
              {...errorProps('wallet', missingWallet ? `${id}-wallet-help` : undefined)}>
              <option value="" disabled>{t('Choose a wallet', 'ওয়ালেট বেছে নিন')}</option>
              {wallets.map(wallet => {
                const walletCurrency = walletCode(wallet)
                return <option key={wallet.id} value={wallet.id} disabled={!walletCurrency}>
                  {wallet.name}{walletCurrency ? ` (${walletCurrency})` : ` / ${t('Currency unavailable', 'মুদ্রা পাওয়া যাচ্ছে না')}`}
                </option>
              })}
            </select>
          </label>
          {missingWallet && <p className="mon-entry-hint" id={`${id}-wallet-help`} role="status">{issues.wallet}</p>}
          {fieldAlert('wallet')}
          {wallet && code && !original && <p className="mon-entry-hint" data-entry-balance>{t('Recorded balance', 'রেকর্ড করা ব্যালান্স')}: {money(wallet.balance)}{after >= 0 && ` → ${money(after)}`}</p>}

          <div className="mon-entry-fields">
            <div>
              <label className="mon-dialog-field" htmlFor={`${id}-category`}>{labels.category}
                <select id={`${id}-category`} name="category" required value={categories.includes(draft.category) ? draft.category : ''}
                  onChange={event => {
                    const category = categories.find(value => value === event.target.value)
                    if (category) revise({ category }, 'category')
                  }} {...errorProps('category')}>
                  {!categories.includes(draft.category) && <option value="" disabled>{t('Choose a category', 'বিভাগ বেছে নিন')}</option>}
                  {categories.map(category => <option key={category} value={category}>{lang === 'bn' ? CATEGORY_META[category].labelBn : CATEGORY_META[category].labelEn}</option>)}
                </select>
              </label>
              {fieldAlert('category')}
            </div>
            <div>
              <label className="mon-dialog-field" htmlFor={`${id}-date`}>{labels.date}
                <input id={`${id}-date`} name="date" type="date" required max={today} value={draft.date}
                  onChange={event => revise({ date: event.target.value }, 'date')} {...errorProps('date')} />
              </label>
              {fieldAlert('date')}
            </div>
          </div>

          <label className="mon-dialog-field" htmlFor={`${id}-note`}>{labels.note}
            <input id={`${id}-note`} name="note" type="text" value={draft.note} placeholder={t('Optional', 'ঐচ্ছিক')} onChange={event => revise({ note: event.target.value })} />
          </label>
        </fieldset>
      </form>
    </MoneyDialog>
  )
}
