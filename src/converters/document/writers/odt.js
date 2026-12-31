import { IMAGE_EXTENSIONS, imageAs } from '../images'
import { checkboxPrefix, fitImage, groupLinks } from '../model'
import { listSuffix } from '../numbering'
import { escapeXml } from '../xml'
import { createZip } from '../zip'
import { PAGE_HEIGHT, PAGE_WIDTH, layoutTable, startsWithText } from './odtRtfLayout'
import { FONT_FACES, manifestXml, metaXml, odtPart, stylesXml } from './odtStyles'

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/svg+xml']

const LEVELS = 10
const LEVEL_INDENT = 0.635 // cm
const QUOTE_INDENT = 1 // cm
const CELL_PADDING = 0.15 // cm
const BULLETS = ['•', '◦', '▪']
const NUMBER_FORMATS = { 'lower-alpha': 'a', 'upper-alpha': 'A', 'lower-roman': 'i', 'upper-roman': 'I' }
const PX_PER_CM = 96 / 2.54

const STYLE_PREFIXES = { paragraph: 'P', text: 'T', table: 'Tabela', 'table-column': 'Coluna', 'table-cell': 'Celula', graphic: 'fr' }

const cm = (value) => `${Number(value.toFixed(3))}cm`

const TEXT_PROPERTIES = {
  bold: 'fo:font-weight="bold" style:font-weight-asian="bold" style:font-weight-complex="bold"',
  italic: 'fo:font-style="italic" style:font-style-asian="italic" style:font-style-complex="italic"',
  underline: 'style:text-underline-style="solid" style:text-underline-width="auto" style:text-underline-color="font-color"',
  strike: 'style:text-line-through-style="solid" style:text-line-through-type="single"',
  sup: 'style:text-position="super 58%"',
  sub: 'style:text-position="sub 58%"',
}

/** Nível de lista com o texto alinhado depois do marcador. */
function listLevel(list, index, offset) {
  const tag = list.ordered ? 'text:list-level-style-number' : 'text:list-level-style-bullet'
  const marker = list.ordered
    ? `style:num-suffix="${listSuffix(list)}" style:num-format="${NUMBER_FORMATS[list.format] || 1}"`
    : `text:bullet-char="${BULLETS[index % BULLETS.length]}"`
  const indent = cm(offset + LEVEL_INDENT * (index + 2))
  return (
    `<${tag} text:level="${index + 1}" ${marker}>` +
    '<style:list-level-properties text:list-level-position-and-space-mode="label-alignment">' +
    `<style:list-level-label-alignment text:label-followed-by="listtab" text:list-tab-stop-position="${indent}" fo:text-indent="-${cm(LEVEL_INDENT)}" fo:margin-left="${indent}"/>` +
    `</style:list-level-properties></${tag}>`
  )
}

/*
 * context: { width: largura disponível em px, quotes: citações em volta,
 *            isList, isCell, isHeader, isNote: onde o bloco está }
 */
class OdtWriter {
  #styles = new Map() // definição → nome
  #counts = {}
  #listStyles = new Map()
  #objects = 0
  #breaksPage = false // a quebra de página é uma propriedade do próximo parágrafo ou tabela
  #prefix = '' // caixa de seleção que espera o primeiro parágrafo do item

  constructor(doc, pictures) {
    this.doc = doc
    this.pictures = pictures
  }

  content() {
    const body = this.#blocks(this.doc.blocks, { width: PAGE_WIDTH, quotes: 0 })
    const styles = [...this.#styles].map(([definition, name]) => `<style:style style:name="${name}" ${definition}</style:style>`)
    return odtPart(
      'content',
      `
${FONT_FACES}
<office:automatic-styles>
${[...styles, ...this.#listStyles.values()].join('\n')}
</office:automatic-styles>
<office:body><office:text>
${body}
</office:text></office:body>`
    )
  }

  /** Nome do estilo automático com essas propriedades, criado na primeira vez. */
  #style(family, parent, properties) {
    const definition = `style:family="${family}"${parent ? ` style:parent-style-name="${parent}"` : ''}>${properties}`
    if (!this.#styles.has(definition)) {
      this.#counts[family] = (this.#counts[family] || 0) + 1
      this.#styles.set(definition, STYLE_PREFIXES[family] + this.#counts[family])
    }
    return this.#styles.get(definition)
  }

  #listStyle(list, quotes) {
    const name = `Lista_${list.ordered ? list.format || 'numerada' : 'marcadores'}_${quotes}`
    if (!this.#listStyles.has(name)) {
      const levels = Array.from({ length: LEVELS }, (_, i) => listLevel(list, i, quotes * QUOTE_INDENT))
      this.#listStyles.set(name, `<text:list-style style:name="${name}">${levels.join('')}</text:list-style>`)
    }
    return name
  }

  #takeBreak() {
    const breaks = this.#breaksPage
    this.#breaksPage = false
    return breaks ? ' fo:break-before="page"' : ''
  }

  /* ── Blocos ── */

  #blocks(blocks, context) {
    return blocks.map((block) => this.#block(block, context)).join('\n')
  }

  #block(block, context) {
    switch (block.type) {
      case 'heading':
        return this.#paragraph(`Heading_20_${block.level}`, block, context, 'text:h', ` text:outline-level="${block.level}"`)
      case 'paragraph':
        return this.#paragraph(paragraphStyle(context), block, context)
      case 'code':
        return this.#paragraph('Preformatted_20_Text', { children: codeInlines(block.text) }, context)
      case 'rule':
        return this.#paragraph('Horizontal_20_Line', { children: [] }, context)
      case 'quote':
        return this.#blocks(block.blocks, inQuote(context))
      case 'list':
        return this.#list(block, context, 0)
          .map(({ xml }) => xml)
          .join('\n')
      case 'table':
        return this.#table(block, context)
      case 'pagebreak':
        this.#breaksPage = !context.isCell && !context.isNote
        return ''
      default:
        return ''
    }
  }

  #paragraph(parent, { children, align }, context, tag = 'text:p', attributes = '') {
    let properties = align ? ` fo:text-align="${align === 'right' ? 'end' : align}"` : ''
    properties += this.#takeBreak()
    // Dentro de listas o recuo é o do nível
    if (parent === 'Quotations' && context.quotes > 1 && !context.isList) {
      properties += ` fo:margin-left="${cm(context.quotes * QUOTE_INDENT)}" fo:margin-right="${cm(QUOTE_INDENT)}" fo:text-indent="0cm"`
    }
    const style = properties
      ? this.#style('paragraph', parent, `<style:paragraph-properties${properties}/>`)
      : parent
    const prefix = this.#prefix
    this.#prefix = ''
    const content = this.#inlines(prefix ? [{ type: 'text', text: prefix }, ...children] : children, context)
    return `<${tag} text:style-name="${style}"${attributes}>${content}</${tag}>`
  }

  /**
   * Lista como [{ isList, xml }]. O ODT não aceita tabela dentro de item: a lista é interrompida
   * por ela e continua depois, sem repetir o número.
   */
  #list(list, context, depth) {
    const { ordered, start, items } = list
    const style = this.#listStyle(list, context.quotes)
    const inner = { ...context, isList: true, width: context.width - LEVEL_INDENT * PX_PER_CM * (depth ? 1 : 2) }
    const parts = []
    let open = ''
    const closeList = () => {
      if (!open) return
      const continues = parts.length ? ' text:continue-numbering="true"' : ''
      parts.push({ isList: true, xml: `<text:list text:style-name="${style}"${continues}>${open}</text:list>` })
      open = ''
    }
    items.forEach((item, i) => {
      let tag = 'text:list-item'
      let attributes = ordered && !i ? ` text:start-value="${start}"` : ''
      let content = ''
      const closeItem = () => {
        if (!content) return
        open += `<${tag}${attributes}>${content}</${tag}>`
        content = ''
        tag = 'text:list-header'
        attributes = ''
      }
      this.#prefix = checkboxPrefix(item)
      // O número fica no primeiro parágrafo do item: sem um, vai em um parágrafo vazio
      if (!startsWithText(item.blocks)) content = this.#paragraph(paragraphStyle(inner), { children: [] }, inner)
      for (const part of this.#itemParts(item.blocks, inner, depth)) {
        if (part.isList) {
          content += part.xml
        } else {
          closeItem()
          closeList()
          parts.push(part)
        }
      }
      closeItem()
    })
    closeList()
    return parts
  }

  #itemParts(blocks, context, depth) {
    return blocks.flatMap((block) => {
      if (block.type === 'list') return this.#list(block, context, depth + 1)
      if (block.type === 'quote') return this.#itemParts(block.blocks, inQuote(context), depth)
      return [{ isList: block.type !== 'table', xml: this.#block(block, context) }]
    })
  }

  #table(table, context) {
    // O LibreOffice não aceita tabela em nota de rodapé: ficam os textos, em sequência
    if (context.isNote) {
      return table.rows.flatMap(({ cells }) => cells.map((cell) => this.#blocks(cell.blocks, context))).join('\n')
    }
    const { rows, widths } = layoutTable(table, this.doc.images)
    const total = context.width / PX_PER_CM
    const style = this.#style(
      'table',
      '',
      `<style:table-properties style:width="${cm(total)}" table:align="margins" fo:margin-top="0.1cm" fo:margin-bottom="0.4cm"${this.#takeBreak()}/>`
    )
    const columns = widths.map((width) => {
      const share = Math.max(1, Math.round(width * 65535))
      const column = `<style:table-column-properties style:column-width="${cm(width * total)}" style:rel-column-width="${share}*"/>`
      return `<table:table-column table:style-name="${this.#style('table-column', '', column)}"/>`
    })
    const name = `Tabela${++this.#objects}`
    const body = rows.map((segments, r) => this.#row(segments, widths, { ...context, isHeader: r < table.headerRows }))

    // Uma célula do cabeçalho que desce para o corpo leva junto as linhas que ocupa
    let header = table.headerRows
    for (let r = 0; r < header; r++) {
      for (const { rowspan, continued } of rows[r]) if (!continued) header = Math.max(header, r + rowspan)
    }
    const head = header ? `<table:table-header-rows>${body.slice(0, header).join('')}</table:table-header-rows>` : ''
    return `<table:table table:name="${name}" table:style-name="${style}">${columns.join('')}${head}${body.slice(header).join('')}</table:table>`
  }

  #row(segments, widths, context) {
    const cells = segments.map(({ cell, col, colspan, rowspan, continued }) => {
      const covered = '<table:covered-table-cell/>'
      if (continued) return covered.repeat(colspan)
      const share = widths.slice(col, col + colspan).reduce((sum, width) => sum + width, 0)
      const inner = {
        width: Math.max(16, share * context.width - 2 * CELL_PADDING * PX_PER_CM),
        quotes: 0,
        isCell: true,
        isHeader: context.isHeader,
      }
      const style = this.#style(
        'table-cell',
        '',
        `<style:table-cell-properties${context.isHeader ? ' fo:background-color="#f0f0f0"' : ''} fo:padding="${cm(CELL_PADDING)}" fo:border="0.5pt solid #999999"/>`
      )
      const spans =
        (colspan > 1 ? ` table:number-columns-spanned="${colspan}"` : '') +
        (rowspan > 1 ? ` table:number-rows-spanned="${rowspan}"` : '')
      const blocks = cell?.blocks.length ? cell.blocks : [{ type: 'paragraph', children: [] }]
      return (
        `<table:table-cell table:style-name="${style}"${spans} office:value-type="string">` +
        `${this.#blocks(blocks, inner)}</table:table-cell>${covered.repeat(colspan - 1)}`
      )
    })
    return `<table:table-row>${cells.join('')}</table:table-row>`
  }

  /* ── Texto ── */

  #inlines(inlines, context) {
    const line = { collapses: true }
    return groupLinks(inlines)
      .map(({ link, children }) => {
        const content = children.map((inline) => this.#inline(inline, line, context)).join('')
        if (!link) return content
        return `<text:a xlink:type="simple" xlink:href="${escapeXml(link)}" text:style-name="Internet_20_link">${content}</text:a>`
      })
      .join('')
  }

  #inline(inline, line, context) {
    switch (inline.type) {
      case 'text': {
        const text = encodeText(inline.text, line)
        const properties = Object.keys(TEXT_PROPERTIES).filter((mark) => inline[mark]).map((mark) => TEXT_PROPERTIES[mark])
        const parent = inline.code ? 'Source_20_Text' : ''
        if (!properties.length) return parent ? `<text:span text:style-name="${parent}">${text}</text:span>` : text
        const style = this.#style('text', parent, `<style:text-properties ${properties.join(' ')}/>`)
        return `<text:span text:style-name="${style}">${text}</text:span>`
      }
      case 'break':
        line.collapses = true
        return '<text:line-break/>'
      case 'anchor':
        return `<text:bookmark text:name="${inline.name}"/>`
      case 'note': {
        line.collapses = false
        const body = this.#blocks(this.doc.notes[inline.note], { width: PAGE_WIDTH, quotes: 0, isNote: true })
        return (
          `<text:note text:id="ftn${inline.note}" text:note-class="footnote"><text:note-citation>${inline.note}</text:note-citation>` +
          `<text:note-body>${body || '<text:p text:style-name="Footnote"/>'}</text:note-body></text:note>`
        )
      }
      default:
        line.collapses = false
        return this.#image(inline, context)
    }
  }

  #image(inline, context) {
    const picture = this.pictures.get(inline.image)
    if (!picture) return escapeXml(inline.alt)
    const { width, height } = fitImage(this.doc.images[inline.image], inline, context.width, PAGE_HEIGHT * 0.95)
    const style = this.#style('graphic', 'Graphics', '<style:graphic-properties style:vertical-pos="top" style:vertical-rel="baseline"/>')
    return (
      `<draw:frame draw:style-name="${style}" draw:name="Imagem${++this.#objects}" text:anchor-type="as-char" svg:width="${cm(width / PX_PER_CM)}" svg:height="${cm(height / PX_PER_CM)}">` +
      `<draw:image xlink:href="${picture.path}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/>` +
      `${inline.alt ? `<svg:title>${escapeXml(inline.alt)}</svg:title>` : ''}</draw:frame>`
    )
  }
}

const inQuote = (context) => ({
  ...context,
  quotes: context.quotes + 1,
  width: context.isList ? context.width : context.width - (context.quotes ? 1 : 2) * QUOTE_INDENT * PX_PER_CM,
})

function paragraphStyle({ quotes, isNote, isList, isHeader, isCell }) {
  if (quotes) return 'Quotations'
  if (isNote) return 'Footnote'
  if (isList) return 'List_20_Paragraph'
  if (isHeader) return 'Table_20_Heading'
  return isCell ? 'Table_20_Contents' : 'Text_20_body'
}

const codeInlines = (text) =>
  text.split('\n').flatMap((line, i) => [...(i ? [{ type: 'break' }] : []), ...(line ? [{ type: 'text', text: line }] : [])])

/** Espaços seguidos e tabulações têm marcação própria: como texto, o leitor junta tudo em um só. */
function encodeText(text, line) {
  return escapeXml(text).replace(/ +|\t|[^ \t]+/g, (part) => {
    if (part === '\t') {
      line.collapses = true
      return '<text:tab/>'
    }
    if (part[0] !== ' ') {
      line.collapses = false
      return part
    }
    const literal = line.collapses ? '' : ' '
    const rest = part.length - literal.length
    line.collapses = true
    return literal + (rest ? `<text:s${rest > 1 ? ` text:c="${rest}"` : ''}/>` : '')
  })
}

export async function write(doc, { warn }) {
  const pictures = new Map()
  const files = {}
  for (const [id, image] of Object.entries(doc.images)) {
    const usable = await imageAs(image, IMAGE_TYPES)
    if (!usable) {
      warn('Algumas imagens não puderam ser abertas pelo navegador e ficaram de fora.')
      continue
    }
    const path = `Pictures/${id}.${IMAGE_EXTENSIONS[usable.type]}`
    files[path] = usable.bytes
    pictures.set(id, { path, type: usable.type })
  }
  const parts = [
    ['content.xml', new OdtWriter(doc, pictures).content()],
    ['styles.xml', stylesXml(doc.meta.language)],
    ['meta.xml', metaXml(doc.meta)],
  ]
  const entries = [
    ...parts.map(([path]) => [path, 'text/xml']),
    ...[...pictures.values()].map(({ path, type }) => [path, type]),
  ]
  return createZip({
    mimetype: 'application/vnd.oasis.opendocument.text',
    'META-INF/manifest.xml': manifestXml(entries),
    ...Object.fromEntries(parts),
    ...files,
  })
}
