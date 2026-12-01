import { scaleTicks } from '../charts'
import { chartColor, diagramSvg, escapeSvg } from './svg'

const number = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/
type Series = { kind: 'bar' | 'line'; values: number[] }

/** Categorical vertical charts use the same scales and series colors as CSV. */
export function xyChart(lines: string[]): string | null {
  let title = '', xTitle = '', yTitle = ''
  let categories: string[] = []
  let domain: [number, number] | undefined
  const series: Series[] = []
  for (const line of lines) {
    const heading = /^title\s+"([^"]+)"$/.exec(line)
    const xAxis = /^x-axis\s+(?:"([^"]+)"\s+)?\[([^\]]+)\]$/.exec(line)
    const yAxis = /^y-axis\s+(?:"([^"]+)"\s+)?(\S+)\s+-->\s+(\S+)$/.exec(line)
    const plot = /^(bar|line)\s+\[([^\]]+)\]$/.exec(line)
    if (heading) title = heading[1]
    else if (xAxis) {
      xTitle = xAxis[1] ?? ''
      const items = xAxis[2].split(',').map(label => label.trim())
      if (items.some(label => !/^(?:"[^"]+"|[\w.-]+)$/u.test(label))) return null
      categories = items.map(label => label.replace(/^"(.*)"$/, '$1'))
    } else if (yAxis) {
      if (!number.test(yAxis[2]) || !number.test(yAxis[3])) return null
      yTitle = yAxis[1] ?? ''
      domain = [Number(yAxis[2]), Number(yAxis[3])]
      if (domain[1] <= domain[0]) return null
    } else if (plot) {
      const cells = plot[2].split(',').map(cell => cell.trim())
      if (!cells.every(cell => number.test(cell))) return null
      series.push({ kind: plot[1] as Series['kind'], values: cells.map(Number) })
    } else return null
  }
  if (!categories.length || !series.length || series.some(s => s.values.length !== categories.length)) return null
  if (categories.length > 200 || series.length > 32) return null
  const values = series.flatMap(s => s.values)
  if ([...values, ...(domain ?? [])].some(value => !Number.isFinite(value) || Math.abs(value) > 1e100)) return null
  const min = Math.min(...values), max = Math.max(...values)
  const scale = scaleTicks(domain?.[0] ?? Math.min(0, min), domain?.[1] ?? Math.max(0, max))
  const [low, high] = domain ?? [scale.low, scale.high]
  // Custom clipping and out-of-range indications belong to the full grammar.
  if (min < low || max > high || !Number.isFinite(high - low) || high <= low) return null
  const left = 78, right = 688, top = 78, bottom = 310
  const step = (right - left) / categories.length
  const x = (index: number) => left + (index + .5) * step
  const y = (value: number) => bottom - (value - low) / (high - low) * (bottom - top)
  const label = (x: number, y: number, value: string, anchor: string, size = 14) =>
    `<text x="${x}" y="${y}" text-anchor="${anchor}" font-size="${size}">${escapeSvg(value)}</text>`
  let drawing = title ? label(left, 28, title, 'start', 22) : ''
  if (yTitle) drawing += label(left, top - 14, yTitle, 'start')
  for (const tick of scale.ticks.filter(tick => tick >= low && tick <= high)) {
    drawing += `<path d="M ${left} ${y(tick)} H ${right}" stroke="currentColor" stroke-opacity=".18"/>` +
      label(left - 8, y(tick) + 5, String(tick), 'end')
  }
  const bars = series.filter(s => s.kind === 'bar')
  const group = Math.min(90, step * .74)
  const baseline = y(Math.max(low, Math.min(high, 0)))
  let barIndex = 0, overlays = ''
  for (const [index, s] of series.entries()) {
    const color = chartColor(index)
    if (s.kind === 'bar') {
      const width = group / bars.length
      for (const [i, value] of s.values.entries()) {
        drawing += `<rect x="${x(i) - group / 2 + barIndex * width}" y="${Math.min(baseline, y(value))}" width="${width * .96}" height="${Math.abs(y(value) - baseline)}" fill="${color}"><title>${escapeSvg(categories[i])}: ${value}</title></rect>`
      }
      barIndex++
    } else {
      const points = s.values.map((value, i) => x(i) + ',' + y(value)).join(' ')
      overlays += `<polyline points="${points}" fill="none" stroke="${color}" stroke-width="3"/>`
      s.values.forEach((value, i) => { overlays += `<circle cx="${x(i)}" cy="${y(value)}" r="3" fill="${color}"/>` })
    }
  }
  const labelWidth = Math.max(35, ...categories.map(name => name.length * 8 + 8))
  const every = Math.max(1, Math.ceil(labelWidth / step))
  categories.forEach((name, i) => { if (i % every === 0) drawing += label(x(i), bottom + 22, name, 'middle') })
  if (xTitle) drawing += label((left + right) / 2, bottom + 50, xTitle, 'middle')
  return diagramSvg(720, bottom + (xTitle ? 67 : 40), title || 'XY chart', '<g>' + drawing + overlays + '</g>')
}
