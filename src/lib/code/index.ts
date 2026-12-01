import engine from './grammars.js'

export const codeLanguages = engine.listLanguages()
const cache = new Map<string, string>()
const CACHE_ENTRIES = 128
const CACHE_BLOCK_LENGTH = 4_096

export function highlightCode(code: string, language: string): string {
  const name = language.toLowerCase()
  if (!name || !engine.getLanguage(name)) return ''
  const key = code.length <= CACHE_BLOCK_LENGTH ? `${name}\0${code}` : null
  if (key !== null) {
    const cached = cache.get(key)
    if (cached !== undefined) return cached
  }

  const highlighted = engine.highlight(code, { language: name, ignoreIllegals: true }).value
  if (key !== null) {
    if (cache.size >= CACHE_ENTRIES) cache.delete(cache.keys().next().value!)
    cache.set(key, highlighted)
  }
  return highlighted
}

function lineRanges(absolute: string): [first: number, last: number][] {
  return absolute.split(',').flatMap(range => {
    const match = range.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/)
    if (!match) return []
    const first = Number(match[1])
    const last = Number(match[2] ?? first)
    return first && last >= first ? [[first, last]] : []
  })
}

function splitHighlightLines(html: string): string[] {
  const spans: string[] = []
  const lines: string[] = []
  let start = 0
  let line = ''
  for (const match of html.matchAll(/<span[^>]*>|<\/span>|\n/g)) {
    const [token] = match
    line += html.slice(start, match.index)
    start = match.index + token.length
    if (token === '\n') {
      lines.push(line + '</span>'.repeat(spans.length))
      line = spans.join('')
    } else {
      if (token === '</span>') spans.pop()
      else spans.push(token)
      line += token
    }
  }
  lines.push(line + html.slice(start))
  return lines
}

/** Returns a decorated fence, or null when the default Markdown fence applies. */
export function renderCodeFence(source: string, info: string, escapeHtml: (text: string) => string): string | null {
  const match = info.trim().match(/^([^\s{]+)(.*)$/)
  if (!match) return null
  const language = match[1].toLowerCase()
  const options = match[2]
  const diff = language.startsWith('diff-') && language.length > 5
  const title = options.match(/\btitle\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s{]+))/)
  const start = Number(options.match(/(?:^|\s)start=(\d+)\b/)?.[1] ?? 1)
  const numbers = /(?:^|\s)(?:numbers|showLineNumbers)(?:\s|$)/.test(options) || /(?:^|\s)start=\d+/.test(options)
  const highlight = lineRanges(options.match(/(?:^|\s)\{([^{}]+)\}/)?.[1] ?? '')
  const inserted = lineRanges(options.match(/\bins=\{([^{}]+)\}/)?.[1] ?? '')
  const deleted = lineRanges(options.match(/\bdel=\{([^{}]+)\}/)?.[1] ?? '')
  if (!(diff || title || numbers || highlight.length || inserted.length || deleted.length)) return null

  const codeLanguage = diff ? language.slice(5) : language
  const lines = source.split('\n')
  const trailingNewline = lines.at(-1) === ''
  if (trailingNewline) lines.pop()
  const signs = diff ? lines.map(line => line.match(/^[ +-]/)?.[0] ?? '') : []
  const code = diff ? lines.map((line, index) => line.slice(signs[index].length)).join('\n') : lines.join('\n')
  const rendered = splitHighlightLines(highlightCode(code, codeLanguage) || escapeHtml(code))
  const isIn = (ranges: [number, number][], line: number) => ranges.some(([first, last]) => line >= first && line <= last)
  const rows = rendered.map((line, index) => {
    const ordinal = index + 1
    const classes = ['folio-code-line']
    if (isIn(highlight, ordinal)) classes.push('folio-code-marked')
    if (signs[index] === '+' || isIn(inserted, ordinal)) classes.push('folio-code-inserted')
    if (signs[index] === '-' || isIn(deleted, ordinal)) classes.push('folio-code-deleted')
    const number = numbers ? ` data-line="${start + index}"` : ''
    return `<span class="${classes.join(' ')}"${number}>${signs[index] ?? ''}${line}</span>`
  }).join('\n')
  const label = title ? `<figcaption>${escapeHtml(title[1] ?? title[2] ?? title[3])}</figcaption>` : ''
  return `<figure class="folio-code-frame">${label}<pre><code class="language-${escapeHtml(language)}">${rows}${trailingNewline ? '\n' : ''}</code></pre></figure>\n`
}
