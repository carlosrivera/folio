import { describe, expect, it } from 'vitest'
import { renderDiagram } from './index'

describe('Folio diagrams', () => {
  it('renders deterministic accessible flowcharts', () => {
    const source = 'flowchart LR\n A[Start] -->|next| B(Continue)\n B --> C{Done?}'
    const svg = renderDiagram(source)!
    expect(svg).toContain('role="img"')
    expect(svg).toContain('>Continue</text>')
    expect(svg).toContain('>next</text>')
    expect(svg).toBe(renderDiagram(source))
  })

  it('renders numeric pie data and escapes labels', () => {
    const svg = renderDiagram('pie showData\n title Quarterly\n "A & B": 2\n "C": 3')
    expect(svg).toContain('<title>Quarterly</title>')
    expect(svg).toContain('A &amp; B (2)')
    expect(svg).not.toContain('NaN')
  })

  it('retains compatibility for features outside the native renderer', () => {
    expect(renderDiagram('flowchart LR\n  A[Start] --> B\n  B --> A')).toBeNull()
    expect(renderDiagram('sequenceDiagram\n A->>B: hello')).toBeNull()
  })
})
