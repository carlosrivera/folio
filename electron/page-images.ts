import type { BrowserWindow } from 'electron'
import { stitchedGeometry, stitchedRejection } from '../src/lib/image-export'

type Rectangle = { x: number; y: number; width: number; height: number }
export async function captureDocumentPages(
  window: BrowserWindow,
  scale: number,
  stitched: boolean,
  progress: (message: string) => void,
): Promise<{ pages: Uint8Array[]; stitched?: Uint8Array; skipped?: string }> {
  const contents = window.webContents
  await contents.insertCSS(`
    .pagination-stage { padding: 0 !important; }
    .pagedjs_pages { align-items: flex-start !important; padding: 0 !important; }
    .pagedjs_page { box-shadow: none !important; }
  `)
  const pages: Rectangle[] = await contents.executeJavaScript(`Array.from(
    document.querySelectorAll('.pagination-output .pagedjs_page'),
    page => {
      const box = page.getBoundingClientRect();
      return { x: box.x, y: box.y + scrollY, width: box.width, height: box.height };
    }
  )`)
  if (!pages.length) throw new Error('There are no pages to capture.')
  // PNG scale has historically used PDF points (72 per inch). The sheets are
  // measured in CSS pixels (96 per inch).
  const clipScale = scale * 72 / 96
  const sizes = pages.map(page => ({ width: Math.round(page.width * clipScale), height: Math.round(page.height * clipScale) }))
  const skipped = stitched ? stitchedRejection(sizes) ?? undefined : undefined
  const assemble = stitched && !skipped
  if (assemble) {
    const { width, height } = stitchedGeometry(sizes)
    await contents.executeJavaScript(`(() => {
      const canvas = document.createElement('canvas');
      canvas.width = ${width};
      canvas.height = ${height};
      const context = canvas.getContext('2d');
      context.fillStyle = 'white';
      context.fillRect(0, 0, canvas.width, canvas.height);
      window.__folioStitch = { canvas, context, y: 0 };
    })()`)
  }

  const output: Uint8Array[] = []
  contents.debugger.attach('1.3')
  try {
    for (const [index, page] of pages.entries()) {
      progress(`Capturing page ${index + 1} of ${pages.length}…`)
      const { data }: { data: string } = await contents.debugger.sendCommand('Page.captureScreenshot', {
        format: 'png',
        captureBeyondViewport: true,
        fromSurface: true,
        clip: { ...page, scale: clipScale },
      })
      if (!assemble) {
        output.push(Buffer.from(data, 'base64'))
        continue
      }
      const size = sizes[index]
      await contents.executeJavaScript(`(async () => {
        const image = new Image();
        image.src = 'data:image/png;base64,${data}';
        await image.decode();
        const {canvas, context, y} = window.__folioStitch;
        const {width, height} = ${JSON.stringify(size)};
        context.drawImage(image, Math.floor((canvas.width - width) / 2), y, width, height);
        window.__folioStitch.y += height;
      })()`)
    }
    const joined: string | undefined = assemble
      ? await contents.executeJavaScript("window.__folioStitch.canvas.toDataURL('image/png').split(',')[1]")
      : undefined
    return { pages: output, stitched: joined ? Buffer.from(joined, 'base64') : undefined, skipped }
  } finally {
    await contents.debugger.detach()
  }
}
