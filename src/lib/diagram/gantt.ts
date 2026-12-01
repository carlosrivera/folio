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
  let y = 58, previous: string | undefined
  let bands = '', marks = '', grid = ''
  const sections = [...new Set(tasks.map(task => task.section))]
  const right = left + 490
  for (const task of tasks) {
    if (task.section && task.section !== previous) {
      bands += `<rect x="6" y="${y-16}" width="${right+10}" height="24" class="diagram-band"/>`
      marks += `<text x="16" y="${y+1}" class="diagram-heading">${escapeSvg(task.section)}</text>`
      y += 31
    }
    previous = task.section
    const startX = x(task.start), barWidth = x(task.end)-startX
    marks += `<text x="16" y="${y}">${escapeSvg(task.label)}</text><rect x="${startX}" y="${y-14}" width="${barWidth}" height="19" rx="3" style="--task-accent:${chartColor(sections.indexOf(task.section))}" class="diagram-task diagram-task-${task.status || 'scheduled'}"><title>${escapeSvg(task.status || 'Scheduled')}</title></rect>`
    y += 29
  }
  const days = (last-first) / day
  const step = Math.max(1, Math.ceil(days / (format === '%b %d' ? 8 : 5))) * day
  for (let t = first; t <= last; t += step) {
    const d = new Date(t)
    const label = format === '%b %d' ? d.toLocaleDateString('en-US',{month:'short',day:'2-digit',timeZone:'UTC'}) : d.toISOString().slice(0,10)
    grid += `<path d="M ${x(t)} 40 V ${y-9}" class="diagram-grid"/><text x="${x(t)}" y="${y+9}" text-anchor="middle" font-size="12">${label}</text>`
  }
  const heading = `<text x="${(right+42)/2}" y="25" text-anchor="middle" font-size="19" class="diagram-heading">${escapeSvg(title)}</text>`
  return diagramSvg(right+46, y+22, title, heading + bands + grid + marks)
}
