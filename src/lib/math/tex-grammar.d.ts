export class ParseError extends Error {}

export class TextNode {
  constructor(text: string)
  text: string
}

export class MathNode {
  constructor(type: string, children?: MathChild[], classes?: string[])
  type: string
  attributes: Record<string, string>
  children: MathChild[]
  classes: string[]
  toMarkup(): string
}

export type MathChild = MathNode | TextNode | { children: MathChild[] } | { toMarkup(): string }
export type Macros = Record<string, unknown>

export function compileTex(source: string, display: boolean, throwOnError: boolean, macros: Macros): MathNode
