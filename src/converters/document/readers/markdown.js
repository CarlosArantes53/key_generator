import { Marked } from 'marked'
import { decodeText } from '../encoding'
import { escapeXml } from '../xml'
import { htmlToDocument } from './html'

const noteId = (label) => `nota-${label.toLowerCase()}`

// Notas de rodapé ([^1] e [^1]: texto) não fazem parte do GFM do marked. Saem com os papéis que o
// leitor de HTML reconhece.
const footnotes = {
  extensions: [
    {
      name: 'footnote',
      level: 'block',
      // Só até o fim do parágrafo: a pergunta vem a cada um, e procurar no resto todo trava em textos longos
      start: (source) => /^\[\^[^\]\s]+\]:/m.exec(source.split('\n\n', 1)[0])?.index,
      tokenizer(source) {
        const match = /^\[\^([^\]\s]+)\]:[ \t]*([^\n]*(?:\n(?:[ \t]*\n)*(?: {2,}|\t)[^\n]+|\n(?!\s*\n|\[\^)[^\n]+)*)(?:\n+|$)/.exec(source)
        if (!match) return undefined
        const text = match[2].replace(/^(?: {1,4}|\t)/gm, '')
        return { type: 'footnote', raw: match[0], label: match[1], tokens: this.lexer.blockTokens(text, []) }
      },
      renderer(token) {
        return `<div role="doc-footnote" id="${escapeXml(noteId(token.label))}">${this.parser.parse(token.tokens)}</div>`
      },
    },
    {
      name: 'footnoteReference',
      level: 'inline',
      start: (source) => source.indexOf('[^'),
      tokenizer(source) {
        const match = /^\[\^([^\]\s]+)\](?!\()/.exec(source)
        return match ? { type: 'footnoteReference', raw: match[0], label: match[1] } : undefined
      },
      renderer({ label }) {
        return `<a role="doc-noteref" href="#${encodeURIComponent(noteId(label))}">[^${escapeXml(label)}]</a>`
      },
    },
  ],
}

/** Separa o cabeçalho YAML (--- … ---) e aproveita título, autor e idioma. */
function splitFrontMatter(text) {
  const match = /^---[ \t]*\n([\s\S]*?)\n(?:---|\.\.\.)[ \t]*(?:\n|$)/.exec(text)
  // Com qualquer linha que não seja de YAML, são só duas linhas horizontais com texto no meio
  const isYaml = match?.[1].split('\n').every((line) => /^([^:]+:(\s|$)|\s|#|- |$)/.test(line))
  if (!isYaml || !/^[\w-]+[ \t]*:/m.test(match[1])) return { body: text, meta: {} }
  const value = (key) =>
    new RegExp(`^${key}[ \\t]*:[ \\t]*(.+)$`, 'mi').exec(match[1])?.[1].trim().replace(/^(["'])(.*)\1$/, '$2')
  return {
    body: text.slice(match[0].length),
    meta: { title: value('title'), author: value('author'), language: value('lang') },
  }
}

export async function read(bytes) {
  const { body, meta } = splitFrontMatter(decodeText(bytes).replace(/\r\n?/g, '\n'))
  const doc = htmlToDocument(new Marked({ gfm: true }, footnotes).parse(body))
  for (const [key, value] of Object.entries(meta)) if (value) doc.meta[key] = value
  return doc
}
