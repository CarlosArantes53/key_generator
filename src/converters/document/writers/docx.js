import { IMAGE_EXTENSIONS, imageAs } from '../images'
import { checkboxPrefix, fitImage, groupLinks, plainText, tableGrid, walkBlocks } from '../model'
import { escapeXml } from '../xml'
import { createZip } from '../zip'
import {
  APP_PROPERTIES, HANGING, PACKAGE_RELATIONS, QUOTE_INDENT, contentTypes, coreProperties, footnotesXml,
  listIndent, numberingXml, relationships, settingsXml, stylesXml, wordPart,
} from './docxParts'

// A4 com margens de 2,5 cm, em twips (1/20 de ponto, 15 por px)
const PAGE = { width: 11906, height: 16838, margin: 1418 }
const TEXT_WIDTH = PAGE.width - 2 * PAGE.margin
const MAX_IMAGE_HEIGHT = 850
const TWIPS_PER_PX = 15
const EMU_PER_PX = 9525
const CELL_PADDING = 216

const MAX_LEVEL = 8
const MAX_COLUMNS = 63 // limite do Word: com mais, ele não abre o arquivo

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/bmp']
const IMAGE_LOST = 'Algumas imagens (como as SVG) não puderam ir para o DOCX. No lugar ficou a descrição, quando havia.'
const TABLE_TOO_WIDE = `O Word só aceita tabelas de até ${MAX_COLUMNS} colunas: as maiores viraram texto separado por tabulações.`

const ALIGNMENTS = { center: 'center', right: 'right', justify: 'both' }
const STYLE_INDENTS = { ListParagraph: listIndent(0), Quote: QUOTE_INDENT }

const SPECIAL_CHARS = { '\t': '<w:tab/>', '\n': '<w:br/>', '\u2011': '<w:noBreakHyphen/>', '\u00ad': '<w:softHyphen/>' }

const textXml = (text) =>
  text
    .split(/([\t\n\u2011\u00ad])/)
    .map((part) => SPECIAL_CHARS[part] || (part && `<w:t xml:space="preserve">${escapeXml(part)}</w:t>`))
    .join('')

/** Trecho de texto formatado. A ordem das tags é a do esquema. */
function run(content, { bold, italic, underline, strike, code, sub, sup, link } = {}) {
  const properties = [
    link ? '<w:rStyle w:val="Hyperlink"/>' : code && '<w:rStyle w:val="HTMLCode"/>',
    link && code && '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/>',
    bold && '<w:b/><w:bCs/>',
    italic && '<w:i/><w:iCs/>',
    strike && '<w:strike/>',
    underline && '<w:u w:val="single"/>',
    (sup || sub) && `<w:vertAlign w:val="${sup ? 'superscript' : 'subscript'}"/>`,
  ]
    .filter(Boolean)
    .join('')
  return `<w:r>${properties && `<w:rPr>${properties}</w:rPr>`}${content}</w:r>`
}

/** O Word acusa erro no arquivo se o endereço não for uma URI válida. */
const safeUri = (url) =>
  url.replace(/[<>"{}|\\^`]/g, encodeURIComponent).replace(/%(?![0-9a-f]{2})/gi, '%25')

/* ── Tabelas ── */

/** Peso de cada coluna pelo tamanho do conteúdo, com um teto para textos longos. */
function estimateWidths(rows, columns) {
  const weights = Array(columns).fill(4)
  for (const segments of rows) {
    for (const { cell, col, colspan, continued } of segments) {
      if (!cell || continued || colspan > 1) continue
      walkBlocks(cell.blocks, (block) => {
        const lines = block.children ? [plainText(block.children)] : (block.text || '').split('\n')
        const images = (block.children || []).filter(({ type }) => type === 'image')
        const sizes = [...lines.map(({ length }) => length), ...images.map(({ width = 200 }) => width / 8)]
        weights[col] = Math.max(weights[col], Math.min(45, Math.max(...sizes)))
      })
    }
  }
  return weights.map((weight) => weight + 2)
}

/** Larguras inteiras que somam exatamente `total`. */
function columnWidths(weights, total) {
  const sum = weights.reduce((a, b) => a + b, 0)
  let position = 0
  let edge = 0
  return weights.map((weight) => {
    position += weight
    const next = Math.round((position / sum) * total)
    const width = Math.max(1, next - edge)
    edge = next
    return width
  })
}

/* ── Partes com texto ── */

// Blocos cujo primeiro parágrafo pode levar o marcador da lista ou o número da nota
const LEADING = new Set(['paragraph', 'heading', 'code', 'quote'])

/**
 * Escreve uma parte (documento ou notas), que tem as próprias relações.
 * `place` descreve onde o bloco está:
 *   left, width: recuo e largura do espaço, em twips
 *   style: estilo dos parágrafos comuns; level: nível da próxima lista
 *   lead: o que abre o primeiro parágrafo, { numId, level, content }
 *   isInner: em célula ou nota, onde a página não quebra; isBold: em cabeçalho de tabela
 */
class PartWriter {
  relations = []
  #relationIds = new Map()
  #breaksPage = false

  constructor(shared) {
    this.shared = shared
  }

  relate(type, target, isExternal = false) {
    const key = `${type} ${target}`
    if (!this.#relationIds.has(key)) {
      this.relations.push({ type, target, isExternal })
      this.#relationIds.set(key, `rId${this.relations.length}`)
    }
    return this.#relationIds.get(key)
  }

  blocks(blocks, { lead, ...place }) {
    const isLed = lead && LEADING.has(blocks[0]?.type)
    const opening = lead && !isLed ? this.#paragraph('', { ...place, lead }) : ''
    return opening + blocks.map((block, i) => this.#block(block, isLed && !i ? { ...place, lead } : place)).join('')
  }

  #block(block, place) {
    switch (block.type) {
      case 'paragraph':
        return this.#paragraph(this.#inlines(block.children, place), place, { align: block.align })
      case 'heading':
        return this.#paragraph(this.#inlines(block.children, place), place, { align: block.align, style: `Heading${block.level}` })
      case 'code':
        return this.#paragraph(run(textXml(block.text)), place, { style: 'HTMLPreformatted' })
      case 'quote':
        return this.blocks(block.blocks, { ...place, left: place.left + QUOTE_INDENT, style: 'Quote' })
      case 'list':
        return this.#list(block, place)
      case 'table':
        return this.#table(block, place)
      case 'rule':
        return this.#paragraph('', place, {
          style: null,
          border: '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="A6A6A6"/></w:pBdr>',
        })
      case 'pagebreak':
        if (!place.isInner) this.#breaksPage = true
        return ''
      default:
        return ''
    }
  }

  #paragraph(content, place, { style = place.style, align, border, spacing } = {}) {
    const { lead, left, isLoose } = place
    const numId = lead?.numId
    const indent = numId ? listIndent(lead.level) : STYLE_INDENTS[style] || 0
    const properties = [
      style && `<w:pStyle w:val="${style}"/>`,
      this.#breaksPage && '<w:pageBreakBefore/>',
      numId && `<w:numPr><w:ilvl w:val="${lead.level}"/><w:numId w:val="${numId}"/></w:numPr>`,
      border,
      spacing,
      left !== indent && `<w:ind w:left="${left}"${numId ? ` w:hanging="${HANGING}"` : ''}/>`,
      style === 'ListParagraph' && isLoose && '<w:contextualSpacing w:val="0"/>',
      align && `<w:jc w:val="${ALIGNMENTS[align]}"/>`,
    ]
      .filter(Boolean)
      .join('')
    this.#breaksPage = false
    return `<w:p>${properties && `<w:pPr>${properties}</w:pPr>`}${lead?.content || ''}${content}</w:p>`
  }

  #inlines(inlines, place) {
    return groupLinks(inlines)
      .map(({ link, children }) => {
        const content = children.map((inline) => this.#inline(inline, place)).join('')
        if (!link) return content
        const target = link.startsWith('#')
          ? `w:anchor="${escapeXml(link.slice(1))}"`
          : `r:id="${this.relate('hyperlink', safeUri(link), true)}"`
        return `<w:hyperlink ${target} w:history="1">${content}</w:hyperlink>`
      })
      .join('')
  }

  #inline(inline, place) {
    switch (inline.type) {
      case 'text':
        return run(textXml(inline.text), place.isBold ? { ...inline, bold: true } : inline)
      case 'break':
        return run('<w:br/>')
      case 'anchor': {
        const id = this.shared.bookmarks++
        return `<w:bookmarkStart w:id="${id}" w:name="${escapeXml(inline.name)}"/><w:bookmarkEnd w:id="${id}"/>`
      }
      case 'note':
        return `<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteReference w:id="${inline.note}"/></w:r>`
      case 'image':
        return this.#image(inline, place)
      default:
        return ''
    }
  }

  #image(inline, { left, width: room }) {
    const { media, warn } = this.shared
    const picture = media.get(inline.image)
    if (!picture) {
      warn(IMAGE_LOST)
      return inline.alt ? run(textXml(inline.alt), { italic: true }) : ''
    }
    const { width, height } = fitImage(picture, inline, Math.max(20, (room - left) / TWIPS_PER_PX), MAX_IMAGE_HEIGHT)
    const id = this.shared.drawings++
    const size = `cx="${Math.round(width * EMU_PER_PX)}" cy="${Math.round(height * EMU_PER_PX)}"`
    return (
      `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent ${size}/>` +
      `<wp:docPr id="${id}" name="Imagem ${id}" descr="${escapeXml(inline.alt)}"/>` +
      '<wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic>' +
      '<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic>' +
      `<pic:nvPicPr><pic:cNvPr id="${id}" name="${picture.name}"/><pic:cNvPicPr/></pic:nvPicPr>` +
      `<pic:blipFill><a:blip r:embed="${this.relate('image', `media/${picture.name}`)}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
      `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext ${size}/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>` +
      '</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>'
    )
  }

  #list({ ordered, start, format, items }, place) {
    const { lists } = this.shared
    const level = Math.min(MAX_LEVEL, place.level || 0)
    lists.push({ ordered, format, start: Math.min(32767, Math.max(0, start)), level })
    const numId = lists.length
    const inner = {
      ...place,
      left: place.left + listIndent(0),
      level: level + 1,
      style: place.style === 'Quote' ? 'Quote' : 'ListParagraph',
      isLoose: items.some(({ blocks }) => blocks.filter(({ type }) => type !== 'list').length > 1),
    }
    return items
      .map((item) => {
        const prefix = checkboxPrefix(item)
        return this.blocks(item.blocks, { ...inner, lead: { numId, level, content: prefix && run(textXml(prefix)) } })
      })
      .join('')
  }

  #table(table, place) {
    const { columns, rows } = tableGrid(table)
    if (columns > MAX_COLUMNS) return this.#wideTable(table, place)
    const total = Math.max(columns * 200, place.width - place.left)
    const widths = columnWidths(table.widths || estimateWidths(rows, columns), total)
    const { headerRows } = table
    // Antes das células, que senão levariam a quebra de página para dentro da tabela
    const opening = this.#breaksPage ? this.#gap() : ''
    const look = `w:val="${headerRows ? '0620' : '0600'}" w:firstRow="${headerRows ? 1 : 0}"`
    const xmlRows = rows.map((segments, r) => {
      const isHeader = r < headerRows
      const cells = segments.map((segment) => this.#cell(segment, widths, isHeader))
      return `<w:tr>${isHeader ? '<w:trPr><w:tblHeader/></w:trPr>' : ''}${cells.join('')}</w:tr>`
    })
    return (
      `${opening}<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="${total}" w:type="dxa"/>` +
      (place.left ? `<w:tblInd w:w="${place.left}" w:type="dxa"/>` : '') +
      `<w:tblLook ${look} w:lastRow="0" w:firstColumn="0" w:lastColumn="0" w:noHBand="1" w:noVBand="1"/></w:tblPr>` +
      `<w:tblGrid>${widths.map((width) => `<w:gridCol w:w="${width}"/>`).join('')}</w:tblGrid>${xmlRows.join('')}</w:tbl>` +
      this.#gap()
    )
  }

  /** Parágrafo baixo: afasta a tabela do texto, separa tabelas vizinhas e fecha a célula, que exige um. */
  #gap() {
    return this.#paragraph('', { left: 0 }, { spacing: '<w:spacing w:before="0" w:after="0" w:line="160" w:lineRule="exact"/>' })
  }

  #cell({ cell, col, colspan, rowspan, continued }, widths, isHeader) {
    const width = widths.slice(col, col + colspan).reduce((a, b) => a + b, 0)
    const properties = [
      `<w:tcW w:w="${width}" w:type="dxa"/>`,
      colspan > 1 && `<w:gridSpan w:val="${colspan}"/>`,
      rowspan > 1 && (continued ? '<w:vMerge/>' : '<w:vMerge w:val="restart"/>'),
      isHeader && '<w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/>',
    ]
    const place = { left: 0, width: width - CELL_PADDING, isInner: true, isBold: isHeader }
    const content = cell && !continued ? this.blocks(cell.blocks, place) : ''
    return `<w:tc><w:tcPr>${properties.filter(Boolean).join('')}</w:tcPr>${content || '<w:p/>'}</w:tc>`
  }

  #wideTable({ rows, headerRows }, place) {
    this.shared.warn(TABLE_TOO_WIDE)
    return rows
      .map(({ cells }, r) => {
        const texts = cells.map(({ blocks }) => {
          const parts = []
          walkBlocks(blocks, ({ children, text }) => {
            if (children || text) parts.push(children || [{ type: 'text', text: text.replace(/\n/g, ' ') }])
          })
          return parts.flatMap((part, i) => (i ? [{ type: 'text', text: ' ' }, ...part] : part))
        })
        const line = texts.flatMap((inlines, i) => (i ? [{ type: 'text', text: '\t' }, ...inlines] : inlines))
        return this.#paragraph(this.#inlines(line, { ...place, isBold: r < headerRows }), place)
      })
      .join('')
  }
}

/** Imagens nos tipos que o Word abre: Map id → { name, bytes, width, height }, sem as que ele não abre. */
async function prepareMedia(images) {
  const media = new Map()
  for (const [id, source] of Object.entries(images)) {
    const image = await imageAs(source, IMAGE_TYPES)
    if (image) media.set(id, { ...image, name: `image${media.size + 1}.${IMAGE_EXTENSIONS[image.type]}` })
  }
  return media
}

const SECTION =
  `<w:sectPr><w:pgSz w:w="${PAGE.width}" w:h="${PAGE.height}"/><w:pgMar w:top="${PAGE.margin}" w:right="${PAGE.margin}" ` +
  `w:bottom="${PAGE.margin}" w:left="${PAGE.margin}" w:header="708" w:footer="708" w:gutter="0"/><w:cols w:space="708"/></w:sectPr>`

const NOTE_MARK = '<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteRef/></w:r><w:r><w:t xml:space="preserve"> </w:t></w:r>'

export async function write(doc, { title, warn }) {
  const media = await prepareMedia(doc.images)
  const shared = { media, warn, lists: [], bookmarks: 0, drawings: 1 }

  const main = new PartWriter(shared)
  const body = main.blocks(doc.blocks, { left: 0, width: TEXT_WIDTH })
  const notes = new PartWriter(shared)
  const noteItems = Object.entries(doc.notes).map(([id, blocks]) => {
    const place = { left: 0, width: TEXT_WIDTH, style: 'FootnoteText', isInner: true, lead: { content: NOTE_MARK } }
    return `<w:footnote w:id="${id}">${notes.blocks(blocks, place)}</w:footnote>`
  })

  const parts = { styles: stylesXml(doc.meta.language), settings: settingsXml(noteItems.length > 0) }
  if (shared.lists.length) parts.numbering = numberingXml(shared.lists)
  if (noteItems.length) parts.footnotes = footnotesXml(noteItems)
  for (const name of Object.keys(parts)) main.relate(name, `${name}.xml`)

  const pictures = [...media.values()]
  const imageTypes = Object.fromEntries(pictures.map(({ type }) => [IMAGE_EXTENSIONS[type], type]))
  const files = {
    '[Content_Types].xml': contentTypes(['document', ...Object.keys(parts)], imageTypes),
    '_rels/.rels': PACKAGE_RELATIONS,
    'docProps/core.xml': coreProperties({ ...doc.meta, title }),
    'docProps/app.xml': APP_PROPERTIES,
    'word/document.xml': wordPart('document', `<w:body>${body}${SECTION}</w:body>`),
    'word/_rels/document.xml.rels': relationships(main.relations),
  }
  for (const [name, content] of Object.entries(parts)) files[`word/${name}.xml`] = content
  if (notes.relations.length) files['word/_rels/footnotes.xml.rels'] = relationships(notes.relations)
  for (const { name, bytes } of pictures) files[`word/media/${name}`] = bytes
  return createZip(files)
}
