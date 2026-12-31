import { imageAs } from '../images'
import { checkboxPrefix, fitImage, groupLinks } from '../model'
import { listMarker, listSuffix } from '../numbering'
import { languageCode } from '../readers/rtfCharsets'
import { PAGE_HEIGHT, PAGE_WIDTH, layoutTable, startsWithText } from './odtRtfLayout'

/* Medidas em twips (1/1440 de polegada; 1 px = 15), tamanhos de letra em meios-pontos. */

const TWIPS_PER_PX = 15
const TEXT_WIDTH = Math.round(PAGE_WIDTH * TWIPS_PER_PX)
const LIST_INDENT = 360
const QUOTE_INDENT = 567
const CELL_PADDING = 100
const MAX_LEVEL = 8

const FONTS =
  '{\\fonttbl{\\f0\\fswiss\\fcharset0\\fprq2 Arial;}{\\f1\\fmodern\\fcharset0\\fprq1 Courier New;}}'
// 1 preto, 2 link, 3 citação, 4 fundo do código e do cabeçalho, 5 linhas
const COLORS =
  '{\\colortbl;\\red0\\green0\\blue0;\\red11\\green87\\blue208;\\red68\\green68\\blue68;\\red242\\green242\\blue242;\\red153\\green153\\blue153;}'

const HEADING_SIZES = [40, 32, 28, 24, 22, 22]

// O RTF não aplica o estilo sozinho: cada parágrafo repete as propriedades do seu
const STYLES = {
  normal: { id: 0, name: 'Normal', paragraph: '\\sa140\\sl276\\slmult1', text: '\\f0\\fs22' },
  quote: {
    id: 7, name: 'Quote', paragraph: '\\sa140\\sl276\\slmult1\\brdrl\\brdrs\\brdrw30\\brsp120\\brdrcf5', text: '\\f0\\fs22\\cf3',
  },
  code: { id: 8, name: 'HTML Preformatted', paragraph: '\\sa140\\cbpat4', text: '\\f1\\fs19' },
  list: { id: 9, name: 'List Paragraph', paragraph: '\\sa140\\sl276\\slmult1\\contextualspace', text: '\\f0\\fs22' },
  note: { id: 10, name: 'footnote text', paragraph: '\\sa40', text: '\\f0\\fs19' },
  cell: { id: 11, name: 'Table Contents', paragraph: '\\sa0', text: '\\f0\\fs22' },
  cellHeading: { id: 12, name: 'Table Heading', paragraph: '\\sa0', text: '\\f0\\fs22\\b' },
  rule: { id: 13, name: 'Horizontal Line', paragraph: '\\sa280\\brdrb\\brdrs\\brdrw15\\brsp20\\brdrcf5', text: '\\f0\\fs12' },
}
HEADING_SIZES.forEach((size, i) => {
  STYLES[`heading${i + 1}`] = {
    id: i + 1,
    name: `heading ${i + 1}`,
    paragraph: `\\sb${i ? 240 : 320}\\sa120\\keepn\\outlinelevel${i}`,
    text: `\\f0\\fs${size}\\b`,
  }
})
const HYPERLINK = { id: 20, name: 'Hyperlink', text: '\\ul\\cf2' }

const STYLESHEET = `{\\stylesheet${[
  ...Object.values(STYLES)
    .sort((a, b) => a.id - b.id)
    .map(({ id, name, paragraph, text }) => `{\\s${id}\\ql${paragraph}${text}${id ? '\\sbasedon0' : ''}\\snext0 ${name};}`),
  `{\\*\\cs${HYPERLINK.id}\\additive${HYPERLINK.text} ${HYPERLINK.name};}`,
].join('\n')}}`

const ALIGNMENTS = { center: '\\qc', right: '\\qr', justify: '\\qj' }

const MARKS = { bold: '\\b', italic: '\\i', underline: '\\ul', strike: '\\strike', sup: '\\super', sub: '\\sub', code: '\\f1' }

/** Texto com os caracteres do RTF escapados e o que não é ASCII em \uN, com '?' para leitores antigos. */
const escapeText = (text) =>
  text.replace(/[\\{}]|\t|\u00a0|[^\x20-\x7e]/g, (char) => {
    if (char === '\t') return '\\tab '
    if (char === '\u00a0') return '\\~'
    const code = char.charCodeAt(0)
    // Parâmetros do RTF são inteiros de 16 bits com sinal
    return code > 0x7e ? `\\u${code > 0x7fff ? code - 0x10000 : code}?` : `\\${char}`
  })

// Windows-1252, a codificação declarada no arquivo: caractere → byte
const ANSI = new Map(
  Array.from(new TextDecoder('windows-1252').decode(Uint8Array.from({ length: 128 }, (_, i) => i + 128)), (char, i) => [char, i + 128])
)

/**
 * Para os dados que não aparecem no texto, como título e descrição de imagem. O WordPad ignora esses
 * grupos mas mostra os \uN de dentro deles: usa \'NN no que a codificação do arquivo tiver.
 */
const escapeData = (text, escapeOther = escapeText) =>
  text.replace(/[\\{}]|[^\x20-\x7e]/g, (char) => (ANSI.has(char) ? `\\'${ANSI.get(char).toString(16)}` : escapeOther(char)))

/** Campo de {\info}: com caracteres de fora da codificação, vai também em Unicode, como o Word faz. */
function infoField(name, text) {
  const field = (content) => `{\\${name} ${content}}`
  const ansi = escapeData(text, (char) => (char > '~' ? '?' : escapeText(char)))
  return ansi === escapeData(text) ? field(ansi) : `{\\upr${field(ansi)}{\\*\\ud${field(escapeText(text))}}}`
}

/** URL dentro da instrução de um campo, onde a barra invertida é escapada duas vezes. */
const escapeUrl = (url) =>
  escapeText(url.replace(/[^\x21-\x7e]+/g, encodeURIComponent).replaceAll('"', '%22').replaceAll('\\', '\\\\'))

const HEX = Array.from({ length: 256 }, (_, byte) => byte.toString(16).padStart(2, '0'))
const HEX_LINE = 64

function toHex(bytes) {
  const lines = []
  for (let i = 0; i < bytes.length; i += HEX_LINE) {
    let line = ''
    for (const byte of bytes.subarray(i, i + HEX_LINE)) line += HEX[byte]
    lines.push(line)
  }
  return lines.join('\n')
}

const BULLETS = ['\u2022', '\u25e6', '\u25aa']
// Códigos de \levelnfc
const NUMBER_FORMATS = { 'upper-roman': 1, 'lower-roman': 2, 'upper-alpha': 3, 'lower-alpha': 4 }

const levelIndent = (level) => LIST_INDENT * (level + 2)

/** Definição completa (nove níveis) de uma lista, como o Word exige. */
function listDefinition({ id, offset, list }) {
  const { ordered, start, format } = list
  const levels = Array.from({ length: MAX_LEVEL + 1 }, (_, level) => {
    const type = ordered ? NUMBER_FORMATS[format] || 0 : 23
    // \'NN: tamanho do texto e, no lugar do número, o nível a que ele se refere
    const marker = ordered
      ? `{\\leveltext\\'02\\'0${level}${listSuffix(list)};}{\\levelnumbers\\'01;}`
      : `{\\leveltext\\'01${escapeText(BULLETS[level % BULLETS.length])};}{\\levelnumbers;}`
    return `{\\listlevel\\levelnfc${type}\\levelnfcn${type}\\leveljc0\\leveljcn0\\levelfollow0\\levelstartat${ordered ? start : 1}${marker}\\f0\\fi-${LIST_INDENT}\\li${offset + levelIndent(level)}}`
  })
  return `{\\list\\listtemplateid${id}${levels.join('\n')}{\\listname ;}\\listid${id}}`
}

/*
 * context: { width: largura disponível em twips, depth: tabelas em volta, indent: recuo à esquerda,
 *            quotes: citações em volta, level: nível da lista em que está (-1 fora de listas),
 *            isHeader, isNote: onde o bloco está }
 */
class RtfWriter {
  #lists = [] // { id, offset, list }
  #bullets = new Map() // recuo → lista
  #breaksPage = false
  #marker = null // numeração que espera o primeiro parágrafo do item: { list, level, text, prefix }

  constructor(doc, pictures) {
    this.doc = doc
    this.pictures = pictures
  }

  render() {
    const { title, author, language } = this.doc.meta
    const context = { width: TEXT_WIDTH, depth: 0, indent: 0, quotes: 0, level: -1 }
    const body = this.#blocks(this.doc.blocks, context)
    const code = languageCode(language) || 1024 // 1024: sem idioma definido
    const info = [title && infoField('title', title), author && infoField('author', author)].filter(Boolean)
    const lists = this.#lists.length
      ? [
          `{\\*\\listtable${this.#lists.map(listDefinition).join('\n')}}`,
          `{\\*\\listoverridetable${this.#lists.map(({ id }) => `{\\listoverride\\listid${id}\\listoverridecount0\\ls${id}}`).join('')}}`,
        ]
      : []
    return [
      `{\\rtf1\\ansi\\ansicpg1252\\uc1\\deff0\\deflang${code}\\deflangfe${code}`,
      FONTS,
      COLORS,
      STYLESHEET,
      ...lists,
      info.length && `{\\info${info.join('')}}`,
      '\\paperw11906\\paperh16838\\margl1134\\margr1134\\margt1134\\margb1134\\viewkind1',
      `${body}}`,
    ]
      .filter(Boolean)
      .join('\n')
  }

  /* ── Blocos: cada um termina em '\par\n' ou, no caso das tabelas, em um grupo próprio ── */

  #blocks(blocks, context) {
    return blocks.map((block) => this.#block(block, context)).join('')
  }

  #block(block, context) {
    switch (block.type) {
      case 'heading':
        return this.#paragraph(STYLES[`heading${block.level}`], block, context)
      case 'paragraph':
        return this.#paragraph(paragraphStyle(context), block, context)
      case 'code':
        return this.#paragraph(STYLES.code, { children: codeInlines(block.text) }, context)
      case 'rule':
        return this.#paragraph(STYLES.rule, { children: [] }, context)
      case 'quote':
        return this.#blocks(block.blocks, {
          ...context,
          quotes: context.quotes + 1,
          indent: context.indent + QUOTE_INDENT,
          width: context.width - QUOTE_INDENT,
        })
      case 'list':
        return this.#list(block, context)
      case 'table':
        return this.#table(block, context)
      case 'pagebreak':
        this.#breaksPage = !context.depth && !context.isNote
        return ''
      default:
        return ''
    }
  }

  #paragraph(style, { children, align }, context) {
    const marker = this.#marker
    this.#marker = null
    const pageBreak = this.#breaksPage ? '\\pagebb' : ''
    this.#breaksPage = false
    const indent = context.indent + (context.level < 0 ? 0 : levelIndent(context.level))
    const properties = [
      `\\pard\\plain\\s${style.id}`,
      context.depth && `\\intbl\\itap${context.depth}`,
      ALIGNMENTS[align] || '\\ql',
      indent && `\\li${indent}`,
      marker && `\\fi-${LIST_INDENT}\\ls${marker.list}\\ilvl${marker.level}`,
      pageBreak,
      style.paragraph,
      style.text,
    ]
    // Quem não entende as listas mostra este texto no lugar do marcador
    const listText = marker ? `{\\listtext\\pard\\plain\\f0 ${escapeText(marker.text)}\\tab}` : ''
    const prefix = marker ? escapeText(marker.prefix) : ''
    return `${properties.filter(Boolean).join('')} ${listText}${prefix}${this.#inlines(children, context)}\\par\n`
  }

  #list(block, context) {
    const { ordered, items } = block
    const level = Math.min(MAX_LEVEL, context.level + 1)
    const list = this.#listFor(block, context.indent)
    const inner = { ...context, level, width: context.width - LIST_INDENT * (context.level < 0 ? 2 : 1) }
    return items
      .map((item, i) => {
        this.#marker = {
          list,
          level,
          text: ordered ? listMarker(block, i) : BULLETS[level % BULLETS.length],
          prefix: checkboxPrefix(item),
        }
        // O marcador fica no primeiro parágrafo do item: sem um, vai em um parágrafo vazio
        const holder = startsWithText(item.blocks) ? '' : this.#paragraph(STYLES.list, { children: [] }, inner)
        return holder + this.#blocks(item.blocks, inner)
      })
      .join('')
  }

  /** Cada lista numerada tem a própria definição, para a contagem recomeçar; as demais dividem uma. */
  #listFor(list, offset) {
    if (!list.ordered && this.#bullets.has(offset)) return this.#bullets.get(offset)
    const id = this.#lists.length + 1
    this.#lists.push({ id, offset, list })
    if (!list.ordered) this.#bullets.set(offset, id)
    return id
  }

  /* ── Tabelas ── */

  #table(table, context) {
    // Uma tabela não leva a quebra de página: ela vai em um parágrafo mínimo antes
    const pageBreak = this.#breaksPage ? '\\pard\\plain\\fs2\\page\\par\n' : ''
    this.#breaksPage = false
    const { rows, widths } = layoutTable(table, this.doc.images)
    const depth = context.depth + 1
    const left = context.indent + (context.level < 0 ? 0 : levelIndent(context.level))
    const width = context.depth ? context.width : TEXT_WIDTH - left
    const edges = [left]
    for (const share of widths) edges.push(edges.at(-1) + Math.max(1, Math.round(share * width)))

    const content = rows.map((segments, r) => {
      const isHeader = r < table.headerRows
      const definition = rowDefinition(segments, edges, isHeader)
      const cells = segments.map((segment) => this.#cell(segment, edges, { ...context, depth, isHeader }))
      return depth === 1
        ? `${definition}\n${cells.join('')}\\row\n`
        : `${cells.join('')}{\\*\\nesttableprops${definition}\\nestrow}{\\nonesttables\\par}\n`
    })
    // Fecha a tabela: sem um parágrafo depois, a próxima continuaria nesta
    const end = depth === 1 ? '\\pard\\plain\\sa0\\fs12\\par\n' : ''
    return `${pageBreak}${content.join('')}${end}`
  }

  #cell({ cell, col, colspan, continued }, edges, context) {
    const inner = {
      width: Math.max(300, edges[col + colspan] - edges[col] - 2 * CELL_PADDING),
      depth: context.depth,
      isHeader: context.isHeader,
      isNote: context.isNote,
      indent: 0,
      quotes: 0,
      level: -1,
    }
    const content = cell && !continued ? this.#blocks(cell.blocks, inner) : ''
    const end = context.depth === 1 ? '\\cell\n' : '\\nestcell{\\nonesttables\\par}\n'
    // O último parágrafo termina na marca da célula, e não em \par
    if (content.endsWith('\\par\n')) return content.slice(0, -'\\par\n'.length) + end
    return `${content}\\pard\\plain\\s${STYLES.cell.id}\\intbl\\itap${context.depth}\\f0\\fs22${end}`
  }

  /* ── Texto ── */

  #inlines(inlines, context) {
    return groupLinks(inlines)
      .map(({ link, children }) => {
        const content = children.map((inline) => this.#inline(inline, context)).join('')
        if (!link) return content
        const target = link.startsWith('#') ? `\\\\l "${link.slice(1)}"` : `"${escapeUrl(link)}"`
        return `{\\field{\\*\\fldinst{HYPERLINK ${target}}}{\\fldrslt{\\cs${HYPERLINK.id}${HYPERLINK.text} ${content}}}}`
      })
      .join('')
  }

  #inline(inline, context) {
    switch (inline.type) {
      case 'text': {
        const marks = Object.keys(MARKS).filter((mark) => inline[mark]).map((mark) => MARKS[mark])
        const text = escapeText(inline.text)
        return marks.length ? `{${marks.join('')} ${text}}` : text
      }
      case 'break':
        return '\\line '
      case 'anchor':
        return `{\\*\\bkmkstart ${inline.name}}{\\*\\bkmkend ${inline.name}}`
      case 'note':
        return this.#note(this.doc.notes[inline.note])
      default:
        return this.#image(inline, context)
    }
  }

  #note(blocks) {
    const context = { width: TEXT_WIDTH, depth: 0, indent: 0, quotes: 0, level: -1, isNote: true }
    const content = this.#blocks(blocks, context)
    const mark = '{\\super\\chftn}'
    const text = content.endsWith('\\par\n') ? content.slice(0, -'\\par\n'.length) : content
    return `${mark}{\\footnote\\pard\\plain\\s${STYLES.note.id}${STYLES.note.text} ${mark} ${text}}`
  }

  #image(inline, context) {
    const picture = this.pictures.get(inline.image)
    if (!picture) return escapeText(inline.alt)
    const size = fitImage(this.doc.images[inline.image], inline, context.width / TWIPS_PER_PX, PAGE_HEIGHT * 0.95)
    const width = Math.round(size.width * TWIPS_PER_PX)
    const height = Math.round(size.height * TWIPS_PER_PX)
    const himetric = (twips) => Math.round((twips * 2540) / 1440)
    const alt = inline.alt && `{\\*\\picprop{\\sp{\\sn wzDescription}{\\sv ${escapeData(inline.alt)}}}}`
    return (
      `{\\pict${alt}\\${picture.kind}\\picw${himetric(width)}\\pich${himetric(height)}\\picwgoal${width}\\pichgoal${height}` +
      `\\picscalex100\\picscaley100\n${picture.hex}}`
    )
  }
}

/** \trowd com as bordas direitas das células. A mescla horizontal é só uma célula mais larga. */
function rowDefinition(segments, edges, isHeader) {
  const cells = segments.map(({ cell, col, colspan, rowspan, continued }) => {
    const merge = continued ? '\\clvmrg' : rowspan > 1 ? '\\clvmgf' : ''
    const borders = cell ? ['t', 'l', 'b', 'r'].map((side) => `\\clbrdr${side}\\brdrs\\brdrw5\\brdrcf5`).join('') : ''
    return `${merge}\\clvertalt${borders}${isHeader ? '\\clcbpat4' : ''}\\cellx${edges[col + colspan]}`
  })
  const padding = ['l', 't', 'r', 'b'].map((side) => `\\trpadd${side}${side === 'l' || side === 'r' ? CELL_PADDING : 40}\\trpaddf${side}3`)
  return `\\trowd\\trgaph${CELL_PADDING}\\trleft${edges[0]}${isHeader ? '\\trhdr' : ''}${padding.join('')}${cells.join('')}`
}

function paragraphStyle({ quotes, isNote, level, isHeader, depth }) {
  if (quotes) return STYLES.quote
  if (isNote) return STYLES.note
  if (level >= 0) return STYLES.list
  if (isHeader) return STYLES.cellHeading
  return depth ? STYLES.cell : STYLES.normal
}

const codeInlines = (text) =>
  text.split('\n').flatMap((line, i) => [...(i ? [{ type: 'break' }] : []), { type: 'text', text: line }])

const PICTURE_KINDS = { 'image/png': 'pngblip', 'image/jpeg': 'jpegblip' }

export async function write(doc, { warn }) {
  const pictures = new Map()
  for (const [id, image] of Object.entries(doc.images)) {
    const usable = await imageAs(image, Object.keys(PICTURE_KINDS))
    if (usable) pictures.set(id, { kind: PICTURE_KINDS[usable.type], hex: toHex(usable.bytes) })
    else warn('O RTF só guarda imagens PNG e JPEG: as que não puderam ser convertidas, como as em SVG, ficaram de fora.')
  }
  return new RtfWriter(doc, pictures).render()
}
