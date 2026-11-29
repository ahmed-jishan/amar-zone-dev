import type { ReactNode } from 'react'
import { noteWebUrl } from '../types'

// Only these Markdown tokens become elements. All note-supplied content stays in text children.
function inline(text: string) {
  return text.split(/(`[^`]+`|\*\*\*[^*]+\*\*\*|\*\*[^*]+\*\*|\*[^*]+\*|\[\[[^\[\]]+\]\]|\[[^\[\]]+\]\([^()\s]+\))/g).map((part, i) => {
    if (i % 2 === 0) return part
    if (part.startsWith('`')) return <code key={i}>{part.slice(1, -1)}</code>
    if (part.startsWith('***')) return <strong key={i}><em>{part.slice(3, -3)}</em></strong>
    if (part.startsWith('**')) return <strong key={i}>{part.slice(2, -2)}</strong>
    if (part.startsWith('*')) return <em key={i}>{part.slice(1, -1)}</em>
    if (part.startsWith('[[')) return <span className="hm-wiki-link" key={i}>{part.slice(2, -2)}</span>
    const split = part.indexOf('](')
    const url = noteWebUrl(part.slice(split + 2, -1))
    return url ? <a key={i} href={url} target="_blank" rel="noopener noreferrer">{part.slice(1, split)}</a> : part
  })
}

export default function NoteBody({ text }: { text: string }) {
  const lines = text.split(/\r?\n/)
  const blocks: ReactNode[] = []
  for (let i = 0; i < lines.length;) {
    const key = i
    const line = lines[i++]
    if (line.startsWith('```')) {
      const start = i
      while (i < lines.length && !lines[i].startsWith('```')) i++
      blocks.push(<pre key={key}><code>{lines.slice(start, i).join('\n')}</code></pre>)
      if (i < lines.length) i++
    } else if (/^#{1,3} /.test(line)) {
      const Tag = (['h1', 'h2', 'h3'] as const)[line.indexOf(' ') - 1]
      blocks.push(<Tag key={key}>{inline(line.slice(line.indexOf(' ') + 1))}</Tag>)
    } else if (/^(?:- |\d+\. )/.test(line)) {
      const ordered = !line.startsWith('- ')
      const marker = ordered ? /^\d+\. / : /^- /
      const items = [line]
      while (i < lines.length && marker.test(lines[i])) items.push(lines[i++])
      const children = items.map((item, j) => {
        const body = item.replace(marker, '')
        return <li key={j}>{/^\[[ x]\] /.test(body)
          ? <><input type="checkbox" disabled checked={body.startsWith('[x]')} /> {inline(body.slice(4))}</> : inline(body)}</li>
      })
      blocks.push(ordered ? <ol key={key} start={parseInt(line, 10)}>{children}</ol> : <ul key={key}>{children}</ul>)
    } else if (line === '---') blocks.push(<hr key={key} />)
    else blocks.push(line ? <div key={key}>{inline(line)}</div> : <br key={key} />)
  }
  return <div className="hm-md-preview" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{blocks}</div>
}
