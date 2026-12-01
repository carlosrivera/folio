const entities: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
export const escapeSvg = (value: string) => value.replace(/[&<>"']/g, char => entities[char])

export function diagramSvg(width: number, height: number, description: string, content: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeSvg(description)}" class="folio-diagram"><title>${escapeSvg(description)}</title>${content}</svg>`
}

export const chartColors = ['#347886', '#b75843', '#7069a4', '#646c37', '#aa762e', '#3e70a5', '#a75886', '#4d7966']

/** Cycle through the active document palette, including in standalone SVG. */
export function chartColor(index: number) {
  const slot = index % chartColors.length
  return `var(--folio-chart-${slot + 1}, ${chartColors[slot]})`
}
