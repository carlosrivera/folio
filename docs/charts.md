# Charts from CSV in Folio

Choose **Insert → Chart**, or put data in a Markdown fence. The CSV stays with the document and its export.

````markdown
```chart bar stacked title="Quarterly sales" unit=€
Quarter,North,South
Q1,120,80
Q2,150,95
Q3,180,104
```
````

A `csv chart=bar` fence renders the same chart in Folio and remains a regular CSV fence in other Markdown editors. Commas, semicolons, tabs, and Markdown table pipes work as separators. Quote fields containing the separator. Numbers can include currency symbols, percent signs, accounting parentheses, or K/M/B suffixes. Data values with European decimal separators work in quoted fields or semicolon-separated data.

| Chart | Columns |
| --- | --- |
| Bar, line, area, radar, heatmap, box | Label, then one column per numeric series |
| Scatter, bubble | Label, X, Y, with Size for bubbles |
| Pie, donut, waterfall, funnel, treemap | Label, value |
| Histogram | Value, or Label and Value |
| Candlestick | Date, Open, High, Low, Close |
| Sankey | Source, Target, Value |

Use `stacked` or `percent` on a bar chart, `values` to add bar labels, and `target=80` to draw a reference line on charts with a vertical axis. `width=half` or `width=full` sets the figure width. Put shared `title`, `unit`, `stacked`, or `values` options under `charts` in frontmatter. A table with Label, Region, and Value can be grouped into separate regional series.

Each document theme supplies eight series colors. The first CSV series uses the first color, and the order stays the same on dark pages. Dark sheets use brighter versions so marks and legend keys stay visible. PDF and PNG exports use the same palettes as the preview.
