import { MarkdownIt, footnotes, tex } from './markdown/grammar.js'
import { folioMarkdown } from './markdown/extensions'
import { ChartDataError, isChartFence, renderChart } from './charts'
import { highlightCode, renderCodeFence } from './code'
import { renderMath } from './math'
import { readFrontmatter } from './yaml/frontmatter'
import { type SupportedLanguage, getTranslations } from './i18n'
import { sanitizeThemeOverrides } from './theme-tokens'

export type DocumentTheme =
  | 'editorial'
  | 'voltage'
  | 'graphite'
  | 'contrast'
  | 'slate'
  | 'nocturne'
  | 'scientific'

export type DocumentOrientation = 'portrait' | 'landscape'

export type DocumentLayout = 'report' | 'simple' | 'invoice' | 'cv' | 'scientific'

export const SUPPORTED_LAYOUTS: DocumentLayout[] = ['report', 'simple', 'invoice', 'cv', 'scientific']

const LAYOUT_ALIASES: Record<string, DocumentLayout> = {
  report: 'report',
  reports: 'report',
  cover: 'report',
  formal: 'report',
  booklet: 'report',
  sow: 'report',
  proposal: 'report',
  'statement-of-work': 'report',
  statement: 'report',
  simple: 'simple',
  plain: 'simple',
  markdown: 'simple',
  document: 'simple',
  doc: 'simple',
  note: 'simple',
  invoice: 'invoice',
  factura: 'invoice',
  bill: 'invoice',
  receipt: 'invoice',
  cv: 'cv',
  resume: 'cv',
  'curriculum-vitae': 'cv',
  curriculum: 'cv',
  bio: 'cv',
  scientific: 'scientific',
  article: 'scientific',
  paper: 'scientific',
}

/**
 * Accepted frontmatter spellings for each template. The retired names are kept
 * so documents written before the templates were renamed still open correctly.
 */
const THEME_ALIASES: Record<string, DocumentTheme> = {
  editorial: 'editorial',
  voltage: 'voltage',
  maquina: 'voltage',
  'máquina': 'voltage',
  graphite: 'graphite',
  carlosrivera: 'graphite',
  'carlos-rivera': 'graphite',
  rivera: 'graphite',
  contrast: 'contrast',
  slate: 'slate',
  nocturne: 'nocturne',
  scientific: 'scientific',
}

export type DocumentMetadata = {
  layout: DocumentLayout
  orientation: DocumentOrientation
  title: string
  client: string
  preparedFor: string
  preparedBy: string
  date: string
  validUntil: string
  documentId: string
  authors?: string
  affiliations?: string
  abstract?: string
  keywords?: string
  journal?: string
  doi?: string
  name?: string
  role?: string
  kicker?: string
  subtitle?: string
  tagline?: string
  email?: string
  phone?: string
  location?: string
  website?: string
  url?: string
  linkedin?: string
  github?: string
  theme?: DocumentTheme
  toc?: boolean
  /** Multiplier applied to all document typography at once (1 = default). */
  fontScale: number
  header?: boolean
  footer?: boolean
  headerLeft?: string
  headerRight?: string
  headerCenter?: string
  footerLeft?: string
  footerRight?: string
  footerCenter?: string
  // Invoice-specific metadata
  invoiceNumber?: string
  dueDate?: string
  poNumber?: string
  status?: string
  from?: string
  fromAddress?: string
  fromEmail?: string
  fromPhone?: string
  fromTaxId?: string
  fromWebsite?: string
  clientAddress?: string
  clientEmail?: string
  clientPhone?: string
  clientTaxId?: string
  currency?: string
  subtotal?: string
  tax?: string
  taxRate?: string
  total?: string
  amountDue?: string
  paymentTerms?: string
  paymentDetails?: string
  notes?: string
  /** Pages configured to render with dark background (cover-style). */
  darkPages?: (number | 'last')[] | 'all'
  /** Token overrides the document carries for its template. */
  themeOverrides: Record<string, string>
}

export type DarkPageSpec = number | 'last'

export type TocItem = {
  id: string
  text: string
  level: number
}

export type ParsedDocument = {
  metadata: DocumentMetadata
  body: string
  html: string
  toc: TocItem[]
}

export function slugify(text: string, fallback = 'section'): string {
  const slug = text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || fallback
  // Headings often start with their section number ("01 — Resumen"). An id
  // beginning with a digit is not a valid CSS selector, and Paged.js resolves
  // every in-document link with querySelector while laying out cross references.
  return /^[0-9]/.test(slug) ? `${fallback}-${slug}` : slug
}

/** Every template the renderer can draw, in presentation order. */
export const SUPPORTED_THEMES: DocumentTheme[] = [
  'editorial',
  'voltage',
  'graphite',
  'contrast',
  'slate',
  'nocturne',
  'scientific',
]


const markdown = new MarkdownIt({
  html: false,
  linkify: true,
  typographer: true,
  highlight(code, info) {
    const language = info.trim().split(/\s+/)[0].toLowerCase()
    return highlightCode(code, language)
  },
})

markdown.use(tex, {
  delimiters: 'all',
  mathFence: true,
  render(source: string, display: boolean, environment: unknown) {
    const renderState = environment as { mathMacros?: Record<string, unknown> }
    return renderMath(source, display, renderState.mathMacros ??= {})
  },
})

markdown.use(footnotes)
markdown.use(folioMarkdown)
markdown.core.ruler.after('inline', 'folio-writing', state => {
  for (let i = 0; i < state.tokens.length; i++) {
    const token = state.tokens[i]
    if (token.type !== 'inline' || !token.children) continue
    const first = token.children[0]
    if (first?.type === 'text' && /^\[[ xX]\] /.test(first.content) && state.tokens[i - 1]?.type === 'paragraph_open') {
      let parent = i - 2
      while (parent >= 0 && state.tokens[parent].type !== 'list_item_open' && state.tokens[parent].type !== 'paragraph_close') parent--
      if (state.tokens[parent]?.type === 'list_item_open') {
        state.tokens[parent].attrJoin('class', 'task-list-item')
        const checked = /^\[[xX]\]/.test(first.content)
        first.content = first.content.slice(4)
        const checkbox = new state.Token('html_inline', '', 0)
        checkbox.content = `<input class="task-checkbox" type="checkbox" disabled${checked ? ' checked' : ''} aria-label="${checked ? 'Completed' : 'Incomplete'} task"> `
        token.children.unshift(checkbox)
      }
    }
    token.children.forEach((child, index) => {
      if (child.type !== 'image') return
      child.attrSet('loading', 'lazy')
      const afterImage = token.children![index + 1]
      const next = afterImage?.type === 'link_close' ? token.children![index + 2] : afterImage
      const size = next?.type === 'text' && next.content.match(/^\s*\{width=(full|\d{1,3}%)\}/)
      if (size) {
        child.attrSet('data-image-width', size[1] === 'full' ? 'full' : String(Math.max(10, Math.min(100, parseInt(size[1], 10)))))
        next.content = next.content.slice(size[0].length)
      }
    })
  }
})

function safeBase64Encode(str: string): string {
  if (typeof globalThis !== 'undefined' && 'btoa' in globalThis) {
    const bytes = new TextEncoder().encode(str)
    let binary = ''
    for (let i = 0; i < bytes.byteLength; i++) {
      binary += String.fromCharCode(bytes[i])
    }
    return globalThis.btoa(binary)
  }
  // Node / test environment fallback
  const buf = (globalThis as unknown as { Buffer?: { from(s: string, enc: string): { toString(enc: string): string } } }).Buffer
  if (buf) {
    return buf.from(str, 'utf8').toString('base64')
  }
  return encodeURIComponent(str)
}

// Custom fence for Mermaid storing raw source in base64 to avoid HTML entity mangling
const defaultFence = markdown.renderer.rules.fence
export type DiagramWidth = 'natural' | 'half' | 'full'

const DIAGRAM_WIDTHS: DiagramWidth[] = ['natural', 'half', 'full']

/** Reads `width=full` / `scale=0.7` style options from a fence info string. */
export function parseFenceOptions(info: string): { width: DiagramWidth; scale: number } {
  const options = info
    .trim()
    .split(/\s+/)
    .slice(1)
    .map((token) => token.split('=').map((part) => part.trim().toLowerCase()))
  const width = options.find(([key]) => key === 'width')?.[1]
  const scaleValue = Number.parseFloat(options.find(([key]) => key === 'scale')?.[1] ?? '')
  // Bounded so a typo cannot shrink a diagram to a speck or blow past the page.
  const scale = Number.isFinite(scaleValue) ? Math.min(2, Math.max(0.25, scaleValue)) : 1

  return { width: DIAGRAM_WIDTHS.find((candidate) => candidate === width) ?? 'natural', scale }
}

markdown.renderer.rules.fence = (tokens, index, options, environment, renderer) => {
  const info = tokens[index].info
  const language = info.trim().split(/\s+/)[0]?.toLowerCase()
  if (isChartFence(info)) {
    try {
      const { width, scale } = parseFenceOptions(info)
      const svg = renderChart(tokens[index].content, info, environment?.chartDefaults)
      return `<figure class="mermaid-figure folio-chart" data-diagram-width="${width}" data-diagram-scale="${scale}">${svg}</figure>\n`
    } catch (error) {
      if (!(error instanceof ChartDataError)) throw error
      return `<div class="mermaid-error" role="note">CSV chart line ${error.line}. ${markdown.utils.escapeHtml(error.message)}</div>\n`
    }
  }
  if (language === 'mermaid') {
    const rawSource = tokens[index].content.trim()
    const encodedSource = safeBase64Encode(rawSource)
    const { width, scale } = parseFenceOptions(info)
    return `<figure class="mermaid-figure" data-diagram-width="${width}" data-diagram-scale="${scale}"><div class="mermaid-diagram" data-mermaid-source="${encodedSource}"></div></figure>`
  }
  const decorated = renderCodeFence(tokens[index].content, info, markdown.utils.escapeHtml)
  if (decorated) return decorated
  return defaultFence?.(tokens, index, options, environment, renderer) ?? renderer.renderToken(tokens, index, options)
}

// `html: false` escapes every tag, which turns the `<br>` separators authors use
// inside table cells into visible text. Re-admit exactly that one tag; fenced
// code (including Mermaid sources) renders through a different rule and is
// unaffected.
const escapeHtml = markdown.utils.escapeHtml
const defaultText = markdown.renderer.rules.text
markdown.renderer.rules.text = (tokens, index, options, environment, renderer) => {
  const rendered = defaultText
    ? defaultText(tokens, index, options, environment, renderer)
    : escapeHtml(tokens[index].content)
  return rendered.replace(/&lt;br\s*\/?&gt;/gi, '<br>')
}

// Compute the IDs from the same tokens used by the preview and its outline.
const namedHeading = /\s*\{#([A-Za-z][\w-]*)\}\s*$/
type MarkdownToken = ReturnType<InstanceType<typeof MarkdownIt>['parse']>[number]

markdown.core.ruler.after('inline', 'folio-headings', state => {
  const seen = new Set<string>()
  state.tokens.forEach((token, index) => {
    if (token.type !== 'heading_open') return
    const inline = state.tokens[index + 1]
    const children = inline.children ?? []
    const named = inline.content.match(namedHeading)
    if (named && children.at(-1)?.type === 'text') {
      const last = children.at(-1)!
      last.content = last.content.replace(namedHeading, '')
    }
    const text = children.filter(child => child.type === 'text' || child.type === 'code_inline')
      .map(child => child.content).join('').trim()
    const base = named?.[1] ?? slugify(text)
    let id = base
    for (let ordinal = 2; seen.has(id); ordinal++) id = `${base}-${ordinal}`
    seen.add(id)
    token.attrSet('id', id)
    token.meta = { ...token.meta, text }
  })
})

export function tokenizeMarkdown(source: string, environment = {}): MarkdownToken[] {
  return markdown.parse(source, environment)
}

function anchorsFromTokens(tokens: MarkdownToken[], offset = 0): HeadingAnchor[] {
  return tokens.flatMap(token => {
    if (token.type !== 'heading_open') return []
    return [{ line: (token.map?.[0] ?? 0) + offset, id: token.attrGet('id')!, text: token.meta.text, level: Number(token.tag.slice(1)) }]
  })
}

const defaults: DocumentMetadata = {
  orientation: 'portrait',
  layout: 'report',
  fontScale: 1,
  title: 'Untitled document',
  client: 'Client',
  preparedFor: '',
  preparedBy: 'Your studio',
  date: new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', year: 'numeric' }).format(new Date()),
  validUntil: '',
  documentId: 'DOC-001',
  theme: 'editorial',
  toc: true,
  header: true,
  footer: true,
  themeOverrides: {},
}

function asText(value: unknown) {
  if (value instanceof Date) return value.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
  return typeof value === 'string' || typeof value === 'number' ? String(value) : ''
}

function asBoolean(value: unknown, fallback: boolean): boolean {
  if (typeof value === 'boolean') return value
  if (typeof value === 'string') {
    const v = value.trim().toLowerCase()
    if (v === 'true' || v === 'yes' || v === '1') return true
    if (v === 'false' || v === 'no' || v === '0') return false
  }
  return fallback
}

function inferredTitle(markdownBody: string) {
  const heading = markdownBody.match(/^#\s+(.+)$/m)?.[1]
  return heading?.trim() || defaults.title
}

export function extractToc(markdownBody: string): TocItem[] {
  return anchorsFromTokens(tokenizeMarkdown(markdownBody)).filter(item => item.level === 2 || item.level === 3)
    .map(({ id, text, level }) => ({ id, text, level }))
}

export type HeadingAnchor = {
  /** Zero-based line in the full source, frontmatter included. */
  line: number
  id: string
  text: string
  level: number
}

/**
 * Headings with their position in the *source*, so the editor caret can be
 * mapped onto the rendered page. Fenced code is skipped so a `# comment` inside
 * a code sample is not mistaken for a heading.
 */
export function headingAnchors(source: string): HeadingAnchor[] {
  const frontmatter = source.match(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/)?.[0] ?? ''
  const offset = (frontmatter.match(/\n/g) ?? []).length
  return anchorsFromTokens(tokenizeMarkdown(source.slice(frontmatter.length)), offset)
    .filter(item => item.level <= 3)
}

const PAGE_BREAK_MARKER = ':::FOLIO_PAGE_BREAK:::'
const LANDSCAPE_OPEN_MARKER = ':::FOLIO_LANDSCAPE_OPEN:::'
const LANDSCAPE_CLOSE_MARKER = ':::FOLIO_LANDSCAPE_CLOSE:::'
const DARK_PAGE_OPEN_MARKER = ':::FOLIO_DARK_PAGE_OPEN:::'
const DARK_PAGE_CLOSE_MARKER = ':::FOLIO_DARK_PAGE_CLOSE:::'

/**
 * Preprocesses markdown source to replace explicit page break markers with a clean marker token.
 * Supported syntaxes on their own line or between paragraphs:
 *   <!-- pagebreak -->
 *   <!-- page-break -->
 *   \pagebreak
 *   {.pagebreak}
 */
const markdownReplacements: [RegExp, string][] = [
  [/(?:^|\n)[ \t]*(?:<!--\s*page-?break\s*-->|\\\\pagebreak|\\pagebreak|\{\.pagebreak\})[ \t]*(?:\r?\n|$)/gi, `\n\n${PAGE_BREAK_MARKER}\n\n`],
  [/(?:^|\n)[ \t]*<!--\s*\/\s*landscape\s*-->[ \t]*(?:\r?\n|$)/gi, `\n\n${LANDSCAPE_CLOSE_MARKER}\n\n`],
  [/(?:^|\n)[ \t]*<!--\s*landscape\s*-->[ \t]*(?:\r?\n|$)/gi, `\n\n${LANDSCAPE_OPEN_MARKER}\n\n`],
  [/(?:^|\n)[ \t]*<!--\s*\/\s*dark(?:-page)?\s*-->[ \t]*(?:\r?\n|$)/gi, `\n\n${DARK_PAGE_CLOSE_MARKER}\n\n`],
  [/(?:^|\n)[ \t]*<!--\s*dark(?:-page)?\s*-->[ \t]*(?:\r?\n|$)/gi, `\n\n${DARK_PAGE_OPEN_MARKER}\n\n`],
]

export function preprocessMarkdown(content: string): string {
  return markdownReplacements.reduce((text, [pattern, replacement]) => text.replace(pattern, replacement), content)
}

/** Preserve original character offsets when pagination markers add blank lines. */
function preprocessWithOffsets(content: string) {
  let text = content
  let offsets = Array.from({ length: content.length + 1 }, (_, index) => index)
  for (const [pattern, replacement] of markdownReplacements) {
    const nextOffsets: number[] = []
    let cursor = 0
    text = text.replace(pattern, (match, index: number) => {
      for (let i = cursor; i < index; i++) nextOffsets.push(offsets[i])
      for (let i = 0; i < replacement.length; i++) nextOffsets.push(offsets[index])
      cursor = index + match.length
      return replacement
    })
    for (let i = cursor; i < offsets.length; i++) nextOffsets.push(offsets[i])
    offsets = nextOffsets
  }
  return { text, offsets }
}

markdown.core.ruler.after('inline', 'folio-source-positions', (state) => {
  const locate = state.env?.sourcePosition as ((line: number) => number) | undefined
  if (!locate) return
  for (const token of state.tokens) {
    if (token.map && token.nesting === 1) {
      token.attrSet('data-source-from', String(locate(token.map[0])))
      token.attrSet('data-source-to', String(locate(token.map[1])))
    }
  }
})

export function renderSelectionFragment(source: string, context?: string) {
  if (context) {
    // A partial selection can start or end inside emphasis/code delimiters.
    // Only remove delimiters known to be formatting in the containing block.
    const delimiters = new Set<string>()
    for (const token of markdown.parse(context, {})) {
      for (const child of token.children ?? []) {
        if (['strong_open', 'em_open', 's_open', 'code_inline'].includes(child.type) && child.markup) delimiters.add(child.markup)
      }
    }
    for (const delimiter of [...delimiters].sort((a, b) => b.length - a.length)) source = source.replaceAll(delimiter, '')
  }
  return markdown.render(source)
}

/**
 * Interpolates header and footer placeholders with document and pagination variables.
 */
export function formatChromeText(
  template: string,
  doc: { metadata: DocumentMetadata },
  pageIndex: number,
  pageCount: number,
  _lang: SupportedLanguage = 'en',
): string {
  const meta = doc.metadata
  return template
    .replace(/\{page\}/gi, String(pageIndex + 1))
    .replace(/\{(?:pages|total)\}/gi, String(pageCount))
    .replace(/\{title\}/gi, meta.title || '')
    .replace(/\{date\}/gi, meta.date || '')
    .replace(/\{(?:client|customer)\}/gi, meta.client || '')
    .replace(/\{(?:author|preparedBy|prepared-by|from)\}/gi, meta.authors || meta.preparedBy || meta.from || meta.name || '')
    .replace(/\{(?:documentId|document-id|invoiceNumber|invoice-number|id)\}/gi, meta.invoiceNumber || meta.documentId || '')
}

export function parseDarkPages(input: unknown): DarkPageSpec[] | 'all' | undefined {
  if (input === true || input === 'all') return 'all'
  if (input === false || input === null || input === undefined) return undefined

  const items = Array.isArray(input)
    ? input
    : typeof input === 'string'
      ? input.split(/[,;\s]+/)
      : typeof input === 'number'
        ? [input]
        : []

  const parsed: DarkPageSpec[] = []
  for (const item of items) {
    if (typeof item === 'number' && Number.isInteger(item) && item > 0) {
      parsed.push(item)
    } else if (typeof item === 'string') {
      const trimmed = item.trim().toLowerCase()
      if (trimmed === 'last') {
        parsed.push('last')
      } else if (trimmed === 'all') {
        return 'all'
      } else if (/^\d+$/.test(trimmed)) {
        const num = parseInt(trimmed, 10)
        if (num > 0) parsed.push(num)
      }
    }
  }

  return parsed.length > 0 ? parsed : undefined
}

export function isPageDark(
  pageNumber: number,
  totalPages: number,
  darkPagesSpec?: DarkPageSpec[] | 'all',
): boolean {
  if (!darkPagesSpec) return false
  if (darkPagesSpec === 'all') return true
  for (const spec of darkPagesSpec) {
    if (spec === 'last' && pageNumber === totalPages) return true
    if (spec === pageNumber) return true
  }
  return false
}

export function parseDocument(source: string, sourcePositions = false): ParsedDocument {
  let body = source
  let raw: Record<string, unknown> = {}
  const frontmatter = source.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)

  if (frontmatter) {
    body = source.slice(frontmatter[0].length)
    raw = readFrontmatter(frontmatter[1])
  }

  const value = (camel: string, kebab = camel) => asText(raw[camel] ?? raw[kebab])
  const listValue = (key: string, separator: string) => Array.isArray(raw[key])
    ? (raw[key] as unknown[]).map(asText).filter(Boolean).join(separator)
    : value(key)
  const parseFontScale = (text: string) => {
    const scale = Number.parseFloat(text)
    if (!Number.isFinite(scale)) return 1
    // Generous but bounded: keeps a typo from producing unreadable or
    // page-filling output, and gives the pagination engine sane input.
    return Math.min(2, Math.max(0.5, scale))
  }

  // Detect layout from frontmatter or fall back
  const rawLayout = (value('layout') || '').toLowerCase().trim()
  const layout: DocumentLayout = LAYOUT_ALIASES[rawLayout] ?? 'report'

  // Detect theme from frontmatter or fall back
  const rawTheme = (value('theme') || (layout === 'scientific' ? 'scientific' : 'editorial')).toLowerCase().trim()
  const theme: DocumentTheme = THEME_ALIASES[rawTheme] ?? 'editorial'

  // Detect toc (Report defaults to true; CV, simple, invoice default to false)
  const tocDefault = layout === 'report'
  const tocEnabled = asBoolean(raw.toc ?? raw['table-of-contents'], tocDefault)

  // Running header handling:
  // Report defaults to true; others default to false unless configured via header or header-left/right
  const headerDefault = layout === 'report'
  let headerEnabled = headerDefault
  let headerLeft: string | undefined
  let headerRight: string | undefined
  let headerCenter: string | undefined

  if (typeof raw.header === 'boolean') {
    headerEnabled = raw.header
  } else if (typeof raw.header === 'string') {
    const trimmed = raw.header.trim()
    const lower = trimmed.toLowerCase()
    if (lower === 'true' || lower === 'yes' || lower === '1') {
      headerEnabled = true
    } else if (lower === 'false' || lower === 'no' || lower === '0') {
      headerEnabled = false
    } else {
      headerEnabled = true
      headerLeft = trimmed
    }
  } else if (raw.header && typeof raw.header === 'object' && !Array.isArray(raw.header)) {
    const hObj = raw.header as Record<string, unknown>
    headerEnabled = true
    if (hObj.left !== undefined) headerLeft = asText(hObj.left)
    if (hObj.right !== undefined) headerRight = asText(hObj.right)
    if (hObj.center !== undefined) headerCenter = asText(hObj.center)
  }

  if (raw['page-header'] !== undefined || raw.pageHeader !== undefined) {
    headerEnabled = asBoolean(raw['page-header'] ?? raw.pageHeader, headerEnabled)
  }
  if (value('header-left', 'headerLeft')) {
    headerLeft = value('header-left', 'headerLeft')
    headerEnabled = true
  }
  if (value('header-right', 'headerRight')) {
    headerRight = value('header-right', 'headerRight')
    headerEnabled = true
  }
  if (value('header-center', 'headerCenter')) {
    headerCenter = value('header-center', 'headerCenter')
    headerEnabled = true
  }

  // Running footer handling:
  // Defaults to true across all layouts
  const footerDefault = true
  let footerEnabled = footerDefault
  let footerLeft: string | undefined
  let footerRight: string | undefined
  let footerCenter: string | undefined

  if (typeof raw.footer === 'boolean') {
    footerEnabled = raw.footer
  } else if (typeof raw.footer === 'string') {
    const trimmed = raw.footer.trim()
    const lower = trimmed.toLowerCase()
    if (lower === 'true' || lower === 'yes' || lower === '1') {
      footerEnabled = true
    } else if (lower === 'false' || lower === 'no' || lower === '0') {
      footerEnabled = false
    } else {
      footerEnabled = true
      footerLeft = trimmed
    }
  } else if (raw.footer && typeof raw.footer === 'object' && !Array.isArray(raw.footer)) {
    const fObj = raw.footer as Record<string, unknown>
    footerEnabled = true
    if (fObj.left !== undefined) footerLeft = asText(fObj.left)
    if (fObj.right !== undefined) footerRight = asText(fObj.right)
    if (fObj.center !== undefined) footerCenter = asText(fObj.center)
  }

  if (raw['page-footer'] !== undefined || raw.pageFooter !== undefined) {
    footerEnabled = asBoolean(raw['page-footer'] ?? raw.pageFooter, footerEnabled)
  }
  if (value('footer-left', 'footerLeft')) {
    footerLeft = value('footer-left', 'footerLeft')
    footerEnabled = true
  }
  if (value('footer-right', 'footerRight')) {
    footerRight = value('footer-right', 'footerRight')
    footerEnabled = true
  }
  if (value('footer-center', 'footerCenter')) {
    footerCenter = value('footer-center', 'footerCenter')
    footerEnabled = true
  }

  const themeOverrides = sanitizeThemeOverrides(raw['theme-overrides'] ?? raw.themeOverrides)
  if (raw.header === false) headerEnabled = false
  if (raw.footer === false) footerEnabled = false

  const name = value('name')
  const role = value('role') || value('subtitle') || value('tagline')
  const email = value('email')
  const phone = value('phone', 'tel')
  const location = value('location', 'city')
  const website = value('website', 'url')
  const linkedin = value('linkedin')
  const github = value('github')

  // Invoice-specific metadata
  const invoiceNumber =
    value('invoiceNumber', 'invoice-number') ||
    value('invoiceId', 'invoice-id') ||
    value('number') ||
    value('documentId', 'document-id')
  const dueDate = value('dueDate', 'due-date') || value('due') || value('validUntil', 'valid-until')
  const poNumber = value('poNumber', 'po-number') || value('po') || value('orderNumber', 'order-number')
  const status = value('status', 'payment-status')
  const from = value('from') || value('preparedBy', 'prepared-by') || value('company') || value('issuer') || name
  const fromAddress = value('fromAddress', 'from-address') || value('address')
  const fromEmail = value('fromEmail', 'from-email') || email
  const fromPhone = value('fromPhone', 'from-phone') || phone
  const fromTaxId = value('fromTaxId', 'from-tax-id') || value('taxId', 'tax-id') || value('vatId', 'vat-id') || value('vat')
  const fromWebsite = value('fromWebsite', 'from-website') || website
  const clientAddress = value('clientAddress', 'client-address') || value('toAddress', 'to-address') || value('billToAddress', 'bill-to-address')
  const clientEmail = value('clientEmail', 'client-email') || value('toEmail', 'to-email')
  const clientPhone = value('clientPhone', 'client-phone') || value('toPhone', 'to-phone')
  const clientTaxId = value('clientTaxId', 'client-tax-id') || value('toTaxId', 'to-tax-id') || value('clientVat', 'client-vat')
  const currency = value('currency') || '$'
  const subtotal = value('subtotal', 'sub-total')
  const tax = value('tax', 'vat')
  const taxRate = value('taxRate', 'tax-rate') || value('vatRate', 'vat-rate')
  const total = value('total', 'amount')
  const amountDue = value('amountDue', 'amount-due') || value('balanceDue', 'balance-due') || total
  const paymentTerms = value('paymentTerms', 'payment-terms') || value('terms')
  const paymentDetails = value('paymentDetails', 'payment-details') || value('bankDetails', 'bank-details')
  const notes = value('notes', 'note')
  const kicker = value('kicker') || value('docType', 'doc-type') || value('documentType', 'document-type')

  const titleInferred = inferredTitle(body)
  const defaultTitle = layout === 'invoice' && invoiceNumber ? `Invoice ${invoiceNumber}` : (name || titleInferred)

  const metadata: DocumentMetadata = {
    layout,
    orientation: value('orientation').toLowerCase().trim() === 'landscape' ? 'landscape' : 'portrait',
    fontScale: parseFontScale(value('fontScale', 'font-scale')),
    title: value('title') || defaultTitle,
    client: value('client') || value('billTo', 'bill-to') || value('to') || (layout === 'report' ? defaults.client : ''),
    preparedFor: value('preparedFor', 'prepared-for') || value('billTo', 'bill-to') || value('to'),
    preparedBy: value('preparedBy', 'prepared-by') || from || (layout === 'report' ? defaults.preparedBy : ''),
    date: value('date') || value('issueDate', 'issue-date') || (layout === 'scientific' ? '' : defaults.date),
    validUntil: value('validUntil', 'valid-until') || dueDate,
    documentId: invoiceNumber || value('documentId', 'document-id') || defaults.documentId,
    authors: listValue('authors', ', ') || undefined,
    affiliations: listValue('affiliations', '\n') || undefined,
    abstract: value('abstract') || undefined,
    keywords: listValue('keywords', '; ') || undefined,
    journal: value('journal') || undefined,
    doi: value('doi') || undefined,
    name: name || undefined,
    role: role || undefined,
    kicker: kicker || undefined,
    subtitle: value('subtitle') || undefined,
    tagline: value('tagline') || undefined,
    email: email || undefined,
    phone: phone || undefined,
    location: location || undefined,
    website: website || undefined,
    url: value('url') || undefined,
    linkedin: linkedin || undefined,
    github: github || undefined,
    theme,
    toc: tocEnabled,
    header: headerEnabled,
    footer: footerEnabled,
    headerLeft,
    headerRight,
    headerCenter,
    footerLeft,
    footerRight,
    footerCenter,
    invoiceNumber: invoiceNumber || undefined,
    dueDate: dueDate || undefined,
    poNumber: poNumber || undefined,
    status: status || undefined,
    from: from || undefined,
    fromAddress: fromAddress || undefined,
    fromEmail: fromEmail || undefined,
    fromPhone: fromPhone || undefined,
    fromTaxId: fromTaxId || undefined,
    fromWebsite: fromWebsite || undefined,
    clientAddress: clientAddress || undefined,
    clientEmail: clientEmail || undefined,
    clientPhone: clientPhone || undefined,
    clientTaxId: clientTaxId || undefined,
    currency: currency || undefined,
    subtotal: subtotal || undefined,
    tax: tax || undefined,
    taxRate: taxRate || undefined,
    total: total || undefined,
    amountDue: amountDue || undefined,
    paymentTerms: paymentTerms || undefined,
    paymentDetails: paymentDetails || undefined,
    notes: notes || undefined,
    darkPages: parseDarkPages(
      raw['dark-pages'] ??
      raw.darkPages ??
      raw['dark_pages'] ??
      raw['dark-page'] ??
      raw.darkPage ??
      raw['dark_page']
    ),
    themeOverrides,
  }

  // Preprocess body so markers are safely rendered
  const mapped = sourcePositions ? preprocessWithOffsets(body) : null
  const processedBody = mapped?.text ?? preprocessMarkdown(body)
  const lineStarts = [0]
  for (let i = 0; i < processedBody.length; i++) if (processedBody[i] === '\n') lineStarts.push(i + 1)
  const sourcePosition = (line: number) => {
    const offset = lineStarts[line] ?? processedBody.length
    return source.length - body.length + (mapped?.offsets[offset] ?? offset)
  }
  const chartDefaults = raw.charts && typeof raw.charts === 'object' && !Array.isArray(raw.charts)
    ? raw.charts as Record<string, unknown> : undefined
  const environment = { chartDefaults, ...(sourcePositions ? { sourcePosition } : {}) }
  const tokens = markdown.parse(processedBody, environment)
  const headings = anchorsFromTokens(tokens)
  const toc = headings.filter(item => item.level === 2 || item.level === 3)
    .map(({ id, text, level }) => ({ id, text, level }))
  const index = `<nav class="folio-inline-toc" aria-label="Table of contents">${toc.map(item =>
    `<a class="folio-toc-link" href="#${escapeHtml(item.id)}">${escapeHtml(item.text)}</a>`).join('')}</nav>`
  for (let i = 0; i < tokens.length - 2; i++) {
    if (tokens[i].type !== 'paragraph_open' || tokens[i + 1].content.trim() !== '[TOC]') continue
    const token = tokens[i]
    token.type = 'html_block'
    token.content = index
    tokens.splice(i + 1, 2)
  }

  let html = markdown.renderer.render(tokens, markdown.options, environment)
  // Replace the paragraph containing the marker with our clean folio-page-break element
  html = html.replace(
    new RegExp(`<p[^>]*>\\s*${PAGE_BREAK_MARKER}\\s*<\\/p>|${PAGE_BREAK_MARKER}`, 'g'),
    '<div class="folio-page-break"></div>'
  )
  html = html.replace(
    new RegExp(`<p[^>]*>\\s*${LANDSCAPE_OPEN_MARKER}\\s*<\\/p>|${LANDSCAPE_OPEN_MARKER}`, 'g'),
    '<div class="folio-landscape">',
  )
  html = html.replace(
    new RegExp(`<p[^>]*>\\s*${LANDSCAPE_CLOSE_MARKER}\\s*<\\/p>|${LANDSCAPE_CLOSE_MARKER}`, 'g'),
    '</div>',
  )
  html = html.replace(
    new RegExp(`<p[^>]*>\\s*${DARK_PAGE_OPEN_MARKER}\\s*<\\/p>|${DARK_PAGE_OPEN_MARKER}`, 'g'),
    '<div class="folio-dark-page">',
  )
  html = html.replace(
    new RegExp(`<p[^>]*>\\s*${DARK_PAGE_CLOSE_MARKER}\\s*<\\/p>|${DARK_PAGE_CLOSE_MARKER}`, 'g'),
    '</div>',
  )
  // Clean redundant page breaks adjacent to dark page boundaries
  html = html.replace(/<div class="folio-page-break"><\/div>\s*(<div class="folio-dark-page">)/g, '$1')
  html = html.replace(/(<\/div>\s*)<div class="folio-page-break"><\/div>/g, '$1')

  // A break that would land where a page already starts just makes a blank
  // page: the cover and the index both break after themselves, so a marker at
  // the very top of the body is redundant, as is a run of adjacent markers.
  const BREAK_ELEMENT = '<div class="folio-page-break"></div>'
  html = html.replace(/^(?:\s*<div class="folio-page-break"><\/div>)+\s*/, '')
  html = html.replace(/(?:<div class="folio-page-break"><\/div>\s*){2,}/g, `${BREAK_ELEMENT}\n`)
  // An unclosed marker would leave the document body malformed.
  const openCount = (html.match(/<div class="folio-landscape">/g) || []).length
  const closeCount = (processedBody.match(new RegExp(LANDSCAPE_CLOSE_MARKER, 'g')) || []).length
  if (openCount > closeCount) html += '</div>'.repeat(openCount - closeCount)

  const darkOpenCount = (html.match(/<div class="folio-dark-page">/g) || []).length
  const darkCloseCount = (processedBody.match(new RegExp(DARK_PAGE_CLOSE_MARKER, 'g')) || []).length
  if (darkOpenCount > darkCloseCount) html += '</div>'.repeat(darkOpenCount - darkCloseCount)

  return { metadata, body, html, toc }
}

const THEME_OVERRIDES_KEY = 'theme-overrides'

/**
 * Write the template overrides into the document's frontmatter, touching only
 * that block. Frontmatter is hand-written, so the rest of it is left exactly as
 * the author typed it rather than being reserialised.
 */
export function upsertThemeOverrides(source: string, overrides: Record<string, string>): string {
  const entries = Object.entries(overrides).sort(([a], [b]) => a.localeCompare(b))
  const block = entries.length > 0
    ? `${THEME_OVERRIDES_KEY}:\n${entries.map(([name, value]) => `  ${name}: ${JSON.stringify(value)}`).join('\n')}`
    : ''

  const frontmatter = source.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)
  if (!frontmatter) {
    // No frontmatter yet: only worth creating one if there is something to say.
    return block ? `---\n${block}\n---\n\n${source.replace(/^\n+/, '')}` : source
  }

  const lines = frontmatter[1].split(/\r?\n/)
  const start = lines.findIndex((line) => new RegExp(`^${THEME_OVERRIDES_KEY}\\s*:`).test(line))

  let kept = lines
  if (start !== -1) {
    // The key plus its indented children.
    let end = start + 1
    while (end < lines.length && (/^\s+\S/.test(lines[end]) || lines[end].trim() === '')) {
      if (lines[end].trim() === '' && !/^\s+\S/.test(lines[end + 1] ?? '')) break
      end += 1
    }
    kept = [...lines.slice(0, start), ...lines.slice(end)]
  }

  const body = [...kept.filter((line, index) => line.trim() !== '' || index < kept.length - 1)]
  if (block) body.push(...block.split('\n'))

  const rebuilt = `---\n${body.join('\n').replace(/\n+$/, '')}\n---`
  return rebuilt + source.slice(frontmatter[0].length - (frontmatter[0].endsWith('\n') ? 1 : 0))
}

/** Write the selected layout into frontmatter without reformatting its other keys. */
export function upsertLayout(source: string, layout: DocumentLayout): string {
  const frontmatter = source.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)
  if (!frontmatter) {
    return `---\nlayout: ${layout}\n---\n\n${source.replace(/^\n+/, '')}`
  }

  const lineEnding = frontmatter[0].includes('\r\n') ? '\r\n' : '\n'
  const lines = frontmatter[1].split(/\r?\n/)
  const layoutLine = lines.findIndex((line) => /^layout\s*:/.test(line))

  if (layoutLine === -1) lines.unshift(`layout: ${layout}`)
  else lines[layoutLine] = `layout: ${layout}`

  const contentStart = 3 + lineEnding.length
  const contentEnd = contentStart + frontmatter[1].length
  return source.slice(0, contentStart) + lines.join(lineEnding) + source.slice(contentEnd)
}

/** Write the selected template into frontmatter without reformatting its other keys. */
export function upsertTheme(source: string, theme: DocumentTheme): string {
  const frontmatter = source.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)
  if (!frontmatter) {
    return `---\ntheme: ${theme}\n---\n\n${source.replace(/^\n+/, '')}`
  }

  const lineEnding = frontmatter[0].includes('\r\n') ? '\r\n' : '\n'
  const lines = frontmatter[1].split(/\r?\n/)
  const themeLine = lines.findIndex((line) => /^theme\s*:/.test(line))

  if (themeLine === -1) lines.push(`theme: ${theme}`)
  else lines[themeLine] = `theme: ${theme}`

  const contentStart = 3 + lineEnding.length
  const contentEnd = contentStart + frontmatter[1].length
  return source.slice(0, contentStart) + lines.join(lineEnding) + source.slice(contentEnd)
}

export function suggestedFileName(title: string) {
  const slug = slugify(title, 'document')
  return slug || 'document'
}
