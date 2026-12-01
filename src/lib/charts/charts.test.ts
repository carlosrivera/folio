import { describe, expect, it } from 'vitest'
import { parseDocument } from '../document'
import { lintDocument } from '../lint'
import { renderChart } from './index'
import { parseCsv } from './csv'

const table = 'Month,North,South\nJan,12,23\nFeb,20,19\nMar,15,33'
const cases = [
  ...['bar', 'line', 'area', 'pie', 'donut', 'radar', 'heatmap', 'box', 'waterfall', 'funnel', 'treemap'].map(kind => [kind, table]),
  ['histogram', 'Value\n1\n2\n3\n4'],
  ['scatter', 'Label,X,Y\nA,1,2\nB,2,3'],
  ['bubble', 'Label,X,Y,Size\nA,1,2,50\nB,2,3,30'],
  ['candlestick', 'Date,Open,High,Low,Close\n2026-01-01,2,6,1,5'],
  ['sankey', 'Source,Target,Value\nA,B,10\nC,B,20\nA,C,15'],
]

describe('CSV charts', () => {
  it.each(cases)('draws %s as accessible SVG', (kind, csv) => {
    const output = renderChart(csv, `chart ${kind} title="Local data"`)
    expect(output).toContain('<title>Local data</title>')
    expect(output).toMatch(/<(?:rect|path|circle)/)
    expect(output).not.toMatch(/NaN|Infinity|https?:\/\/(?!www\.w3\.org)/)
  })

  it('handles quoted fields, European numbers, Markdown rows and long-form series', () => {
    expect(parseCsv('Label;Amount\n"Jan;Feb";"1.234,50"')[1].cells).toEqual(['Jan;Feb', '1.234,50'])
    expect(renderChart('| Month | Sales |\n| --- | --- |\n| March | 20 |', 'chart bar')).toContain('March')
    const svg = renderChart('Month,Region,Sales\nJanuary,North,20\nJanuary,South,30', 'chart bar stacked')
    expect(svg).toContain('North')
    expect(svg).toContain('South')
  })

  it('renders chart fences and reports an invalid CSV row in document coordinates', () => {
    const good = ['```csv chart=bar title="Counts"', 'Group,Count', 'A,12', '```'].join('\n')
    expect(parseDocument(good).html).toContain('class="mermaid-figure folio-chart"')
    const bad = good.replace('A,12', 'A,twelve')
    const parsed = parseDocument(bad)
    expect(parsed.html).toContain('CSV chart line 2')
    expect(lintDocument(bad, parsed)).toContainEqual(expect.objectContaining({ rule: 'chart-data', line: 2 }))
  })
})
