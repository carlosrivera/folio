export class ChartDataError extends Error {
  constructor(message: string, readonly line: number) { super(message) }
}

export type CsvRow = { cells: string[]; line: number }

export function parseCsv(source: string): CsvRow[] {
  const candidates = [',', ';', '\t', '|']
  const counts = [0, 0, 0, 0]
  const first = source.trimStart().split(/\r?\n/, 1)[0]
  let quoted = false
  for (const char of first) {
    if (char === '"') quoted = !quoted
    const index = candidates.indexOf(char)
    if (!quoted && index >= 0) counts[index]++
  }
  const separator = candidates[counts.indexOf(Math.max(...counts))]
  const rows: CsvRow[] = []
  let row: string[] = []
  let cell = ''
  let line = 1
  let rowLine = 1
  quoted = false
  const addRow = () => {
    row.push(cell.trim())
    if (separator === '|') {
      if (row[0] === '') row.shift()
      if (row.at(-1) === '') row.pop()
    }
    if (row.some(Boolean) && !row.every(value => /^:?-{2,}:?$/.test(value))) rows.push({ cells: row, line: rowLine })
    row = []
    cell = ''
  }

  for (let index = 0; index < source.length; index++) {
    const char = source[index]
    if (char === '"' && quoted && source[index + 1] === '"') {
      cell += '"'
      index++
    } else if (char === '"' && (quoted || !cell.trim())) {
      quoted = !quoted
    } else if (char === separator && !quoted) {
      row.push(cell.trim())
      cell = ''
    } else if (char === '\n') {
      if (quoted) cell += '\n'
      else addRow()
      line++
      if (!quoted) rowLine = line
    } else if (char !== '\r') cell += char
  }
  if (quoted) throw new ChartDataError('A quoted CSV field is missing its closing quote.', rowLine)
  if (cell || row.length) addRow()
  return rows
}

export function csvNumber(source: string, line: number, label: string): number {
  let text = source.trim().replace(/[\s\u00a0€$£¥%]/g, '').replace(/^\((.+)\)$/, '-$1').replace(/−/g, '-')
  const suffix = text.match(/[KMB]$/i)?.[0].toUpperCase()
  if (suffix) text = text.slice(0, -1)
  if (text.includes(',') && text.includes('.')) {
    text = text.lastIndexOf(',') > text.lastIndexOf('.') ? text.replace(/\./g, '').replace(',', '.') : text.replace(/,/g, '')
  } else if (text.includes(',')) {
    text = /^-?\d{1,3}(?:,\d{3})+$/.test(text) ? text.replace(/,/g, '') : text.replace(',', '.')
  }
  const value = Number(text) * (suffix ? { K: 1e3, M: 1e6, B: 1e9 }[suffix]! : 1)
  if (!text || !Number.isFinite(value) || Math.abs(value) > 1e100) throw new ChartDataError(`“${source}” is not a number in “${label}”.`, line)
  return value
}
