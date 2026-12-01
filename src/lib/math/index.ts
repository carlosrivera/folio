import { compileTex, MathNode, ParseError, TextNode, type Macros, type MathChild } from './tex-grammar.js'

// MathML Core accepts mathvariant="normal" on identifiers. For other math
// alphabets use Unicode mathematical characters so Chromium draws the variant.
const alphabets: Record<string, [upper: number, lower: number, digits?: number]> = {
  bold: [0x1d400, 0x1d41a, 0x1d7ce],
  italic: [0x1d434, 0x1d44e],
  'bold-italic': [0x1d468, 0x1d482],
  script: [0x1d49c, 0x1d4b6],
  fraktur: [0x1d504, 0x1d51e],
  'double-struck': [0x1d538, 0x1d552, 0x1d7d8],
  'sans-serif': [0x1d5a0, 0x1d5ba, 0x1d7e2],
  'bold-sans-serif': [0x1d5d4, 0x1d5ee, 0x1d7ec],
  'sans-serif-italic': [0x1d608, 0x1d622],
  'sans-serif-bold-italic': [0x1d63c, 0x1d656, 0x1d7ec],
  monospace: [0x1d670, 0x1d68a, 0x1d7f6],
}
const alphabetExceptions: Record<number, string> = {
  0x1d455: 'ℎ', 0x1d49d: 'ℬ', 0x1d4a0: 'ℰ', 0x1d4a1: 'ℱ', 0x1d4a3: 'ℋ', 0x1d4a4: 'ℐ',
  0x1d4a7: 'ℒ', 0x1d4a8: 'ℳ', 0x1d4ad: 'ℛ', 0x1d4ba: 'ℯ', 0x1d4bc: 'ℊ', 0x1d4c4: 'ℴ',
  0x1d506: 'ℭ', 0x1d50b: 'ℌ', 0x1d50c: 'ℑ', 0x1d515: 'ℜ', 0x1d51d: 'ℨ',
  0x1d53a: 'ℂ', 0x1d53f: 'ℍ', 0x1d545: 'ℕ', 0x1d547: 'ℙ', 0x1d548: 'ℚ', 0x1d549: 'ℝ', 0x1d551: 'ℤ',
}
const greekAlphabets: Record<string, number> = {
  bold: 0x1d6a8,
  italic: 0x1d6e2,
  'bold-italic': 0x1d71c,
  'bold-sans-serif': 0x1d756,
  'sans-serif-bold-italic': 0x1d790,
}
const greekLetters = 'ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡϴΣΤΥΦΧΨΩ∇αβγδεζηθικλμνξοπρςστυφχψω∂ϵϑϰϕϱϖ'

// These symbols were stored in a KaTeX font's private-use area. The bundled
// font uses Unicode counterparts and variation selectors for those forms.
const legacyGlyphs: Record<string, string> = {
  '\ue006': '∤', '\ue007': '∦', '\ue00c': '≨︀', '\ue00d': '≩︀', '\ue00e': '≧̸',
  '\ue00f': '⩾̸', '\ue010': '⩽̸', '\ue011': '≦̸', '\ue016': '⫅̸', '\ue017': '⫋︀',
  '\ue018': '⫆̸', '\ue019': '⫌︀', '\ue01a': '⊊︀', '\ue01b': '⊋︀',
  '\ue020': '̸', '\ue131': 'ı', '\ue237': 'ȷ',
}

function mathLetter(letter: string, variant: string, alphabet: [number, number, number?]): string {
  const code = letter.codePointAt(0)!
  const [upper, lower, digits] = alphabet
  let mapped: number | undefined
  if (code >= 65 && code <= 90) mapped = upper + code - 65
  else if (code >= 97 && code <= 122) mapped = lower + code - 97
  else if (digits && code >= 48 && code <= 57) mapped = digits + code - 48
  else {
    const greekIndex = greekLetters.indexOf(letter)
    if (greekAlphabets[variant] && greekIndex >= 0) mapped = greekAlphabets[variant] + greekIndex
    else if (variant === 'italic' && code === 0x131) mapped = 0x1d6a4
    else if (variant === 'italic' && code === 0x237) mapped = 0x1d6a5
  }
  return mapped ? alphabetExceptions[mapped] ?? String.fromCodePoint(mapped) : letter
}

function adaptTable(table: MathNode) {
  const alignment = table.attributes.columnalign?.split(/\s+/) ?? []
  const columnLines = table.attributes.columnlines?.split(/\s+/) ?? []
  const rowLines = table.attributes.rowlines?.split(/\s+/) ?? []
  if (!alignment.length && !columnLines.length && !rowLines.length) return

  table.children.forEach((row, rowIndex) => {
    if (!(row instanceof MathNode) || row.type !== 'mtr') return
    // Tag cells flank the equation. Column alignment applies to its terms.
    const firstTerm = row.children.findIndex(cell => !(cell instanceof MathNode) || !cell.classes.length)
    row.children.forEach((cell, cellIndex) => {
      if (!(cell instanceof MathNode) || cell.type !== 'mtd') return
      const columnIndex = cellIndex - firstTerm
      const align = alignment[columnIndex]
      const right = columnLines[columnIndex]
      const bottom = rowLines[rowIndex]
      const style = [
        cell.attributes.style,
        ['left', 'center', 'right'].includes(align) && `text-align:${align}`,
        ['solid', 'dashed'].includes(right) && `border-right:thin ${right} currentColor`,
        ['solid', 'dashed'].includes(bottom) && `border-bottom:thin ${bottom} currentColor`,
      ].filter(Boolean).join(';')
      if (style) cell.attributes.style = style
    })
  })
}

function normalizeMath(node: MathChild) {
  if (node instanceof TextNode) {
    node.text = node.text.replace(/[\ue000-\uf8ff]/g, letter => legacyGlyphs[letter] ?? letter)
    return
  }
  if (node instanceof MathNode) {
    // Keep the source annotation exactly as written.
    if (node.type === 'annotation') return

    const variant = node.attributes.mathvariant
    if (variant && variant !== 'normal' && alphabets[variant]) {
      if (node.type === 'mtext') {
        node.classes.push(`folio-math-text-${variant}`)
        delete node.attributes.mathvariant
      } else {
        for (const child of node.children) {
          if (child instanceof TextNode) {
            child.text = Array.from(child.text, letter => mathLetter(letter, variant, alphabets[variant])).join('')
          }
        }
        if (node.type === 'mi') node.attributes.mathvariant = 'normal'
        else delete node.attributes.mathvariant
      }
    }

    // Chromium supports MathML Core. Render older enclosure notations with
    // CSS so they still draw visibly when the formula is printed.
    if (node.type === 'menclose') {
      node.type = 'mrow'
      node.attributes['data-notation'] = node.attributes.notation
      delete node.attributes.notation
    }
    if (node.type === 'mtable') adaptTable(node)

    // MathML Core has no automatic line breaking. A TeX line break is an
    // explicit row, with an optional extra gap above the next row.
    if (node.type === 'mrow' && node.children.some(isLineBreak)) {
      const rows: MathNode[] = []
      let cells: MathChild[] = []
      let gap = ''
      const addRow = () => {
        const cell = new MathNode('mtd', cells)
        if (gap) cell.attributes.style = `padding-top:${gap}`
        rows.push(new MathNode('mtr', [cell]))
      }
      for (const child of node.children) {
        if (isLineBreak(child)) {
          addRow()
          cells = []
          gap = child.attributes.height ?? ''
        } else cells.push(child)
      }
      addRow()
      node.type = 'mtable'
      node.children = rows
    }
  }

  if ('children' in node) {
    for (const child of node.children) normalizeMath(child)
  }
}

function isLineBreak(node: MathChild): node is MathNode {
  return node instanceof MathNode && node.type === 'mspace' && node.attributes.linebreak === 'newline'
}

const htmlEntities: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
const escapeHtml = (source: string) => source.replace(/[&<>"']/g, char => htmlEntities[char])

/** Compiles a TeX expression to accessible, self-contained MathML. */
export function renderMath(source: string, display = false, macros: Macros = {}, throwOnError = false): string {
  const classes = display ? 'folio-math folio-math-display' : 'folio-math'
  let math: string
  try {
    const node = compileTex(source, display, throwOnError, macros)
    normalizeMath(node)
    math = node.toMarkup()
  } catch (error) {
    if (throwOnError || !(error instanceof ParseError || error instanceof RangeError)) throw error
    math = `<span class="folio-math-error" title="${escapeHtml(error.message)}">${escapeHtml(source)}</span>`
  }
  const expression = `<span class="${classes}">${math}</span>`
  return display ? `<p class="folio-math-block">${expression}</p>\n` : expression
}
