const { test } = require('node:test')
const assert = require('node:assert/strict')
const { evaluateExpression, parseBaseValue, formatBaseValue, isValidDigitForBase, MAX_EXPRESSION_LENGTH } = require('@/features/money/calculator')

function value(input, degrees = false, base) {
  const evaluation = evaluateExpression(input, degrees, base)
  assert.equal(evaluation.error, null, `${input}: ${evaluation.error}`)
  return evaluation.result
}
function invalid(input, degrees = false, base) {
  const evaluation = evaluateExpression(input, degrees, base)
  assert.equal(evaluation.result, null, String(input))
  assert.ok(evaluation.error, String(input))
}
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-12, `${actual} != ${expected}`)

test('arithmetic precedence, explicit grouping, signed operands and right-associative powers', () => {
  for (const [input, expected] of [['2 + 3 * 4', 14], ['(2 + 3) * 4', 20], ['24/4/2', 3], ['2^3^2', 512], ['2**3', 8],
    ['-2^2', -4], ['(-2)^2', 4], ['2^-3', 0.125], ['4*-(-3+1)', 8], ['5-(-2)', 7], ['.25 + 2.5e-1', .5],
    ['200 * 7.5%', 15], ['50% + 25%', .75], ['6\u00d73\u00f7(5\u22122)', 6]]) assert.equal(value(input), expected)
})

test('scientific functions take the complete argument; degree conversion respects inverse signs', () => {
  close(value('sin(30+60)', true), 1)
  close(value('cos(180)', true), -1)
  close(value('tan(-45)', true), -1)
  close(value('asin(-.5)', true), -30)
  close(value('acos(-.5)', true), 120)
  close(value('atan(-1)', true), -45)
  close(value('asin(sin(-30))', true), -30)
  close(value('asin(-1)'), -Math.PI / 2)
  close(value('sin(\u03c0/2) + cos(pi)'), 0)
  close(value('ln(e)+log(100)'), 3)
  assert.equal(value('abs(-3)+floor(2.9)+ceil(1.1)+round(1.6)'), 9)
  assert.equal(value('\u221a81+sqrt(16)+\u221a(4+5)'), 16)
  assert.equal(value('fact(5)+0!'), 121)
  assert.ok(Number.isFinite(value('fact(170)')))
})

test('malformed, unknown, out-of-domain and non-finite expressions never produce an answer', () => {
  for (const input of ['', ' ', '.', '1e', '2..3', '2 3', '(2+3', '4)+1', '1+', '()', '2(3)', '2 + )', '1+*2', 'missing(2)', 'sin()',
    'fact(1.5)', 'fact(-1)', '171!', '1/0', '0/0', 'sqrt(-4)', 'ln(0)', 'acos(2)', 'asin(-2)', '1e309', '10^999', '(10^999)^0', 'tan(pi/2)']) invalid(input)
  invalid('tan(-90)', true)
  invalid(null)
})

test('character, token and recursion bounds are independent; long input never gets truncated into a result', () => {
  assert.equal(value('1'.padEnd(MAX_EXPRESSION_LENGTH)), 1)
  invalid('1'.padEnd(MAX_EXPRESSION_LENGTH + 1))
  invalid('1+'.repeat(128) + '1')
  invalid('('.repeat(40) + '1' + ')'.repeat(40))
  invalid('2^'.repeat(40) + '1')
  invalid('-'.repeat(40) + '1')
  assert.equal(value('1+'.repeat(100) + '1'), 101)
  assert.equal(value('('.repeat(12) + '1' + ')'.repeat(12)), 1)
})

test('programmer mode uses the selected radix, exact integers, integer division and binary remainder', () => {
  assert.equal(value('FF+(2*10)', false, 'HEX'), 287n)
  assert.equal(value('101%11', false, 'BIN'), 2n)
  assert.equal(value('7/2', false, 'OCT'), 3n)
  assert.equal(value('10*-(1+1)', false, 'BIN'), -4n)
  assert.equal(value('3/2', false, 'DEC'), 1.5)
  assert.equal(value('1.5+2', false, 'DEC'), 3.5)
  assert.equal(value('9007199254740993+1', false, 'DEC'), 9007199254740994n)
  const precise = parseBaseValue('FFFFFFFFFFFFFF', 'HEX')
  assert.equal(parseBaseValue(formatBaseValue(precise, 'DEC'), 'DEC'), precise)
  assert.equal(formatBaseValue(1e-12, 'DEC'), '1e-12')
  for (const [expr, base] of [['2', 'BIN'], ['8', 'OCT'], ['1 0', 'BIN'], ['(F', 'HEX'], ['10%0', 'HEX'], ['1e999', 'DEC'], ['9007199254740993+.5', 'DEC']]) invalid(expr, false, base)
  assert.equal(parseBaseValue('1 2', 'DEC'), null)
  assert.equal(parseBaseValue('1'.repeat(513), 'HEX'), null)
  assert.equal(isValidDigitForBase('F1', 'HEX'), false)
})
