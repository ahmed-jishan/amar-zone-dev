import type { Task } from '@/app/(tabs)/tasks/types';
import type { Transaction, Wallet } from '@/lib/types';
import type { DailyPrayerLog } from '@/features/namaz/types/prayer.types';
import { getPrayerStatusFromLog, TRACKED_PRAYERS } from '@/features/namaz/store/logsStore';
import { isReportableTransaction, selectCurrencyTransactions, selectMoneyReport } from '@/features/money/selectors';
import { completionDays } from '@/app/(tabs)/tasks/utils/taskActivity';
import { offsetDay } from '@/lib/utils/helpers';

export function reportSummary(tasks: Task[], transactions: Transaction[], logs: Record<string, DailyPrayerLog>,
  today: string, period: 'week' | 'month', wallets: Wallet[], defaultCurrency: string) {
  const start = period === 'week' ? offsetDay(today, -6) : `${today.slice(0, 7)}-01`;
  const within = (day: string) => day >= start && day <= today;
  let completedToday = 0, completions = 0, prayers = 0;
  for (const task of tasks) {
    for (const day of completionDays(task)) {
      if (day === today) completedToday++;
      if (within(day)) completions++;
    }
  }
  for (const [day, log] of Object.entries(logs)) {
    if (!within(day)) continue;
    prayers += TRACKED_PRAYERS.filter((p) => ['onTime', 'late', 'jamaat'].includes(getPrayerStatusFromLog(log, p))).length;
  }
  const currencyByWallet = new Map(wallets.map((w) => [w.id, w.currency]));
  const codes = new Set([...currencyByWallet.values()].filter((code) => /^[A-Z]{3}$/.test(code)));
  const single = codes.size === 1 && wallets.every((w) => codes.has(w.currency));
  const unassigned = single ? 0 : transactions.filter((txn) => isReportableTransaction(txn) && within(txn.date.slice(0, 10))
    && !codes.has(currencyByWallet.get(txn.walletId || '') || '')).length;
  const money: Record<string, { income: number; expense: number }> = {};
  for (const code of codes) {
    const rows = selectCurrencyTransactions(transactions, wallets, code);
    const { income, expense } = selectMoneyReport(rows, start, today).summary;
    if (income || expense) money[code] = { income, expense };
  }
  if (!Object.keys(money).length && !unassigned) money[defaultCurrency] = { income: 0, expense: 0 };
  return { start, end: today, completedToday, completions, prayers, money, unassigned };
}
