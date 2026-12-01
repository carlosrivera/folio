import { describe, expect, it } from 'vitest'
import { headingAnchors, parseDocument } from '../document'

describe('Folio Markdown extensions', () => {
  it('renders inline editorial marks and keeps code literal', () => {
    const { html } = parseDocument('Water H~2~O, x^2^, ==highlight==, ++added++, :smile:, and `==verbatim==`.')
    for (const fragment of ['H<sub>2</sub>O', 'x<sup>2</sup>', '<mark>highlight</mark>', '<ins>added</ins>', '😄', '<code>==verbatim==</code>']) {
      expect(html).toContain(fragment)
    }
  })

  it('uses one set of heading anchors for the outline and inline contents', () => {
    const markdown = '# Title\n\n[TOC]\n\n## Same {#special}\n\n## Same\n\n## Same\n\n```md\n## Example\n```'
    const { html, toc } = parseDocument(markdown)
    expect(toc.map(item => item.id)).toEqual(['special', 'same', 'same-2'])
    expect(headingAnchors(markdown).map(item => item.id)).toEqual(['title', 'special', 'same', 'same-2'])
    expect(html).toContain('<h2 id="special">Same</h2>')
    expect(html).toContain('href="#same-2"')
  })

  it('renders callouts, nested containers, definition lists, and safe tags', () => {
    const { html } = parseDocument('> [!NOTE]\n> Read this.\n\n::: columns\n::: column\nFirst\n:::\n::: column\nSecond\n:::\n:::\n\nTerm\n: Definition.\n\nPress <kbd>Enter</kbd>. <span onclick="alert(1)">unsafe</span>')
    for (const fragment of ['folio-container-note', 'folio-container-columns', 'folio-container-column', '<dt>Term</dt>', '<kbd>Enter</kbd>']) {
      expect(html).toContain(fragment)
    }
    expect(html).not.toContain('<span onclick=')
  })
})
