# Folio rendering dependencies

The application has 40 direct dependencies and development dependencies after the diagram change. Its Markdown math and code fences use checked-in TeX and highlighting grammars. Flowcharts in the supported subset and pie charts use Folio's SVG renderer. Other Mermaid syntax uses the checked-in compatibility layer and its license notices.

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
