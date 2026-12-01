import { describe, expect, it } from 'vitest'
import { parseDocument } from '../document'
import { renderMath } from './index'

describe('Folio TeX rendering', () => {
  it('emits a single accessible tree with the original expression', () => {
    const source = String.raw`\sum_{i=1}^n \sqrt[3]{\frac{a_i}{b}} < x`
    const html = renderMath(source, true)
    expect(html.match(/<math\b/g)).toHaveLength(1)
    expect(html).toContain('display="block"')
    expect(html).toContain('<munderover>')
    expect(html).toContain('<mroot>')
    expect(html).toContain('<mfrac>')
    expect(html).toContain('<annotation encoding="application/x-tex">' + source.replace('<', '&lt;') + '</annotation>')
  })

  it('draws older TeX extensions and math alphabets with native math', () => {
    const source = String.raw`\begin{CD} A @>f>> B \\ @VVgV @VVhV \\ C @>>k> D \end{CD}
      \phase{30^\circ} \blueA{\mathbb{R}} \textbf{¡Año!}`
    const html = renderMath(source, true, {}, true)
    expect(html).toContain('<mtable')
    expect(html).toContain('data-notation="phasorangle"')
    expect(html).toMatch(/mathcolor="#[0-9a-fA-F]{6}"/)
    expect(html).toContain('ℝ')
    expect(html).toContain('folio-math-text-bold">¡A</mtext>')
    expect(html).toContain('<mover accent="true">')
  })

  it('keeps TeX macros global within the Markdown document where they were defined', () => {
    const html = parseDocument(String.raw`$\gdef\foliovalue{42}$ then $\foliovalue$`).html
    expect(html).toContain('<mn>42</mn>')
    expect(parseDocument(String.raw`$\foliovalue$`).html).not.toContain('<mn>42</mn>')
  })

  it('preserves explicit line breaks as MathML rows', () => {
    expect(renderMath(String.raw`a\\[1em]b`)).toContain('<mtable><mtr><mtd><mi>a</mi>')
    expect(renderMath(String.raw`a\\[1em]b`)).toContain('padding-top:1em')
  })

  it('prints AMS equation numbers, explicit tags, and array rules', () => {
    const labelled = renderMath(String.raw`\begin{align} a &= b \\ c &= d \tag{Á} \end{align}`, true, {}, true)
    expect(labelled).toMatch(/mml-eqn-num[\s\S]+<mtext>\(1\)<\/mtext>/)
    expect(labelled).toMatch(/mml-eqn-num[\s\S]+(?:Á|A<\/mtext>)/)
    const table = renderMath(String.raw`\begin{array}{l|r} a & b \\ \hline c & d \end{array}`, true, {}, true)
    expect(table).toContain('text-align:left;border-right:thin solid currentColor;border-bottom:thin solid currentColor')
    expect(table).toContain('text-align:right')
  })

  it('escapes invalid expressions and rejects untrusted TeX links and HTML', () => {
    const html = renderMath(String.raw`\href{javascript:alert(1)}{x} + \htmlId{fake}{y}`)
    expect(html).not.toMatch(/<(?:a|script)\b|\b(?:href|id)="/)
    expect(renderMath(String.raw`\frac{a}{<svg onload="bad">`)).toContain('&lt;svg')
    expect(renderMath(String.raw`\frac{a}{<svg onload="bad">`)).not.toContain('<svg')
  })
})
