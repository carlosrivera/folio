import { diagramSvg, escapeSvg } from './svg'

interface Card { name: string; fields: [string, string, string][]; terminal?: boolean }
interface Relationship { from: string; to: string; label: string; dashed?: boolean; ends?: [string, string] }

const cardinality: Record<string, string> = { '||': '1', '|o': '0..1', 'o|': '0..1',
  '}o': '0..*', 'o{': '0..*', '}|': '1..*', '|{': '1..*' }

interface Box { x: number; y: number; width: number; height: number; row: number }

// ER cardinalities are read moving away from the entity: the outer glyph
// denotes the maximum and the inner glyph denotes the minimum.
function cardinalityMark(end: string, x: number, y: number, down: boolean) {
  const many = end.endsWith('*')
  const optional = end.startsWith('0')
  const maximum = many ? 'M -6 1 L 0 11 L 6 1' : 'M -6 6 H 6'
  const minimum = optional ? '<circle cy="16" r="4" class="diagram-paper"/>' : '<path d="M -6 12 H 6"/>'
  return `<g transform="translate(${x} ${y}) scale(1 ${down ? 1 : -1})" class="diagram-rule"><title>${end}</title><path d="${maximum}"/>${minimum}</g>`
}

function cardLayers(cards: Map<string, Card>, edges: Relationship[]) {
  const incoming = new Set(edges.map(edge => edge.to))
  const next = new Map<string, string[]>()
  for (const { from, to } of edges) {
    if (!next.has(from)) next.set(from, [])
    next.get(from)!.push(to)
  }
  const rows: string[][] = []
  const seen = new Set<string>()
  function visit(roots: string[]) {
    let frontier = roots
    while (frontier.length) {
      const row = [...new Set(frontier)].filter(id => !seen.has(id))
      if (!row.length) break
      rows.push(row)
      row.forEach(id => seen.add(id))
      frontier = row.flatMap(id => next.get(id) ?? [])
    }
  }
  visit([...cards.keys()].filter(id => !incoming.has(id)))
  for (const id of cards.keys()) if (!seen.has(id)) visit([id])
  return rows
}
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
      const [type, name, ...keys] = line.split(/\s+/)
      fields.fields.push([type, name, keys.join(' ')])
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
  const rows = cardLayers(cards, edges)
  const columns = [54, 74, 38]
  for (const c of cards.values()) for (const field of c.fields) {
    field.forEach((value, i) => { columns[i] = Math.max(columns[i], value.length * 8 + 18) })
  }
  const widestName = Math.max(...[...cards.values()].map(c => c.name.length * 9 + 26))
  const width = Math.max(state ? 126 : columns.reduce((a, b) => a + b), widestName)
  const gap = 64
  const graphWidth = Math.max(...rows.map(row => row.length)) * (width + gap) - gap + 44
  const boxes = new Map<string, Box>()
  let y = 16, nodes = ''
  rows.forEach((row, rank) => {
    let rowHeight = 0
    row.forEach((id, index) => {
      const c = cards.get(id)!
      const x = graphWidth / 2 + (index - (row.length - 1) / 2) * (width + gap)
      const height = c.terminal ? 20 : 36 + c.fields.length * 26
      const left = x - width / 2
      boxes.set(id, { x, y, width: c.terminal ? 20 : width, height, row: rank })
      rowHeight = Math.max(rowHeight, height)
      if (c.terminal) {
        if (id === '[end]') nodes += `<circle cx="${x}" cy="${y+10}" r="9" class="diagram-node-face"/>`
        nodes += `<circle cx="${x}" cy="${y+10}" r="6" class="diagram-terminal"/>`
        return
      }
      nodes += `<rect x="${left}" y="${y}" width="${width}" height="${height}" rx="${state ? 5 : 0}" class="diagram-node-face"/>`
      nodes += `<text x="${x}" y="${y+23}" text-anchor="middle" class="diagram-heading">${escapeSvg(c.name)}</text>`
      c.fields.forEach((field, i) => {
        const top = y + 36 + i * 26
        nodes += `<rect x="${left+1}" y="${top}" width="${width-2}" height="25" class="${i % 2 ? 'diagram-band' : 'diagram-paper'}"/><path d="M ${left} ${top} h ${width}" class="diagram-rule"/>`
        let col = left
        for (const [j, value] of field.entries()) {
          if (j) nodes += `<path d="M ${col} ${top} v 26" class="diagram-rule"/>`
          nodes += `<text x="${col+8}" y="${top+18}">${escapeSvg(value)}</text>`
          col += columns[j]
        }
      })
    })
    y += rowHeight + gap
  })
  let links = '', labels = '', minX = 0, maxX = graphWidth
  let leftLane = 0, rightLane = graphWidth
  function lanePosition(edge: Relationship, from: boolean) {
    const source = boxes.get(edge.from)!, target = boxes.get(edge.to)!
    if (target.row === source.row + 1) return from ? target.x : source.x
    return source.x < graphWidth / 2 ? -1 : graphWidth + 1
  }
  function port(box: Box, edge: Relationship, from: boolean) {
    const id = from ? edge.from : edge.to
    if (cards.get(id)!.terminal) return box.x
    const siblings = edges.filter(e => (from ? e.from : e.to) === id)
    siblings.sort((a, b) => lanePosition(a, from) - lanePosition(b, from))
    return box.x + (siblings.indexOf(edge) - (siblings.length - 1)/2) * box.width / (siblings.length + 1)
  }
  for (const e of edges) {
    const a = boxes.get(e.from)!, b = boxes.get(e.to)!
    const x1 = port(a, e, true), x2 = port(b, e, false)
    const y1 = a.y + (cards.get(e.from)!.terminal ? 16 : a.height)
    const y2 = b.y + (cards.get(e.to)!.terminal ? 1 : 0)
    let d: string, lx: number, ly: number
    if (b.row === a.row + 1) {
      const mid = (y1 + y2) / 2
      d = `M ${x1} ${y1} V ${y1+16} C ${x1} ${mid+5}, ${x2} ${mid-5}, ${x2} ${y2-16} V ${y2}`
      lx = (x1+x2)/2
      ly = mid
    } else {
      const onLeft = a.x < graphWidth / 2
      const lane = onLeft ? leftLane : rightLane
      if (onLeft) leftLane -= 24
      else rightLane += 24
      d = `M ${x1} ${y1} V ${y1+22} H ${lane} V ${y2-22} H ${x2} V ${y2}`
      lx = lane
      ly = (y1+y2)/2
      minX = Math.min(minX, lane - 12)
      maxX = Math.max(maxX, lane + 12)
    }
    links += `<path d="${d}" class="folio-diagram-edge" ${e.dashed ? 'stroke-dasharray="5 4"' : ''}/>`
    if (e.ends) links += cardinalityMark(e.ends[0], x1, y1, true) + cardinalityMark(e.ends[1], x2, y2, false)
    else links += `<path d="M ${x2} ${y2} l -4 -7 h 8 Z" class="folio-diagram-arrow"/>`
    if (e.label) {
      const labelWidth = e.label.length * 7.8 + 12
      minX = Math.min(minX, lx - labelWidth / 2 - 8)
      maxX = Math.max(maxX, lx + labelWidth / 2 + 8)
      labels += `<text x="${lx}" y="${ly+4}" class="folio-diagram-edge-label">${escapeSvg(e.label)}</text>`
    }
  }
  const drawing = `<g transform="translate(${-minX} 0)">${links}${nodes}${labels}</g>`
  return diagramSvg(maxX - minX, y-gap+22, state ? 'State diagram' : 'Entity relationships', drawing)
}
