import type MarkdownIt from 'markdown-it'

const emojis: Record<string, string> = {
  smile: '😄', heart: '❤️', thumbsup: '👍', warning: '⚠️', check: '✅', x: '❌',
  rocket: '🚀', sparkles: '✨', fire: '🔥', info: 'ℹ️', bulb: '💡', memo: '📝',
}
const inlineTags = { '==': 'mark', '++': 'ins', '~': 'sub', '^': 'sup' } as const
const calloutKinds = new Set(['note', 'tip', 'important', 'warning', 'caution'])
const containerKinds = new Set([...calloutKinds, 'columns', 'column', 'left', 'center', 'right', 'keep'])

export function folioMarkdown(md: MarkdownIt) {
  md.inline.ruler.before('emphasis', 'folio-inline-marks', (state, silent) => {
    const start = state.pos
    const source = state.src.slice(start, state.posMax)
    const emoji = source.match(/^:([a-z0-9_+-]+):/)
    if (emoji && Object.hasOwn(emojis, emoji[1])) {
      if (!silent) state.pending += emojis[emoji[1]]
      state.pos += emoji[0].length
      return true
    }

    const match = source.match(/^(==|\+\+|\^(?!\^)|~(?!~))(?=\S)/)
    if (!match) return false
    const delimiter = match[1] as keyof typeof inlineTags
    const end = source.indexOf(delimiter, delimiter.length)
    if (end <= delimiter.length) return false
    const content = source.slice(delimiter.length, end)
    if (/\s$|[\n\\]/.test(content) || (delimiter.length === 1 && /\s/.test(content))) return false
    if (!silent) {
      const tag = inlineTags[delimiter]
      state.push('folio_mark_open', tag, 1)
      state.push('text', '', 0).content = content
      state.push('folio_mark_close', tag, -1)
    }
    state.pos = start + end + delimiter.length
    return true
  })

  md.inline.ruler.before('autolink', 'folio-safe-tags', (state, silent) => {
    if (state.src[state.pos] !== '<') return false
    const match = state.src.slice(state.pos, state.posMax)
      .match(/^<(\/?)(kbd|sup|sub|mark|details|summary|span)(?:\s+(open))?\s*>/i)
    if (!match || (match[3] && (match[1] || match[2].toLowerCase() !== 'details'))) return false
    const tag = match[2].toLowerCase()
    if (match[1]) {
      let pending = 0
      for (const token of state.tokens) {
        if (token.type !== 'html_inline') continue
        if (token.content === `<${tag}>` || token.content === `<${tag} open>`) pending++
        else if (token.content === `</${tag}>`) pending--
      }
      if (!pending) return false
    } else if (!state.src.slice(state.pos + match[0].length, state.posMax).toLowerCase().includes(`</${tag}>`)) {
      return false
    }
    if (!silent) {
      const token = state.push('html_inline', '', 0)
      token.content = `<${match[1]}${tag}${match[3] ? ' open' : ''}>`
    }
    state.pos += match[0].length
    return true
  })

  md.block.ruler.before('fence', 'folio-container', (state, start, end, silent) => {
    const line = (index: number) => state.src.slice(state.bMarks[index] + state.tShift[index], state.eMarks[index]).trim()
    const opening = line(start).match(/^:::\s+([a-z]+)\s*(.*)$/i)
    const kind = opening?.[1].toLowerCase()
    if (!kind || !containerKinds.has(kind)) return false
    let nesting = 1
    let close = start + 1
    for (; close < end; close++) {
      const marker = line(close)
      if (/^:::\s+[a-z]+/i.test(marker)) nesting++
      if (marker === ':::' && --nesting === 0) break
    }
    if (close === end) return false
    if (silent) return true
    const open = state.push('folio_container_open', 'div', 1)
    open.map = [start, close + 1]
    open.attrSet('class', `folio-container folio-container-${kind}`)
    if (calloutKinds.has(kind)) open.attrSet('aria-label', opening?.[2] || kind)
    state.md.block.tokenize(state, start + 1, close)
    state.push('folio_container_close', 'div', -1)
    state.line = close + 1
    return true
  }, { alt: ['paragraph', 'blockquote'] })

  md.block.ruler.before('paragraph', 'folio-definition-list', (state, start, end, silent) => {
    if (start + 1 >= end || state.sCount[start] - state.blkIndent >= 4) return false
    const line = (index: number) => state.src.slice(state.bMarks[index] + state.tShift[index], state.eMarks[index])
    const definition = line(start + 1).match(/^:\s+(.+)$/)
    const term = line(start)
    if (!definition || !term.trim() || /^\s*[:>#*+-]/.test(term)) return false
    if (silent) return true
    const list = state.push('dl_open', 'dl', 1)
    list.map = [start, start + 2]
    state.push('dt_open', 'dt', 1)
    const label = state.push('inline', '', 0)
    label.content = term
    label.children = []
    state.push('dt_close', 'dt', -1)
    state.push('dd_open', 'dd', 1)
    const value = state.push('inline', '', 0)
    value.content = definition[1]
    value.children = []
    state.push('dd_close', 'dd', -1)
    state.push('dl_close', 'dl', -1)
    state.line = start + 2
    return true
  })

  md.core.ruler.after('inline', 'folio-callouts', state => {
    for (let index = 0; index < state.tokens.length - 2; index++) {
      const block = state.tokens[index]
      const inline = state.tokens[index + 2]
      if (block.type !== 'blockquote_open' || state.tokens[index + 1].type !== 'paragraph_open') continue
      const first = inline.children?.[0]
      const marker = first?.type === 'text' && first.content.match(/^\[!([A-Z]+)\](?:\s+|$)/)
      if (!marker || !calloutKinds.has(marker[1].toLowerCase()) || !first) continue
      const kind = marker[1].toLowerCase()
      block.attrJoin('class', `folio-container folio-container-${kind}`)
      block.attrSet('aria-label', kind)
      first.content = first.content.slice(marker[0].length)
      if (!first.content && inline.children?.[1]?.type === 'softbreak') inline.children.splice(0, 2)
    }
  })
}
