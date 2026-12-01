const { app, BrowserWindow, dialog } = require('../support/headless.cjs')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const { pathToFileURL } = require('node:url')
const { crc32, deflateSync } = require('node:zlib')
const { PDFDocument } = require('pdf-lib')

const root = path.resolve(__dirname, '../..')
const delay = ms => new Promise(resolve => setTimeout(resolve, ms))

function chunk(type, data) {
  const prefix = Buffer.alloc(8)
  prefix.writeUInt32BE(data.length)
  prefix.write(type, 4, 'ascii')
  const checksum = Buffer.alloc(4)
  checksum.writeUInt32BE(crc32(data, crc32(prefix.subarray(4))))
  return Buffer.concat([prefix, data, checksum])
}

function png(width, height, color) {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width)
  header.writeUInt32BE(height, 4)
  header[8] = 8
  header[9] = 2
  const stride = width * 3 + 1
  const raw = Buffer.alloc(stride * height)
  for (let row = 0; row < height; row++) raw.fill(color, row * stride + 1, (row + 1) * stride)
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ])
}

function bitmap() {
  const image = Buffer.alloc(54 + 12 * 4)
  image.write('BM')
  image.writeUInt32LE(image.length, 2)
  image.writeUInt32LE(54, 10)
  image.writeUInt32LE(40, 14)
  image.writeInt32LE(4, 18)
  image.writeInt32LE(4, 22)
  image.writeUInt16LE(1, 26)
  image.writeUInt16LE(24, 28)
  image.fill(180, 54)
  return image
}

app.whenReady().then(async () => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-image-stress-'))
  const document = path.join(folder, 'image-stress.md')
  const pdfPath = path.join(folder, 'image-stress.pdf')
  let code = 0
  try {
    const figures = []
    for (let i = 0; i < 24; i++) {
      const name = i === 0 ? 'wide # photo.png' : `plate-${i}.png`
      await fs.writeFile(path.join(folder, name), png(i === 0 ? 8000 : 24 + i * 9, i === 0 ? 6000 : 18 + i * 4, 188 - i))
      figures.push(`![Plate ${i}](<${name}> "Plate ${i}.") {width=${i === 0 ? 'full' : '28%'}}`)
    }
    await fs.writeFile(path.join(folder, 'one.png'), png(1, 1, 90))
    await fs.writeFile(path.join(folder, 'plain.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="60" height="28"><rect width="60" height="28" fill="#277989"/></svg>')
    await fs.writeFile(path.join(folder, 'sample.bmp'), bitmap())
    await fs.copyFile(path.join(root, 'public/favicon.ico'), path.join(folder, 'sample.ico'))
    await fs.writeFile(path.join(folder, 'corrupt.png'), 'broken PNG')
    await fs.writeFile(path.join(folder, 'too-large.png'), '')
    await fs.truncate(path.join(folder, 'too-large.png'), 61 * 1024 * 1024)
    const source = [
      '---', 'layout: simple', 'title: Image stress case', '---', '',
      '# Image stress case ![1px](one.png)', '',
      '| Asset | Sample |', '| --- | --- |', '| Vector | ![Vector](plain.svg) |', '| Bitmap | ![Bitmap](sample.bmp) |', '',
      '> ![Icon](sample.ico)', '',
      '![Damaged test image](corrupt.png)', '', '![Absent file](absent.png)', '', '![Oversized file](too-large.png)', '',
      ...figures.flatMap(image => [image, '']), 'Last image stress marker.',
    ].join('\n')
    await fs.writeFile(document, source)
    await fs.writeFile(path.join(folder, 'recent-documents.json'), JSON.stringify([document]))
    app.setPath('userData', folder)
    dialog.showSaveDialog = async (_window, options) => ({ canceled: false, filePath: options.title === 'Export PNG Images' ? path.join(folder, 'image-stress.png') : pdfPath })
    const started = performance.now()
    await import(pathToFileURL(path.join(root, 'dist-electron/main.js')).href)
    let win
    for (let attempt = 0; !win && attempt < 100; attempt++) {
      win = BrowserWindow.getAllWindows()[0]
      if (!win) await delay(100)
    }
    assert.ok(win)
    const js = code => win.webContents.executeJavaScript(code)
    async function ready(marker) {
      for (let attempt = 0; attempt < 220; attempt++) {
        if (await js(`document.querySelector('.pagination-stage')?.getAttribute('aria-busy') === 'false' && document.querySelector('.pagination-output')?.textContent.includes(${JSON.stringify(marker)})`)) return
        await delay(100)
      }
      throw new Error('Image preview did not finish')
    }
    await ready('Last image stress marker.')
    const loaded = await js(`(() => {
      const output = document.querySelector('.pagination-output');
      const images = [...output.querySelectorAll('img')];
      const broken = [...output.querySelectorAll('.folio-image-unavailable')].map(box => box.textContent);
      return { images: images.length, decoded: images.filter(image => image.naturalWidth > 0).length, broken,
        large: images.find(image => image.alt === 'Plate 0')?.naturalWidth,
        badge: !!output.querySelector('h1 .folio-inline-image'),
        captions: output.querySelectorAll('figcaption').length };
    })()`)
    assert.equal(loaded.images, 28)
    assert.equal(loaded.decoded, 28)
    assert.equal(loaded.large, 8000)
    assert.equal(loaded.badge, true)
    assert.equal(loaded.captions, 24)
    assert.deepEqual(loaded.broken, ['Image unavailable · Damaged test image', 'Image unavailable · Absent file', 'Image unavailable · Oversized file'])
    const renderedAt = performance.now()
    assert.equal(await js("document.querySelector('.editor-issues-shortcut').textContent"), '3 issues')
    await fs.writeFile(path.join(folder, 'one.png'), png(3, 2, 90))
    await js("window.dispatchEvent(new Event('focus'))")
    let refreshed = false
    for (let attempt = 0; !refreshed && attempt < 100; attempt++) {
      refreshed = await js("document.querySelector('.pagination-output img[alt=\"1px\"]')?.naturalWidth === 3")
      if (!refreshed) await delay(100)
    }
    assert.ok(refreshed, 'Returning to Folio should refresh an edited image')
    await js(`(() => { const view = document.querySelector('.cm-content').cmTile.view; view.dispatch({changes:{from:view.state.doc.length,insert:'\\n\\nLive image stress update.'}}); })()`)
    await ready('Live image stress update.')
    const exported = await js(`window.folio.exportPdf(${JSON.stringify(source)}, 'image-stress', 'editorial', 'en', ${JSON.stringify(document)})`)
    assert.equal(exported.canceled, false)
    const pdf = await PDFDocument.load(await fs.readFile(pdfPath))
    assert.equal(pdf.getTitle(), 'Image stress case')
    assert.ok(pdf.getPageCount() >= 2)
    const pngExport = await js(`window.folio.exportPng(${JSON.stringify(source)}, 'image-stress', 'editorial', 'en', ${JSON.stringify(document)}, undefined, { scale: 1, stitched: true })`)
    assert.equal(pngExport.canceled, false)
    assert.equal((await fs.readFile(pngExport.stitchedPath)).subarray(12, 16).toString('ascii'), 'IHDR')
    console.log(`Image stress passed: 28 decoded images including 48 MP, three labelled failures, live updates, PNG and ${pdf.getPageCount()}-page PDF. Preview ${Math.round(renderedAt - started)} ms.`)
  } catch (error) {
    console.error(error)
    code = 1
  } finally {
    for (const win of BrowserWindow.getAllWindows()) win.destroy()
    await fs.rm(folder, { recursive: true, force: true })
    app.exit(code)
  }
})
