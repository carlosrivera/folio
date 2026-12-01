import { describe, expect, it } from 'vitest'
import { parseDocument } from '../document'
import { codeLanguages, highlightCode } from './index'

describe('Folio code fences', () => {
  it('keeps the existing aliases and markup for an ordinary fence', () => {
    const source = 'const greeting = "hello";'
    const expected = '<span class="hljs-keyword">const</span> greeting = <span class="hljs-string">&quot;hello&quot;</span>;'
    expect(highlightCode(source, 'js')).toBe(expected)
    expect(highlightCode(source, 'javascript')).toBe(expected)
    expect(highlightCode(source, 'unknown')).toBe('')
    expect(codeLanguages).toContain('dockerfile')
    expect(codeLanguages.length).toBeGreaterThan(80)
    expect(highlightCode('program test', 'fortran')).toContain('hljs-')
  })

  it('escapes fence titles and keeps color spans balanced across lines', () => {
    const source = ['```ts{2} title="<file>" numbers start=10', '/* first line', 'second line */', '```'].join('\n')
    const { html } = parseDocument(source)
    expect(html).toContain('<figcaption>&lt;file&gt;</figcaption>')
    expect(html).toContain('data-line="10"><span class="hljs-comment">/* first line</span>')
    expect(html).toContain('folio-code-marked" data-line="11"><span class="hljs-comment">second line */</span>')
  })

  it('highlights source languages in diffs while retaining the prefixes', () => {
    const { html } = parseDocument(['```diff-ts', '-const a = 1', '+const a = 2', '```'].join('\n'))
    expect(html).toContain('folio-code-deleted">-<span class="hljs-keyword">const</span>')
    expect(html).toContain('folio-code-inserted">+<span class="hljs-keyword">const</span>')
  })
})
