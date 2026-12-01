export interface YamlProblem {
  message: string
  pos: [number, number]
  linePos?: [{ line: number; col: number }, { line: number; col: number }]
}

export interface YamlNode {
  value?: unknown
  range?: [number, number, number]
  type?: string
}

export interface YamlMap {
  items: { key: YamlNode; value: YamlNode | null }[]
}

export interface YamlDocument {
  contents: unknown
  errors: YamlProblem[]
  toJS(): unknown
  toString(): string
  get(key: string): unknown
  set(key: string, value: unknown): void
  delete(key: string): boolean
}
export function isMap(node: unknown): node is YamlMap
export function parse(source: string): unknown
export function parseDocument(source: string): YamlDocument
export function stringify(source: unknown, options?: { indent?: number; lineWidth?: number }): string
