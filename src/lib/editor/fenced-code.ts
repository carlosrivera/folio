import { syntaxTree } from '@codemirror/language'
import type { Range } from '@codemirror/state'
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from '@codemirror/view'
import { highlightCode } from '../code'
import { isChartFence } from '../charts'

type Segment = { from: number; to: number }

function paintCode(
  view: EditorView,
  ranges: Range<Decoration>[],
  language: string,
  segments: Segment[],
) {
  if (!segments.length || !language) return
  const source = segments.map(({ from, to }) => view.state.sliceDoc(from, to)).join('')
  const html = highlightCode(source, language)
  if (!html) return

  // Both the highlighter's markup and its escapes are internal. Decode the
  // marked text before mapping offsets so astral characters and HTML entities
  // align with CodeMirror's UTF-16 document positions.
  const template = document.createElement('template')
  template.innerHTML = html
  let segmentIndex = 0
  let position = segments[0].from
  function walk(node: Node, classes: string[]) {
    if (node.nodeType === Node.TEXT_NODE) {
      let remaining = node.textContent?.length ?? 0
      while (remaining > 0 && segmentIndex < segments.length) {
        const { to } = segments[segmentIndex]
        const length = Math.min(remaining, to - position)
        if (length > 0 && classes.length) {
          ranges.push(Decoration.mark({ class: classes.join(' ') }).range(position, position + length))
        }
        position += length
        remaining -= length
        if (position === to) {
          segmentIndex++
          position = segments[segmentIndex]?.from ?? to
        }
      }
      return
    }
    const own = node instanceof Element
      ? Array.from(node.classList).filter(name => name.startsWith('hljs-'))
      : []
    for (const child of node.childNodes) walk(child, own.length ? [...classes, ...own] : classes)
  }
  walk(template.content, [])
}

function decorate(view: EditorView): DecorationSet {
  const ranges: Range<Decoration>[] = []
  const state = view.state
  const visible = view.visibleRanges
  const from = visible[0]?.from ?? 0
  const to = visible.at(-1)?.to ?? state.doc.length
  syntaxTree(state).iterate({
    from, to,
    enter(node) {
      if (node.name !== 'FencedCode') return
      const info = node.node.getChild('CodeInfo')
      const infoText = info ? state.sliceDoc(info.from, info.to).trim() : ''
      const segments = node.node.getChildren('CodeText')
      if (isChartFence(infoText)) {
        for (const segment of segments) {
          const line = state.sliceDoc(segment.from, segment.to)
          for (const match of line.matchAll(/"[^"]*"|(?<=[,;\t|])-?\d+(?:[.,]\d+)?%?/g)) {
            const className = match[0].startsWith('"') ? 'hljs-string' : 'hljs-number'
            ranges.push(Decoration.mark({ class: className }).range(segment.from + match.index, segment.from + match.index + match[0].length))
          }
        }
      } else {
        paintCode(view, ranges, infoText.split(/[\s{]/)[0].replace(/^diff-/, ''), segments)
      }
      return false
    },
  })

  if (from < 8_192 && state.doc.line(1).text.trim() === '---') {
    for (let line = 2; line <= Math.min(150, state.doc.lines); line++) {
      const current = state.doc.line(line)
      if (/^(?:---|\.\.\.)\s*$/.test(current.text)) {
        const first = state.doc.line(2)
        paintCode(view, ranges, 'yaml', [{ from: first.from, to: current.from }])
        break
      }
    }
  }
  return Decoration.set(ranges, true)
}

export const fencedCodeHighlighting = ViewPlugin.fromClass(class {
  decorations: DecorationSet
  constructor(view: EditorView) {
    this.decorations = decorate(view)
  }
  update(update: ViewUpdate) {
    if (update.docChanged || update.viewportChanged || syntaxTree(update.startState) !== syntaxTree(update.state)) {
      this.decorations = decorate(update.view)
    }
  }
}, { decorations: plugin => plugin.decorations })
