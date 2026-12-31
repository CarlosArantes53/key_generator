import { decodeText } from '../encoding'
import { createDocument } from '../model'

/** `lines`: 'keep' mantém cada quebra de linha; 'join' refaz os parágrafos de texto quebrado em largura fixa. */
export async function read(bytes, { lines }) {
  const doc = createDocument()
  const text = decodeText(bytes).replace(/\r\n?/g, '\n').replace(/\f/g, '\n\n')
  doc.blocks = text.split(/\n[ \t]*(?:\n[ \t]*)+/).map((paragraph) => {
    const parts = paragraph.split('\n')
    if (lines === 'join') {
      return { type: 'paragraph', children: [{ type: 'text', text: parts.map((part) => part.trim()).join(' ') }] }
    }
    return {
      type: 'paragraph',
      children: parts.flatMap((part, i) => [...(i ? [{ type: 'break' }] : []), { type: 'text', text: part }]),
    }
  })
  return doc
}
