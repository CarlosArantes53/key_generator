import { toDataUri } from '../images'
import { checkboxPrefix, groupLinks, plainText } from '../model'
import { escapeXml } from '../xml'

const MARK_TAGS = [
  ['code', 'code'],
  ['bold', 'strong'],
  ['italic', 'em'],
  ['underline', 'u'],
  ['strike', 's'],
  ['sub', 'sub'],
  ['sup', 'sup'],
]

const DOCUMENT_CSS = `body { margin: 0 auto; max-width: 46rem; padding: 2rem 1.25rem; font-family: Georgia, 'Times New Roman', serif; line-height: 1.6; color: #1c1c1c; background: #fff; overflow-wrap: break-word; }
h1, h2, h3, h4, h5, h6 { line-height: 1.25; margin: 1.6em 0 0.6em; break-after: avoid; }
p { margin: 0 0 0.9em; }
ul, ol { margin: 0 0 0.9em; padding-left: 1.6em; }
img { max-width: 100%; height: auto; }
blockquote { margin: 0 0 0.9em; padding-left: 1em; border-left: 3px solid #c9c9c9; color: #444; }
body > :first-child { margin-top: 0; }
pre { margin: 0 0 0.9em; padding: 0.8em 1em; background: #f4f4f4; overflow-x: auto; white-space: pre-wrap; }
code { font-family: Consolas, Menlo, monospace; font-size: 0.9em; }
table { margin: 0 0 1.1em; border-collapse: collapse; }
th, td { padding: 0.4em 0.65em; border: 1px solid #b5b5b5; text-align: left; vertical-align: top; }
th { background: #f0f0f0; }
td > :last-child, th > :last-child, li > :last-child { margin-bottom: 0; }
hr { margin: 1.6em 0; border: 0; border-top: 1px solid #b5b5b5; }
.footnotes { font-size: 0.9em; }`

const LIST_TYPES = { 'lower-alpha': 'a', 'upper-alpha': 'A', 'lower-roman': 'i', 'upper-roman': 'I' }

const alignAttribute = ({ align }) => (align ? ` style="text-align: ${align}"` : '')

/** Em hebraico e árabe, é o navegador que descobre o sentido do texto. */
const directionAttribute = ({ children }) => (/[\u0590-\u08ff\ufb1d-\ufefc]/.test(plainText(children)) ? ' dir="auto"' : '')

const itemDirection = ({ blocks: [first] }) => (first.children ? directionAttribute(first) : '')
const textAttributes = (block) => alignAttribute(block) + directionAttribute(block)

/**
 * Blocos em XHTML, válido também como HTML.
 *   context.imageUrl(id) → endereço para o src
 *   context.link(href) → endereço final ou null (opcional; só recebe os '#aN')
 *   context.note(número) → marcação da chamada de nota
 */
export function renderBlocks(blocks, context) {
  return blocks.map((block) => renderBlock(block, context)).join('\n')
}

export function renderInlines(inlines, context) {
  return groupLinks(inlines)
    .map(({ link, children }) => {
      const content = children.map((inline) => renderInline(inline, context)).join('')
      const href = link?.startsWith('#') && context.link ? context.link(link) : link
      return href ? `<a href="${escapeXml(href)}">${content}</a>` : content
    })
    .join('')
}

function renderInline(inline, context) {
  if (inline.type === 'break') return '<br/>'
  if (inline.type === 'anchor') return `<a id="${inline.name}"></a>`
  if (inline.type === 'note') return context.note(inline.note)
  if (inline.type === 'image') {
    const size = ['width', 'height']
      .map((name) => (inline[name] ? ` ${name}="${Math.round(inline[name])}"` : ''))
      .join('')
    return `<img src="${escapeXml(context.imageUrl(inline.image))}" alt="${escapeXml(inline.alt)}"${size}/>`
  }
  return MARK_TAGS.reduce(
    (html, [mark, tag]) => (inline[mark] ? `<${tag}>${html}</${tag}>` : html),
    escapeXml(inline.text)
  )
}

/** Um único parágrafo dispensa o <p> dentro de itens e células. */
function renderCompact(blocks, context, prefix = '') {
  const [first, ...rest] = blocks
  const isTight = first?.type === 'paragraph' && !first.align && rest.every(({ type }) => type === 'list')
  if (!isTight) return (prefix && `<p>${prefix}</p>`) + renderBlocks(blocks, context)
  return [prefix + renderInlines(first.children, context), renderBlocks(rest, context)].filter(Boolean).join('\n')
}

function renderTable({ rows, headerRows, widths }, context) {
  const renderRow = ({ cells }, tag) => {
    const content = cells.map((cell) => {
      const spans = ['colspan', 'rowspan'].map((name) => (cell[name] > 1 ? ` ${name}="${cell[name]}"` : '')).join('')
      const [first] = cell.blocks
      const isSingle = cell.blocks.length === 1 && first.type === 'paragraph'
      const content = isSingle ? renderInlines(first.children, context) : renderCompact(cell.blocks, context)
      return `<${tag}${spans}${isSingle ? textAttributes(first) : ''}>${content}</${tag}>`
    })
    return `<tr>${content.join('')}</tr>`
  }
  const columns = widths?.map((width) => `<col style="width: ${(width * 100).toFixed(1)}%"/>`).join('')
  const head = rows.slice(0, headerRows).map((row) => renderRow(row, 'th'))
  const body = rows.slice(headerRows).map((row) => renderRow(row, 'td'))
  return [
    '<table>',
    columns && `<colgroup>${columns}</colgroup>`,
    head.length && `<thead>\n${head.join('\n')}\n</thead>`,
    body.length && `<tbody>\n${body.join('\n')}\n</tbody>`,
    '</table>',
  ]
    .filter(Boolean)
    .join('\n')
}

function renderBlock(block, context) {
  switch (block.type) {
    case 'heading':
      return `<h${block.level}${textAttributes(block)}>${renderInlines(block.children, context)}</h${block.level}>`
    case 'paragraph':
      return `<p${textAttributes(block)}>${renderInlines(block.children, context)}</p>`
    case 'list': {
      const tag = block.ordered ? 'ol' : 'ul'
      const type = block.format ? ` type="${LIST_TYPES[block.format]}"` : ''
      const start = block.ordered && block.start !== 1 ? ` start="${block.start}"` : ''
      const items = block.items.map(
        (item) => `<li${itemDirection(item)}>${renderCompact(item.blocks, context, checkboxPrefix(item))}</li>`
      )
      return `<${tag}${type}${start}>\n${items.join('\n')}\n</${tag}>`
    }
    case 'quote':
      return `<blockquote>\n${renderBlocks(block.blocks, context)}\n</blockquote>`
    case 'code': {
      const lang = block.lang ? ` class="language-${escapeXml(block.lang)}"` : ''
      return `<pre><code${lang}>${escapeXml(block.text)}</code></pre>`
    }
    case 'table':
      return renderTable(block, context)
    case 'rule':
      return '<hr/>'
    case 'pagebreak':
      return '<div style="break-after: page"></div>'
    default:
      return ''
  }
}

const noteReference = (number) =>
  `<sup><a id="nota-ref-${number}" href="#nota-${number}" role="doc-noteref">${number}</a></sup>`

export function renderNotes(doc, context) {
  const notes = Object.entries(doc.notes)
  if (!notes.length) return ''
  const items = notes.map(
    ([number, blocks]) =>
      `<li id="nota-${number}" role="doc-footnote">${renderCompact(blocks, context)} ` +
      `<a href="#nota-ref-${number}" role="doc-backlink">↩</a></li>`
  )
  return `<section class="footnotes" role="doc-endnotes">\n<hr/>\n<ol>\n${items.join('\n')}\n</ol>\n</section>`
}

export function renderPage(doc, title, head = '') {
  const context = { imageUrl: (id) => toDataUri(doc.images[id]), note: noteReference }
  const { author, language } = doc.meta
  return `<!DOCTYPE html>
<html${language ? ` lang="${escapeXml(language)}"` : ''}>
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
${head}<title>${escapeXml(title)}</title>
${author ? `<meta name="author" content="${escapeXml(author)}"/>\n` : ''}<style>
${DOCUMENT_CSS}
</style>
</head>
<body>
${[renderBlocks(doc.blocks, context), renderNotes(doc, context)].filter(Boolean).join('\n')}
</body>
</html>
`
}

export const write = async (doc, { title }) => renderPage(doc, title)
