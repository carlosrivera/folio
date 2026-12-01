const { app, BrowserWindow, dialog } = require('../support/headless.cjs')
const assert = require('node:assert/strict')
const { mkdtemp, readFile, rm, writeFile } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { PDFDocument } = require('pdf-lib')

const root = path.resolve(__dirname, '../..')
const source = [
  '---', 'layout: scientific', 'theme: scientific', 'title: Chart App', '---',
  '# Chart App', '', 'A native chart on a narrow column.', '',
  '```chart bar stacked title="Seasonal sales" values',
  'Quarter,North,South', 'Q1,120,80', 'Q2,150,95', '```',
].join('\n')

app.whenReady().then(async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'folio-charts-'))
  const markdown = path.join(directory, 'charts.md')
  const pdf = path.join(directory, 'charts.pdf')
  try {
    await writeFile(markdown, source)
    await writeFile(path.join(directory, 'recent-documents.json'), JSON.stringify([markdown]))
    app.setPath('userData', directory)
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: pdf })
    await import(pathToFileURL(path.join(root, 'dist-electron/main.js')).href)
    let chart
    let win
    for (let attempt = 0; attempt < 150; attempt++) {
      win ??= BrowserWindow.getAllWindows()[0]
      chart = await win?.webContents.executeJavaScript(`(() => {
        const svg = document.querySelector('.pagination-output .folio-chart svg');
        if (!svg) return null;
        const box = svg.getBoundingClientRect();
        const frame = svg.closest('.folio-chart').getBoundingClientRect();
        return { title: svg.querySelector('title').textContent, fits: box.width > 0 && box.right <= frame.right + 1 };
      })()`)
      if (chart) break
      await new Promise(resolve => setTimeout(resolve, 100))
    }
    assert.deepEqual(chart, { title: 'Seasonal sales', fits: true })
    const result = await win.webContents.executeJavaScript(`window.folio.exportPdf(${JSON.stringify(source)}, 'charts', 'scientific')`)
    assert.equal(result.canceled, false)
    assert.equal((await PDFDocument.load(await readFile(pdf))).getTitle(), 'Chart App')
    console.log('CSV charts passed in scientific-column preview and PDF export.')
    app.exit(0)
  } catch (error) {
    console.error(error)
    app.exit(1)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
