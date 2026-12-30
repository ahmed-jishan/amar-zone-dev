/**
 * The ledger and store answer a refused change with one plain English sentence.
 * Screens show it through moneyReason so a Bangla reader gets the same explanation.
 * tests/money-trust.test.cjs fails when a new refusal has no entry here.
 */
const bangla: Record<string, string> = {
  'A posting has an invalid amount or status. Nothing was changed.': 'একটি এন্ট্রির অঙ্ক বা অবস্থা ঠিক নেই। কিছুই বদলানো হয়নি।',
  'A record already exists. Undo would duplicate it.': 'এন্ট্রিটি আগে থেকেই আছে। ফেরত আনলে দুইবার হয়ে যাবে।',
  'Amount is too large. Nothing was changed.': 'অঙ্কটি খুব বড়। কিছুই বদলানো হয়নি।',
  'Bill not found.': 'বিলটি পাওয়া যায়নি।',
  'Choose a valid date and enter a positive amount with at most two decimal places.': 'সঠিক তারিখ বাছুন এবং শূন্যের বেশি অঙ্ক দিন, দশমিকের পর সর্বোচ্চ দুই ঘর।',
  'Choose a valid loan date.': 'ঋণের সঠিক তারিখ বাছুন।',
  'Choose a valid recurring date, interval and positive amount (up to two decimals).': 'সঠিক তারিখ, কত দিন পরপর এবং শূন্যের বেশি অঙ্ক দিন।',
  'Choose a valid transaction date.': 'লেনদেনের সঠিক তারিখ বাছুন।',
  'Choose a valid wallet, amount and date.': 'সঠিক ওয়ালেট, অঙ্ক ও তারিখ দিন।',
  'Choose a wallet to assign the goal currency.': 'লক্ষ্যের মুদ্রা ঠিক করতে একটি ওয়ালেট বাছুন।',
  'Choose an existing wallet with a known currency.': 'মুদ্রা জানা আছে এমন একটি ওয়ালেট বাছুন।',
  'Choose two different wallets and a positive amount (up to two decimals).': 'দুটি আলাদা ওয়ালেট বাছুন এবং শূন্যের বেশি অঙ্ক দিন।',
  'Choose two existing wallets.': 'চালু আছে এমন দুটি ওয়ালেট বাছুন।',
  'Confirm the goal currency and a matching wallet before adding savings.': 'সঞ্চয় যোগ করার আগে একই মুদ্রার ওয়ালেট বাছুন।',
  'Confirm the goal currency and a matching wallet before moving savings.': 'সঞ্চয় সরানোর আগে একই মুদ্রার ওয়ালেট বাছুন।',
  'Enter a bill name, valid date, billing cycle and positive amount (up to two decimals).': 'বিলের নাম, সঠিক তারিখ, কত দিন পরপর এবং শূন্যের বেশি অঙ্ক দিন।',
  'Enter a name and a valid due date.': 'নাম ও সঠিক শেষ তারিখ দিন।',
  'Enter a person and choose whether you lent or borrowed.': 'ব্যক্তির নাম দিন এবং ধার দিয়েছেন না নিয়েছেন তা বাছুন।',
  'Enter a positive amount with at most two decimal places.': 'শূন্যের বেশি অঙ্ক দিন, দশমিকের পর সর্বোচ্চ দুই ঘর।',
  'Enter a positive loan amount with at most two decimal places.': 'ঋণের অঙ্ক শূন্যের বেশি দিন, দশমিকের পর সর্বোচ্চ দুই ঘর।',
  'Enter a valid goal name, target, opening savings and optional deadline.': 'লক্ষ্যের নাম, অঙ্ক ও শুরুর সঞ্চয় ঠিকভাবে দিন।',
  'Enter a wallet name, currency and a nonnegative opening balance (up to two decimals).': 'ওয়ালেটের নাম, মুদ্রা এবং শুরুর ব্যালান্স (শূন্য বা বেশি) দিন।',
  'Enter an amount within the remaining savings target.': 'লক্ষ্য পূরণে যত বাকি আছে তার মধ্যে অঙ্ক দিন।',
  'Enter the actual nonnegative wallet balance (up to two decimals).': 'ওয়ালেটে এখন আসলে কত আছে তা দিন, শূন্য হলে ০।',
  'Keep at least one wallet.': 'অন্তত একটি ওয়ালেট রাখতে হবে।',
  'Linked postings cannot be edited as standalone transactions.': 'এই এন্ট্রিটি অন্য রেকর্ডের সঙ্গে যুক্ত। এখান থেকে আলাদা করে বদলানো যাবে না।',
  'Loan amount is too large.': 'ঋণের অঙ্কটি খুব বড়।',
  'Loan and savings postings cannot be deleted separately from their records.': 'ঋণ বা সঞ্চয়ের এন্ট্রি আলাদা করে মোছা যায় না।',
  'Loan not found.': 'ঋণটি পাওয়া যায়নি।',
  'Money that has not moved yet cannot be recorded. Choose today or an earlier date, not a future one.': 'যে টাকা এখনও লেনদেন হয়নি তা লেখা যাবে না। আজ বা আগের তারিখ বাছুন।',
  'No transactions selected.': 'কোনো লেনদেন বাছা হয়নি।',
  'Nothing to undo.': 'ফেরত আনার কিছু নেই।',
  'Only an empty goal can be removed. Take the savings back to a wallet first.': 'শুধু খালি লক্ষ্য সরানো যায়। আগে সঞ্চয় ওয়ালেটে ফেরত নিন।',
  'Only empty wallets without linked records or pending Undo can be deleted.': 'শুধু খালি ওয়ালেট মোছা যায়, যার সঙ্গে কোনো লেনদেন, ঋণ, বিল বা সঞ্চয় যুক্ত নেই।',
  'Only reviewed recurring occurrences can be recorded in this batch.': 'এখানে শুধু যাচাই করা নিয়মিত লেনদেন লেখা যাবে।',
  'Only the current due occurrence can be recorded.': 'শুধু এখন যেটির সময় হয়েছে সেটি লেখা যাবে।',
  'Only wallet name and appearance can be edited here.': 'এখানে শুধু ওয়ালেটের নাম ও চেহারা বদলানো যায়।',
  'Posting links are invalid. Nothing was deleted.': 'এন্ট্রির সংযোগ ঠিক নেই। কিছুই মোছা হয়নি।',
  'Recurring plan not found.': 'নিয়মিত লেনদেনটি পাওয়া যায়নি।',
  'Repayment cannot exceed the outstanding loan.': 'বাকি ঋণের চেয়ে বেশি শোধ লেখা যাবে না।',
  'Review at least one scheduled occurrence first.': 'আগে অন্তত একটি নির্ধারিত লেনদেন যাচাই করুন।',
  'That wallet does not match the goal and its linked postings.': 'এই ওয়ালেট লক্ষ্যটির আগের এন্ট্রির সঙ্গে মেলে না।',
  'The balance already matches. No adjustment was posted.': 'ব্যালান্স আগে থেকেই মিলছে। কিছু বদলানো হয়নি।',
  'The due date cannot be earlier than the loan date.': 'শেষ তারিখ ঋণের তারিখের আগে হতে পারে না।',
  'The next scheduled date is outside the supported calendar. Nothing was changed.': 'পরের তারিখটি ক্যালেন্ডারের সীমার বাইরে। কিছুই বদলানো হয়নি।',
  'The original wallet is missing. Nothing was changed.': 'মূল ওয়ালেটটি নেই। কিছুই বদলানো হয়নি।',
  'The scheduled occurrence changed or is not current. Review it again. Nothing was changed.': 'নির্ধারিত লেনদেনটি বদলে গেছে। আবার যাচাই করুন। কিছুই বদলানো হয়নি।',
  'The selection changed. Nothing was deleted.': 'বাছাই করা এন্ট্রি বদলে গেছে। কিছুই মোছা হয়নি।',
  'This date is before the loan started. Choose the loan date or later.': 'এই তারিখ ঋণ শুরু হওয়ার আগের। ঋণের তারিখ বা তার পরের তারিখ বাছুন।',
  'This loan has an invalid recorded balance or history.': 'এই ঋণের ব্যালান্স বা ইতিহাস ঠিক নেই।',
  'This occurrence already has a ledger entry or is pending Undo.': 'এটি আগেই খাতায় লেখা হয়েছে, অথবা মুছে ফেরত আনার অপেক্ষায় আছে।',
  'This occurrence is bound to a different wallet. Review the plan again.': 'এটি অন্য ওয়ালেটের সঙ্গে যুক্ত। আবার যাচাই করুন।',
  'This reviewed entry was already saved.': 'যাচাই করা এন্ট্রিটি আগেই সেভ হয়েছে।',
  'Transaction not found.': 'লেনদেনটি পাওয়া যায়নি।',
  'Transfer pair is missing or inconsistent. Nothing was deleted.': 'স্থানান্তরের দুই অংশ মিলছে না। কিছুই মোছা হয়নি।',
  'Transfers require wallets in the same currency; no exchange rate is assumed.': 'একই মুদ্রার ওয়ালেটের মধ্যেই স্থানান্তর করা যায়। মুদ্রা রূপান্তর করা হয় না।',
  'Use Wallet Tools, Loans or Goals to record this movement.': 'এটি ওয়ালেট টুলস, ঋণ বা সঞ্চয় থেকে লিখুন।',
  'Use a loan entry to change principal.': 'ঋণের অঙ্ক বদলাতে ঋণের এন্ট্রি যোগ করুন।',
  'Wallet balance is invalid or too large. Nothing was changed.': 'ওয়ালেটের ব্যালান্স ঠিক নেই বা খুব বড়। কিছুই বদলানো হয়নি।',
  'Wallet not found.': 'ওয়ালেটটি পাওয়া যায়নি।',
  'You cannot take back more than this goal has saved.': 'এই লক্ষ্যে যত জমা আছে তার বেশি ফেরত নেওয়া যাবে না।',
}

const shortfall = /^(.*: )?Insufficient funds in (.+)\. Check its actual balance in Wallet Tools\.$/
const otherCurrency = /^Choose a wallet in (.+)\. Currency is not converted\.$/

/** Name of the wallet that did not have enough recorded money, if that is why a change was refused. */
export const shortfallWallet = (reason: string) => shortfall.exec(reason)?.[2]

export function moneyReason(reason: string, bn: boolean): string {
  if (!bn) return reason
  const short = shortfall.exec(reason)
  if (short) return `${short[1] ?? ''}${short[2]} ওয়ালেটে রেকর্ড করা টাকা এর চেয়ে কম। ওয়ালেট টুলসে আসল ব্যালান্স মিলিয়ে নিন।`
  const currency = otherCurrency.exec(reason)
  if (currency) return `${currency[1]} মুদ্রার একটি ওয়ালেট বাছুন। মুদ্রা রূপান্তর করা হয় না।`
  if (reason.startsWith('Not saved: ')) return 'সেভ হয়নি। ফোনে সংরক্ষণের সমস্যা হয়েছে। জায়গা খালি করুন বা অ্যাপটি আবার খুলে দেখুন।'
  return bangla[reason] ?? reason
}
