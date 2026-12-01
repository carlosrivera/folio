import { isMap, parseDocument, stringify, type YamlDocument } from './grammar.js'

export function readFrontmatter(source: string): Record<string, unknown> {
  const document = parseDocument(source)
  if (!isMap(document.contents)) return {}
  if (document.errors.length) {
    const invalid = document.errors.map(problem => problem.pos[0])
    document.contents.items = document.contents.items.filter(({ key, value }) => {
      const from = key.range?.[0] ?? 0
      const to = value?.range?.[2] ?? key.range?.[2] ?? source.length
      return !invalid.some(offset => offset >= from && offset <= to)
    })
  }
  try {
    const data = document.toJS()
    return data && typeof data === 'object' && !Array.isArray(data) ? data as Record<string, unknown> : {}
  } catch {
    return {}
  }
}

export function editFrontmatter(source: string, document: YamlDocument, changes: Map<string, string | boolean | null>): string {
  if (!isMap(document.contents)) throw new Error('Expected a YAML mapping')
  const pairs = new Map(document.contents.items.map(pair => [pair.key.value, pair]))
  const edits: { from: number; to: number; text: string }[] = []
  const added: Record<string, string | boolean> = {}
  const fallback = () => {
    for (const [key, value] of changes) {
      if (value === null) document.delete(key)
      else document.set(key, value)
    }
    return document.toString().trimEnd()
  }
  if (source !== '{}' && /^\s*\{/.test(source)) return fallback()

  for (const [key, value] of changes) {
    const pair = pairs.get(key)
    if (!pair) {
      if (value !== null) added[key] = value
      continue
    }
    if (value === pair.value?.value) continue
    if (value === null) return fallback()
    const range = pair.value?.range
    if (!range || !pair.value?.type || source.slice(range[0], range[1]).includes('\n')) return fallback()
    const raw = source.slice(range[0], range[1])
    const text = typeof value === 'string' && raw.startsWith("'") && !value.includes('\n')
      ? "'" + value.replace(/'/g, "''") + "'"
      : typeof value === 'string' && raw.startsWith('"')
        ? JSON.stringify(value)
        : stringify(value, { lineWidth: 0 }).trimEnd()
    if (text.includes('\n')) return fallback()
    edits.push({ from: range[0], to: range[1], text })
  }

  let output = source === '{}' ? '' : source
  for (const { from, to, text } of edits.sort((a, b) => b.from - a.from)) {
    output = output.slice(0, from) + text + output.slice(to)
  }
  if (Object.keys(added).length) {
    if (output && !output.endsWith('\n')) output += '\n'
    output += stringify(added).trimEnd()
  }
  return output
}
