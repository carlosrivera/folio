import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { prepareDocumentImages, documentOverflowRange } from '../lib/document-images'
import { usePreviewSelection } from '../lib/use-preview-selection'
import type { Previewer } from '../lib/pages/pagination.js'
import { paginateDocument } from '../lib/pages/layout'
import { renderDiagram } from '../lib/diagram'
import { AlertTriangle } from 'lucide-react'
import { parseDocument, formatChromeText, isPageDark, type DocumentTheme } from '../lib/document'
import { ReportTemplate } from './ReportTemplate'
import { CvTemplate } from './CvTemplate'
import { SimpleTemplate } from './SimpleTemplate'
import { ScientificTemplate } from './ScientificTemplate'
import { InvoiceTemplate } from './InvoiceTemplate'
import { getTranslations, type SupportedLanguage } from '../lib/i18n'
import { transformCvHtml } from '../lib/cv-html'
import { themeOverrideCss } from '../lib/theme-tokens'
import { folioStylesCss, type FolioStyles } from '../lib/folio-styles'
import appStyles from '../styles.css?inline'
import type { LintFinding } from '../lib/lint'

/**
 * Paged.js only honours paged-media CSS (@page, break-before/after, named pages)
 * that it has parsed itself through its polisher. Anything left in the document's
 * own stylesheet is invisible to it, so the stylesheet has to be handed over on
 * every preview run.
 *
 * `@media print` blocks are stripped first: Paged.js hoists print rules into the
 * always-applied set, and this project's print block resets `@page` margins to 0
 * and flattens the on-screen page stack.
 */
function withoutPrintMedia(css: string): string {
  const atMedia = /@media[^{]*\bprint\b[^{]*\{/gi
  let result = ''
  let cursor = 0
  let match: RegExpExecArray | null

  while ((match = atMedia.exec(css)) !== null) {
    let depth = 1
    let index = match.index + match[0].length
    while (index < css.length && depth > 0) {
      const char = css[index]
      if (char === '{') depth += 1
      else if (char === '}') depth -= 1
      index += 1
    }
    result += css.slice(cursor, match.index)
    cursor = index
    atMedia.lastIndex = index
  }

  return result + css.slice(cursor)
}

const pagedStylesheet = withoutPrintMedia(appStyles)

// Space a diagram may occupy, derived from the `@page` box minus the padding and
// margins of `.mermaid-figure`. A diagram larger than this would overflow its
// page, and Paged.js tears an oversized SVG apart when it has to break inside
// one, leaving an empty frame behind.
const PAGE_BUDGETS = {
  portrait: { width: 158, height: 215 },
  landscape: { width: 235, height: 140 },
} as const
const PX_TO_MM = 25.4 / 96

async function prepareDocumentMath(template: HTMLElement, stage: HTMLElement) {
  if (!template.querySelector('.folio-math')) return
  await document.fonts.load('16px "Folio Math"')

  const equations = [...template.querySelectorAll<HTMLElement>('.folio-math-block .folio-math-display')]
  if (!equations.length) return
  // Measure the actual font and column width before Paged.js fragments the
  // document. Set all scales after measuring so reads share one layout pass.
  template.className = 'pagination-source'
  template.style.visibility = 'hidden'
  template.style.width = `${template.querySelector('.folio-document-landscape') ? PAGE_BUDGETS.landscape.width : PAGE_BUDGETS.portrait.width}mm`
  template.setAttribute('aria-hidden', 'true')
  stage.append(template)
  try {
    const scales = equations.map(equation => {
      const block = equation.closest('.folio-math-block')!
      const width = equation.querySelector('math')?.getBoundingClientRect().width ?? 0
      const landscape = !!block.closest('.folio-landscape, .folio-document-landscape')
      const pageWidth = PAGE_BUDGETS[landscape ? 'landscape' : 'portrait'].width / PX_TO_MM
      const available = Math.min(block.getBoundingClientRect().width, pageWidth)
      return width > available && available > 1 ? (available - 1) / width : 1
    })
    equations.forEach((equation, index) => {
      if (scales[index] >= 1) return
      equation.style.display = 'inline-block'
      equation.style.zoom = String(scales[index])
    })
  } finally {
    template.remove()
  }
}

type Props = {
  markdown: string
  styles?: FolioStyles | null
  documentPath?: string
  selection?: { from: number; to: number } | null
  overrideTheme?: DocumentTheme
  overrideLang?: SupportedLanguage
  onReady?: (pages: number) => void
  onPageCount?: (pages: number) => void
  onImageIssues?: (source: string, findings: LintFinding[]) => void
}

function getMermaidThemeVariables(theme: DocumentTheme) {
  if (theme === 'voltage') {
    return {
      primaryColor: '#f2f8d9',
      primaryTextColor: '#111111',
      primaryBorderColor: '#759000',
      lineColor: '#55584d',
      secondaryColor: '#ffffff',
      secondaryTextColor: '#111111',
      tertiaryColor: '#f7f7f3',
      tertiaryTextColor: '#111111',
      clusterBkg: '#f7f7f3',
      clusterBorder: '#c9ccc0',
      edgeLabelBackground: '#ffffff',
      textColor: '#111111',
      fontSize: '18px',
    }
  }

  if (theme === 'graphite') {
    return {
      primaryColor: '#eef8d8',
      primaryTextColor: '#18181b',
      primaryBorderColor: '#65a30d',
      lineColor: '#71717a',
      secondaryColor: '#fafafa',
      secondaryTextColor: '#18181b',
      tertiaryColor: '#f4f4f5',
      tertiaryTextColor: '#18181b',
      clusterBkg: '#f4f4f5',
      clusterBorder: '#d4d4d8',
      edgeLabelBackground: '#ffffff',
      textColor: '#18181b',
      fontSize: '18px',
    }
  }

  if (theme === 'contrast') {
    return {
      primaryColor: '#f5f5f5',
      primaryTextColor: '#111111',
      primaryBorderColor: '#111111',
      lineColor: '#777777',
      secondaryColor: '#ffffff',
      tertiaryColor: '#fafafa',
      clusterBkg: '#fafafa',
      clusterBorder: '#d4d4d4',
      edgeLabelBackground: '#ffffff',
      fontSize: '18px',
    }
  }

  if (theme === 'slate') {
    return {
      primaryColor: '#e0f2fe',
      primaryTextColor: '#0f172a',
      primaryBorderColor: '#0284c7',
      lineColor: '#64748b',
      secondaryColor: '#f1f5f9',
      tertiaryColor: '#f8fafc',
      clusterBkg: '#f8fafc',
      clusterBorder: '#cbd5e1',
      edgeLabelBackground: '#ffffff',
      fontSize: '18px',
    }
  }

  if (theme === 'nocturne') {
    return {
      primaryColor: '#f0e9ff',
      primaryTextColor: '#322b4d',
      primaryBorderColor: '#8a3fa0',
      lineColor: '#8d84a8',
      secondaryColor: '#faf7ff',
      tertiaryColor: '#f7f3ff',
      clusterBkg: '#faf7ff',
      clusterBorder: '#e0d5f5',
      edgeLabelBackground: '#ffffff',
      fontSize: '18px',
    }
  }

  if (theme === 'scientific') {
    return {
      primaryColor: '#edf2f5',
      primaryTextColor: '#202a32',
      primaryBorderColor: '#47657a',
      lineColor: '#61717b',
      secondaryColor: '#f8fafb',
      tertiaryColor: '#ffffff',
      clusterBkg: '#f8fafb',
      clusterBorder: '#cbd5dc',
      edgeLabelBackground: '#ffffff',
      textColor: '#202a32',
      fontSize: '18px',
    }
  }

  // default 'editorial'
  return {
    primaryColor: '#edf2ef',
    primaryTextColor: '#18342e',
    primaryBorderColor: '#4f6f66',
    lineColor: '#8c8980',
    secondaryColor: '#fff7f2',
    tertiaryColor: '#f6f1e8',
    clusterBkg: '#f6f1e8',
    clusterBorder: '#d8d7d0',
    edgeLabelBackground: '#ffffff',
    fontSize: '18px',
  }
}

function decodeDiagramSource(diagram: HTMLElement): string {
  const attr = diagram.getAttribute('data-mermaid-source')
  if (!attr) return diagram.textContent?.trim() ?? ''
  try {
    const binary = atob(attr)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i)
    }
    return new TextDecoder().decode(bytes)
  } catch {
    try {
      return decodeURIComponent(escape(atob(attr)))
    } catch {
      return attr
    }
  }
}

/**
 * Pins the diagram to an explicit size that fits inside a single page. Mermaid
 * emits its natural pixel size; left alone, a tall flowchart is rendered larger
 * than the page box and Paged.js splits the SVG, which drops its drawing and
 * leaves an empty frame.
 */
function sizeDiagramToPage(svgEl: SVGElement, figure: HTMLElement | null) {
  const viewBox = svgEl.getAttribute('viewBox')?.split(/[\s,]+/).map(Number)
  const naturalWidth = viewBox && viewBox.length === 4 && viewBox[2] > 0 ? viewBox[2] : 0
  const naturalHeight = viewBox && viewBox.length === 4 && viewBox[3] > 0 ? viewBox[3] : 0
  if (!naturalWidth || !naturalHeight) return

  const budget = figure?.closest('.folio-landscape, .folio-document-landscape') ? PAGE_BUDGETS.landscape : PAGE_BUDGETS.portrait
  // A multicol body (the scientific layout) flows the figure through one
  // column, so the diagram's measure is that column, not the whole page.
  let measure = budget.width
  const body = figure?.closest('.document-body')
  if (body) {
    const style = getComputedStyle(body)
    const columns = Number.parseFloat(style.columnCount)
    if (Number.isFinite(columns) && columns >= 2) {
      const gapMm = (Number.parseFloat(style.columnGap) || 0) * PX_TO_MM
      measure = (budget.width - gapMm) / columns
    }
  }
  const requested = figure?.getAttribute('data-diagram-width')
  // `scale=0.7` shrinks (or grows) the diagram after the width choice; the
  // page-height cap below still applies, so a scaled-up diagram cannot overflow.
  const scaleValue = Number.parseFloat(figure?.getAttribute('data-diagram-scale') ?? '')
  const scale = Number.isFinite(scaleValue) ? Math.min(2, Math.max(0.25, scaleValue)) : 1
  // `full` fills the measure even when the drawing is small; `half` keeps a
  // narrow diagram narrow so it can sit beside surrounding prose comfortably.
  const maxWidth = (requested === 'half' ? measure / 2 : measure) * scale
  const naturalMm = naturalWidth * PX_TO_MM * scale
  const ratio = naturalHeight / naturalWidth

  let width = requested === 'full' ? maxWidth : Math.min(naturalMm, maxWidth)
  let height = width * ratio
  if (height > budget.height) {
    height = budget.height
    width = height / ratio
  }

  svgEl.removeAttribute('width')
  svgEl.removeAttribute('height')
  svgEl.style.display = 'block'
  svgEl.style.width = `${width.toFixed(2)}mm`
  svgEl.style.height = `${height.toFixed(2)}mm`
  if (figure) {
    // Reserve the drawing's full height before Paged.js clones and fragments it.
    // Content-box sizing keeps the frame's padding and border outside this budget.
    figure.style.display = 'flex'
    figure.style.boxSizing = 'content-box'
    figure.style.height = `${height.toFixed(2)}mm`
    const diagram = svgEl.parentElement
    if (diagram) { diagram.style.display = 'flex'; diagram.style.height = `${height.toFixed(2)}mm`; diagram.style.flexShrink = '0' }
  }
}

// Diagram sources rarely change while prose is being edited, but every preview
// pass used to re-render all of them from scratch. Keyed by theme as well,
// since the theme decides the palette baked into the SVG.
const DIAGRAM_CACHE_LIMIT = 64
const diagramCache = new Map<string, string>()

function cacheDiagram(key: string, svg: string) {
  if (diagramCache.size >= DIAGRAM_CACHE_LIMIT) {
    const oldest = diagramCache.keys().next().value
    if (oldest !== undefined) diagramCache.delete(oldest)
  }
  diagramCache.set(key, svg)
}

async function renderMermaidDiagrams(container: HTMLElement, run: number, theme: DocumentTheme) {
  for (const chart of container.querySelectorAll<HTMLElement>('.folio-chart')) {
    const drawing = chart.querySelector('svg')
    if (drawing) sizeDiagramToPage(drawing, chart)
  }
  const diagrams = Array.from(container.querySelectorAll<HTMLElement>('[data-mermaid-source]'))
  if (diagrams.length === 0) return

  try {
    const jobs = diagrams.map(diagram => {
      const source = decodeDiagramSource(diagram)
      const key = `${theme}\u0000${source}`
      const cached = diagramCache.get(key)
      return { diagram, source, key, cached, svg: cached ?? (source ? renderDiagram(source) : '') }
    })
    const compatibility = jobs.some(job => job.svg === null)
      ? (await import('../lib/diagram/compatibility/index.js')).default
      : null
    const colors = getMermaidThemeVariables(theme)
    compatibility?.initialize({
      startOnLoad: false,
      securityLevel: 'loose',
      // Without this, a diagram with invalid syntax makes Mermaid inject a large
      // "Syntax error" graphic straight into document.body, outside the paginated
      // container — which then prints as a junk page at the end of the PDF.
      suppressErrorRendering: true,
      theme: 'base',
      fontFamily:
        theme === 'voltage'
          ? 'JetBrains Mono, Menlo, monospace'
          : theme === 'editorial'
            ? '-apple-system, BlinkMacSystemFont, "Helvetica Neue", sans-serif'
            : 'Inter, -apple-system, sans-serif',
      themeVariables: colors,
      flowchart: { 
        curve: 'basis', 
        htmlLabels: true,
        useMaxWidth: false,
        nodeSpacing: 40,
        rankSpacing: 40,
        // Mermaid wraps node text at ~200px by default, which turns a stacked
        // flowchart into a narrow column: tall, thin, and mostly empty page.
        wrappingWidth: 380,
      },
    })

    await Promise.all(jobs.map(async ({ diagram, source, key, cached, svg: preparedSvg }, index) => {
      if (!source) return

      try {
        const svg = preparedSvg ?? (await compatibility!.render(`folio-mermaid-${run}-${index}`, source)).svg
        if (!cached) cacheDiagram(key, svg)
        diagram.innerHTML = svg
        diagram.removeAttribute('data-mermaid-source')
        
        const svgEl = diagram.querySelector('svg')
        if (svgEl) {
          if (svgEl.classList.contains('folio-diagram')) {
            diagram.style.setProperty('--diagram-node-fill', colors.primaryColor)
            diagram.style.setProperty('--diagram-node-border', colors.primaryBorderColor)
            diagram.style.setProperty('--diagram-ink', colors.primaryTextColor)
            diagram.style.setProperty('--diagram-line', colors.lineColor)
            diagram.style.setProperty('--diagram-surface', colors.edgeLabelBackground)
            diagram.style.setProperty('--diagram-band', colors.clusterBkg)
          }
          sizeDiagramToPage(svgEl, diagram.closest<HTMLElement>('.mermaid-figure'))
          svgEl.setAttribute('preserveAspectRatio', 'xMidYMid meet')
        }
      } catch (error) {
        console.error('Mermaid render error on diagram:', source, error)
        const message = window.document.createElement('div')
        message.className = 'mermaid-error'
        message.textContent = 'Unable to render this Mermaid diagram. Check its syntax.'
        diagram.replaceWith(message)
      }
    }))
  } catch (outerErr) {
    console.error('Unable to initialize or render Mermaid diagrams:', outerErr)
  }
}

function renderHeaderElement(
  leftText: string,
  centerText: string,
  rightText: string,
  isInverted = false,
): HTMLElement {
  const header = document.createElement('div')
  header.className = isInverted ? 'folio-page-header folio-page-header-inverted' : 'folio-page-header'
  header.append(Object.assign(document.createElement('span'), {
    className: 'folio-page-left',
    textContent: leftText,
  }))
  if (centerText) {
    header.append(Object.assign(document.createElement('span'), {
      className: 'folio-page-center',
      textContent: centerText,
    }))
  }
  header.append(Object.assign(document.createElement('span'), {
    className: 'folio-page-right',
    textContent: rightText,
  }))
  return header
}

function renderFooterElement(
  leftText: string,
  centerText: string,
  rightText: string,
  isInverted = false,
): HTMLElement {
  const footer = document.createElement('div')
  footer.className = isInverted ? 'folio-page-footer folio-page-footer-inverted' : 'folio-page-footer'
  footer.append(Object.assign(document.createElement('span'), {
    className: 'folio-page-left',
    textContent: leftText,
  }))
  if (centerText) {
    footer.append(Object.assign(document.createElement('span'), {
      className: 'folio-page-center',
      textContent: centerText,
    }))
  }
  footer.append(Object.assign(document.createElement('span'), {
    className: 'folio-page-right',
    textContent: rightText,
  }))
  return footer
}

function addPageChrome(
  root: HTMLElement,
  doc: ReturnType<typeof parseDocument>,
  lang: SupportedLanguage,
  theme: DocumentTheme,
) {
  const pages = Array.from(root.querySelectorAll<HTMLElement>('.pagedjs_page'))
  const t = getTranslations(lang)
  const layout = doc.metadata.layout
  if (doc.metadata.orientation === 'landscape') {
    pages.forEach(page => {
      page.classList.add('pagedjs_landscape_page')
      // Marks a document that is landscape as a whole, unlike
      // `pagedjs_landscape_page`, which Paged.js also adds to landscape
      // runs inside a portrait document.
      page.classList.add('folio-document-wide')
    })
  }

  const isPageMarkedDark = (page: HTMLElement, index: number) => {
    const pageNum = index + 1
    return (
      isPageDark(pageNum, pages.length, doc.metadata.darkPages) ||
      page.classList.contains('pagedjs_dark_page') ||
      page.querySelector('.folio-dark-page') !== null ||
      page.querySelector('.folio-dark-run') !== null
    )
  }

  if (layout === 'cv') {
    const cvHeader = transformCvHtml(doc.html).header
    const candidateName = cvHeader?.name || doc.metadata.name || doc.metadata.title
    const role = cvHeader?.role || doc.metadata.role || doc.metadata.subtitle || doc.metadata.tagline
    const contactParts = [
      doc.metadata.email,
      doc.metadata.phone,
      doc.metadata.linkedin ? `linkedin.com/in/${doc.metadata.linkedin.replace(/^https?:\/\/(www\.)?linkedin\.com\/in\//, '')}` : undefined,
      doc.metadata.github ? `github.com/${doc.metadata.github.replace(/^https?:\/\/(www\.)?github\.com\//, '')}` : undefined,
      doc.metadata.website,
    ].filter(Boolean) as string[]
    const contactSummary = contactParts.slice(0, 3).join(' · ')

    pages.forEach((page, index) => {
      page.classList.add('folio-cv-sheet', `theme-${theme}`)
      const isDark = isPageMarkedDark(page, index)
      if (isDark) page.classList.add('folio-dark-sheet')
      const box = page.querySelector<HTMLElement>('.pagedjs_pagebox') ?? page

      if (index === 0) {
        page.classList.add('folio-cv-first-page')
        if (pages.length > 1 && doc.metadata.footer) {
          const defaultLeft = contactSummary || candidateName || ''
          const defaultRight = `${t.page} 1 ${t.of} ${pages.length}`
          const left = doc.metadata.footerLeft ? formatChromeText(doc.metadata.footerLeft, doc, index, pages.length, lang) : defaultLeft
          const center = doc.metadata.footerCenter ? formatChromeText(doc.metadata.footerCenter, doc, index, pages.length, lang) : ''
          const right = doc.metadata.footerRight ? formatChromeText(doc.metadata.footerRight, doc, index, pages.length, lang) : defaultRight
          const footer = renderFooterElement(left, center, right, isDark)
          footer.classList.add('folio-cv-footer')
          box.append(footer)
        }
        return
      }

      if (doc.metadata.header) {
        const roleSuffix = role && role.length <= 40 ? ` · ${role}` : ''
        const defaultLeft = candidateName ? `${candidateName}${roleSuffix}` : t.curriculumVitae
        const defaultRight = candidateName ? t.curriculumVitae : ''
        const left = doc.metadata.headerLeft ? formatChromeText(doc.metadata.headerLeft, doc, index, pages.length, lang) : defaultLeft
        const center = doc.metadata.headerCenter ? formatChromeText(doc.metadata.headerCenter, doc, index, pages.length, lang) : ''
        const right = doc.metadata.headerRight ? formatChromeText(doc.metadata.headerRight, doc, index, pages.length, lang) : defaultRight
        const header = renderHeaderElement(left, center, right, isDark)
        header.classList.add('folio-cv-header')
        box.append(header)
      }

      if (doc.metadata.footer) {
        const defaultLeft = contactSummary || candidateName || ''
        const defaultRight = `${t.page} ${index + 1} ${t.of} ${pages.length}`
        const left = doc.metadata.footerLeft ? formatChromeText(doc.metadata.footerLeft, doc, index, pages.length, lang) : defaultLeft
        const center = doc.metadata.footerCenter ? formatChromeText(doc.metadata.footerCenter, doc, index, pages.length, lang) : ''
        const right = doc.metadata.footerRight ? formatChromeText(doc.metadata.footerRight, doc, index, pages.length, lang) : defaultRight
        const footer = renderFooterElement(left, center, right, isDark)
        footer.classList.add('folio-cv-footer')
        box.append(footer)
      }
    })
    return
  }

  if (layout === 'simple' || layout === 'scientific') {
    pages.forEach((page, index) => {
      page.classList.add('folio-simple-sheet', `theme-${theme}`)
      if (layout === 'scientific') page.classList.add('folio-scientific-sheet')
      if (page.querySelector('.folio-toc-page') !== null) {
        page.classList.add('folio-toc-sheet')
      }
      const isDark = isPageMarkedDark(page, index)
      if (isDark) page.classList.add('folio-dark-sheet')
      const box = page.querySelector<HTMLElement>('.pagedjs_pagebox') ?? page

      if (doc.metadata.header) {
        const defaultLeft = doc.metadata.title || ''
        const defaultRight = doc.metadata.date || ''
        const left = doc.metadata.headerLeft ? formatChromeText(doc.metadata.headerLeft, doc, index, pages.length, lang) : defaultLeft
        const center = doc.metadata.headerCenter ? formatChromeText(doc.metadata.headerCenter, doc, index, pages.length, lang) : ''
        const right = doc.metadata.headerRight ? formatChromeText(doc.metadata.headerRight, doc, index, pages.length, lang) : defaultRight
        box.append(renderHeaderElement(left, center, right, isDark))
      }

      if (doc.metadata.footer) {
        const defaultLeft = layout === 'scientific' ? (doc.metadata.journal || '') : (doc.metadata.title && pages.length > 1 ? doc.metadata.title : '')
        const defaultRight = `${t.page} ${index + 1} ${t.of} ${pages.length}`
        const left = doc.metadata.footerLeft ? formatChromeText(doc.metadata.footerLeft, doc, index, pages.length, lang) : defaultLeft
        const center = doc.metadata.footerCenter ? formatChromeText(doc.metadata.footerCenter, doc, index, pages.length, lang) : ''
        const right = doc.metadata.footerRight ? formatChromeText(doc.metadata.footerRight, doc, index, pages.length, lang) : defaultRight
        box.append(renderFooterElement(left, center, right, isDark))
      }
    })
    return
  }

  if (layout === 'invoice') {
    const invoiceId = doc.metadata.invoiceNumber || doc.metadata.documentId
    pages.forEach((page, index) => {
      page.classList.add('folio-invoice-sheet', `theme-${theme}`)
      const isDark = isPageMarkedDark(page, index)
      if (isDark) page.classList.add('folio-dark-sheet')
      const box = page.querySelector<HTMLElement>('.pagedjs_pagebox') ?? page

      if (index === 0) {
        // Page 1 of invoice has full invoice header; running top header only if explicitly requested
        if (doc.metadata.headerLeft || doc.metadata.headerRight) {
          const left = doc.metadata.headerLeft ? formatChromeText(doc.metadata.headerLeft, doc, index, pages.length, lang) : ''
          const center = doc.metadata.headerCenter ? formatChromeText(doc.metadata.headerCenter, doc, index, pages.length, lang) : ''
          const right = doc.metadata.headerRight ? formatChromeText(doc.metadata.headerRight, doc, index, pages.length, lang) : ''
          box.append(renderHeaderElement(left, center, right, isDark))
        }

        if (doc.metadata.footer) {
          const defaultLeft = doc.metadata.paymentTerms
            ? doc.metadata.paymentTerms
            : (doc.metadata.client ? `${t.billTo}: ${doc.metadata.client}` : '')
          const defaultRight = pages.length > 1 ? `${t.page} 1 ${t.of} ${pages.length}` : ''
          const left = doc.metadata.footerLeft ? formatChromeText(doc.metadata.footerLeft, doc, index, pages.length, lang) : defaultLeft
          const center = doc.metadata.footerCenter ? formatChromeText(doc.metadata.footerCenter, doc, index, pages.length, lang) : ''
          const right = doc.metadata.footerRight ? formatChromeText(doc.metadata.footerRight, doc, index, pages.length, lang) : defaultRight
          box.append(renderFooterElement(left, center, right, isDark))
        }
        return
      }

      // Subsequent invoice pages
      if (doc.metadata.header) {
        const defaultLeft = `${t.invoice} #${invoiceId}${doc.metadata.client ? ` · ${doc.metadata.client}` : ''}`
        const defaultRight = doc.metadata.date || ''
        const left = doc.metadata.headerLeft ? formatChromeText(doc.metadata.headerLeft, doc, index, pages.length, lang) : defaultLeft
        const center = doc.metadata.headerCenter ? formatChromeText(doc.metadata.headerCenter, doc, index, pages.length, lang) : ''
        const right = doc.metadata.headerRight ? formatChromeText(doc.metadata.headerRight, doc, index, pages.length, lang) : defaultRight
        box.append(renderHeaderElement(left, center, right, isDark))
      }

      if (doc.metadata.footer) {
        const defaultLeft = doc.metadata.client || ''
        const defaultRight = `${t.page} ${index + 1} ${t.of} ${pages.length}`
        const left = doc.metadata.footerLeft ? formatChromeText(doc.metadata.footerLeft, doc, index, pages.length, lang) : defaultLeft
        const center = doc.metadata.footerCenter ? formatChromeText(doc.metadata.footerCenter, doc, index, pages.length, lang) : ''
        const right = doc.metadata.footerRight ? formatChromeText(doc.metadata.footerRight, doc, index, pages.length, lang) : defaultRight
        box.append(renderFooterElement(left, center, right, isDark))
      }
    })
    return
  }

  // Default SOW layout chrome
  pages.forEach((page, index) => {
    if (index === 0) {
      page.classList.add('folio-cover-sheet', `theme-${theme}`)
      return
    }

    if (page.querySelector('.folio-toc-page') !== null) {
      page.classList.add('folio-toc-sheet')
    }

    const isDark = isPageMarkedDark(page, index)
    if (isDark) page.classList.add('folio-dark-sheet')
    const box = page.querySelector<HTMLElement>('.pagedjs_pagebox') ?? page

    if (doc.metadata.header) {
      const attribution = doc.metadata.preparedBy || doc.metadata.client
      const typeLabel = doc.metadata.kicker || t.report
      const defaultLeft = attribution ? `${attribution} / ${typeLabel}` : typeLabel
      const defaultRight = doc.metadata.documentId
      const left = doc.metadata.headerLeft ? formatChromeText(doc.metadata.headerLeft, doc, index, pages.length, lang) : defaultLeft
      const center = doc.metadata.headerCenter ? formatChromeText(doc.metadata.headerCenter, doc, index, pages.length, lang) : ''
      const right = doc.metadata.headerRight ? formatChromeText(doc.metadata.headerRight, doc, index, pages.length, lang) : defaultRight
      box.append(renderHeaderElement(left, center, right, isDark))
    }

    if (doc.metadata.footer) {
      const defaultLeft = doc.metadata.client
      const defaultRight = `${t.page} ${index + 1} ${t.of} ${pages.length}`
      const left = doc.metadata.footerLeft ? formatChromeText(doc.metadata.footerLeft, doc, index, pages.length, lang) : defaultLeft
      const center = doc.metadata.footerCenter ? formatChromeText(doc.metadata.footerCenter, doc, index, pages.length, lang) : ''
      const right = doc.metadata.footerRight ? formatChromeText(doc.metadata.footerRight, doc, index, pages.length, lang) : defaultRight
      box.append(renderFooterElement(left, center, right, isDark))
    }
  })
}

function releasePreviewer(previewer: Previewer | null) {
  if (!previewer) return
  try {
    const polisher = previewer.polisher as { styleEl?: Element; destroy?: () => void } | undefined
    if (polisher?.styleEl && typeof polisher.destroy === 'function') {
      polisher.destroy()
    }
  } catch {
    // Teardown is best-effort; avoid throwing if polisher was never attached
  }

  try {
    const chunker = previewer.chunker as { pagesArea?: Element; pageTemplate?: Element; destroy?: () => void } | undefined
    if (chunker?.pagesArea && chunker?.pageTemplate && typeof chunker.destroy === 'function') {
      chunker.destroy()
    }
  } catch {
    // Teardown is best-effort; avoid throwing if chunker was never setup
  }
}

export function PaginatedDocument({
  markdown,
  documentPath,
  selection = null,
  overrideTheme,
  overrideLang,
  onReady,
  onPageCount,
  onImageIssues,
  styles,
}: Props) {
  const sourceRef = useRef<HTMLDivElement>(null)
  const pagesRef = useRef<HTMLDivElement>(null)
  const backbufferRef = useRef<HTMLDivElement>(null)
  const runRef = useRef(0)
  const layoutQueueRef = useRef<Promise<void>>(Promise.resolve())
  const activePreviewerRef = useRef<Previewer | null>(null)
  const stagingPreviewerRef = useRef<Previewer | null>(null)
  const hasEverRenderedRef = useRef(false)
  const indicatorTimerRef = useRef<number | null>(null)
  const onReadyRef = useRef(onReady)
  const onPageCountRef = useRef(onPageCount)
  const onImageIssuesRef = useRef(onImageIssues)
  onReadyRef.current = onReady
  onPageCountRef.current = onPageCount
  onImageIssuesRef.current = onImageIssues

  const [layingOut, setLayingOut] = useState(true)
  const [showIndicator, setShowIndicator] = useState(false)
  const [renderError, setRenderError] = useState<string | null>(null)
  const [retryNonce, setRetryNonce] = useState(0)
  const [imageRevision, setImageRevision] = useState(0)

  const document = useMemo(() => parseDocument(markdown, true), [markdown])
  const prevOrientationRef = useRef(document.metadata.orientation)
  const prevLayoutRef = useRef(document.metadata.layout)

  usePreviewSelection(pagesRef, markdown, layingOut ? null : selection)

  const activeTheme = overrideTheme || document.metadata.theme || 'editorial'
  const activeLang = overrideLang || 'en'
  const hasLocalImages = !!documentPath && document.html.includes('<img')
  useEffect(() => {
    if (!hasLocalImages || new URLSearchParams(window.location.search).get('mode') === 'print') return
    const refresh = () => setImageRevision(revision => revision + 1)
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [hasLocalImages])

  const retryRender = useCallback(() => {
    setRenderError(null)
    setRetryNonce((n) => n + 1)
  }, [])

  useEffect(() => {
    const run = ++runRef.current
    const isFirstRender = !hasEverRenderedRef.current

    setLayingOut(true)

    // Show the indicator immediately on first load, or after 250ms on edits to avoid visual bouncing
    if (isFirstRender) {
      setShowIndicator(true)
    } else {
      indicatorTimerRef.current = window.setTimeout(() => {
        setShowIndicator(true)
      }, 250)
    }

    // Debounce live typing to allow fluent keystrokes without thrashing,
    // or immediate if retry was requested or first mount.
    const debounceMs = isFirstRender || retryNonce > 0 ? 0 : 250

    const timer = window.setTimeout(() => {
      // Paged.js owns shared layout handlers; let cancelled layouts finish
      // before another run clears their staging DOM or stylesheet.
      const render = async () => {
        if (run !== runRef.current) return
        if (!sourceRef.current || !pagesRef.current || !backbufferRef.current) {
          if (run === runRef.current) {
            setShowIndicator(false)
            setLayingOut(false)
          }
          return
        }

        const scrollContainer = pagesRef.current.closest('.preview-scroll')
        const orientationChanged = prevOrientationRef.current !== document.metadata.orientation
        const layoutChanged = prevLayoutRef.current !== document.metadata.layout
        prevOrientationRef.current = document.metadata.orientation
        prevLayoutRef.current = document.metadata.layout
        const previousScroll = scrollContainer && !orientationChanged && !layoutChanged ? scrollContainer.scrollTop : 0

        // Clean up any stale staging previewer from a previously cancelled run
        if (stagingPreviewerRef.current) {
          releasePreviewer(stagingPreviewerRef.current)
          stagingPreviewerRef.current = null
        }
        backbufferRef.current.replaceChildren()

        let previewer: Previewer | null = null

        try {
          const template = window.document.createElement('div')
          template.innerHTML = sourceRef.current.innerHTML
          // Paged.js can interpret the scientific theme's hidden cover art as
          // overflow when the page is staged offscreen.
          if (activeTheme === 'scientific') template.querySelector('.cover-accent')?.remove()
          if (document.metadata.orientation === 'landscape') {
            const wideDocument = window.document.createElement('div')
            wideDocument.className = 'folio-document-landscape'
            // A dark run is a named page (`page: dark`, portrait A4) inside a
            // portrait document. In a landscape file that name has to go: it
            // re-flows the run onto portrait geometry and desyncs it from the
            // landscape sheet. Explicit page breaks keep the run on its own
            // page, and the marker class keeps dark-sheet detection working.
            template.querySelectorAll('.folio-dark-page').forEach(run => {
              run.classList.remove('folio-dark-page')
              run.classList.add('folio-dark-run')
              // The run's own break rules are gone with the class, so the
              // page boundaries become explicit; skip them at the document
              // edges, where a break would emit an empty page.
              if (run.previousElementSibling) {
                const breakBefore = window.document.createElement('div')
                breakBefore.className = 'folio-page-break'
                run.before(breakBefore)
              }
              if (run.nextElementSibling) {
                const breakAfter = window.document.createElement('div')
                breakAfter.className = 'folio-page-break'
                run.after(breakAfter)
              }
            })
            wideDocument.append(...Array.from(template.childNodes))
            template.append(wideDocument)
          }
          const images = Array.from(template.querySelectorAll<HTMLImageElement>('img'))
          if (images.length && window.folio?.resolveImages) {
            const resolved = await window.folio.resolveImages(documentPath ?? null, images.map(image => image.getAttribute('src') ?? ''))
            images.forEach(image => {
              const src = image.getAttribute('src') ?? ''
              if (Object.hasOwn(resolved, src)) image.src = resolved[src]
            })
          }
          images.forEach(image => { image.loading = 'eager' })
          const imageFailures = await prepareDocumentImages(template)
          await renderMermaidDiagrams(template, run, activeTheme)
          const stage = sourceRef.current?.parentElement
          if (run === runRef.current && stage) await prepareDocumentMath(template, stage)
          if (run !== runRef.current) {
            releasePreviewer(previewer)
            return
          }

          // Lay out at actual size so fit-to-width and preview zoom cannot
          // change line breaks or affect which page receives a formula.
          const targetContainer = backbufferRef.current

          // Layout into target container
          const layoutPromise = (async () => {
            const measured = await paginateDocument(template, targetContainer)
            if (measured) return measured
            const { Previewer } = await import('../lib/pages/pagination.js')
            previewer = new Previewer()
            previewer.chunker?.hooks.onOverflow.register(documentOverflowRange)
            stagingPreviewerRef.current = previewer
            return previewer.preview(template.innerHTML, [{ 'folio-paged.css': pagedStylesheet }], targetContainer)
          })()

          // Safety timeout against Paged.js infinite break loops (e.g. pathological markup)
          let layoutTimeout: number | undefined
          const timeoutPromise = new Promise<never>((_, reject) => {
            layoutTimeout = window.setTimeout(() => reject(new Error('Layout timed out after 15 seconds')), 15000)
          })

          const flow = await Promise.race([layoutPromise, timeoutPromise]).finally(() => window.clearTimeout(layoutTimeout))
          if (run !== runRef.current) {
            releasePreviewer(previewer)
            return
          }

          addPageChrome(
            targetContainer,
            document,
            activeLang,
            activeTheme,
          )

          const generatedPages = targetContainer.querySelectorAll('.pagedjs_page')
          if (generatedPages.length === 0) {
            throw new Error('No pages were generated')
          }

          pagesRef.current.replaceChildren(...Array.from(targetContainer.childNodes))

          // Tear down old previewer stylesheet now that new pages are in place
          releasePreviewer(activePreviewerRef.current)
          activePreviewerRef.current = previewer
          stagingPreviewerRef.current = null

          hasEverRenderedRef.current = true
          setRenderError(null)

          const count = flow.total || generatedPages.length
          if (scrollContainer) scrollContainer.scrollTop = previousScroll
          onPageCountRef.current?.(count)
          onReadyRef.current?.(count)
          onImageIssuesRef.current?.(markdown, imageFailures.map(({ name, position }) => ({
            rule: 'image-unavailable',
            severity: 'warning',
            message: `Image unavailable: ${name}`,
            line: position === null ? undefined : (markdown.slice(0, position).match(/\n/g) ?? []).length,
          })))
        } catch (error) {
          if (run === runRef.current) console.error('Unable to paginate document', error)
          if (previewer) {
            releasePreviewer(previewer)
          }
          stagingPreviewerRef.current = null
          if (backbufferRef.current) {
            backbufferRef.current.replaceChildren()
          }

          if (run === runRef.current) {
            setRenderError(
              error instanceof Error ? error.message : 'Unable to lay out document',
            )
          }
        } finally {
          if (run === runRef.current) {
            if (indicatorTimerRef.current !== null) {
              window.clearTimeout(indicatorTimerRef.current)
              indicatorTimerRef.current = null
            }
            setShowIndicator(false)
            setLayingOut(false)
          }
        }
      }
      layoutQueueRef.current = layoutQueueRef.current.then(render, render)
    }, debounceMs)

    return () => {
      window.clearTimeout(timer)
      if (indicatorTimerRef.current !== null) {
        window.clearTimeout(indicatorTimerRef.current)
        indicatorTimerRef.current = null
      }
    }
  }, [document, documentPath, styles, activeTheme, activeLang, retryNonce, imageRevision, markdown])

  useEffect(() => () => {
    runRef.current++
    releasePreviewer(activePreviewerRef.current)
    activePreviewerRef.current = null
    releasePreviewer(stagingPreviewerRef.current)
    stagingPreviewerRef.current = null
  }, [])

  // Emitted inside the stage so it reaches both the hidden measurement source
  // and the rendered sheets — and, because ExportApp renders this component,
  // the export window as well.
  const overrideCss = folioStylesCss(styles, activeTheme)
    + themeOverrideCss(activeTheme, document.metadata.themeOverrides)
    // One multiplier for every size in the document body: `zoom` participates
    // in layout, so Paged.js paginates the scaled text and pages re-flow.
    // It must be set while the template is measured, not after pagination,
    // which is why it rides along with the other document overrides.
    + (document.metadata.fontScale !== 1
      ? ` .document-body { zoom: ${document.metadata.fontScale}; }`
      : '')

  return (
    <div className={`pagination-stage theme-${activeTheme}`} aria-busy={layingOut}>
      {overrideCss && <style>{overrideCss}</style>}
      <div ref={sourceRef} className="pagination-source">
        {document.metadata.layout === 'cv' ? (
          <CvTemplate
            document={document}
            overrideTheme={activeTheme}
            overrideLang={activeLang}
          />
        ) : document.metadata.layout === 'invoice' ? (
          <InvoiceTemplate
            document={document}
            overrideTheme={activeTheme}
            overrideLang={activeLang}
          />
        ) : document.metadata.layout === 'scientific' ? (
          <ScientificTemplate document={document} overrideTheme={activeTheme} overrideLang={activeLang} />
        ) : document.metadata.layout === 'simple' ? (
          <SimpleTemplate
            document={document}
            overrideTheme={activeTheme}
            overrideLang={activeLang}
          />
        ) : (
          <ReportTemplate 
            document={document} 
            overrideTheme={activeTheme} 
            overrideLang={activeLang} 
          />
        )}
      </div>
      {showIndicator && (
        <div className="layout-indicator">
          <span /> Laying out pages
        </div>
      )}
      {renderError && hasEverRenderedRef.current && (
        <div className="preview-error-pill" role="alert">
          <AlertTriangle size={12} />
          <span>Preview showing last valid draft · Layout or syntax issue</span>
          <button type="button" onClick={retryRender}>
            Retry
          </button>
        </div>
      )}
      {renderError && !hasEverRenderedRef.current && (
        <div className="preview-error-card" role="alert">
          <AlertTriangle size={24} />
          <h3>Unable to lay out document</h3>
          <p>{renderError}</p>
          <button type="button" onClick={retryRender} className="preview-retry-btn">
            Retry Render
          </button>
        </div>
      )}
      <div ref={pagesRef} className="pagination-output" />
      <div ref={backbufferRef} className="pagination-backbuffer" aria-hidden="true" />
    </div>
  )
}
