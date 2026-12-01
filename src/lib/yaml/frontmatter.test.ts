import { describe, expect, it } from 'vitest'
import { parseDocument } from '../document'
import { updateDocumentProperties } from '../document-properties'
import { lintDocument } from '../lint'

describe('Folio frontmatter', () => {
  it('recovers valid fields and reports malformed YAML by source line', () => {
    const source = '---\ntitle: A retained title\nclient: [broken\n---\n\n# Content\n'
    const parsed = parseDocument(source)
    expect(parsed.metadata.title).toBe('A retained title')
    expect(parsed.metadata.client).toBe('Client')
    expect(lintDocument(source, parsed)).toContainEqual(expect.objectContaining({
      rule: 'frontmatter-invalid', severity: 'error', line: 2,
    }))
  })

  it('preserves quotes, spacing, comments and the document body when editing a scalar', () => {
    const source = "---\n# Keep this\ntitle:   'Old title'  # inline\n\nclient:  Sample\n---\n\nBody"
    const output = updateDocumentProperties(source, { title: "New writer's title" })
    expect(output).toBe(source.replace("'Old title'", "'New writer''s title'"))
  })
})
