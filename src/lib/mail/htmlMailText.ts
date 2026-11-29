import { Parser } from 'htmlparser2'

const hidden = new Set(['head','title','style','script','noscript','template','iframe','object','embed','svg','math','video','audio','form','button','select','textarea'])
const blocks = new Set(['address','article','aside','blockquote','caption','dd','div','dl','dt','footer','h1','h2','h3','h4','h5','h6','header','hr','li','main','ol','p','pre','section','table','tr','ul'])

// Extract text, never HTML. A tokenizer has no browser document or resource loader.
export function htmlMailText(source: string): { text: string; truncated: boolean } {
  const inputLimit = 256_000, outputLimit = 64_000
  const stack: { hidden: boolean; pre: boolean }[] = []
  const input = source.slice(0, inputLimit)
  let out = '', clipped = source.length > inputLimit, nodes = 0, consumed = 0, stopped = false
  function mark() { consumed = Math.max(consumed, parser.endIndex + 1) }
  function stop() { clipped = true; stopped = true; parser.pause() }
  function append(s: string) {
    if (stopped || !s) return
    const remaining = outputLimit - out.length
    out += s.slice(0, remaining)
    if (s.length > remaining) stop()
  }
  function line() { if (out && !out.endsWith('\n')) append('\n') }
  const parser = new Parser({
    onopentag(name, attrs, implied) {
      if (!implied) mark()
      if (++nodes > 4096 || stack.length >= 64) { stop(); return }
      const parent = stack[stack.length - 1]
      const invisible = Boolean(parent?.hidden || hidden.has(name) || attrs.hidden !== undefined || attrs['aria-hidden'] === 'true' || /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)\b/i.test(attrs.style || ''))
      stack.push({ hidden: invisible, pre: Boolean(parent?.pre || name === 'pre') })
      if (invisible) return
      if (blocks.has(name) || name === 'br') line()
      if (name === 'li') append('- ')
    },
    ontext(value) {
      mark()
      const here = stack[stack.length - 1]
      if (here?.hidden) return
      const text = value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e]/g, '')
      if (here?.pre) append(text.replace(/\r\n?/g, '\n'))
      else {
        const part = text.replace(/[\t\r\n\f \u00a0]+/g, ' ')
        append(/\s$/.test(out.slice(-1)) ? part.replace(/^ /,'') : part)
      }
    },
    oncomment: mark,
    onprocessinginstruction: mark,
    onclosetag(name, implied) {
      if (!implied) mark()
      const here = stack.pop()
      if (here?.hidden) return
      if (blocks.has(name)) line()
      else if ((name === 'td' || name === 'th') && out && !/\s$/.test(out.slice(-1))) append(' ')
    },
  }, { decodeEntities: true })
  parser.end(input)
  return { text: out.replace(/[\t ]+\n/g, '\n').trim().replace(/[\ud800-\udbff]$/, ''), truncated: clipped || !!input.slice(consumed).trim() }
}
