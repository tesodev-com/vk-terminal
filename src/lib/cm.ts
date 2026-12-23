/** Editör ve değişiklik incelemesinin ortak görünümü */
import { EditorView } from 'codemirror'
import { Compartment, type Extension } from '@codemirror/state'
import { HighlightStyle, LanguageDescription, syntaxHighlighting } from '@codemirror/language'
import { tags as g } from '@lezer/highlight'

export const look = EditorView.theme({
  '&': { height: '100%', backgroundColor: 'var(--desk)', color: 'var(--ink)', fontSize: '13px' },
  '.cm-scroller': { fontFamily: 'var(--mono)', lineHeight: '1.55' }, '&.cm-focused': { outline: 'none' },
  '.cm-content': { userSelect: 'text', webkitUserSelect: 'text', cursor: 'text', caretColor: 'var(--ink)' }, '.cm-cursor': { borderLeftColor: 'var(--ink)' },
  '.cm-gutters': { backgroundColor: 'var(--desk)', color: 'var(--ink-2)', border: 'none' },
  '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: 'color-mix(in srgb, var(--ink) 5%, transparent)' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground': { background: 'color-mix(in srgb, var(--mark) 40%, transparent)' },
  '.cm-panels, .cm-tooltip': { backgroundColor: 'var(--bar)', color: 'var(--ink)', border: 'none' },
})
export const ink = syntaxHighlighting(HighlightStyle.define([
  { tag: [g.keyword, g.operatorKeyword, g.modifier], color: 'light-dark(#8c3a10, #f2b36b)' }, { tag: [g.string, g.special(g.string), g.regexp], color: 'light-dark(#1c7a4d, #9ad69a)' },
  { tag: [g.number, g.bool, g.null, g.atom], color: 'light-dark(#8a3f86, #dfa6d6)' }, { tag: g.comment, color: 'var(--ink-2)', fontStyle: 'italic' },
  { tag: [g.function(g.variableName), g.typeName, g.className, g.tagName], color: 'light-dark(#23599c, #9cc5f2)' }, { tag: [g.propertyName, g.attributeName], color: 'light-dark(#3b5a12, #cdd98a)' },
  { tag: g.heading, fontWeight: '700' }, { tag: g.link, textDecoration: 'underline' }, { tag: g.strong, fontWeight: '700' }, { tag: g.emphasis, fontStyle: 'italic' },
]))

/** Dosya adına uyan dili sonradan yükler */
export function language(name: string, ready: (l: Extension) => void) {
  import('@codemirror/language-data').then(({ languages }) => LanguageDescription.matchFilename(languages, name)?.load().then(ready))
}
export { Compartment }
