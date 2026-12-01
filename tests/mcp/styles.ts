import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { copyFile, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { promisify } from 'node:util'
import { PDFDict, PDFDocument, PDFName, PDFRawStream, PDFString } from 'pdf-lib'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { saveFolio, openFolio } from '../../electron/folio-document'
import { captureFolioStyles } from '../../src/lib/folio-styles'
import { parseDocument } from '../../src/lib/document'

const directory = await mkdtemp(path.join(os.tmpdir(), 'folio-native-mcp-'))
const filePath = path.join(directory, 'native.folio')
await mkdir(path.join(directory, 'draft'))
await saveFolio(filePath, '---\ntheme: editorial\n---\n\n# Native MCP', captureFolioStyles(await readFile('src/styles.css', 'utf8'), 'editorial'), null, path.join(directory, 'draft'), null)
const client = new Client({ name: 'folio-native-test', version: '1.0.0' })
const main = ['--require', path.resolve('tests/support/headless.cjs'), path.resolve('dist-electron/main.js')]
const hostEnv = { FOLIO_TEST_USER_DATA: directory }
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [...main, '--mcp'],
  env: hostEnv,
  stderr: 'pipe',
})
try {
  await client.connect(transport)
  const tools = await client.listTools()
  assert.equal(tools.tools.length, 12)
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const result = await client.callTool({ name, arguments: { filePath, ...args } })
    assert.ok(!result.isError, JSON.stringify(result))
    const content = result.content as Array<{ type: string; text: string }>
    return JSON.parse(content.find(item => item.type === 'text')!.text)
  }
  const listed = await call('folio_list_styles')
  assert.ok(listed.availableFonts.some((font: { label: string }) => font.label === 'Space Grotesk'))
  const created = await call('folio_create_style', { name: 'Native paper', theme: 'scientific', overrides: { 'font-body': 'Georgia, serif', heading: '#123456' } })
  await call('folio_apply_style', { styleId: created.id })
  const opened = await openFolio(filePath)
  assert.equal(opened.styles.activeStyleId, created.id)
  assert.deepEqual(opened.styles.tokens, captureFolioStyles(await readFile('src/styles.css', 'utf8'), 'scientific').tokens)
  assert.equal(parseDocument(opened.content).metadata.themeOverrides['font-body'], 'Georgia, serif')

  const inputPath = path.join(directory, 'math.md')
  await writeFile(inputPath, '---\ntitle: Álgebra\nlayout: simple\norientation: landscape\n---\n\n# Método\n\n![Folio icon](image.png)\n\n$$x^2 + y^2 = z^2$$\n\n[Website](https://example.com/) · [Email](mailto:hello@example.com) · [Go to appendix](#appendix)\n\n<!-- pagebreak -->\n\n## Appendix\n\nFinal page.\n')
  await copyFile('build/icon.png', path.join(directory, 'image.png'))
  const outputPath = path.join(directory, 'out', 'mcp.pdf')
  const result = await call('folio_export_pdf', { inputPath, outputPath })
  const pdf = await PDFDocument.load(await readFile(outputPath))
  assert.equal(result.path, outputPath)
  assert.equal(result.pageCount, pdf.getPageCount())
  assert.equal(pdf.getTitle(), 'Álgebra')
  const { width, height } = pdf.getPage(0).getSize()
  assert.ok(width > height)
  assert.ok(pdf.catalog.has(PDFName.of('Outlines')))
  assert.ok(pdf.context.enumerateIndirectObjects().some(([, object]) =>
    object instanceof PDFRawStream && object.dict.get(PDFName.of('Subtype')) === PDFName.of('Image')))
  assert.ok(pdf.catalog.has(PDFName.of('StructTreeRoot')), 'Chromium accessibility tags must survive PDF finishing')
  const links = pdf.getPages().flatMap(page => (page.node.Annots()?.asArray() ?? [])
    .map(reference => pdf.context.lookup(reference, PDFDict)))
    .filter(annotation => annotation.get(PDFName.of('Subtype')) === PDFName.of('Link'))
  const destinations = links.map(link => link.lookupMaybe(PDFName.of('A'), PDFDict)
    ?.lookupMaybe(PDFName.of('URI'), PDFString)?.decodeText())
  assert.ok(destinations.includes('https://example.com/'))
  assert.ok(destinations.includes('mailto:hello@example.com'))
  assert.ok(links.some(link => link.has(PDFName.of('Dest'))), 'Expected a document-internal link')

  // A completed export keeps the MCP session available for the next call.
  assert.equal((await client.listTools()).tools.length, 12)
  const cliPath = path.join(directory, 'out', 'cli.pdf')
  const run = promisify(execFile)
  const args = [...main, '--export-pdf', '--input', inputPath, '--output', cliPath]
  const { stdout } = await run(process.execPath, args, { env: { ...process.env, ...hostEnv } })
  assert.equal(JSON.parse(stdout).pageCount, result.pageCount)
  assert.equal((await PDFDocument.load(await readFile(cliPath))).getTitle(), 'Álgebra')
  await assert.rejects(run(process.execPath, [...args, '--unexpected']), /Unknown option/)
  console.log('Desktop MCP and CLI passed, including style persistence, equations, local images, landscape PDF, and bookmarks.')
} finally { await client.close(); await transport.close(); await rm(directory, { recursive: true, force: true }) }
