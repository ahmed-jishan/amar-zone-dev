const assert = require('node:assert/strict')
const { test } = require('node:test')
const { parseCommand } = require('@/features/commands/parseCommand')

const income = (amount, currency, date = 'today') => ({
  ok: true, command: { kind: 'income', amount, ...(currency ? { currency } : {}), date },
})
const spam = email => ({ ok: true, command: { kind: 'spam', ...(email ? { email } : {}) } })
const rejected = reason => ({ ok: false, reason })

test('recognizes the requested Bangla, Banglish, and English income transcripts', () => {
  for (const input of [
    'ajke 1000 taka income hoyece, eita add koro',
    'আজ এক হাজার টাকা আয় হয়েছে',
    'আজ এক হাজার টাকা আয় হয়েছে।',
    'আমি আজকে এক হাজার টাকা ইনকাম করেছি, এটা অ্যাড করো।',
    'add income 1,000 taka today',
    '  Today, ADD income 1000 BDT.  ',
    '৳১,০০০ আয় যোগ করো',
    'ajke ek hajar taka income hoise',
  ]) assert.deepEqual(parseCommand(input), income('1000', 'BDT'), input)
})

test('normalizes exact decimal text and supports grouped digits and composed number words', () => {
  for (const [input, expected] of [
    ['add income 00012.৫০', income('12.5')],
    ['add income .০৫', income('0.05')],
    ['add income ৳১,২৩,৪৫৬.৭০', income('123456.7', 'BDT')],
    ['log 50.00 as income', income('50')],
    ['আজ দুই লাখ পাঁচ হাজার তিনশ পঁচিশ টাকা আয় হয়েছে', income('205325', 'BDT')],
    ['আজ ২ হাজার ৫০ টাকা আয় হয়েছে', income('2050', 'BDT')],
    ['I earned one thousand five hundred twenty-one GBP', income('1521', 'GBP')],
    ['record income yesterday USD 12.01', income('12.01', 'USD', 'yesterday')],
  ]) assert.deepEqual(parseCommand(input), expected, input)
})

test('leaves unspecified currency absent and refuses conflicting or ambiguous units', () => {
  assert.deepEqual(parseCommand('add income 100'), income('100'))
  for (const input of [
    'add income BDT 100 USD', 'add income BDT 100 taka', 'record income 100 XYZ',
    'add income $100', 'add income 100 dollars', 'add income 100 INR BDT',
  ]) assert.deepEqual(parseCommand(input), rejected('currency'), input)
})

test('keeps relative dates symbolic and accepts only calendar-valid ISO dates', () => {
  for (const [input, date] of [
    ['gotokal 750 taka income hoyeche', 'yesterday'],
    ['গতকালকে ৭৫০ টাকা আয় করেছি', 'yesterday'],
    ['add income 750 taka, yesterday', 'yesterday'],
    ['I earned 750 taka on 2024-02-29.', '2024-02-29'],
    ['On 2024-02-29, I earned 750 taka.', '2024-02-29'],
    ['২০২৪-০২-২৯ ৭৫০ টাকা আয় হয়েছে', '2024-02-29'],
  ]) assert.deepEqual(parseCommand(input), income('750', 'BDT', date), input)
  for (const input of [
    'kal 750 taka income hoyece', 'কাল ৭৫০ টাকা আয় হয়েছে', 'add income 750 kalke',
    'add income 750 tomorrow', 'add income 750 last Friday', 'add income 750 on Monday',
    'আগামীকালকে ৭৫০ টাকা আয় যোগ করো', 'গত সপ্তাহে ৭৫০ টাকা আয় হয়েছে',
    'add income 750 on 12/07/2026', 'add income 750 on 2026-02-29',
    'add income 750 2026-2-09', 'add income 750 on 2026-12-07T05:00',
  ]) assert.deepEqual(parseCommand(input), rejected('date'), input)
  assert.deepEqual(parseCommand('today add income 750 yesterday'), rejected('ambiguous'))
})

test('rejects zero, signed, malformed, fractional-cent, or inexact large amounts', () => {
  for (const value of [
    '', '0', '০০.০০', '-10', '\u221210', '+10', '(10)', 'minus ten', '1e3', '1.001',
    '1,00', '12,34', '1,,000', '1.2.3', '90071992547409.90', '90071992547409.92',
    'one one', 'two hundred three hundred', 'one lakh five hundred thousand',
  ]) assert.deepEqual(parseCommand(`add income ${value}`), rejected('amount'), value)
  assert.deepEqual(parseCommand('add income 90071992547409.50'), income('90071992547409.5'))
})

test('understands own and explicitly named spam cleanup without rewriting an address', () => {
  for (const input of [
    'amar email address er spam folder clean koro', 'আমার স্প্যাম ফোল্ডার পরিষ্কার করো',
    'আমার ইমেইলের স্প্যাম ফোল্ডার পরিষ্কার করুন।', 'Please clean up my spam folder.',
    'আমার ইমেইল অ্যাড্রেসের স্প্যাম ফোল্ডার ক্লিন করো', 'clear the spam folder for my Gmail account',
    'clean my Gmail spam folder', 'clean spam',
  ]) assert.deepEqual(parseCommand(input), spam(), input)
  assert.deepEqual(parseCommand('clean spam for Name+tag@Mail.example.com.'), spam('Name+tag@Mail.example.com'))
  assert.deepEqual(parseCommand('name@example.com er spam folder clean koro'), spam('name@example.com'))
})

test('does not reinterpret unscoped, malformed or irreversible mailbox operations', () => {
  for (const input of [
    'clean my email', 'clean my inbox', 'delete all spam', 'permanently delete spam',
    'clean spam and empty trash', 'clean spam from this sender', 'clean spam older than 30 days',
    'clean spam for someone', 'clean spam for name@example', 'clean spam for name@-example.com',
    'clean spam for name..last@example.com', 'clean spam for name@example.com/inbox',
    'clean spam for name＠example.com', 'clean spam for n\u212a@example.com',
    'clean my spam for name@example.com', 'clean spam for all accounts',
  ]) assert.deepEqual(parseCommand(input), rejected('unsupported'), input)
})

test('rejects multiple amounts, commands, and accounts rather than extracting the first', () => {
  for (const input of [
    'add income 100 200', 'add income 100, 200', 'add income 100 and 200',
    'add income 100, add income 200', 'add income 100 and clean spam',
    'clean spam for first@example.com,second@example.com',
    'clear spam then clean spam', 'add 100 taka income, eita add koro',
  ]) assert.deepEqual(parseCommand(input), rejected('ambiguous'), input)
  for (const input of [
    'এক হাজার টাকা আর দুই হাজার টাকা আয় হয়েছে',
    'clean spam for first@example.com and second@example.com',
  ]) assert.equal(parseCommand(input).ok, false, input)
})

test('refuses negation, conditions, questions, and qualifiers that could change intent', () => {
  assert.deepEqual(parseCommand(' \n\t '), rejected('empty'))
  for (const input of [
    'do not add income 100', "don't clean spam", 'add income not 100',
    'income 100 taka hoyni', 'আজ ১০০ টাকা আয় হয়নি', 'স্প্যাম ফোল্ডার পরিষ্কার করো না',
    'clean spam for name@example.com only if old', 'clean spam except for leads',
    'add income 100 if it clears', 'add income 100 to savings', 'add income 100 monthly',
    'add income 100?', 'clean spam?', 'add income 100; cancel', 'create a task',
    'clean spam for name@example.com\u200b',
  ]) assert.equal(parseCommand(input).ok, false, input)
})
