/** Find a legal line break using the browser's actual wrapped glyph positions. */
function continuation(block: HTMLElement, limit: number): HTMLElement | null {
  if (!block.matches('p,pre,.folio-code-frame') || block.querySelector('img, svg, math, br, [id]')) return null
  const minLines = block.matches('p') ? 3 : 1
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT)
  const range = document.createRange()
  // Account for padding, borders and the descent below the last text line.
  // Range rectangles measure glyphs, while the sheet must fit the entire frame.
  const last = walker.lastChild()
  if (last) {
    range.selectNodeContents(last)
    const endRect = Array.from(range.getClientRects()).at(-1)
    if (endRect) limit -= Math.max(0, block.getBoundingClientRect().bottom - endRect.bottom)
  }
  walker.currentNode = block
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const value = node.textContent || ''
    if (!value) continue
    range.selectNodeContents(node)
    const lines = Array.from(range.getClientRects())
    if (!lines.some(line => line.bottom > limit + .5)) continue
    let low = 0, high = value.length
    while (low < high) {
      const mid = Math.floor((low + high) / 2)
      range.setStart(node, mid)
      range.setEnd(node, mid + 1)
      if (range.getBoundingClientRect().bottom > limit + .5) high = mid
      else low = mid + 1
    }
    range.selectNodeContents(block)
    range.setEnd(node, low)
    const topLines = new Set(Array.from(range.getClientRects()).map(r => Math.round(r.bottom)))
    if (!range.toString().trim() || topLines.size < minLines) return null
    range.selectNodeContents(block)
    range.setStart(node, low)
    const bottomLines = new Set(Array.from(range.getClientRects()).map(r => Math.round(r.bottom)))
    if (bottomLines.size < minLines) return null
    const next = block.cloneNode(false) as HTMLElement
    next.removeAttribute('id')
    const numberedLine = node.parentElement?.closest<HTMLElement>('.folio-code-line[data-line]')
    const linePrefix = document.createRange()
    if (numberedLine) {
      linePrefix.selectNodeContents(numberedLine)
      linePrefix.setEnd(node, low)
    }
    const splitNumber = numberedLine && linePrefix.toString().length > 0 ? numberedLine.dataset.line : undefined
    if (numberedLine && !splitNumber) range.setStartBefore(numberedLine)
    next.append(range.extractContents())
    const firstLine = next.querySelector<HTMLElement>('.folio-code-line')
    if (splitNumber && firstLine?.dataset.line === splitNumber) {
      firstLine.removeAttribute('data-line')
      firstLine.classList.add('folio-code-continuation')
    }
    return next
  }
  return null
}

/** Break lists between items and simple Markdown tables between complete rows. */
function splitRows(block: HTMLElement, limit: number): HTMLElement | null {
  const table = block instanceof HTMLTableElement ? block : null
  if (table && (table.tBodies.length !== 1 || table.tFoot || table.querySelector('caption,colgroup:not([data-folio-measured]),[rowspan],[colspan],thead [id]'))) return null
  const group = table ? table.tBodies[0] : block
  const children = Array.from(group.children)
  const firstOverflow = children.findIndex(child => child.getBoundingClientRect().bottom > limit - 2)
  if (firstOverflow < 1) return null
  const next = block.cloneNode(false) as HTMLElement
  next.removeAttribute('id')
  let remaining = next
  if (table) {
    // Fix the measured column widths before moving rows, so later sheets align.
    const widths = Array.from(table.rows[0].cells, cell => cell.getBoundingClientRect().width)
    const columns = table.querySelector('colgroup') ?? document.createElement('colgroup')
    if (!columns.childElementCount) {
      for (const width of widths) {
        const col = document.createElement('col')
        col.style.width = width + 'px'
        columns.append(col)
      }
    }
    columns.setAttribute('data-folio-measured', '')
    table.prepend(columns)
    next.append(columns.cloneNode(true))
    if (table.tHead) next.append(table.tHead.cloneNode(true))
    remaining = group.cloneNode(false) as HTMLElement
    next.append(remaining)
  } else if (next instanceof HTMLOListElement) {
    const list = block as HTMLOListElement
    const direction = list.reversed ? -1 : 1
    let ordinal = list.hasAttribute('start') ? list.start : list.reversed ? children.length : 1
    if (list.reversed) list.start = ordinal
    for (const item of children.slice(0, firstOverflow)) {
      if (item.hasAttribute('value')) ordinal = (item as HTMLLIElement).value
      ordinal += direction
    }
    next.start = ordinal
  }
  remaining.append(...children.slice(firstOverflow))
  return next
}

/** Cutting a long unbroken token can change wrapping on the last line.
 * Check the resulting frame itself and move the cut up if Chromium reflows it. */
function splitToFit(block: HTMLElement, limit: number): HTMLElement | null {
  if (block.matches('ul,ol,table')) return splitRows(block, limit)
  if (!block.matches('p,pre,.folio-code-frame')) return null
  const original = block.cloneNode(true) as HTMLElement
  let boundary = limit
  for (let attempt = 0; attempt < 3; attempt++) {
    const rest = continuation(block, boundary)
    if (!rest) return null
    const overflow = block.getBoundingClientRect().bottom - limit
    if (overflow <= .5) return rest
    const lineHeight = parseFloat(getComputedStyle(block.querySelector('pre') ?? block).lineHeight) || 1
    boundary -= Math.max(lineHeight, overflow + 1)
    block.replaceChildren(...Array.from(original.cloneNode(true).childNodes))
  }
  return null
}

/** Compose A4 sheets from the template DOM. If a layout needs fragmentation
 * that this compositor cannot represent, leave the original template intact. */
export async function paginateDocument(template: HTMLElement, target: HTMLElement) {
  const wide = template.firstElementChild?.classList.contains('folio-document-landscape') ?? false
  const article = (wide ? template.firstElementChild : template)?.querySelector<HTMLElement>(':scope > article')
  const body = article?.querySelector<HTMLElement>(':scope > .document-body')
  if (!article || !body) return null
  const sheets = document.createElement('div')
  sheets.className = 'pagedjs_pages folio-native-pages'
  target.append(sheets)
  const fallback = () => { sheets.remove(); return null }
  type Paper = 'body' | 'cover' | 'landscape' | 'dark'
  function newSheet(paper: Paper) {
    const page = document.createElement('div')
    const number = sheets.childElementCount + 1
    page.className = 'pagedjs_page ' + (number % 2 ? 'pagedjs_right_page' : 'pagedjs_left_page')
    if (number === 1) page.classList.add('pagedjs_first_page')
    if (paper !== 'body') {
      page.classList.add('pagedjs_named_page', `pagedjs_${paper}_page`)
      if (!sheets.lastElementChild?.classList.contains(`pagedjs_${paper}_page`)) page.classList.add(`pagedjs_${paper}_first_page`)
    }
    page.dataset.pageNumber = String(number)
    if (wide) page.classList.add('folio-document-wide')
    page.innerHTML = '<div class="pagedjs_sheet"><div class="pagedjs_pagebox"><div class="pagedjs_area"><div class="pagedjs_page_content"></div></div></div></div>'
    const copy = article!.cloneNode(false) as HTMLElement
    const area = page.querySelector<HTMLElement>('.pagedjs_area')!
    const content = area.firstElementChild!
    if (wide) {
      const wrapper = document.createElement('div')
      wrapper.className = 'folio-document-landscape'
      content.append(wrapper)
      wrapper.append(copy)
    } else content.append(copy)
    const section = body!.cloneNode(false) as HTMLElement
    copy.append(section)
    sheets.append(page)
    return { section, area, copy }
  }

  const content = Array.from(article.children)
  const beforeBody = content.slice(0, content.indexOf(body)).filter(el => !el.matches('.cover-page,.folio-toc-page'))
  const afterBody = content.slice(content.indexOf(body) + 1)
  const cover = article.querySelector<HTMLElement>(':scope > .cover-page')
  if (cover) newSheet('cover').section.replaceWith(cover.cloneNode(true))
  const toc = article.querySelector<HTMLElement>(':scope > .folio-toc-page')
  let contentsSheet: ReturnType<typeof newSheet> | undefined
  if (toc) {
    if (beforeBody.length) return fallback()
    contentsSheet = newSheet('body')
    contentsSheet.section.replaceWith(toc.cloneNode(true))
  }

  let sheet = newSheet('body')
  sheet.copy.replaceChildren(...beforeBody.map(el => el.cloneNode(true)), body.cloneNode(true), ...afterBody.map(el => el.cloneNode(true)))
  sheet.copy.getBoundingClientRect()
  await document.fonts.ready
  const limit = () => sheet.area.getBoundingClientRect().bottom - 2
  if (contentsSheet && contentsSheet.copy.getBoundingClientRect().bottom > contentsSheet.area.getBoundingClientRect().bottom) return fallback()
  sheet.copy.replaceChildren(...beforeBody.map(el => el.cloneNode(true)), sheet.section)
  if (sheet.copy.getBoundingClientRect().bottom > limit()) return fallback()
  const columns = parseInt(getComputedStyle(sheet.section).columnCount) > 1
  let paper: Paper = 'body'
  let pageBreak = false
  function append(original: Element, type: Paper): boolean {
    if (original.classList.contains('folio-page-break')) { pageBreak = true; return true }
    if (original.matches('.folio-landscape,.folio-dark-page,.folio-dark-run')) {
      if (type !== 'body') return false
      const namedPaper = original.matches('.folio-landscape') ? 'landscape' : 'dark'
      pageBreak = true
      for (const child of original.children) if (!append(child, namedPaper)) return false
      pageBreak = true
      return true
    }
    if (paper !== type || (pageBreak && (sheet.section.childElementCount || sheet.section.previousElementSibling))) {
      if (!sheet.section.childElementCount && !sheet.section.previousElementSibling) sheets.lastElementChild?.remove()
      sheet = newSheet(type)
      paper = type
    }
    pageBreak = false
    let block = original.cloneNode(true) as HTMLElement
    let preceding = sheet.section.lastElementChild
    sheet.section.append(block)
    // Balanced columns can put the final block high on the right while the
    // first column extends below the sheet. Measure both columns as a unit.
    while ((columns ? sheet.section : block).getBoundingClientRect().bottom > limit()) {
      const next = columns ? null : splitToFit(block, limit())
      if (next) block = next
      else if (!preceding && !sheet.section.previousElementSibling) return false
      const carryHeading = !next && preceding?.matches('h1,h2,h3,h4,h5,h6') ? preceding : null
      if (carryHeading && !carryHeading.previousElementSibling) return false
      sheet = newSheet(type)
      if (carryHeading) sheet.section.append(carryHeading)
      sheet.section.append(block)
      preceding = null
    }
    return true
  }
  for (const original of body.children) if (!append(original, 'body')) return fallback()
  for (const extra of afterBody) {
    const block = extra.cloneNode(true) as HTMLElement
    sheet.copy.append(block)
    if (block.getBoundingClientRect().bottom > limit()) {
      sheet = newSheet('body')
      sheet.copy.append(block)
      if (block.getBoundingClientRect().bottom > limit()) return fallback()
    }
  }
  for (const link of sheets.querySelectorAll<HTMLAnchorElement>('.folio-toc-link, .folio-inline-toc a')) {
    const heading = sheets.querySelector('#' + CSS.escape(link.hash.slice(1)))
    const number = heading?.closest<HTMLElement>('.pagedjs_page')?.dataset.pageNumber
    const slot = link.querySelector('.folio-toc-page-num')
    if (!number) continue
    if (slot) slot.textContent = number
    else {
      const numberLabel = document.createElement('span')
      numberLabel.className = 'folio-toc-page-num'
      numberLabel.textContent = number
      link.append(numberLabel)
    }
  }
  return { total: sheets.childElementCount }
}
