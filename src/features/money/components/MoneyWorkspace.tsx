'use client'

import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { ArrowRight, ShoppingBasket, X } from 'lucide-react'
import { useLocalDay } from '@/app/(tabs)/tasks/hooks/useLocalDay'
import { useSettingsStore } from '@/features/settings/store/settingsStore'
import { useTaskStore } from '@/lib/store/taskStore'
import { DurableStorageError } from '@/lib/store/durablePersist'
import type { Loan, Subscription, Transaction, Wallet } from '@/lib/types'
import { CATEGORY_META, TRANSLATIONS } from '../constants'
import { managedPosting, type MoneyResult, type NewTransaction } from '../ledger'
import { selectAvailableBalance, selectMoneyReport } from '../selectors'
import { useMoneyStore } from '../store/moneyStore'
import { selectTransactionList, type FilterState } from '../transactionList'
import AddTransactionModal from './AddTransactionModal'
import UpcomingMoneyTimeline from './UpcomingMoneyTimeline'
import MoneyDialog from './MoneyDialog'
import MoneySkeleton from './SkeletonLoader'
import SpendingPulse from './SpendingPulse'
import { bookAmount, LedgerCover, moneyTabs, StudioControls } from './MoneyStudio'
import type { MoneyTabKey } from './premium/types'
import '../money.css'
import '../money-studio.css'

const TransactionsTab = dynamic(() => import('./TransactionsTab'))
const TransactionFilterBar = dynamic(() => import('./TransactionFilterBar'))
const AnalyticsTab = dynamic(() => import('./AnalyticsTab'), { ssr: false })
const BudgetTab = dynamic(() => import('./BudgetTab'))
const BudgetCoach = dynamic(() => import('./BudgetCoach'))
const CategoryLimits = dynamic(() => import('./CategoryLimits'))
const RecurringManager = dynamic(() => import('./RecurringManager'))
const CashflowForecast = dynamic(() => import('./CashflowForecast'))
const SubscriptionsPanel = dynamic(() => import('./SubscriptionsPanel'))
const AddSubscriptionModal = dynamic(() => import('./AddSubscriptionModal'))
const SavingsGoals = dynamic(() => import('./SavingsGoals'))
const AddGoalModal = dynamic(() => import('./SavingsGoals').then(module => module.AddGoalModal))
const LoansTab = dynamic(() => import('./LoansTab'))
const AddLoanModal = dynamic(() => import('./AddLoanModal'))
const LoanHistoryModal = dynamic(() => import('./LoanHistoryModal'))
const LoanEntryModal = dynamic(() => import('./LoanEntryModal'))
const EditLoanModal = dynamic(() => import('./EditLoanModal'))
const WalletToolsModal = dynamic(() => import('./WalletToolsModal'))

const clearFilters: FilterState = { query: '', type: 'all', categories: [], walletId: null, dateFrom: '', dateTo: '', minAmount: '', maxAmount: '' }
type Sheet = { kind: 'entry'; type: Transaction['type']; row?: Transaction }
  | { kind: 'wallet' | 'bill' | 'goal' | 'loan' }
  | { kind: 'loan-edit' | 'loan-history'; loan: Loan }
  | { kind: 'remove-loan'; loan: Loan }
  | { kind: 'loan-entry'; loan: Loan; type: 'add' | 'repay'; full?: boolean }
  | { kind: 'remove-entries'; ids: string[]; rows: Transaction[] }

function reviewRows(rows: Transaction[], ids: string[]) {
  const selected = new Set(ids)
  const transfers = new Set(rows.flatMap(row => selected.has(row.id) && row.category === 'transfer' && row.tags?.[0] === 'transfer' && row.tags[1] ? [row.tags[1]] : []))
  return rows.filter(row => selected.has(row.id) || (row.category === 'transfer' && row.tags?.[0] === 'transfer' && transfers.has(row.tags[1])))
}

function RecentEntries({ rows, walletMap, bn, onLedger }: { rows: Transaction[]; walletMap: ReadonlyMap<string, Wallet>; bn: boolean; onLedger: () => void }) {
  return <section className="mon-studio-card" aria-labelledby="mon-recent">
    <div className="mon-studio-card-head"><h2 className="mon-studio-card-title" id="mon-recent">{bn ? 'সাম্প্রতিক এন্ট্রি' : 'Recent entries'}</h2>
      <button type="button" className="mon-studio-action" onClick={onLedger}>{bn ? 'খাতা দেখুন' : 'View ledger'}<ArrowRight size={15} aria-hidden="true" /></button></div>
    {!rows.length ? <p className="mon-studio-card-note">{bn ? 'এই মুদ্রায় কোনো এন্ট্রি নেই।' : 'No recorded entries in this currency.'}</p> : <ul className="mon-studio-recent">
      {rows.map(row => {
        const wallet = walletMap.get(row.walletId ?? '')
        if (!wallet) return null
        const category = CATEGORY_META[row.category] || CATEGORY_META.other
        return <li key={row.id}>
          <div><strong dir="auto">{row.note || (bn ? category.labelBn : category.labelEn)}</strong><span>{wallet.name} · <time dateTime={row.date.slice(0, 10)}>{row.date.slice(0, 10)}</time></span></div>
          <b className={row.type === 'income' ? 'mon-ledger-in' : 'mon-ledger-out'}>{row.type === 'income' ? '+' : '−'}{bookAmount(row.amount, wallet.currency, bn)}</b>
        </li>
      })}
    </ul>}
  </section>
}

function MoneyWorkspace() {
  const router = useRouter()
  const params = useSearchParams()
  const language = useSettingsStore(s => s.language)
  const preferredCurrency = useSettingsStore(s => s.currency)
  const bn = language === 'bn'
  const t = TRANSLATIONS[language]
  const today = useLocalDay()
  const month = today.slice(0, 7)
  const wallets = useMoneyStore(s => s.wallets)
  const allRows = useMoneyStore(s => s.transactions)
  const loans = useMoneyStore(s => s.loans)
  const budgets = useMoneyStore(s => s.budgets)
  const goals = useMoneyStore(s => s.savingsGoals)
  const selectedId = useMoneyStore(s => s.selectedWalletId)
  const sort = useMoneyStore(s => s.sortMode)
  const [tab, setTab] = useState<MoneyTabKey>('overview')
  const [sheet, setSheet] = useState<Sheet | null>(null)
  const [sheetError, setSheetError] = useState('')
  const [notice, setNotice] = useState<{ content: string; undo?: () => void } | null>(null)
  const [filter, setFilter] = useState<FilterState>(clearFilters)
  const [ledgerVersion, setLedgerVersion] = useState(0)
  const [planning, setPlanning] = useState(false)
  const [balanceVisible, setBalanceVisible] = useState(true)
  const lastIntent = useRef('')
  const search = params.toString()

  useEffect(() => {
    if (lastIntent.current === search) return
    lastIntent.current = search
    const query = new URLSearchParams(search)
    const requested = query.get('tab') as MoneyTabKey | null
    let handled = false
    if (requested && moneyTabs.includes(requested)) { setTab(requested); query.delete('tab'); handled = true }
    if (query.get('action') === 'expense') { setSheet({ kind: 'entry', type: 'expense' }); query.delete('action'); handled = true }
    if (handled) router.replace(`/money/${query.size ? `?${query}` : ''}${window.location.hash}`, { scroll: false })
  }, [search, router])

  const walletMap = useMemo(() => new Map(wallets.map(wallet => [wallet.id, wallet])), [wallets])
  const selected = walletMap.get(selectedId ?? '') ?? wallets.find(wallet => wallet.isDefault) ?? wallets[0]
  const currency = selected?.currency || ''
  const reportWallets = wallets.filter(wallet => wallet.currency === currency)
  const mixed = wallets.some(wallet => wallet.currency !== currency)
  const recorded = useMemo(() => allRows.filter(row => row.date && row.date.slice(0, 10) <= today && walletMap.get(row.walletId ?? '')?.currency === currency), [allRows, currency, today, walletMap])
  const thisMonth = useMemo(() => selectMoneyReport(recorded, `${month}-01`, today).summary, [recorded, month, today])
  const recent = useMemo(() => tab === 'overview' ? selectTransactionList(recorded.filter(row => row.status === 'completed'), clearFilters, 'date').slice(0, 4) : [], [recorded, tab])
  const ledger = useMemo(() => tab === 'transactions' ? selectTransactionList(allRows, filter, sort) : [], [allRows, filter, sort, tab])
  const reportLoans = loans.filter(loan => walletMap.get(loan.walletId || '')?.currency === currency)
  const missingLedger = allRows.some(row => !walletMap.has(row.walletId ?? ''))
  const missingLoans = loans.some(loan => !walletMap.has(loan.walletId ?? ''))
  const symbol = currency ? `${currency} ` : ''
  const store = useMoneyStore.getState
  const open = (next: Sheet) => { setSheetError(''); setSheet(next) }
  const close = () => { setSheetError(''); setSheet(null) }

  function saveEntry(draft: NewTransaction, row?: Transaction): MoneyResult {
    const error = row ? store().updateTransaction(row.id, draft) : store().addTransaction(draft)
    if (!error) setNotice({ content: row ? (bn ? 'এন্ট্রি ঠিক করা হয়েছে।' : 'Entry updated.') : draft.type === 'income'
      ? (bn ? 'আয় খাতায় যোগ হয়েছে।' : 'Income recorded.') : (bn ? 'খরচ খাতায় যোগ হয়েছে।' : 'Expense recorded.') })
    return error
  }

  function requestRemoval(ids: string[]) {
    const rows = reviewRows(store().transactions, ids)
    if (ids.length && ids.every(id => rows.some(row => row.id === id))) open({ kind: 'remove-entries', ids, rows })
    return false
  }

  function removeReviewed(selection: Extract<Sheet, { kind: 'remove-entries' | 'remove-loan' }>) {
    const live = store()
    const updated = selection.kind === 'remove-entries' ? reviewRows(live.transactions, selection.ids) : null
    const valid = selection.kind === 'remove-entries' ? updated != null && updated.length === selection.rows.length && selection.rows.every(row => updated.includes(row))
      : live.loans.find(loan => loan.id === selection.loan.id) === selection.loan
    if (!valid) { setSheetError(bn ? 'এন্ট্রি বদলে গেছে। আবার খুলে পর্যালোচনা করুন।' : 'The records changed. Close and review them again.'); return }
    const error = selection.kind === 'remove-entries' ? live.bulkDeleteTransactions(selection.ids) : live.deleteLoan(selection.loan.id)
    if (error) { setSheetError(error); return }
    const expected = store().undoStack[0]
    setLedgerVersion(version => version + 1)
    close()
    setNotice({ content: bn ? 'এন্ট্রি সরানো হয়েছে এবং খাতার ব্যালান্স মিলেছে।' : 'Records removed and wallet balances updated.', undo: () => {
      const state = store()
      const reason = state.undoStack[0] === expected ? state.undo() : (bn ? 'এরপর অন্য পরিবর্তন হয়েছে।' : 'A newer change prevents this undo.')
      setNotice({ content: reason || (bn ? 'এন্ট্রি ও ব্যালান্স ফেরত এসেছে।' : 'Records and balances restored.') })
    } })
  }

  function addTask(title: string, description: string, dueDate?: string) {
    try {
      useTaskStore.getState().addTask({ title, description, dueDate, status: dueDate && dueDate > today ? 'upcoming' : 'today',
        category: 'finance', priority: 'medium', recurring: 'none', completed: false, tags: ['money'] })
      setNotice({ content: bn ? 'কাজের তালিকায় যোগ হয়েছে।' : 'Added to your tasks.' })
    } catch (error) {
      if (!(error instanceof DurableStorageError)) throw error
      setNotice({ content: error.message })
    }
  }

  function billTask(bill: Subscription) {
    const wallet = walletMap.get(bill.walletId ?? '')
    addTask(`${bn ? 'পরিশোধ করুন:' : 'Pay'} ${bill.name}`, wallet ? bookAmount(bill.amount, wallet.currency, bn) : (bn ? 'বিলের মুদ্রা ঠিক করা নেই।' : 'Bill currency not assigned.'), bill.nextBillingDate)
  }

  const loanWallet = sheet && 'loan' in sheet ? walletMap.get(sheet.loan.walletId || '') : undefined
  const loanSymbol = loanWallet ? `${loanWallet.currency} ` : ''
  return <div className="mon-studio"><div className="mon-studio-content">
    <StudioControls bn={bn} tab={tab} wallets={wallets} selected={selected} onWallet={id => store().setSelectedWallet(id)}
      onEntry={type => open({ kind: 'entry', type })} onTools={() => open({ kind: 'wallet' })} onTab={setTab} />
    {notice && <div className="mon-studio-notice"><p role="status">{notice.content}</p>{notice.undo && <button type="button" className="mon-studio-action" onClick={notice.undo}>{bn ? 'ফেরত আনুন' : 'Undo'}</button>}
      <button type="button" className="mon-studio-eye" onClick={() => setNotice(null)} aria-label={bn ? 'বার্তাটি বন্ধ করুন' : 'Dismiss message'}><X size={17} aria-hidden="true" /></button></div>}

    {tab === 'overview' && <>
      {currency ? <LedgerCover bn={bn} currency={currency} walletCount={reportWallets.length} balance={selectAvailableBalance(reportWallets)} income={thisMonth.income} expense={thisMonth.expense} date={today} visible={balanceVisible} setVisible={setBalanceVisible} />
        : <p className="mon-studio-tab-notice">{bn ? 'হিসাব দেখার আগে ওয়ালেট তৈরি করুন।' : 'Create a wallet to see its recorded balance.'}</p>}
      {missingLedger && <p className="mon-studio-tab-notice mt-2">{bn ? 'ওয়ালেট অজানা এমন এন্ট্রি এই মুদ্রার মোটে ধরা হয়নি। সেগুলো লেনদেনের তালিকায় আছে।' : 'Entries without a known wallet are excluded from currency totals. They remain visible in the ledger.'}</p>}
      <div className="mon-studio-overview">
        <div className="space-y-3">
          <UpcomingMoneyTimeline language={language} />
          <details className="mon-studio-card" onToggle={event => setPlanning(event.currentTarget.open)}>
            <summary className="mon-studio-card-title mon-studio-disclosure">{bn ? 'পরিকল্পনার টুলস' : 'Planning tools'}</summary>
            {planning && <div className="mt-2 space-y-3"><RecurringManager language={language} /><CashflowForecast language={language} />
              {!mixed && currency && <><CategoryLimits currencySymbol={symbol} transactions={recorded} month={month} /><BudgetCoach month={month} currencySymbol={symbol} transactions={recorded} budget={budgets.find(budget => budget.month === month)} onCreateTask={title => addTask(title, 'Budget review', today)} /></>}
            </div>}
          </details>
        </div>
        <aside className="space-y-3" aria-label={bn ? 'ওয়ালেট ও খাতার সারাংশ' : 'Wallet and ledger shortcuts'}>
          <SpendingPulse currencySymbol={symbol} />
          <RecentEntries rows={recent} walletMap={walletMap} bn={bn} onLedger={() => setTab('transactions')} />
          <Link className="mon-studio-action" href="/market/" prefetch={false}><ShoppingBasket size={17} aria-hidden="true" />{bn ? 'আজকের বাজার' : 'Market prices'}</Link>
        </aside>
      </div>
    </>}

    {tab === 'transactions' && <div className="space-y-4">
      <TransactionFilterBar transactions={allRows} wallets={wallets} filter={filter} onChange={setFilter} sort={sort} onSort={store().setSortMode} onReset={() => setFilter(clearFilters)} />
      <TransactionsTab key={`${sort}:${JSON.stringify(filter)}:${ledgerVersion}`} t={t} transactions={ledger} sort={sort} hasDateFilter={!!(filter.dateFrom || filter.dateTo)}
        currency_symbol={symbol} language={language} walletCurrencies={new Map(wallets.map(w => [w.id, w.currency]))} walletMap={walletMap}
        hasFilters={filter !== clearFilters}
        onDelete={id => requestRemoval([id])} onBulkDelete={requestRemoval} onEdit={row => managedPosting(row)
          ? setNotice({ content: bn ? 'এই এন্ট্রিটি সংশ্লিষ্ট ওয়ালেট, ঋণ বা সঞ্চয়ের মাধ্যমে বদলান।' : 'Use the associated wallet, loan, or savings action to change this entry.' })
          : open({ kind: 'entry', type: row.type, row })} />
    </div>}
    {tab === 'budget' && (mixed || !currency
      ? <p className="mon-studio-tab-notice">{bn ? 'মাসিক বাজেটে মুদ্রা লেখা নেই। ভিন্ন মুদ্রা মিশিয়ে হিসাব দেখানো হচ্ছে না।' : 'Monthly budgets have no assigned currency. Their amounts are not combined across currencies.'}</p>
      : <BudgetTab budgets={budgets} transactions={recorded} currency_symbol={symbol} language={language} month={month} t={t} onSetBudget={store().setBudget} />)}
    {tab === 'bills' && <SubscriptionsPanel language={language} onAdd={() => open({ kind: 'bill' })} onCreateTask={billTask} />}
    {tab === 'goals' && <SavingsGoals goals={goals} wallets={wallets} rows={allRows} bn={bn}
      onAdd={() => open({ kind: 'goal' })} onContribute={store().contributeToGoal} onBind={store().assignSavingsGoalWallet}
      onDelete={store().deleteSavingsGoal}
      onCreateTask={(title: string, due?: string) => addTask(`${bn ? 'সঞ্চয় করুন:' : 'Save for'} ${title}`, '', due)} />}
    {tab === 'loans' && <>
      {missingLoans && <p className="mon-studio-tab-notice mb-2">{bn ? 'মূল ওয়ালেট না পাওয়া ঋণ এই মুদ্রার হিসাবে ধরা হয়নি।' : 'Loans with a missing original wallet are not included in this currency.'}</p>}
      <LoansTab t={t} activeLoans={reportLoans.filter(loan => !loan.settled)} completedLoans={reportLoans.filter(loan => loan.settled)} currency_symbol={symbol}
        onAdd={() => open({ kind: 'loan' })} onHistory={(loan: Loan) => open({ kind: 'loan-history', loan })}
        onPayment={(loan: Loan) => open({ kind: 'loan-entry', loan, type: 'repay' })} onSettle={(loan: Loan) => open({ kind: 'loan-entry', loan, type: 'repay', full: true })}
        onAddExtra={(loan: Loan) => open({ kind: 'loan-entry', loan, type: 'add' })} onEdit={(loan: Loan) => open({ kind: 'loan-edit', loan })}
        onDelete={(id: string) => { const loan = store().loans.find(item => item.id === id); if (loan) open({ kind: 'remove-loan', loan }) }} />
    </>}
    {tab === 'analytics' && <AnalyticsTab transactions={recorded} currency={currency} currency_symbol={symbol} language={language} t={t} />}

    {sheet?.kind === 'entry' && <AddTransactionModal key={sheet.row?.id ?? 'capture'} onClose={close} onAdd={draft => saveEntry(draft, sheet.row)}
      language={language} translations={t} transaction={sheet.row} initialType={sheet.type} wallets={wallets} selectedWalletId={selected?.id} />}
    {sheet?.kind === 'bill' && <AddSubscriptionModal onClose={close} language={language} />}
    {sheet?.kind === 'wallet' && <WalletToolsModal onClose={close} wallets={wallets} selectedWalletId={selected?.id ?? null} onTransfer={store().transferWalletBalance}
      onReconcile={store().reconcileWalletBalance} onAddWallet={store().addWallet} onDeleteWallet={store().deleteWallet} newWalletCurrency={preferredCurrency} />}
    {sheet?.kind === 'goal' && <AddGoalModal onClose={close} onAdd={store().addSavingsGoal} wallets={wallets} selectedWalletId={selected?.id} bn={bn} />}
    {sheet?.kind === 'loan' && <AddLoanModal onClose={close} onAdd={store().addLoan} translations={t} wallets={wallets} selectedWalletId={selected?.id} />}
    {sheet?.kind === 'loan-edit' && <EditLoanModal loan={sheet.loan} onClose={close} onSave={store().updateLoan} translations={t} />}
    {sheet?.kind === 'loan-history' && <LoanHistoryModal loan={sheet.loan} onClose={close} translations={t} currencySymbol={loanSymbol} />}
    {sheet?.kind === 'loan-entry' && <LoanEntryModal loan={sheet.loan} type={sheet.type} full={sheet.full} walletName={loanWallet?.name}
      onClose={close} onSubmit={store().addLoanEntry} translations={t} currencySymbol={loanSymbol} />}
    {(sheet?.kind === 'remove-entries' || sheet?.kind === 'remove-loan') && <MoneyDialog kind="alert" onDismiss={close} initialFocus="[data-money-cancel]"
      title={sheet.kind === 'remove-entries' ? (bn ? 'খাতার এন্ট্রি সরাবেন?' : 'Remove ledger entries?') : (bn ? 'ঋণ রেকর্ড সরাবেন?' : 'Remove loan record?')}
      footer={<><button type="button" className="mon-dialog-neutral" data-money-cancel onClick={close}>{t.cancel}</button>
        <button type="button" className="mon-dialog-danger" onClick={() => removeReviewed(sheet)}>{bn ? 'খাতা থেকে সরান' : 'Remove from ledger'}</button></>}>
      <p className="mon-studio-card-note">{bn ? 'এতে শুধু অ্যাপে রেকর্ড করা ব্যালান্স বদলাবে। কোনো ব্যাংক পেমেন্ট বা ফেরত হবে না।' : 'This reverses recorded wallet changes. It does not send or refund money.'}</p>
      {sheet.kind === 'remove-entries' ? <ul className="mon-studio-removal">{sheet.rows.map(row => {
        const wallet = walletMap.get(row.walletId ?? '')
        return <li key={row.id}><strong dir="auto">{row.note || row.category}</strong><span>{row.date} · {wallet ? `${wallet.name} · ${bookAmount(row.amount, wallet.currency, bn)}` : (bn ? 'ওয়ালেট অজানা' : 'Wallet unknown')}</span></li>
      })}</ul> : <p className="mt-2 font-semibold" dir="auto">{sheet.loan.personName} · {loanWallet?.name}</p>}
      {sheetError && <p role="alert" className="mt-2 text-[var(--mon-expense)]">{sheetError}</p>}
    </MoneyDialog>}
  </div></div>
}

export default function MoneyPage() {
  return <Suspense fallback={<MoneySkeleton />}><MoneyWorkspace /></Suspense>
}
