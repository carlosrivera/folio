import { Language, defineLanguageFacet, foldNodeProp, foldService, languageDataProp, syntaxTree } from '@codemirror/language'
import { EditorSelection } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { NodeType, Parser, Tree, type Input, type PartialParse } from '@lezer/common'
import { styleTags, tags } from '@lezer/highlight'
import { tokenizeMarkdown } from '../document'
import { MarkdownIt } from '../markdown/grammar.js'

type Span = { name: string; from: number; to: number; children: Span[] }
const span = (name: string, from: number, to: number, children: Span[] = []): Span => ({ name, from, to, children })
const data = defineLanguageFacet({ closeBrackets: { brackets: ['(', '[', '{', "'", '"', '`'] } })
const names = [
  'Document', 'Paragraph', 'Blockquote', 'BulletList', 'OrderedList', 'ListItem', 'CodeBlock',
  'FencedCode', 'CodeMark', 'CodeInfo', 'CodeText', 'Table', 'Container', 'Footnote',
  'Heading1', 'Heading2', 'Heading3', 'Heading4', 'Heading5', 'Heading6', 'HeaderMark',
  'Strong', 'Emphasis', 'InlineCode', 'Link', 'Image', 'Math', 'Task', 'QuoteMark', 'ListMark',
]
const blockNames: Record<string, string> = {
  paragraph_open: 'Paragraph', bullet_list_open: 'BulletList', ordered_list_open: 'OrderedList',
  list_item_open: 'ListItem', blockquote_open: 'Blockquote', table_open: 'Table',
  folio_container_open: 'Container', footnote_open: 'Footnote',
}
const nodeProps = [
  styleTags({
    Heading1: tags.heading1, Heading2: tags.heading2, Heading3: tags.heading3,
    'Heading4 Heading5 Heading6': tags.heading, HeaderMark: tags.processingInstruction,
    Strong: tags.strong, Emphasis: tags.emphasis, 'InlineCode CodeText CodeMark CodeInfo Math': tags.monospace,
    Link: tags.link, Image: tags.link, 'Task ListMark': tags.list, QuoteMark: tags.quote,
  }),
  foldNodeProp.add({
    'FencedCode CodeBlock Table Container Blockquote ListItem': (node, state) => {
      const line = state.doc.lineAt(node.from)
      return node.to > line.to ? { from: line.to, to: node.to } : null
    },
  }),
]
const types = new Map(names.map((name, id) => [name, NodeType.define({
  id, name, top: id === 0, props: id === 0 ? [...nodeProps, [languageDataProp, data]] : nodeProps,
})]))
const inlineParser = new MarkdownIt()

function closingDelimiter(text: string, start: number, open: '[' | '('): number {
  const close = open === '[' ? ']' : ')'
  let depth = 0
  for (let cursor = start; cursor < text.length; cursor++) {
    if (text[cursor] === '\\') cursor++
    else if (text[cursor] === open) depth++
    else if (text[cursor] === close && --depth === 0) return cursor
    else if (open === '(' && (text[cursor] === '<' || text[cursor] === '"')) {
      const end = text.indexOf(text[cursor] === '<' ? '>' : '"', cursor + 1)
      if (end >= 0) cursor = end
    }
  }
  return -1
}

/** Project addressable source spans into the Folio Markdown token tree. */
export function parseEditorMarkdown(source: string) {
  const lines = source.split('\n')
  const offsets = [0]
  for (const line of lines) offsets.push(offsets.at(-1)! + line.length + 1)
  const frontmatter = source.match(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/)?.[0] ?? ''
  const lineOffset = (frontmatter.match(/\n/g) ?? []).length
  const environment = {}
  const tokens = tokenizeMarkdown(source.slice(frontmatter.length), environment)
  const root = span('Document', 0, source.length)
  const stack: { block: Span; closing: string }[] = [{ block: root, closing: '' }]
  const lineSpan = (first: number, last: number) => ({
    from: offsets[Math.min(first, lines.length)] ?? source.length,
    to: Math.min(source.length, (offsets[Math.min(last, lines.length)] ?? source.length + 1) - 1),
  })

  for (const token of tokens) {
    if (token.type === stack.at(-1)?.closing) {
      stack.pop()
      continue
    }
    if (!token.map) continue
    const first = token.map[0] + lineOffset
    const last = token.map[1] + lineOffset
    const { from, to } = lineSpan(first, last)
    if (to < from) continue
    const parent = stack.at(-1)!.block
    if (token.type === 'fence') {
      const opening = lines[first].match(/^([\s>]*)(`{3,}|~{3,})(.*)$/)
      if (!opening) continue
      const markerStart = from + opening[1].length
      const markerEnd = markerStart + opening[2].length
      const children = [span('CodeMark', markerStart, markerEnd)]
      if (opening[3].trim()) children.push(span('CodeInfo', markerEnd, offsets[first + 1] - 1))
      let endLine = last
      const closing = lines[last - 1]?.match(/^([\s>]*)(`{3,}|~{3,})\s*$/)
      if (last > first + 1 && closing && closing[2][0] === opening[2][0] && closing[2].length >= opening[2].length) endLine--
      for (let line = first + 1; line < endLine; line++) {
        const prefix = lines[line].match(/^(?:\s*> ?)+/)?.[0] ?? ''
        const end = Math.min(to, offsets[line + 1])
        if (end > offsets[line] + prefix.length) children.push(span('CodeText', offsets[line] + prefix.length, end))
      }
      if (closing && endLine < last) {
        const start = offsets[last - 1] + closing[1].length
        children.push(span('CodeMark', start, start + closing[2].length))
      }
      parent.children.push(span('FencedCode', markerStart, to, children))
      continue
    }
    if (token.type === 'code_block') {
      parent.children.push(span('CodeBlock', from, to))
      continue
    }
    const name = token.type === 'heading_open' ? `Heading${token.tag.slice(1)}` : blockNames[token.type]
    if (name) {
      const block = span(name, from, to)
      parent.children.push(block)
      stack.push({ block, closing: token.type.replace(/_open$/, '_close') })
      continue
    }
    if (token.type !== 'inline') continue

    for (let line = first; line < last; line++) {
      const value = lines[line]
      const start = offsets[line]
      const code = [...value.matchAll(/(`+)(.*?)\1/g)]
      const protectedAt = (offset: number) => code.some(match => offset >= match.index && offset < match.index + match[0].length)
      code.forEach(match => parent.children.push(span('InlineCode', start + match.index, start + match.index + match[0].length)))
      const marker = value.match(/^\s*(#{1,6}|>+|(?:[-+*]|\d+[.)])(?=\s))/)
      if (marker) {
        const type = marker[1][0] === '#' ? 'HeaderMark' : marker[1][0] === '>' ? 'QuoteMark' : 'ListMark'
        parent.children.push(span(type, start, start + marker[0].length))
      }
      for (const match of value.matchAll(/(\*\*|__)(\S.*?\S|\S)\1|(\*|_)([^\s*_]+)\3|\$[^$\n]+\$/g)) {
        if (!protectedAt(match.index)) parent.children.push(span(match[1] ? 'Strong' : match[3] ? 'Emphasis' : 'Math', start + match.index, start + match.index + match[0].length))
      }
      const links: Span[] = []
      for (const match of value.matchAll(/!?\[/g)) {
        if (protectedAt(match.index) || value[match.index - 1] === '\\') continue
        const label = closingDelimiter(value, match.index + match[0].length - 1, '[')
        if (label < 0) continue
        const suffix = value[label + 1]
        const end = suffix === '(' || suffix === '[' ? closingDelimiter(value, label + 1, suffix) : label
        if (end < 0) continue
        const markup = value.slice(match.index, end + 1)
        const child = inlineParser.parseInline(markup, environment)[0]?.children?.find(token => token.type === 'image' || token.type === 'link_open')
        if (!child) continue
        const node = span(child.type === 'image' ? 'Image' : 'Link', start + match.index, start + end + 1)
        const enclosing = links.find(link => link.from < node.from && link.to >= node.to)
        ;(enclosing?.children ?? links).push(node)
      }
      parent.children.push(...links)
    }
  }

  function tree(node: Span) {
    const children: Tree[] = []
    const positions: number[] = []
    let end = node.from
    for (const child of node.children.sort((a, b) => a.from - b.from || b.to - a.to)) {
      if (child.from < end || child.to > node.to) continue
      children.push(tree(child))
      positions.push(child.from - node.from)
      end = child.to
    }
    return new Tree(types.get(node.name)!, children, positions, node.to - node.from)
  }
  return { tree: tree(root), environment }
}

class FolioParser extends Parser {
  createParse(input: Input): PartialParse {
    let limit: number | null = null
    let parsed = 0
    return {
      get parsedPos() { return parsed },
      get stoppedAt() { return limit },
      stopAt(position) { limit = position },
      advance() {
        parsed = limit ?? input.length
        return parseEditorMarkdown(input.read(0, parsed)).tree
      },
    }
  }
}

export const folioLanguage = new Language(data, new FolioParser(), [
  foldService.of((state, from, to) => {
    let level = 0
    let end = state.doc.length
    syntaxTree(state).iterate({ from, enter(node) {
      if (!node.name.startsWith('Heading')) return
      const next = Number(node.name.slice(-1))
      if (node.from === from) level = next
      else if (level && next <= level) end = Math.min(end, node.from - 1)
    } })
    return level && end > to ? { from: to, to: end } : null
  }),
], 'Folio Markdown')

export function continueMarkdown(view: EditorView): boolean {
  const { state } = view
  const { head, empty } = state.selection.main
  if (!empty || state.selection.ranges.length !== 1) return false
  const line = state.doc.lineAt(head)
  let node = syntaxTree(state).resolveInner(head, -1)
  while (node.parent && !['ListItem', 'Blockquote', 'FencedCode', 'CodeBlock'].includes(node.name)) node = node.parent
  if (node.name !== 'ListItem' && node.name !== 'Blockquote') return false
  const marker = line.text.match(/^(\s*(?:> ?)*)(?:([-+*]|\d+[.)])([ \t]+))?(.*)$/)
  if (!marker) return false
  const [, prefix, list, gap, content] = marker
  if (!list && !prefix.includes('>')) return false
  if (!content.trim() && head === line.to) {
    view.dispatch({ changes: { from: line.from, to: line.to, insert: '' }, selection: EditorSelection.cursor(line.from) })
  } else {
    const number = list?.match(/^(\d+)([.)])$/)
    const next = number ? String(Number(number[1]) + 1) + number[2] : list
    const text = '\n' + prefix + (next ? next + gap : '')
    view.dispatch({ changes: { from: head, insert: text }, selection: EditorSelection.cursor(head + text.length), scrollIntoView: true, userEvent: 'input' })
  }
  return true
}
