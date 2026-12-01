import { useLayoutEffect, useRef } from 'react'
import { Annotation, Compartment, EditorState, Transaction, type Extension } from '@codemirror/state'
import { EditorView, drawSelection, dropCursor, highlightSpecialChars, keymap, rectangularSelection, type ViewUpdate } from '@codemirror/view'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete'
import { bracketMatching, defaultHighlightStyle, indentOnInput, syntaxHighlighting } from '@codemirror/language'
import { highlightSelectionMatches } from '@codemirror/search'

const controlled = Annotation.define<boolean>()
const editing: Extension = [
  history(), drawSelection(), dropCursor(), highlightSpecialChars(), rectangularSelection(),
  EditorState.allowMultipleSelections.of(true), bracketMatching(), indentOnInput(),
  closeBrackets(), highlightSelectionMatches(), syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
  keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...historyKeymap]),
]

type Props = {
  value: string
  extensions: Extension
  onCreateEditor(view: EditorView): void
  onChange(value: string): void
  onUpdate(update: ViewUpdate): void
}

export function CodeEditor(props: Props) {
  const container = useRef<HTMLDivElement>(null)
  const editor = useRef<EditorView | null>(null)
  const bindings = useRef(props)
  const settings = useRef(new Compartment())
  useLayoutEffect(() => { bindings.current = props }, [props])

  useLayoutEffect(() => {
    const initial = bindings.current
    const view = new EditorView({
      parent: container.current!,
      state: EditorState.create({
        doc: initial.value,
        extensions: [
          editing,
          settings.current.of(initial.extensions),
          EditorView.contentAttributes.of({ 'aria-label': 'Markdown editor' }),
          EditorView.updateListener.of(update => {
            bindings.current.onUpdate(update)
            if (update.docChanged && !update.transactions.every(transaction => transaction.annotation(controlled))) {
              bindings.current.onChange(update.state.doc.toString())
            }
          }),
        ],
      }),
    })
    editor.current = view
    initial.onCreateEditor(view)
    return () => { view.destroy(); editor.current = null }
  }, [])

  useLayoutEffect(() => {
    const view = editor.current
    if (view && settings.current.get(view.state) !== props.extensions) {
      view.dispatch({ effects: settings.current.reconfigure(props.extensions) })
    }
  }, [props.extensions])

  useLayoutEffect(() => {
    const view = editor.current
    if (!view || view.state.doc.toString() === props.value) return
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: props.value },
      annotations: [controlled.of(true), Transaction.addToHistory.of(false)],
    })
  }, [props.value])

  return <div className="cm-theme" ref={container} style={{ height: '100%' }} />
}
