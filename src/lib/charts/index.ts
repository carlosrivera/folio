import { chartColors, diagramSvg, escapeSvg } from '../diagram/svg'
import { ChartDataError, csvNumber, parseCsv, type CsvRow } from './csv'

export { ChartDataError }
const kinds = ['bar', 'line', 'area', 'scatter', 'bubble', 'pie', 'donut', 'radar', 'heatmap',
  'histogram', 'box', 'waterfall', 'funnel', 'candlestick', 'treemap', 'sankey'] as const
type Kind = typeof kinds[number]
type ChartOptions = { kind: Kind; title: string; unit: string; stacked: boolean; percent: boolean; values: boolean; target: number | null }
type Datum = { label: string; values: number[] }
type Point = [number, number]
const color = (index: number) => `var(--folio-chart-${index + 1}, ${chartColors[index % chartColors.length]})`
const n = (value: number) => Number(value.toFixed(2))
const text = (x: number, y: number, label: string, attrs = '') => `<text x="${n(x)}" y="${n(y)}" ${attrs}>${escapeSvg(label)}</text>`
const rect = (x: number, y: number, width: number, height: number, fill: string) =>
  `<rect x="${n(x)}" y="${n(y)}" width="${n(Math.max(0, width))}" height="${n(Math.max(0, height))}" fill="${fill}"/>`
const circle = (x: number, y: number, r: number, fill: string) => `<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" fill="${fill}"/>`
const path = (d: string, stroke: string, fill = 'none', width = 2) =>
  `<path d="${d}" stroke="${stroke}" fill="${fill}" stroke-width="${width}"/>`
const label = (value: number, unit = '') => `${new Intl.NumberFormat('en', { notation: Math.abs(value) >= 10_000 ? 'compact' : 'standard', maximumFractionDigits: 2 }).format(value)}${unit}`

export function isChartFence(info: string): boolean {
  return /^chart(?:\s|$)/i.test(info.trim()) || /^csv\s+.*\bchart=/i.test(info.trim())
}

function readOptions(info: string, defaults: Record<string, unknown>, headers: string[]): ChartOptions {
  const options = { ...defaults }
  const [language, ...rest] = info.trim().split(/\s+/)
  const requested = /^csv$/i.test(language)
    ? info.match(/\bchart=([^\s]+)/i)?.[1].toLowerCase()
    : rest[0]?.toLowerCase()
  const names = headers.map(header => header.toLowerCase())
  const inferred = ['open', 'high', 'low', 'close'].every(name => names.includes(name)) ? 'candlestick'
    : names[0] === 'source' && names[1] === 'target' ? 'sankey'
      : names[1] === 'x' && names[2] === 'y' ? (names[3] === 'size' ? 'bubble' : 'scatter')
        : /^(?:date|day|month|year|quarter|fecha|mes|año)$/.test(names[0]) ? 'line' : 'bar'
  const kind = requested && kinds.includes(requested as Kind) ? requested as Kind : inferred
  for (const match of info.matchAll(/(?:^|\s)([\w-]+)=(?:"([^"]*)"|'([^']*)'|([^\s]+))/g)) {
    options[match[1]] = match[2] ?? match[3] ?? match[4]
  }
  const enabled = (name: string) => options[name] === true || options[name] === 'true' || rest.includes(name)
  const target = Number(options.target)
  return {
    kind, title: typeof options.title === 'string' ? options.title : '',
    unit: typeof options.unit === 'string' ? options.unit : enabled('percent') ? '%' : '',
    stacked: enabled('stacked') || enabled('percent'), percent: enabled('percent'),
    values: enabled('values'), target: Number.isFinite(target) ? target : null,
  }
}

function numericRows(rows: CsvRow[], headers: string[]): Datum[] {
  return rows.map(row => {
    if (row.cells.length !== headers.length) throw new ChartDataError(`Expected ${headers.length} CSV columns, found ${row.cells.length}.`, row.line)
    return { label: row.cells[0], values: row.cells.slice(1).map((value, index) => csvNumber(value, row.line, headers[index + 1])) }
  })
}

function scaleTicks(min: number, max: number) {
  if (min === max) max = min + (Math.abs(min) * .1 || 1)
  const rough = (max - min) / 4
  const magnitude = 10 ** Math.floor(Math.log10(rough))
  const step = ([1, 2, 2.5, 5, 10].find(size => size * magnitude >= rough) ?? 10) * magnitude
  const first = Math.floor(min / step)
  const last = Math.ceil(max / step)
  const ticks = Array.from({ length: last - first + 1 }, (_, i) => Number(((first + i) * step).toPrecision(12)))
  return { low: ticks[0], high: ticks[ticks.length - 1], ticks }
}

function axes(min: number, max: number, unit: string) {
  const left = 66, right = 684, top = 77, bottom = 300
  const { low, high, ticks } = scaleTicks(min, max)
  const y = (value: number) => bottom - (value - low) / (high - low) * (bottom - top)
  const grid = text(left, top - 13, unit.trim(), 'class="chart-unit"') + ticks.map(value => {
    const line = y(value)
    return `<line x1="${left}" x2="${right}" y1="${line}" y2="${line}" class="chart-grid"/>` +
      text(left - 12, line + 4, String(value), 'text-anchor="end" font-size="14"')
  }).join('')
  return { left, right, top, bottom, y, grid }
}

function cartesian(data: Datum[], headers: string[], options: ChartOptions) {
  if (options.percent) {
    data = data.map(row => {
      const total = row.values.reduce((sum, value) => sum + Math.abs(value), 0)
      return { ...row, values: row.values.map(value => total ? value / total * 100 : 0) }
    })
  }
  const totals = options.stacked && options.kind === 'bar' ? data.flatMap(row => [
    row.values.reduce((sum, value) => sum + Math.min(0, value), 0),
    row.values.reduce((sum, value) => sum + Math.max(0, value), 0),
  ]) : data.flatMap(row => row.values)
  const waterfall = options.kind === 'waterfall'
  const cumulative = waterfall ? data.reduce<number[]>((values, row) => [...values, values.at(-1)! + row.values[0]], [0]) : []
  const range = waterfall ? cumulative : totals
  const minimum = Math.min(0, ...range, options.target ?? 0)
  const maximum = Math.max(0, ...range, options.target ?? 0)
  const { left, right, y, grid, bottom } = axes(minimum, maximum || (minimum ? 0 : 1), options.kind === 'histogram' ? 'Count' : options.unit)
  const step = (right - left) / Math.max(1, data.length)
  const x = (index: number) => left + (index + .5) * step
  const visibleLabels = Math.ceil(data.length / 10)
  const xLabels = data.map((row, index) => index % visibleLabels === 0
    ? text(x(index), bottom + 20, row.label.slice(0, 22), 'text-anchor="middle" font-size="12"') : '').join('')
  const target = options.target === null ? '' :
    `<path d="M ${left} ${y(options.target)} H ${right}" stroke="currentColor" stroke-opacity=".55" stroke-dasharray="4 5" fill="none"/>` +
    text(right, y(options.target) - 7, `Target ${label(options.target)}`, 'text-anchor="end" class="chart-target"')
  const lines = options.kind === 'line' || options.kind === 'area'
  let marks = ''
  if (lines) {
    marks = headers.slice(1).map((_, series) => {
      const points = data.map((row, index) => `${n(x(index))} ${n(y(row.values[series]))}`)
      const stroke = color(series)
      const line = 'M ' + points.join(' L ')
      const area = options.kind === 'area'
        ? `<g opacity=".22">${path(`${line} L ${n(x(data.length - 1))} ${n(y(0))} H ${n(x(0))} Z`, 'none', stroke)}</g>` : ''
      return area + path(line, stroke) + data.map((row, index) => circle(x(index), y(row.values[series]), 3, stroke)).join('')
    }).join('')
  } else if (waterfall) {
    marks = data.map((row, index) => {
      const from = y(cumulative[index]), to = y(cumulative[index + 1])
      return rect(x(index) - step * .3, Math.min(from, to), step * .6, Math.abs(from - to), color(row.values[0] >= 0 ? 0 : 1))
    }).join('')
  } else {
    marks = data.map((row, index) => {
      let positive = 0, negative = 0
      return row.values.map((value, series) => {
        const groupWidth = options.kind === 'histogram' ? step : Math.min(step * .72, 88)
        const width = groupWidth / (options.stacked ? 1 : row.values.length)
        const start = options.stacked ? (value >= 0 ? positive : negative) : 0
        const end = start + value
        if (value >= 0) positive += value
        else negative += value
        const px = x(index) - groupWidth / 2 + (options.stacked ? 0 : series * width)
        const mark = rect(px, Math.min(y(start), y(end)), width - .6, Math.abs(y(start) - y(end)), color(series))
        if (!options.values) return mark
        const inside = options.stacked && Math.abs(y(start) - y(end)) > 19
        if (options.stacked && !inside) return mark
        return mark + text(px + width / 2, inside ? (y(start) + y(end)) / 2 + 5 : y(end) - 5,
          label(value), `font-size="14" text-anchor="middle" class="${inside ? 'chart-inside' : 'chart-value'}"`)
      }).join('')
    }).join('')
  }
  const series = waterfall ? ['Increase', 'Decrease'] : headers.slice(1)
  return grid + marks + target + xLabels + (series.length > 1 ? legend(series, 357) : '')
}

function legend(labels: string[], start: number) {
  return labels.slice(0, 16).map((value, index) => {
    const x = 34 + (index % 4) * 168
    const y = start + Math.floor(index / 4) * 19
    return rect(x, y - 10, 11, 11, color(index)) + text(x + 16, y, value.slice(0, 20), 'font-size="14"')
  }).join('')
}

function pie(data: Datum[], donut: boolean) {
  const values = data.map(row => Math.max(0, row.values[0]))
  const total = values.reduce((sum, value) => sum + value, 0)
  if (!total) throw new ChartDataError('Pie and donut charts need a positive value.', 2)
  const cx = 254, cy = 207, outer = 143, inner = donut ? 75 : 0
  const point = (angle: number, radius: number) => `${n(cx + radius * Math.cos(angle))} ${n(cy + radius * Math.sin(angle))}`
  let angle = -Math.PI / 2
  const marks = values.map((value, index) => {
    if (!value) return ''
    if (value === total) {
      if (!inner) return circle(cx, cy, outer, color(index))
      return `<circle cx="${cx}" cy="${cy}" r="${(outer + inner) / 2}" fill="none" stroke="${color(index)}" stroke-width="${outer - inner}"/>`
    }
    const next = angle + Math.PI * 2 * value / total
    const large = next - angle > Math.PI ? 1 : 0
    const d = `M ${point(angle, outer)} A ${outer} ${outer} 0 ${large} 1 ${point(next, outer)} ${inner
      ? `L ${point(next, inner)} A ${inner} ${inner} 0 ${large} 0 ${point(angle, inner)}` : `L ${cx} ${cy}`} Z`
    angle = next
    return path(d, 'none', color(index))
  })
  const center = donut ? text(cx, cy + 3, label(total), 'class="chart-total" text-anchor="middle"') +
    text(cx, cy + 27, 'Total', 'text-anchor="middle" font-size="16"') : ''
  const firstY = Math.max(70, cy - (Math.min(data.length, 15) - 1) * 12)
  return marks.join('') + center + data.slice(0, 15).map((row, index) => {
    const y = firstY + index * 24
    return circle(445, y - 4, 5, color(index)) + text(458, y, row.label.slice(0, 19), 'font-size="15"') +
      text(696, y, label(values[index] / total * 100, '%'), 'text-anchor="end" font-size="15" font-weight="600"')
  }).join('')
}

function scatter(data: Datum[], bubble: boolean, unit: string) {
  if (data[0].values.length < (bubble ? 3 : 2)) throw new ChartDataError('Use Label,X,Y columns and add Size for a bubble chart.', 1)
  const maximum = Math.max(...data.map(row => row.values[1]))
  const minimum = Math.min(...data.map(row => row.values[1]))
  const { left, right, y, grid, bottom } = axes(minimum, maximum, unit)
  const xs = data.map(row => row.values[0])
  const { low, high, ticks } = scaleTicks(Math.min(...xs), Math.max(...xs))
  const maxSize = Math.max(1, ...data.map(row => Math.abs(row.values[2] ?? 1)))
  const x = (value: number) => left + (value - low) / (high - low) * (right - left)
  return grid + data.map(row => {
    const radius = bubble ? Math.max(4, Math.sqrt(Math.abs(row.values[2]) / maxSize) * 19) : 5
    return `<g><title>${escapeSvg(row.label)}</title>${circle(x(row.values[0]), y(row.values[1]), radius, color(0))}</g>`
  }).join('') + ticks.map(value => {
    return text(x(value), bottom + 20, label(value), 'font-size="12" text-anchor="middle"')
  }).join('')
}

function radar(data: Datum[], headers: string[]) {
  if (data.length < 3) throw new ChartDataError('A radar chart needs at least three labels.', 2)
  const maximum = Math.max(1, ...data.flatMap(row => row.values))
  const point = (index: number, fraction: number): Point => {
    const angle = index / data.length * 2 * Math.PI - Math.PI / 2
    return [360 + Math.cos(angle) * 125 * fraction, 201 + Math.sin(angle) * 125 * fraction]
  }
  const polygon = (points: Point[]) => `M ${points.map(point => point.map(n).join(' ')).join(' L ')} Z`
  let output = [0.25, 0.5, .75, 1].map(ratio => path(polygon(data.map((_, i) => point(i, ratio))), 'currentColor', 'none', .45)).join('')
  data.forEach((row, index) => {
    const [x, y] = point(index, 1.14)
    output += path(`M 360 201 L ${point(index, 1).join(' ')}`, 'currentColor', 'none', .4)
    output += text(x, y, row.label.slice(0, 21), 'font-size="12" text-anchor="middle"')
  })
  for (let series = 0; series < headers.length - 1; series++) {
    const d = polygon(data.map((row, i) => point(i, Math.max(0, row.values[series]) / maximum)))
    output += `<g fill-opacity=".22">${path(d, color(series), color(series))}</g>`
  }
  return output + legend(headers.slice(1), 373)
}

function matrix(data: Datum[], headers: string[]) {
  const magnitudes = data.flatMap(row => row.values.map(Math.abs))
  const max = Math.max(...magnitudes), min = Math.min(...magnitudes)
  const width = 580 / (headers.length - 1), height = Math.min(48, 274 / data.length)
  return headers.slice(1).map((header, column) => text(128 + column * width + width / 2, 62, header.slice(0, 12), 'font-size="12" text-anchor="middle"')).join('') +
    data.map((row, index) => {
      const y = 74 + index * height
      const marks = row.values.map((value, column) => {
        const alpha = .12 + .88 * (Math.abs(value) - min) / (max - min || 1)
        const x = 128 + column * width
        const cell = rect(x, y, width - 3, height - 3, color(value < 0 ? 1 : 0))
        const number = height >= 20 && width >= 45 ? text(x + width / 2, y + height / 2 + 4,
          label(value), `text-anchor="middle" font-size="14" class="${alpha > .68 ? 'chart-inside' : ''}"`) : ''
        return `<g><title>${escapeSvg(row.label + ': ' + value)}</title><g opacity="${alpha}">${cell}</g>${number}</g>`
      }).join('')
      return text(119, y + height * .65, row.label.slice(0, 16), 'font-size="12" text-anchor="end"') + marks
    }).join('')
}

function box(data: Datum[], headers: string[], options: ChartOptions) {
  const all = data.flatMap(row => row.values)
  const { left, right, y, grid } = axes(Math.min(0, ...all), Math.max(1, ...all), options.unit)
  const count = headers.length - 1
  return grid + headers.slice(1).map((header, index) => {
    const values = data.map(row => row.values[index]).sort((a, b) => a - b)
    const [low, q1, mid, q3, high] = [0, .25, .5, .75, 1].map(p => values[Math.round(p * (values.length - 1))])
    const x = left + (index + .5) * (right - left) / count
    const width = Math.min(75, (right - left) / count * .63)
    return path(`M ${x} ${y(low)} V ${y(high)} M ${x - width / 4} ${y(high)} h ${width / 2} M ${x - width / 4} ${y(low)} h ${width / 2}`, 'currentColor') +
      rect(x - width / 2, y(q3), width, y(q1) - y(q3), color(index)) +
      path(`M ${x - width / 2} ${y(mid)} h ${width}`, 'white') +
      text(x, 346, header, 'text-anchor="middle" font-size="12"')
  }).join('')
}

function candle(data: Datum[], headers: string[], options: ChartOptions) {
  const fields = ['open', 'high', 'low', 'close'].map(name => headers.slice(1).findIndex(header => header.toLowerCase() === name))
  if (fields.includes(-1)) throw new ChartDataError('Candlesticks need Open, High, Low, and Close columns.', 1)
  const values = data.flatMap(row => row.values)
  const { left, right, y, grid } = axes(Math.min(...values), Math.max(...values), options.unit)
  const step = (right - left) / data.length
  return grid + data.map((row, index) => {
    const [open, high, low, close] = fields.map(field => row.values[field])
    const x = left + (index + .5) * step
    const width = Math.max(2, Math.min(22, step * .55))
    return path(`M ${x} ${y(high)} V ${y(low)}`, 'currentColor') +
      rect(x - width / 2, Math.min(y(open), y(close)), width, Math.max(1, Math.abs(y(open) - y(close))), color(close >= open ? 0 : 1)) +
      (index % Math.ceil(data.length / 10) === 0 ? text(x, 345, row.label.slice(0, 14), 'text-anchor="middle" font-size="11"') : '')
  }).join('')
}

function funnel(data: Datum[], options: ChartOptions) {
  const max = Math.max(1, ...data.map(row => row.values[0]))
  const h = 300 / data.length
  return data.map((row, index) => {
    const top = Math.max(0, row.values[0]) / max * 470
    const bottom = Math.max(0, data[index + 1]?.values[0] ?? row.values[0] * .65) / max * 470
    const y = 61 + index * h
    return path(`M ${268 - top / 2} ${y} H ${268 + top / 2} L ${268 + bottom / 2} ${y + h - 2} H ${268 - bottom / 2} Z`, 'none', color(index)) +
      text(520, y + h / 2, `${row.label.slice(0, 18)} · ${label(row.values[0], options.unit)}`, 'font-size="13"')
  }).join('')
}

function treemap(data: Datum[]) {
  const total = data.reduce((sum, row) => sum + Math.max(0, row.values[0]), 0)
  if (!total) throw new ChartDataError('Treemaps need a positive value.', 2)
  const ordered = [...data].sort((a, b) => b.values[0] - a.values[0])
  let left = 16
  return ordered.map((row, index) => {
    const width = Math.max(0, row.values[0]) / total * 688
    const shape = rect(left, 62, width - 2, 294, color(index))
    const title = width > 62 ? text(left + width / 2, 212, row.label.slice(0, Math.floor(width / 8)), 'text-anchor="middle" style="fill:white"') : ''
    left += width
    return `<g><title>${escapeSvg(row.label)}</title>${shape}${title}</g>`
  }).join('')
}

function sankey(rows: CsvRow[]) {
  const flows = rows.map(row => {
    if (row.cells.length !== 3) throw new ChartDataError('Sankey charts require Source, Target, and Value columns.', row.line)
    return { from: row.cells[0], to: row.cells[1], value: Math.max(0, csvNumber(row.cells[2], row.line, 'Value')) }
  })
  const sources = new Map<string, number>(), targets = new Map<string, number>()
  for (const flow of flows) {
    sources.set(flow.from, (sources.get(flow.from) ?? 0) + flow.value)
    targets.set(flow.to, (targets.get(flow.to) ?? 0) + flow.value)
  }
  const total = flows.reduce((sum, flow) => sum + flow.value, 0)
  if (!total) throw new ChartDataError('Sankey flows need at least one positive value.', 2)
  const gap = 8
  const scale = Math.max(60, 298 - Math.max(sources.size, targets.size) * gap) / total
  const layout = (groups: Map<string, number>, x: number, labelX: number, anchor: string) => {
    const positions = new Map<string, { y: number; color: string }>()
    let y = 60, output = ''
    for (const [name, amount] of groups) {
      const height = amount * scale
      const fill = color(positions.size)
      positions.set(name, { y, color: fill })
      output += rect(x, y, 16, height, fill) + text(labelX, y + height / 2 + 4, name.slice(0, 17), `text-anchor="${anchor}" font-size="12"`)
      y += height + gap
    }
    return { positions, output }
  }
  const from = layout(sources, 140, 131, 'end')
  const to = layout(targets, 560, 585, 'start')
  const ribbons = flows.map(flow => {
    const a = from.positions.get(flow.from)!, b = to.positions.get(flow.to)!
    const h = flow.value * scale
    const d = `M 156 ${a.y} C 300 ${a.y} 416 ${b.y} 560 ${b.y} v ${h} C 416 ${b.y + h} 300 ${a.y + h} 156 ${a.y + h} Z`
    a.y += h; b.y += h
    return `<g opacity=".45"><title>${escapeSvg(`${flow.from} → ${flow.to}: ${flow.value}`)}</title>${path(d, 'none', a.color)}</g>`
  }).join('')
  return ribbons + from.output + to.output
}

export function renderChart(source: string, info: string, defaults: Record<string, unknown> = {}): string {
  const rows = parseCsv(source)
  if (rows.length < 2) throw new ChartDataError('Add a CSV header and at least one data row.', 1)
  if (rows.length > 500 || rows[0].cells.length > 24) throw new ChartDataError('Charts accept up to 499 data rows and 24 columns.', 1)
  let headers = rows[0].cells
  if (headers.length < 2 && !/\bhistogram\b/i.test(info)) throw new ChartDataError('Charts need a label column and a numeric column.', 1)
  const options = readOptions(info, defaults, headers)
  let height = 382
  let marks: string
  if (options.kind === 'sankey') marks = sankey(rows.slice(1))
  else {
    let data: Datum[]
    if (options.kind === 'histogram') {
      const values = rows.slice(1).map(row => csvNumber(row.cells.at(-1) ?? '', row.line, headers.at(-1) ?? 'Value'))
      const low = Math.min(...values), high = Math.max(...values)
      const count = Math.min(16, Math.max(3, Math.ceil(Math.sqrt(values.length))))
      const interval = (high - low) / count || 1
      const bins = Array<number>(count).fill(0)
      values.forEach(value => bins[Math.min(count - 1, Math.floor((value - low) / interval))]++)
      data = bins.map((value, index) => ({ label: label(low + index * interval, options.unit), values: [value] }))
      headers = ['Bin', 'Count']
    } else if (headers.length === 3 && /^(?:series|region|category|group|región)$/i.test(headers[1])
      && ['bar', 'line', 'area', 'radar', 'heatmap'].includes(options.kind)) {
      const series = [...new Set(rows.slice(1).map(row => row.cells[1]))]
      if (series.length > 24) throw new ChartDataError('A chart can show up to 24 series.', 1)
      const groups = new Map<string, number[]>()
      for (const row of rows.slice(1)) {
        if (row.cells.length !== 3) throw new ChartDataError('Expected label, series and value columns.', row.line)
        const values = groups.get(row.cells[0]) ?? Array<number>(series.length).fill(0)
        values[series.indexOf(row.cells[1])] += csvNumber(row.cells[2], row.line, headers[2])
        groups.set(row.cells[0], values)
      }
      data = [...groups].map(([label, values]) => ({ label, values }))
      headers = [headers[0], ...series]
    } else data = numericRows(rows.slice(1), headers)
    switch (options.kind) {
      case 'pie': case 'donut': marks = pie(data, options.kind === 'donut'); break
      case 'scatter': case 'bubble': marks = scatter(data, options.kind === 'bubble', options.unit); break
      case 'heatmap':
        marks = matrix(data, headers)
        height = 88 + Math.min(48 * data.length, 274)
        break
      case 'radar': marks = radar(data, headers); break
      case 'box': marks = box(data, headers, options); break
      case 'candlestick': marks = candle(data, headers, options); break
      case 'funnel': marks = funnel(data, options); break
      case 'treemap': marks = treemap(data); break
      default: marks = cartesian(data, headers, options); break
    }
  }
  if (['bar', 'area', 'radar', 'line'].includes(options.kind)) {
    height += 19 * Math.max(0, Math.ceil(Math.min(16, headers.length - 1) / 4) - 1)
  }
  if (options.kind === 'pie' || options.kind === 'donut') height = Math.max(height, 86 + 24 * (Math.min(15, rows.length - 1) - 1))
  const title = options.title || `${options.kind[0].toUpperCase()}${options.kind.slice(1)} chart`
  // Reserve title space in the viewBox so wrapping also participates in pagination.
  const lines: string[] = []
  let line = ''
  for (const word of title.split(/\s+/)) {
    if (line && line.length + word.length > 43) {
      lines.push(line)
      line = ''
    }
    line += (line ? ' ' : '') + word
  }
  lines.push(line)
  const heading = lines.map((value, i) => text(10, 34 + i * 32, value,
    'class="chart-title"' + (value.length > 43 ? ' textLength="690" lengthAdjust="spacingAndGlyphs"' : ''))).join('')
  const offset = (lines.length - 1) * 32
  return diagramSvg(720, height + offset, title, heading + `<g transform="translate(0 ${offset})">${marks}</g>`)
}
