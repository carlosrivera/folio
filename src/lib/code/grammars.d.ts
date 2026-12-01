declare const engine: {
  getLanguage(language: string): unknown
  highlight(source: string, options: { language: string; ignoreIllegals: boolean }): { value: string }
  listLanguages(): string[]
}
export default engine
