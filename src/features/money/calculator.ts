export const MAX_EXPRESSION_LENGTH = 512
const MAX_TOKENS = 256
const MAX_DEPTH = 32
export type BinaryBase = 'BIN' | 'DEC' | 'OCT' | 'HEX'
const radix = { BIN: 2, DEC: 10, OCT: 8, HEX: 16 }
const digits = { BIN: /^[01]+$/, OCT: /^[0-7]+$/, HEX: /^[0-9a-f]+$/i, DEC: /^\d+$/ }
type Value = number | bigint
type Evaluation<T> = { result: T; error: null } | { result: null; error: string }

function fail(message = 'Invalid expression'): never { throw new Error(message) }
function finite(value: number) { return Number.isFinite(value) ? value : fail('Result is not finite. Check the operands.') }

export function isValidDigitForBase(key: string, base: BinaryBase) { return key.length === 1 && digits[base].test(key) }

export function parseBaseValue(text: string, base: BinaryBase): Value | null {
  if (!text || text.length > MAX_EXPRESSION_LENGTH) return null
  const value = text.trim(), raw = value.replace(/^[+-]/, '')
  if (digits[base].test(raw)) {
    const integer = BigInt(({ BIN: '0b', OCT: '0o', HEX: '0x', DEC: '' })[base] + raw)
    return value.startsWith('-') ? -integer : integer
  }
  if (base !== 'DEC' || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value)) return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

export function formatBaseValue(value: Value, base: BinaryBase) {
  return base === 'DEC' ? value.toString() : value.toString(radix[base]).toUpperCase()
}

function scientific(name: string, value: number, degrees: boolean): number {
  const angle = degrees ? (value % 360) * (Math.PI / 180) : value
  const scale = degrees ? 180 / Math.PI : 1
  switch (name) {
    case 'sin': return Math.sin(angle)
    case 'cos': return Math.cos(angle)
    case 'tan': return Math.abs(angle % Math.PI) === Math.PI / 2 ? fail('Tangent is undefined at this angle.') : Math.tan(angle)
    case 'asin': return Math.asin(value) * scale
    case 'acos': return Math.acos(value) * scale
    case 'atan': return Math.atan(value) * scale
    case 'sqrt': return Math.sqrt(value)
    case 'ln': return Math.log(value)
    case 'log': return Math.log10(value)
    case 'abs': return Math.abs(value)
    case 'floor': return Math.floor(value)
    case 'ceil': return Math.ceil(value)
    case 'round': return Math.round(value)
    case 'fact': {
      if (!Number.isInteger(value) || value < 0 || value > 170) fail('Factorial requires a whole number from 0 to 170.')
      let result = 1
      for (let i = 2; i <= value; i++) result *= i
      return result
    }
    default: return fail('Unknown calculator function.')
  }
}

function arithmetic(a: Value, op: string, b: Value, base?: BinaryBase): Value {
  if ((op === '/' || op === '%') && (b === 0 || b === BigInt(0))) fail('Division by zero.')
  if (typeof a === 'bigint' && typeof b === 'bigint') {
    if (op === '+') return a + b
    if (op === '-') return a - b
    if (op === '*') return a * b
    if (op === '%') return a % b
    if (op === '/' && (base !== 'DEC' || a % b === BigInt(0))) return a / b
  }
  if ((typeof a === 'bigint' && !Number.isSafeInteger(Number(a))) || (typeof b === 'bigint' && !Number.isSafeInteger(Number(b)))) fail('Fraction exceeds numeric precision.')
  const x = Number(a), y = Number(b)
  switch (op) {
    case '+': return finite(x + y)
    case '-': return finite(x - y)
    case '*': return finite(x * y)
    case '/': return finite(x / y)
    case '%': return finite(x % y)
    case '^': return finite(x ** y)
    default: return fail()
  }
}

export function evaluateExpression(source: string, degrees?: boolean): Evaluation<number>
export function evaluateExpression(source: string, degrees: boolean, base: BinaryBase): Evaluation<Value>
export function evaluateExpression(source: string, degrees = false, base?: BinaryBase): Evaluation<Value> {
  try {
    if (typeof source !== 'string' || source.length > MAX_EXPRESSION_LENGTH) fail('Expression exceeds the 512-character limit.')
    const lexer = base && base !== 'DEC' ? /\s+|[0-9a-f]+|[()+\-*/%\u00d7\u00f7\u2212]/iy :
      /\s+|(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?|[a-z]+|\*\*|[()+\-*/%^!\u03c0\u221a\u00d7\u00f7\u2212]/iy
    const tokens: string[] = []
    while (lexer.lastIndex < source.length) {
      const match = lexer.exec(source)
      if (!match) fail('Unsupported character.')
      const token = match[0].toLowerCase()
      if (!token.trim()) continue
      tokens.push(token === '**' ? '^' : token === '\u00d7' ? '*' : token === '\u00f7' ? '/' : token === '\u2212' ? '-' : token)
      if (tokens.length > MAX_TOKENS) fail('Expression has too many terms.')
    }
    let i = 0
    // Binding powers: sums < products < leading signs < right-associative powers < postfixes.
    function parse(min: number, depth: number): Value {
      if (depth > MAX_DEPTH) fail('Expression is nested too deeply.')
      const token = tokens[i++]
      const nested = (power: number) => parse(power, depth + 1)
      let left: Value
      if (!token) return fail('An operand is missing.')
      if (token === '+' || token === '-') {
        const operand = nested(3)
        left = token === '-' ? -operand : operand
      } else if (token === '(') {
        left = nested(0)
        if (tokens[i++] !== ')') fail('A closing parenthesis is missing.')
      } else if (base) {
        left = parseBaseValue(token, base) ?? fail('Invalid number for this base.')
      } else if (/^[.\d]/.test(token)) {
        left = finite(Number(token))
      } else if (token === 'pi' || token === '\u03c0' || token === 'e') {
        left = token === 'e' ? Math.E : Math.PI
      } else if (token === '\u221a') {
        left = finite(Math.sqrt(Number(nested(5))))
      } else {
        if (!/^[a-z]+$/.test(token) || tokens[i++] !== '(') fail()
        const argument = nested(0)
        if (tokens[i++] !== ')') fail('A closing parenthesis is missing.')
        left = finite(scientific(token, Number(argument), degrees))
      }
      while (i < tokens.length) {
        const op = tokens[i]
        if (!base && min <= 5 && (op === '%' || op === '!')) {
          i++
          left = op === '%' ? Number(left) / 100 : scientific('fact', Number(left), degrees)
          continue
        }
        const power = op === '+' || op === '-' ? 1 : op === '*' || op === '/' || (base && op === '%') ? 2 : !base && op === '^' ? 4 : -1
        if (power < min) break
        i++
        left = arithmetic(left, op, nested(op === '^' ? power : power + 1), base)
      }
      return left
    }
    const result = parse(0, 0)
    if (i !== tokens.length) fail('Unexpected operand or parenthesis.')
    return { result, error: null }
  } catch (error) {
    return { result: null, error: error instanceof Error ? error.message : 'Invalid expression' }
  }
}
