import { diagramSvg, escapeSvg } from './svg'

type Event = { kind: 'message'; from: string; to: string; dashed: boolean; label: string }
  | { kind: 'alt' | 'else' | 'end' | 'loop' | 'opt'; label: string }

export function sequence(lines: string[]): string | null {
  const participants = new Map<string, string>()
  const events: Event[] = []
  for (const line of lines) {
    const actor = /^participant\s+([\w-]+)(?:\s+as\s+(.+))?$/.exec(line)
    if (actor) { participants.set(actor[1], actor[2] || actor[1]); continue }
    const message = /^([\w-]+?)(--?>>)([\w-]+):\s*(.+)$/.exec(line)
    if (message) {
      const [, from, arrow, to, label] = message
      if (from === to) return null
      for (const id of [from, to]) if (!participants.has(id)) participants.set(id, id)
      events.push({ kind: 'message', from, to, label, dashed: arrow.startsWith('--') })
      continue
    }
    const group = /^(alt|else|opt|loop)\s+(.+)$/.exec(line)
    if (group) events.push({ kind: group[1] as 'alt' | 'else' | 'opt' | 'loop', label: group[2] })
    else if (line === 'end') events.push({ kind: 'end', label: '' })
    else return null
  }
  if (!participants.size || !events.length) return null
  const ids = [...participants.keys()]
  const col = Math.max(145, ...events.map(e => e.label.length * 8 + 32), ...[...participants.values()].map(v => v.length * 8 + 30))
  const x = (id: string) => (ids.indexOf(id) + .5) * col
  const width = ids.length * col, height = 132 + events.length * 45
  const labels = (x: number, y: number, value: string) => `<text x="${x}" y="${y}" text-anchor="middle">${escapeSvg(value)}</text>`
  let marks = ''
  for (const [id, label] of participants) {
    const cx = x(id)
    marks += `<path d="M ${cx} 44 V ${height-44}" class="diagram-lifeline"/>`
    for (const top of [10, height-44]) {
      marks += `<g class="folio-diagram-node diagram-heading"><rect x="${cx-col*.43}" y="${top}" width="${col*.86}" height="34" rx="4"/>${labels(cx, top+22, label)}</g>`
    }
  }
  const groups: { y: number; kind: string }[] = []
  for (const [index, event] of events.entries()) {
    const y = 78 + index * 45
    if (event.kind === 'message') {
      const a = x(event.from), b = x(event.to), d = Math.sign(b - a)
      marks += labels((a+b)/2, y-6, event.label)
      marks += `<path d="M ${a} ${y} H ${b}" class="folio-diagram-edge" ${event.dashed ? 'stroke-dasharray="6 4"' : ''}/><path d="M ${b} ${y} l ${-d*8} -4 v 8 Z" class="folio-diagram-arrow"/>`
    } else if (event.kind === 'end') {
      const group = groups.pop()
      if (!group) return null
      const inset = 5 + groups.length * 7
      marks += `<rect x="${inset}" y="${group.y-19}" width="${width-2*inset}" height="${y-group.y+12}" class="diagram-group-frame"/>`
    } else {
      if (event.kind === 'else') {
        if (groups.at(-1)?.kind !== 'alt') return null
        marks += `<path d="M 12 ${y-18} H ${width-12}" class="diagram-group-frame"/>`
      } else groups.push({ y, kind: event.kind })
      const inset = 5 + Math.max(0, groups.length - 1) * 7
      if (event.kind !== 'else') {
        marks += `<path d="M ${inset} ${y-19} h 45 v 13 l -7 6 h -38 Z" class="diagram-node-face"/>` + labels(inset+20, y-5, event.kind)
      }
      marks += labels(width/2, y+3, '[' + event.label + ']')
    }
  }
  return groups.length ? null : diagramSvg(width, height, 'Sequence diagram', marks)
}
