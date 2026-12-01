# Markdown in Folio

Folio reads CommonMark blocks and inline syntax, with tables, fenced code, footnotes, tasks, math, and Mermaid diagrams. Raw HTML is escaped except for paired formatting tags such as `<kbd>`, `<mark>`, `<sup>`, and `<sub>`. The parser handles heading IDs for both the outline and the exported document.

| Feature | Example |
| --- | --- |
| Highlight | `==key passage==` |
| Inserted text | `++new wording++` |
| Subscript and superscript | `H~2~O` and `x^2^` |
| Emoji shortcut | `:smile:` |
| Named heading | `## Methods {#sampling}` |
| Inline table of contents | `[TOC]` on its own line |
| Callout | `> [!NOTE]` followed by the quoted text |

A definition list starts with a term on one line and `: Definition` on the next. Use `::: center`, `::: right`, or `::: keep` on its own line to group blocks. Close the group with `:::`. A `::: columns` group can contain consecutive `::: column` groups.

Use a code fence with `title="app.ts"`, `numbers`, `start=10`, or `{2,4-6}` to add a caption, number lines, or highlight ranges. Fences such as `diff-ts` preserve patch prefixes and color the TypeScript underneath.

Use `{width=full}` after a Markdown image to fit the available text column, or set the width in the image dialog. The [North Coast field report](../samples/north-coast.md) shows captions, a two-column arrangement, table thumbnails, and a landscape sheet.
