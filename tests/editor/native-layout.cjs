const assert = require('node:assert/strict')
const { readFileSync, mkdtempSync, rmSync } = require('node:fs')
const path = require('node:path')
const { app, BrowserWindow, ipcMain } = require('../support/headless.cjs')

const root = path.resolve(__dirname, '../..')
const profile = mkdtempSync(path.join(require('node:os').tmpdir(), 'folio-native-layout-'))
app.setPath('userData', profile)
const sample = path.join(root, 'samples/folio-rendering-lab.md')
const source = readFileSync(sample, 'utf8')
ipcMain.handle('file:get-startup-document', () => ({ canceled: false, path: sample, content: source }))
ipcMain.handle('file:watch', () => {})
ipcMain.handle('file:resolve-images', () => ({}))
ipcMain.on('document:set-edited', () => {})

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 1440, height: 900,
    webPreferences: { preload: path.join(root, 'dist-electron/preload.cjs'), contextIsolation: true, sandbox: true } })
  try {
    await win.loadFile(path.join(root, 'dist/index.html'))
    const page = await win.page
    await page.waitForSelector('.pagination-output .pagedjs_page')
    await page.locator('.cm-content').evaluate((el, markdown) => {
      const editor = el.cmTile.view
      if (editor.state.doc.toString() !== markdown) editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: markdown } })
    }, source)
    await page.waitForSelector('.pagination-output .folio-native-pages .folio-code-line[data-line="240"]')
    const rendered = await page.locator('.pagination-output').evaluate(root => {
      const numbers = [...root.querySelectorAll('.folio-code-line[data-line]')].map(el => Number(el.dataset.line))
      const trace = [...root.querySelectorAll('.folio-code-line[data-line="109"],.folio-code-continuation')].map(el => el.textContent).join('')
      return { trace, numbers: numbers.filter(n => n >= 101), diagrams: root.querySelectorAll('.mermaid-diagram svg.folio-diagram').length }
    })
    assert.equal(rendered.trace, source.match(/^const trace = .*$/m)[0])
    assert.deepEqual(rendered.numbers, Array.from({ length: 140 }, (_, i) => 101 + i))
    assert.equal(rendered.diagrams, 6)

    const rows = Array.from({ length: 180 }, (_, i) => '| Row ' + (i + 1) + ' | ' + i + ' |')
    const items = Array.from({ length: 150 }, (_, i) => (12 + i) + '. Item ' + (i + 1))
    const listAndTable = ['---', 'layout: simple', '---', '# Run ledger', '', '| Record | Value |', '| --- | --- |', ...rows, '', ...items].join('\n')
    await page.locator('.cm-content').evaluate((el, markdown) => {
      const editor = el.cmTile.view
      editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: markdown } })
    }, listAndTable)
    await page.waitForFunction(() => document.querySelector('.pagination-output .folio-native-pages')?.textContent.includes('Item 150'))
    const fragments = await page.locator('.pagination-output').evaluate(root => ({
      tables: [...root.querySelectorAll('table')].map(table => [table.tHead.textContent, table.tBodies[0].rows.length]),
      records: [...root.querySelectorAll('tbody tr')].map(row => row.cells[0].textContent),
      lists: [...root.querySelectorAll('ol')].map(list => [list.start, list.children.length]),
    }))
    assert.ok(fragments.tables.length > 1 && fragments.lists.length > 1)
    assert.ok(fragments.tables.every(([head, length]) => head.includes('Record') && length > 0))
    assert.deepEqual(fragments.records, rows.map((_, i) => 'Row ' + (i + 1)))
    let ordinal = 12
    for (const [start, count] of fragments.lists) {
      assert.equal(start, ordinal)
      ordinal += count
    }
    assert.equal(ordinal, 162)
    // A border shorthand used as SVG paint silently computes to "none".
    // Exercise the final paginated SVG, including its inherited theme and dark-sheet tokens.
    const nodeColors = new Set()
    const diagram = ['```mermaid', 'flowchart LR', 'A[Source] --> B{Ready?}', '```'].join('\n')
    for (const theme of ['editorial', 'voltage', 'graphite', 'contrast', 'slate', 'nocturne', 'scientific']) {
      const markdown = ['---', 'layout: simple', 'theme: ' + theme, '---', '# ' + theme, '', diagram,
        '', '<!-- dark-page -->', '', diagram, '', '<!-- /dark-page -->'].join('\n')
      await page.locator('.cm-content').evaluate((el, source) => {
        const editor = el.cmTile.view
        editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: source } })
      }, markdown)
      await page.waitForFunction(theme => document.querySelector('.pagination-output h1')?.textContent === theme, theme)
      const paints = await page.locator('.pagination-output .folio-diagram-node rect').evaluateAll(nodes =>
        nodes.map(node => ({
          fill: getComputedStyle(node).fill,
          stroke: getComputedStyle(node).stroke,
          dark: !!node.closest('.folio-dark-sheet'),
        })))
      assert.deepEqual(paints.map(paint => paint.dark), [false, true], theme)
      for (const paint of paints) {
        assert.ok(paint.stroke !== 'none' && paint.stroke !== paint.fill, theme + ' has no visible node outline')
        assert.notEqual(paint.fill, 'none', theme)
      }
      assert.notEqual(paints[0].fill, paints[1].fill, theme + ' lost its dark node treatment')
      nodeColors.add(paints[0].fill)
    }
    assert.equal(nodeColors.size, 7, 'Each light theme supplies its own diagram node fill')
    console.log('Native pagination passed for wrapped code, diagram rendering, table headers, and ordered-list continuations.')
  } catch (error) { console.error(error); process.exitCode = 1 }
  finally { win.destroy(); rmSync(profile, { recursive: true, force: true }); app.exit(process.exitCode || 0) }
})
