import { xyChart } from './xy'
import { relationships } from './relationships'
import { sequence } from './sequence'
import { gantt } from './gantt'
import { chartColor, diagramSvg, escapeSvg } from './svg'

interface Node {
  id: string
  label: string
  shape: 'box' | 'round' | 'diamond' | 'circle'
}
interface Edge {
  from: string
  to: string
  label: string
  directed: boolean
}
type Point = { x: number; y: number }

function readNode(value: string): Node | null {
  const match = value.trim().match(/^([\w.-]+)(?:\[(.+)\]|\(\((.+)\)\)|\((.+)\)|\{(.+)\})?$/u)
  if (!match) return null
  const [, id, box, circle, round, diamond] = match
  const label = (box ?? circle ?? round ?? diamond ?? id).replace(/^"(.*)"$/, '$1')
  if (/[$<>`]|\\n|^[[({]|[\])}]$/.test(label)) return null
  return { id, label, shape: circle ? 'circle' : diamond ? 'diamond' : round ? 'round' : 'box' }
}

function flowchart(source: string): string | null {
  const header = source.match(/^(?:flowchart|graph)\s+(TB|TD|BT|LR|RL)\b[;\t ]*/)
  if (!header) return null
  const direction = header[1]
  const nodes = new Map<string, Node>()
  const edges: Edge[] = []
  const statements = source.slice(header[0].length).split(/\r?\n|;/)
  const put = (node: Node) => {
    if (!nodes.has(node.id) || node.label !== node.id || node.shape !== 'box') nodes.set(node.id, node)
  }

  for (const raw of statements) {
    const statement = raw.trim()
    if (!statement || statement.startsWith('%%')) continue
    const arrow = statement.match(/^(.+?)\s*(-->|---)\s*(?:\|([^|]+)\|\s*)?(.+)$/)
    if (arrow) {
      const from = readNode(arrow[1])
      const to = readNode(arrow[4])
      if (!from || !to || from.id === to.id) return null
      put(from)
      put(to)
      edges.push({ from: from.id, to: to.id, label: arrow[3] ?? '', directed: arrow[2] === '-->' })
    } else {
      const node = readNode(statement)
      if (!node || /^(?:end|subgraph|direction|style|classDef|class|linkStyle|click)$/i.test(node.id)) return null
      put(node)
    }
  }
  if (!nodes.size || nodes.size > 300 || edges.length > 700) return null

  const outgoing = new Map<string, Edge[]>()
  const outstanding = new Map([...nodes.keys()].map(id => [id, 0]))
  const ranks = new Map<string, number>()
  for (const edge of edges) {
    outstanding.set(edge.to, outstanding.get(edge.to)! + 1)
    const next = outgoing.get(edge.from) ?? []
    next.push(edge)
    outgoing.set(edge.from, next)
  }
  const queue = [...nodes.keys()].filter(id => outstanding.get(id) === 0)
  const layers: Node[][] = []
  for (let index = 0; index < queue.length; index++) {
    const id = queue[index]
    const rank = ranks.get(id) ?? 0
    ;(layers[rank] ??= []).push(nodes.get(id)!)
    for (const edge of outgoing.get(id) ?? []) {
      ranks.set(edge.to, Math.max(ranks.get(edge.to) ?? 0, rank + 1))
      const remaining = outstanding.get(edge.to)! - 1
      outstanding.set(edge.to, remaining)
      if (remaining === 0) queue.push(edge.to)
    }
  }
  // The compatibility engine handles cycles and richer Mermaid notation.
  if (queue.length !== nodes.size) return null

  const horizontal = direction === 'LR' || direction === 'RL'
  const reverse = direction === 'RL' || direction === 'BT'
  const nodeWidth = Math.min(315, Math.max(90, ...Array.from(nodes.values(), node => [...node.label].length * 8 + 26)))
  const nodeHeight = 44
  const stepX = nodeWidth + (horizontal ? 78 : 30)
  const stepY = nodeHeight + (horizontal ? 26 : 44)
  const columns = horizontal ? layers.length : Math.max(...layers.map(layer => layer.length))
  const rows = horizontal ? Math.max(...layers.map(layer => layer.length)) : layers.length
  const width = (columns - 1) * stepX + nodeWidth + 36
  const height = (rows - 1) * stepY + nodeHeight + 36
  const positions = new Map<string, Point>()
  for (let order = 0; order < layers.length; order++) {
    const layer = layers[order]
    const rank = reverse ? layers.length - order - 1 : order
    layer.forEach((node, index) => {
      const x = horizontal ? rank : index + (columns - layer.length) / 2
      const y = horizontal ? index + (rows - layer.length) / 2 : rank
      positions.set(node.id, { x: x * stepX + nodeWidth / 2 + 18, y: y * stepY + nodeHeight / 2 + 18 })
    })
  }

  const arrows = edges.map(edge => {
    const from = positions.get(edge.from)!
    const to = positions.get(edge.to)!
    const sign = reverse ? -1 : 1
    const dx = horizontal ? sign * nodeWidth / 2 : 0
    const dy = horizontal ? 0 : sign * nodeHeight / 2
    const end = { x: to.x - dx, y: to.y - dy }
    const center = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }
    const start = { x: from.x + dx, y: from.y + dy }
    const curve = horizontal ? `${center.x} ${start.y} ${center.x} ${end.y}` : `${start.x} ${center.y} ${end.x} ${center.y}`
    const head = horizontal
      ? `${end.x},${end.y} ${end.x - sign * 7},${end.y - 4} ${end.x - sign * 7},${end.y + 4}`
      : `${end.x},${end.y} ${end.x - 4},${end.y - sign * 7} ${end.x + 4},${end.y - sign * 7}`
    const label = edge.label ? `<text x="${center.x}" y="${center.y - 6}" class="folio-diagram-edge-label">${escapeSvg(edge.label)}</text>` : ''
    return `<path d="M ${start.x} ${start.y} C ${curve} ${end.x} ${end.y}" class="folio-diagram-edge"/>${edge.directed ? `<polygon points="${head}" class="folio-diagram-arrow"/>` : ''}${label}`
  }).join('')
  const boxes = [...nodes.values()].map(node => {
    const { x, y } = positions.get(node.id)!
    const left = x - nodeWidth / 2
    const top = y - nodeHeight / 2
    const shape = node.shape === 'circle' ? `<ellipse cx="${x}" cy="${y}" rx="${nodeWidth / 2}" ry="${nodeHeight / 2}"/>`
      : node.shape === 'diamond' ? `<polygon points="${x},${top} ${x + nodeWidth / 2},${y} ${x},${y + nodeHeight / 2} ${left},${y}"/>`
      : `<rect x="${left}" y="${top}" width="${nodeWidth}" height="${nodeHeight}" rx="${node.shape === 'round' ? 12 : 3}"/>`
    const text = escapeSvg(node.label)
    const compress = [...node.label].length * 8 + 26 > nodeWidth ? ` textLength="${nodeWidth - 22}" lengthAdjust="spacingAndGlyphs"` : ''
    return `<g class="folio-diagram-node">${shape}<text x="${x}" y="${y}" dominant-baseline="central"${compress}>${text}</text></g>`
  }).join('')
  return diagramSvg(width, height, 'Flowchart', arrows + boxes)
}

function pie(source: string): string | null {
  const header = source.match(/^pie(?: +showData)?[\t ]*(?:\r?\n|$)/)
  if (!header) return null
  const items: {label: string; value: number}[] = []
  let title = 'Pie chart'
  for (const line of source.slice(header[0].length).split(/\r?\n/).map(line => line.trim())) {
    if (!line || line.startsWith('%%')) continue
    if (line.startsWith('title ')) {
      title = line.slice(6).trim()
      continue
    }
    const match = line.match(/^"([^"]+)"\s*:\s*(\d+(?:\.\d+)?)$/)
    if (!match || !Number.isFinite(Number(match[2]))) return null
    items.push({ label: match[1], value: Number(match[2]) })
  }
  const total = items.reduce((sum, item) => sum + item.value, 0)
  if (!items.length || items.length > 40 || !total || !Number.isFinite(total)) return null
  const height = Math.max(240, items.length * 23 + 62)
  const width = Math.max(360, ...items.map(item => item.label.length * 7 + 260))
  let start = -Math.PI / 2
  const radius = 88
  const y = height / 2 + 16
  const point = (angle: number) => `${110 + radius * Math.cos(angle)} ${y + radius * Math.sin(angle)}`
  const slices = items.map((item, index) => {
    const angle = 2 * Math.PI * item.value / total
    const end = start + angle
    const color = chartColor(index)
    const part = angle === 0 ? '' : item.value === total
      ? `<circle cx="110" cy="${y}" r="${radius}" fill="${color}"/>`
      : `<path d="M 110 ${y} L ${point(start)} A ${radius} ${radius} 0 ${angle > Math.PI ? 1 : 0} 1 ${point(end)} Z" fill="${color}"/>`
    start = end
    const value = header[0].includes('showData') ? ` (${item.value})` : ''
    return `${part}<rect x="221" y="${53 + index * 23}" width="12" height="12" fill="${color}"/><text x="241" y="${64 + index * 23}">${escapeSvg(item.label + value)}</text>`
  })
  return diagramSvg(width, height, title, `<text x="18" y="28" font-weight="700">${escapeSvg(title)}</text>${slices.join('')}`)
}

export function renderDiagram(source: string): string | null {
  const text = source.trim()
  if (/^\s*%%\s*\{/m.test(text)) return null
  const [kind, ...lines] = text.split(/\r?\n/).map(line => line.trim()).filter(line => line && !line.startsWith('%%'))
  if (/^xychart(?:-beta)?(?: vertical)?$/.test(kind) && !/[<`]/.test(text)) return xyChart(lines)
  if (lines.every(line => !/[<>`]/.test(line.replace(/--?>>/g, '')))) {
    if (kind === 'sequenceDiagram') return sequence(lines)
    if (kind === 'gantt') return gantt(lines)
  }
  if (!/[<`]/.test(text)) {
    const relation = relationships(kind, lines)
    if (relation) return relation
  }
  return flowchart(text) ?? pie(text)
}
