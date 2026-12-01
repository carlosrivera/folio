import { chartColor, diagramSvg, escapeSvg } from './svg'

const day = 86_400_000
export function gantt(lines: string[]): string | null {
  let title = 'Schedule', section = '', format = '%Y-%m-%d'
  const tasks: { label: string; section: string; start: number; end: number; status: string }[] = []
  const ends = new Map<string, number>()
  for (const line of lines) {
    if (line.startsWith('title ')) { title = line.slice(6); continue }
    if (line.startsWith('section ')) { section = line.slice(8); continue }
    if (line === 'dateFormat YYYY-MM-DD') continue
    if (/^axisFormat (%b %d|%Y-%m-%d)$/.test(line)) { format = line.slice(11); continue }
    const task = /^([^:]+):\s*(?:(done|active|crit)\s*,\s*)?([\w-]+)\s*,\s*(\d{4}-\d{2}-\d{2}|after [\w-]+)\s*,\s*(\d+)d$/.exec(line)
    if (!task) return null
    const [, name, status, id, date, duration] = task
    const start = date.startsWith('after ') ? ends.get(date.slice(6)) : Date.parse(date)
    if (start === undefined || !Number.isFinite(start) || ends.has(id) || !Number(duration)) return null
    const end = start + Number(duration) * day
    if (!Number.isFinite(new Date(end).valueOf())) return null
    tasks.push({label:name.trim(), section, status, start, end})
    ends.set(id, end)
  }
  if (!tasks.length) return null
  const first = Math.min(...tasks.map(t => t.start)), last = Math.max(...tasks.map(t => t.end))
  const left = Math.max(170, ...tasks.map(t => Math.max(t.label.length, t.section.length)*8+24))
  const x = (time: number) => left + (time-first)/(last-first)*490
  let y = 68, previous: string | undefined
  let marks = `<text x="12" y="26" font-size="20" font-weight="600">${escapeSvg(title)}</text>`
  const sections = [...new Set(tasks.map(task => task.section))]
  for (const task of tasks) {
    if (task.section && task.section !== previous) {
      marks += `<text x="12" y="${y}" font-weight="bold">${escapeSvg(task.section)}</text>`
      y += 23
    }
    previous = task.section
    const color = chartColor(sections.indexOf(task.section))
    marks += `<text x="12" y="${y}">${escapeSvg(task.label)}</text><rect x="${x(task.start)}" y="${y-12}" width="${x(task.end)-x(task.start)}" height="16" rx="2" fill="${color}" opacity="${task.status === 'done' ? .65 : 1}"><title>${escapeSvg(task.status || 'Scheduled')}</title></rect>`
    y += 28
  }
  const step = Math.max(1, Math.ceil((last-first)/day/5))*day
  for (let t = first; t <= last; t += step) {
    const d = new Date(t)
    const label = format === '%b %d' ? d.toLocaleDateString('en-US',{month:'short',day:'2-digit',timeZone:'UTC'}) : d.toISOString().slice(0,10)
    marks += `<text x="${x(t)}" y="${y+5}" text-anchor="middle" font-size="12">${label}</text>`
  }
  return diagramSvg(left+540, y+19, title, marks)
}
