import { Buffer } from 'node:buffer'

export interface ExportOutlineEntry { title: string; level: number; page: number }
export interface ExportReport {
  pageCount: number
  coverColor: string | null
  outline: ExportOutlineEntry[]
  landscapePages: number[]
  paperOrientation?: 'portrait' | 'landscape'
  darkPages?: number[]
  metadata: { title: string; author: string; subject: string; keywords: string[] }
}

const ref = (id: number) => `${id} 0 R`
const reference = /\b(\d+) 0 R\b/g

function readChromiumPdf(source: Buffer) {
  const footer = source.lastIndexOf('startxref')
  const start = footer < 0 ? NaN : Number(source.toString('latin1', footer).match(/^startxref\s+(\d+)\s+%%EOF\s*$/)?.[1])
  // Only decode the cross-reference table and the objects we actually edit.
  // Image streams in a large PDF can stay in their original byte buffers.
  const offsetTable = Number.isSafeInteger(start) && start < footer ? source.toString('latin1', start, footer) : ''
  if (!Number.isSafeInteger(start) || !offsetTable.startsWith('xref')) {
    throw new Error('Chromium PDF has an unsupported cross-reference table')
  }
  const [table, trailer] = offsetTable.split(/\btrailer\b/, 2)
  const root = Number(trailer?.match(/\/Root\s+(\d+) 0 R\b/)?.[1])
  const size = Number(trailer?.match(/\/Size\s+(\d+)/)?.[1])
  if (!root || !size) throw new Error('Chromium PDF is missing its catalog')

  const offsets = new Map<number, number>()
  const lines = table.trim().split(/\r?\n/).slice(1)
  for (let line = 0; line < lines.length;) {
    const [first, count] = lines[line++].trim().split(/\s+/).map(Number)
    for (let offset = 0; offset < count; offset++) {
      const match = lines[line++]?.match(/^(\d{10}) 00000 n/)
      if (match) offsets.set(first + offset, Number(match[1]))
    }
  }
  const endOffsets = new Map<number, number>()
  const ordered = [...offsets.values()].sort((a, b) => a - b)
  ordered.forEach((offset, index) => endOffsets.set(offset, ordered[index + 1] ?? start))
  const object = (id: number) => {
    const offset = offsets.get(id)
    if (offset === undefined) throw new Error(`Chromium PDF references missing object ${id}`)
    const body = source.toString('latin1', offset, endOffsets.get(offset))
    return body.slice(body.indexOf('obj') + 3, body.lastIndexOf('endobj')).trim()
  }
  return { root, size, start, object }
}

function pdfText(value: string): string {
  // PDF Unicode strings use UTF-16BE with a byte order mark. Encoding as hex
  // keeps all user text out of the PDF dictionary syntax.
  return '<FEFF' + Buffer.from(value, 'utf16le').swap16().toString('hex').toUpperCase() + '>'
}

function dictionaryValue(dictionary: string, name: string, value: string): string {
  const cleaned = dictionary.replace(new RegExp(`/${name}\\s+(?:\\d+ 0 R|-?\\d+|/\\w+)\\b`), '')
  const end = cleaned.lastIndexOf('>>')
  return cleaned.slice(0, end) + `\n/${name} ${value}\n>>`
}

interface Bookmark extends ExportOutlineEntry { children: Bookmark[] }

function bookmarks(entries: ExportOutlineEntry[]): Bookmark[] {
  const root: Bookmark[] = []
  const ancestors: Bookmark[] = []
  for (const entry of entries) {
    while (ancestors.at(-1) && ancestors.at(-1)!.level >= entry.level) ancestors.pop()
    const node = { ...entry, children: [] }
    ;(ancestors.at(-1)?.children ?? root).push(node)
    ancestors.push(node)
  }
  return root
}

/** Add Folio metadata as an incremental update to Chromium's tagged PDF. */
export function finishPdf(input: Uint8Array, report?: ExportReport): { bytes: Uint8Array; pageCount: number } {
  const original = Buffer.from(input.buffer, input.byteOffset, input.byteLength)
  const pdf = readChromiumPdf(original)
  const catalog = pdf.object(pdf.root)
  const pageTree = Number(catalog.match(/\/Pages\s+(\d+) 0 R\b/)?.[1])
  const pages: number[] = []
  function visit(id: number) {
    const object = pdf.object(id)
    if (/\/Type\s*\/Page\b/.test(object)) {
      pages.push(id)
      return
    }
    const kids = object.match(/\/Kids\s*\[([^\]]*)\]/)?.[1] ?? ''
    for (const child of kids.matchAll(reference)) visit(Number(child[1]))
  }
  visit(pageTree)
  if (!pages.length) throw new Error('Chromium did not print a PDF page')
  if (!report) return { bytes: input, pageCount: pages.length }

  const added = new Map<number, string>()
  let next = pdf.size
  for (const index of report.landscapePages) {
    const id = pages[index - 1]
    if (id !== undefined && report.paperOrientation !== 'landscape') {
      added.set(id, dictionaryValue(pdf.object(id), 'Rotate', '270'))
    }
  }

  const roots = bookmarks(report.outline)
  if (roots.length) {
    const outline = next++
    function writeLevel(level: Bookmark[], parent: number) {
      const ids = level.map(() => next++)
      level.forEach((node, index) => {
        const id = ids[index]
        const page = pages[Math.max(0, Math.min(pages.length - 1, node.page - 1))]
        const children = node.children.length ? writeLevel(node.children, id) : undefined
        const links = [
          index > 0 ? `/Prev ${ref(ids[index - 1])}` : '',
          index < ids.length - 1 ? `/Next ${ref(ids[index + 1])}` : '',
          children ? `/First ${ref(children.first)} /Last ${ref(children.last)} /Count -${node.children.length}` : '',
        ]
        added.set(id, `<< /Title ${pdfText(node.title)} /Parent ${ref(parent)} /Dest [${ref(page)} /Fit] ${links.join(' ')} >>`)
      })
      return { first: ids[0], last: ids.at(-1)! }
    }
    const { first, last } = writeLevel(roots, outline)
    added.set(outline, `<< /Type /Outlines /First ${ref(first)} /Last ${ref(last)} /Count ${roots.length} >>`)
    added.set(pdf.root, dictionaryValue(dictionaryValue(catalog, 'Outlines', ref(outline)), 'PageMode', '/UseOutlines'))
  }

  const info = next++
  const { metadata } = report
  added.set(info, `<< /Title ${pdfText(metadata.title)} /Author ${pdfText(metadata.author)} /Subject ${pdfText(metadata.subject)}
    /Keywords ${pdfText(metadata.keywords.join(', '))} /Creator (Folio) /Producer (Folio) >>`)
  const objects: string[] = ['\n']
  const crossReference: string[] = ['xref\n']
  let offset = original.byteLength + 1
  for (const [id, object] of [...added].sort(([a], [b]) => a - b)) {
    crossReference.push(`${id} 1\n${String(offset).padStart(10, '0')} 00000 n \n`)
    const entry = `${id} 0 obj\n${object}\nendobj\n`
    offset += Buffer.byteLength(entry, 'latin1')
    objects.push(entry)
  }
  const trailer = `trailer\n<< /Size ${next} /Root ${ref(pdf.root)} /Info ${ref(info)} /Prev ${pdf.start} >>\nstartxref\n${offset}\n%%EOF\n`
  return { bytes: Buffer.concat([original, Buffer.from(objects.join('') + crossReference.join('') + trailer, 'latin1')]), pageCount: pages.length }
}
