# Folio rendering dependencies

## Current rendering pipeline

Folio bundles its fonts and keeps the TeX, Markdown, YAML, and code highlighting grammars in the repository with their license notices. The editor mounts CodeMirror directly and uses Folio's Markdown tokens for its syntax tree. Folio measures and composes simple documents and reports in Chromium, including covers, contents, named sheets, and wrapped code. The same compositor keeps scientific title blocks above the first pair of balanced columns, repeats table headers, continues ordered-list numbering, and places invoice totals after the last body block. Layouts that need unsupported fragmentation load the checked-in Paged.js port.

CSV charts and supported flowchart, pie, sequence, state, entity-relationship, Gantt, and categorical XY diagrams use Folio’s SVG renderer. Advanced syntax including nested states and Mermaid configuration directives loads the bundled Mermaid renderer.

Chromium prints the PDF. Folio incrementally adds metadata, bookmarks, and mixed-page rotation while preserving the original links and tags. PNG export captures the same sheet layout, and `.folio` archives use Node zlib. `pdf-lib` and `fflate` are used in tests. The landing page uses the same MathML renderer, and the MCP entry point has a stable filename.

## Original dependency audit

At the time of the original audit the application had 40 direct dependencies and development dependencies. Its Markdown math and code fences use checked-in TeX and highlighting grammars. Flowcharts in the supported subset and pie charts use Folio's SVG renderer. Other Mermaid syntax uses the checked-in compatibility layer and its license notices.

| Remaining document dependency | Role | Planned change |
| --- | --- | --- |
| Paged.js | Measures and fragments the preview and print document | Bring pagination into the repository and keep the current layout cases as regressions |
| PDF.js | Rasterizes exported PDF pages for PNG export | Draw the laid-out sheets using the same Chromium renderer |
| pdf-lib | Repackages print output and writes document metadata and bookmarks | Keep the original PDF page objects and update their metadata, rotation, and outline |
| Markdown-it and its footnote and TeX delimiter plugins | Parse Markdown and map it to HTML | Own the parser entry point and preserve the existing extensions and delimiter rules |
| YAML | Reads document properties and writes frontmatter | Use an in-repository parser and preserve comments while editing |
| Google Fonts | Supplies four typefaces to the preview and landing page | Bundle the typefaces so document layout works offline |
| CodeMirror language data | Loads fenced-code grammars for the editor | Use Folio's own highlighting with CodeMirror's editing core |
| fflate | Reads and writes .folio and exported ZIP packages | Use Node zlib with a ZIP reader and writer owned by Folio |

React, CodeMirror's editing core, Lucide, Electron, the updater, Zod, and the MCP SDK support the editor and desktop shell. The build bundles the MCP SDK and Zod into the desktop main-process output. Packaging them as runtime dependencies duplicates those packages. The editor does not import `react-error-boundary`.

The landing page has its own Astro and KaTeX dependencies. Its documentation stylesheet currently loads KaTeX separately from the math used on the landing page. The desktop MCP CLI also points at a hashed build file, so it needs a stable build entry. The Electron output directory needs to be emptied during builds to keep old chunks out of packages.

## Replacing CodeMirror

Folio can own Markdown parsing, fenced-code highlighting, and the narrow React integration while keeping CodeMirror's editing core. Replacing the core would require a separate editor project. Its central risks are preserving selection and undo behavior, input method composition, spellcheck, dictation, accessibility, right-to-left text, and virtual rendering of large files across operating systems. Terminal tests can cover transactions and formatting, while IME and assistive-technology parity would require testing on real systems. The editor core is outside the PDF rendering path.
