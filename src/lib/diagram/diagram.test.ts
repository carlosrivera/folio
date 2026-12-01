import { readFileSync } from 'node:fs'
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

  it('renders every diagram in the rendering lab with the native engine', () => {
    const markdown = readFileSync(new URL('../../../samples/folio-rendering-lab.md', import.meta.url), 'utf8')
    const diagrams = [...markdown.matchAll(/^```mermaid[^\n]*\n([\s\S]*?)^```/gm)]
    expect(diagrams).toHaveLength(6)
    for (const [, source] of diagrams) {
      const svg = renderDiagram(source)
      expect(svg, source.split('\n')[0]).toContain('role="img"')
      expect(svg).not.toMatch(/NaN|Infinity/)
    }
  })

  it('renders mixed Mermaid bars and lines with theme series colors and a shared axis', () => {
    const source = 'xychart-beta\n title "Trials"\n x-axis "Station" [A, B]\n y-axis "Count" -5 --> 15\n bar [-2, 4]\n line [7, 9]'
    const svg = renderDiagram(source)!
    expect(svg).toContain('<title>Trials</title>')
    expect(svg.match(/<rect /g)).toHaveLength(2)
    expect(svg).toContain('<polyline')
    expect(svg).toContain('--folio-chart-2')
    expect(renderDiagram(source.replace('xychart-beta', 'xychart-beta horizontal'))).toBeNull()
  })

  it('links dashed sequence messages to the declared participants', () => {
    const svg = renderDiagram('sequenceDiagram\nparticipant A as Archive\nparticipant B as Relay\nB->>A: Store\nA-->>B: Stored')!
    expect(svg.match(/>Archive<\/text>/g)).toHaveLength(2)
    expect(svg.match(/>Relay<\/text>/g)).toHaveLength(2)
    expect(svg.match(/class="diagram-lifeline"/g)).toHaveLength(2)
    expect(svg).toContain('stroke-dasharray="6 4"')
  })

  it('routes diagrams with Mermaid directives and unsupported semantics to compatibility', () => {
    expect(renderDiagram('sequenceDiagram\n%%{init: {}}%%\nA->>B: Hi')).toBeNull()
    expect(renderDiagram('stateDiagram-v2\nstate Running {\n[*] --> Idle\n}')).toBeNull()
    expect(renderDiagram('gantt\nexcludes weekends\nTask :task, 2026-01-02, 4d')).toBeNull()
  })

  it('retains compatibility for features outside the native renderer', () => {
    expect(renderDiagram('flowchart LR\n  A[Start] --> B\n  B --> A')).toBeNull()
    expect(renderDiagram('sequenceDiagram\n A->>B: hello')).toContain('>hello</text>')
    expect(renderDiagram('sequenceDiagram\n actor A\n A->>B: hello')).toBeNull()
  })
})
