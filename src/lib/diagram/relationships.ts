import { chartColor, diagramSvg, escapeSvg } from './svg'

interface Card { name: string; fields: string[]; terminal?: boolean }
interface Relationship { from: string; to: string; label: string; dashed?: boolean; ends?: [string, string] }

const cardinality: Record<string, string> = { '||': '1', '|o': '0..1', 'o|': '0..1',
  '}o': '0..*', 'o{': '0..*', '}|': '1..*', '|{': '1..*' }

/** Route return edges in their own lanes so cyclic relationships stay visible. */
export function relationships(kind: string, lines: string[]): string | null {
  const state = kind === 'stateDiagram-v2' || kind === 'stateDiagram'
  if (!state && kind !== 'erDiagram') return null
  const cards = new Map<string, Card>()
  const edges: Relationship[] = []
  function card(id: string) {
    if (!cards.has(id)) cards.set(id, { name: id, fields: [] })
    return cards.get(id)!
  }
  let fields: Card | undefined
  for (const line of lines) {
    if (fields) {
      if (line === '}') { fields = undefined; continue }
      if (!/^[\w[\]()-]+\s+[\w-]+(?:\s+(?:PK|FK|UK)(?:,\s*(?:PK|FK|UK))*)?$/.test(line)) return null
      fields.fields.push(line)
      continue
    }
    if (state) {
      const alias = /^state "([^"]+)" as ([\w-]+)$/.exec(line)
      if (alias) { card(alias[2]).name = alias[1]; continue }
      const edge = /^([\w-]+|\[\*\])\s*-->\s*([\w-]+|\[\*\])(?:\s*:\s*(.+))?$/.exec(line)
      if (!edge) return null
      const from = edge[1] === '[*]' ? '[start]' : edge[1]
      const to = edge[2] === '[*]' ? '[end]' : edge[2]
      card(from).terminal = from === '[start]'
      card(to).terminal = to === '[end]'
      edges.push({ from, to, label: edge[3] || '' })
    } else {
      const entity = /^([\w-]+)\s*\{$/.exec(line)
      if (entity) { fields = card(entity[1]); continue }
      const edge = /^([\w-]+)\s+([}|o]{2})(--|\.\.)([o|{]{2})\s+([\w-]+)\s*:\s*"?([^"]+)"?$/.exec(line)
      if (!edge || !cardinality[edge[2]] || !cardinality[edge[4]]) return null
      card(edge[1]); card(edge[5])
      edges.push({ from: edge[1], to: edge[5], label: edge[6], dashed: edge[3] === '..',
        ends: [cardinality[edge[2]], cardinality[edge[4]]] })
    }
  }
  if (fields || !cards.size || !edges.length) return null
  const width = Math.max(130, ...[...cards.values()].flatMap(c => [c.name, ...c.fields].map(v => v.length * 8 + 32)))
  const center = new Map<string, number>()
  let y = 16, boxes = ''
  for (const [id, c] of cards) {
    const h = c.terminal ? 22 : 38 + c.fields.length * 22
    center.set(id, y + h / 2)
    if (c.terminal) {
      boxes += `<circle cx="${width+14}" cy="${y+h/2}" r="7" fill="currentColor"/>`
      if (id === '[end]') boxes += `<circle cx="${width+14}" cy="${y+h/2}" r="10" fill="none" stroke="currentColor"/>`
    } else {
      boxes += `<rect x="14" y="${y}" width="${width}" height="${h}" rx="4" fill="none" stroke="${chartColor(0)}"/><text x="26" y="${y+24}" font-weight="600">${escapeSvg(c.name)}</text>`
      if (c.fields.length) boxes += `<path d="M 14 ${y+34} h ${width}" stroke="currentColor" opacity=".3"/>`
      c.fields.forEach((f,i) => { boxes += `<text x="26" y="${y+52+i*22}">${escapeSvg(f)}</text>` })
    }
    y += h + 28
  }
  // Spread incoming and outgoing ports along each card's right edge.
  const ports = new Map<string, number[]>()
  for (const [id, c] of cards) {
    const count = edges.reduce((n,e) => n + Number(e.from === id) + Number(e.to === id), 0)
    const span = c.terminal ? 0 : Math.min(24, (count-1)*9)
    ports.set(id, Array.from({length:count}, (_,i) => center.get(id)! - span/2 + i*span/Math.max(1,count-1)))
  }
  const labelX = width + 68 + edges.length * 18
  const annotations: { y: number; lane: number; text: string; color: string }[] = []
  let routes = '', maxX = width
  for (const [i,e] of edges.entries()) {
    const top = ports.get(e.from)!.shift()!, bottom = ports.get(e.to)!.shift()!
    const x = width + 14, lane = x + 40 + i*18
    const a = x + (cards.get(e.from)!.terminal ? 8 : 0), b = x + (cards.get(e.to)!.terminal ? 10 : 0)
    const label = e.ends ? e.label + ' (' + e.ends.join(' → ') + ')' : e.label
    const mid = (top + bottom)/2
    routes += `<path d="M ${a} ${top} H ${lane} V ${bottom} H ${b}" fill="none" stroke="${chartColor(i)}" ${e.dashed ? 'stroke-dasharray="4 3"' : ''}/>`
    if (state) routes += `<path d="M ${b} ${bottom} l 7 -4 v 8 Z" fill="${chartColor(i)}"/>`
    if (label) annotations.push({ y: mid, lane, text: label, color: chartColor(i) })
    maxX = Math.max(maxX, label ? labelX + label.length * 8 + 14 : lane + 14)
  }
  let lastLabel = 0
  for (const item of annotations.sort((a,b) => a.y-b.y)) {
    const baseline = Math.max(item.y, lastLabel + 20)
    routes += `<path d="M ${item.lane} ${item.y} L ${labelX-8} ${baseline}" fill="none" stroke="${item.color}" stroke-dasharray="2 3"/><text x="${labelX}" y="${baseline+4}" font-size="13">${escapeSvg(item.text)}</text>`
    lastLabel = baseline
  }
  return diagramSvg(maxX, Math.max(y, lastLabel + 18), state ? 'State diagram' : 'Entity relationships', routes + boxes)
}
