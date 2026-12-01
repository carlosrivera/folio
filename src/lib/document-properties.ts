import { parseDocument, isMap } from './yaml/grammar.js'
import { editFrontmatter } from './yaml/frontmatter'

/** Preserve unknown keys and YAML comments while applying document controls. */
export function updateDocumentProperties(source: string, values: Record<string, string | boolean>) {
  const frontmatter = source.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)
  const document = parseDocument(frontmatter?.[1] ?? '{}')
  if (document.errors.length || !isMap(document.contents)) throw new Error('Fix the YAML front matter before changing document properties.')
  const changes = new Map<string, string | boolean | null>()
  for (const [key, value] of Object.entries(values)) {
    const camel = key.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase())
    if (camel !== key) changes.set(camel, null)
    if (key === 'toc') changes.set('table-of-contents', null)
    if (key === 'header' || key === 'footer') {
      changes.set(`page-${key}`, null)
      changes.set(`page${key[0].toUpperCase()}${key.slice(1)}`, null)
    }
    changes.set(key, value === '' ? null : value)
  }
  const ending = frontmatter?.[0].includes('\r\n') ? '\r\n' : '\n'
  const yaml = editFrontmatter(frontmatter?.[1] ?? '{}', document, changes).replace(/\r?\n/g, ending)
  const body = frontmatter ? source.slice(frontmatter[0].length) : ending + source
  return `---${ending}${yaml}${ending}---${ending}${body}`
}
