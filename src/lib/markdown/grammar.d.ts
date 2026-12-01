import type Parser from 'markdown-it'

export const MarkdownIt: typeof Parser
export const footnotes: Parser.PluginSimple
export const tex: Parser.PluginWithOptions<{
  delimiters?: 'dollars' | 'brackets' | 'all'
  mathFence?: boolean
  allowInlineWithSpace?: boolean
  render(content: string, display: boolean, environment: unknown): string
}>
