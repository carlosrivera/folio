import { renderMath } from './index'

// Mermaid calls this from its HTML label renderer. Return the inline host
// around display-style MathML because labels may sit in an SVG foreignObject.
export default {
  renderToString(source: string, options: { displayMode?: boolean; throwOnError?: boolean } = {}) {
    return renderMath(source, options.displayMode, {}, options.throwOnError)
      .replace(/^<p class="folio-math-block">|<\/p>\n$/g, '')
  },
}
