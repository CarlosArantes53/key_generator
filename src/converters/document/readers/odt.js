import { ConversionError } from '../../errors'
import { addImage, sniffImage } from '../images'
import { createDocument } from '../model'
import { formatNumber } from '../numbering'
import { attr, child, children, find, findAll, parseXml, textOf } from '../xml'
import { openZip, resolvePath } from '../zip'
import { BlockFlow, isBlank, placeUnderTitle, settleCode } from './odtRtfFlow'
import { isCompoundLabel } from './odtRtfStyle'
import { OdtStyles, toPx } from './odtStyles'
import { decodeSymbols } from './symbols'

const SKIPPED = new Set([
  'office:annotation', 'office:annotation-end', 'office:forms', 'office:event-listeners', 'text:tracked-changes',
  'text:note-citation', 'text:number', 'text:soft-page-break', 'text:alphabetical-index-auto-mark-file',
  'svg:title', 'svg:desc',
])

// Modelos de sumário e declarações de campos têm texto que não aparece no documento
const isSkipped = ({ name }) => SKIPPED.has(name) || /^text:.*-(source|decls)$/.test(name)

const ANCHORS = new Set(['text:bookmark', 'text:bookmark-start', 'text:reference-mark', 'text:reference-mark-start'])
const PARAGRAPHS = new Set(['text:p', 'text:h'])

const isDrawing = ({ name }) =>
  /^draw:(frame|g|a|rect|line|polyline|polygon|regular-polygon|path|circle|ellipse|connector|caption|measure|custom-shape)$/.test(name)

const DRAWINGS = 'Desenhos e gráficos feitos no editor ficaram de fora: só o texto deles foi mantido.'
const MISSING_IMAGES = 'Algumas imagens estavam em outros arquivos, e não dentro do ODT, e ficaram de fora.'

const MAX_REPEAT = 100

const repeat = (element, name) => Math.min(MAX_REPEAT, Math.max(1, Number(attr(element, name)) || 1))

/** Título como aparece nos links do tipo '#1.Introdução|outline'. */
const headingKey = (text) => `|${text.replace(/\s+/g, ' ').trim()}`

function decodeFragment(href) {
  try {
    return decodeURIComponent(href.slice(1))
  } catch {
    return href.slice(1)
  }
}

/** Primeiro parágrafo dentro do elemento, que dá o estilo do conjunto. */
function firstParagraph(element) {
  for (const node of children(element)) {
    if (isSkipped(node)) continue
    const found = PARAGRAPHS.has(node.name) ? node : firstParagraph(node)
    if (found) return found
  }
  return null
}

/** Conteúdo de um parágrafo em construção. `after` recebe os blocos que não cabem no meio do texto. */
class Line {
  inlines = []
  after = []
  hasRule = false
  #collapses = true // o próximo espaço vem depois de outro ou do começo do parágrafo

  push(inline) {
    this.inlines.push(inline)
    this.#collapses = false
  }

  /** Texto do XML: sequências de espaços e quebras de linha valem um espaço. */
  text(data, marks, font) {
    let text = data.replace(/[ \t\r\n]+/g, ' ')
    if (this.#collapses) text = text.replace(/^ /, '')
    if (!text) return
    this.push({ type: 'text', text: decodeSymbols(text, font), ...marks })
    this.#collapses = text.endsWith(' ')
  }
}

class OdtReader {
  #images = new Map()
  #headings = [] // { block, isTitle }
  #headingKeys = new Set()
  #outlineNumbers = []
  #numbers = { byId: new Map(), byStyle: new Map() } // até onde foi cada lista, para as que continuam

  constructor(zip, doc, styles) {
    this.zip = zip
    this.doc = doc
    this.styles = styles
  }

  read(body) {
    for (const heading of findAll(body, 'text:h')) this.#headingKeys.add(headingKey(textOf(heading)))
    this.doc.blocks = this.#convert(body, { isTop: true })
    settleCode(this.doc)
    placeUnderTitle(this.#headings)
  }

  /* ── Blocos ── */

  /*
   * context: { isTop: no corpo do documento, isQuote: já dentro de uma citação,
   *            isHeader: linha de cabeçalho de tabela }
   */
  #convert(element, context) {
    return this.#readInto(new BlockFlow(), children(element), context).blocks
  }

  #readInto(flow, elements, context) {
    for (const element of elements) {
      const { name } = element
      if (isSkipped(element)) continue
      if (PARAGRAPHS.has(name)) this.#readParagraph(element, flow, context)
      else if (name === 'text:list') this.#readList(element, flow, context)
      else if (name === 'table:table') this.#readTable(element, flow, context)
      else if (isDrawing(element)) this.#readLooseDrawing(element, flow)
      else if (name !== 'text:section' || !this.#isHiddenSection(element)) {
        this.#readInto(flow, children(element), context)
      }
    }
    return flow
  }

  #isHiddenSection(element) {
    return attr(element, 'text:display') === 'none' || this.styles.isHiddenSection(attr(element, 'text:style-name'))
  }

  #readParagraph(element, flow, context) {
    const style = this.styles.paragraph(attr(element, 'text:style-name'))
    if (context.isTop && style.breakBefore) flow.add({ type: 'pagebreak' })

    const role = element.name === 'text:h' ? 'heading' : style.role?.role
    const line = new Line()
    this.#readInlines(element, line, {
      marks: role || context.isHeader ? style.ownMarks : style.marks,
      font: style.font,
    })
    const { inlines } = line
    const align = style.align
    const isPlain = inlines.every(({ type }) => type !== 'image' && type !== 'note')

    if (role === 'heading') {
      const level = Number(attr(element, 'text:outline-level')) || style.role?.level || 1
      const block = { type: 'heading', level, children: inlines, align }
      if (element.name === 'text:h') {
        inlines.unshift({ type: 'anchor', name: headingKey(textOf(element)) })
        if (!isBlank(block)) this.#numberHeading(block, element, style, level)
      }
      if (!isBlank(block)) this.#headings.push({ block, isTitle: Boolean(style.role?.isTitle) })
      flow.add(block)
    } else if (role === 'code' && isPlain) {
      flow.code(inlines.map(({ type, text }) => (type === 'break' ? '\n' : text || '')).join(''))
    } else if (isBlank({ children: inlines }) && (role === 'rule' || style.isRuled || line.hasRule)) {
      flow.rule()
    } else {
      const block = { type: 'paragraph', children: inlines, align }
      if (role === 'quote' && !context.isQuote) flow.quote().add(block)
      else flow.add(block)
    }
    if (line.after.length) flow.add(...line.after)
    if (context.isTop && style.breakAfter) flow.add({ type: 'pagebreak' })
  }

  /** Numeração de capítulos: vem do estilo de tópicos, e não de uma lista. */
  #numberHeading(block, element, style, level) {
    const isUnnumbered = attr(element, 'text:is-list-header') === 'true' || style.listStyle === ''
    if (isUnnumbered || element.parent.name === 'text:list-item') return
    const numbers = this.#outlineNumbers
    const start = attr(element, 'text:restart-numbering') === 'true' ? attr(element, 'text:start-value') ?? 1 : undefined
    const describe = (index) => this.styles.outlineLevel(index)
    const label = this.#advance(numbers, level - 1, start, describe)
    if (label) block.children.unshift({ type: 'text', text: `${label} ` })
  }

  /** Conta mais um item no nível e devolve o rótulo dele ('1.2.'), ou '' quando não tem número. */
  #advance(numbers, level, start, describe) {
    const own = describe(level)
    const next = numbers[level] === undefined ? own.start : numbers[level] + 1
    numbers[level] = start === undefined ? next : Number(start)
    numbers.length = level + 1
    if (!own.isShown) return ''
    const parts = []
    for (let index = Math.max(0, level - own.shown + 1); index <= level; index++) {
      const { isShown, format, start: first } = describe(index)
      if (isShown) parts.push(formatNumber(numbers[index] ?? first, format))
    }
    return `${own.prefix}${parts.join('.')}${own.suffix}`.trim()
  }

  /** Moldura presa à página, e não a um parágrafo. */
  #readLooseDrawing(element, flow) {
    const line = new Line()
    this.#readDrawing(element, line)
    flow.add({ type: 'paragraph', children: line.inlines }, ...line.after)
  }

  /* ── Listas ── */

  #readList(element, flow, context) {
    const { byId, byStyle } = this.#numbers
    const styleName = attr(element, 'text:style-name')
    const continued = attr(element, 'text:continue-list')
    const continues = attr(element, 'text:continue-numbering') === 'true'
    const numbers = [...((continued && byId.get(continued)) || (continues && byStyle.get(styleName)) || [])]

    const first = firstParagraph(element)
    const firstStyle = this.styles.paragraph(attr(first, 'text:style-name'))
    if (context.isTop && firstStyle.breakBefore) flow.add({ type: 'pagebreak' })
    const isQuote = !context.isQuote && first?.name === 'text:p' && firstStyle.role?.role === 'quote'
    this.#readItems(element, {
      flow: isQuote ? flow.quote() : flow,
      numbers,
      styleName: styleName || firstStyle.listStyle,
      level: 0,
      context: { isQuote: context.isQuote || isQuote, isHeader: context.isHeader },
    })
    byId.set(attr(element, 'xml:id') || attr(element, 'text:id'), numbers)
    byStyle.set(styleName, numbers)
  }

  #readItems(element, list) {
    const { flow, numbers, level, context } = list
    const styleName = attr(element, 'text:style-name') || list.styleName
    for (const item of children(element)) {
      if (item.name !== 'text:list-item' && item.name !== 'text:list-header') continue
      const itemStyle = attr(item, 'text:style-override') || styleName
      let awaitsNumber = item.name === 'text:list-item'
      let content = []
      const flush = () => {
        if (!content.length) return
        const { blocks } = this.#readInto(new BlockFlow(), content, context)
        content = []
        const isHeading = blocks[0]?.type === 'heading'
        if (awaitsNumber) this.#addItem(blocks, { flow, numbers, level, styleName: itemStyle, start: attr(item, 'text:start-value') })
        else if (isHeading || !flow.continueItem(blocks, (open) => open.level === level)) flow.add(...blocks)
        awaitsNumber = false
      }
      for (const node of children(item)) {
        if (node.name === 'text:list') {
          flush()
          this.#readItems(node, { ...list, styleName: itemStyle, level: level + 1 })
        } else if (!isSkipped(node)) {
          content.push(node)
        }
      }
      flush()
    }
  }

  #addItem(blocks, { flow, numbers, level, styleName, start }) {
    const describe = (index) => this.styles.listLevel(styleName, index)
    const { ordered, isShown, format, checked } = describe(level)
    const label = this.#advance(numbers, level, start, describe)
    const first = blocks[0]
    // Item vazio só ocupa um número
    if (!first || blocks.every(isBlank)) return
    if (first.type === 'heading' || (ordered && (!isShown || isCompoundLabel(label)))) {
      if (label && first.children) first.children.unshift({ type: 'text', text: `${label} ` })
      flow.add(...blocks)
      return
    }
    flow.item({ level, ordered, format, number: numbers[level], blocks, checked })
  }

  /* ── Tabelas ── */

  #readTable(element, flow, context) {
    const rows = []
    const widths = []
    let headerRows = 0
    const visit = (parent, isHeader) => {
      for (const node of children(parent)) {
        if (node.name === 'table:table-row') {
          const cells = this.#readCells(node, isHeader)
          if (isHeader) headerRows++
          // Linhas repetidas sem conteúdo são sobra de planilha
          const times = cells.some(({ blocks }) => blocks.length && !blocks.every(isBlank)) ? repeat(node, 'table:number-rows-repeated') : 1
          for (let i = 0; i < times; i++) rows.push({ cells })
        } else if (node.name === 'table:table-column') {
          const { width, share } = this.styles.column(attr(node, 'table:style-name'))
          widths.push(...Array(repeat(node, 'table:number-columns-repeated')).fill(width || share || 0))
        } else if (/^table:table-(header-|row-|column-)?(rows|columns|group)$/.test(node.name)) {
          visit(node, isHeader || node.name === 'table:table-header-rows')
        }
      }
    }
    visit(element, false)

    if (context.isTop && this.styles.table(attr(element, 'table:style-name')).breakBefore) flow.add({ type: 'pagebreak' })
    // Tabela de uma célula só é moldura, e não dado
    if (rows.length === 1 && rows[0].cells.length === 1) flow.add(...rows[0].cells[0].blocks)
    else flow.add({ type: 'table', headerRows, widths, rows })
  }

  #readCells(row, isHeader) {
    // As células cobertas por uma mescla (covered-table-cell) não contam, como no HTML
    return children(row, 'table:table-cell').flatMap((element) => {
      const cell = () => ({
        blocks: this.#convert(element, { isHeader }),
        colspan: Number(attr(element, 'table:number-columns-spanned')) || 1,
        rowspan: Number(attr(element, 'table:number-rows-spanned')) || 1,
      })
      return Array.from({ length: repeat(element, 'table:number-columns-repeated') }, cell)
    })
  }

  /* ── Texto ── */

  /** format: { marks, font } herdados. */
  #readInlines(element, line, format) {
    for (const node of element.children) {
      if (node.type === 'text') line.text(node.data, format.marks, format.font)
      else if (node.type === 'cdata') this.#readInlines(node, line, format)
      else if (node.attribs && !isSkipped(node)) this.#readInline(node, line, format)
    }
  }

  #readInline(node, line, format) {
    const { name } = node
    if (name === 'text:s') {
      line.push({ type: 'text', text: ' '.repeat(Math.min(1000, Number(attr(node, 'text:c')) || 1)), ...format.marks })
    } else if (name === 'text:tab') {
      line.push({ type: 'text', text: '\t', ...format.marks })
    } else if (name === 'text:line-break') {
      line.push({ type: 'break' })
    } else if (name === 'text:span') {
      const { marks, font, isHidden } = this.styles.text(attr(node, 'text:style-name'))
      if (isHidden) return
      const next = { marks: { ...format.marks, ...marks }, font: font || format.font }
      // Mesma fonte do parágrafo não destaca nada
      if (font && font === format.font) next.marks.code = format.marks.code
      // Todo link já vem sublinhado
      if (format.marks.link) next.marks.underline = false
      this.#readInlines(node, line, next)
    } else if (name === 'text:a' || name === 'text:bookmark-ref' || name === 'text:reference-ref') {
      const link = name === 'text:a' ? this.#link(attr(node, 'xlink:href') || '') : `#${attr(node, 'text:ref-name')}`
      this.#readInlines(node, line, link ? { ...format, marks: { ...format.marks, link, underline: false } } : format)
    } else if (ANCHORS.has(name)) {
      line.inlines.push({ type: 'anchor', name: attr(node, 'text:name') })
    } else if (name === 'text:note') {
      const id = `note${Object.keys(this.doc.notes).length}`
      this.doc.notes[id] = [] // reserva o número antes de ler o conteúdo
      this.doc.notes[id] = this.#convert(child(node, 'text:note-body'), {})
      line.push({ type: 'note', note: id })
    } else if (name === 'text:ruby-text') {
      line.text(`(${textOf(node)})`, format.marks, format.font)
    } else if (isDrawing(node)) {
      this.#readDrawing(node, line, format.marks?.link)
    } else {
      this.#readInlines(node, line, format)
    }
  }

  #link(href) {
    if (!href.startsWith('#')) return href
    const target = decodeFragment(href)
    if (!target.endsWith('|outline')) return `#${target}`
    // O LibreOffice põe na frente o número do capítulo
    const title = target.slice(0, -'|outline'.length)
    const key = [title, title.replace(/^[\d.]+\s*/, '')].map(headingKey).find((name) => this.#headingKeys.has(name))
    return key ? `#${key}` : null
  }

  /* ── Imagens e desenhos ── */

  #readDrawing(element, line, outerLink) {
    const link = element.name === 'draw:a' ? this.#link(attr(element, 'xlink:href') || '') : outerLink
    if (element.name === 'draw:g' || element.name === 'draw:a') {
      for (const node of children(element)) if (isDrawing(node)) this.#readDrawing(node, line, link)
      return
    }
    if (element.name === 'draw:frame') {
      this.#readFrame(element, line, link)
      return
    }
    const blocks = this.#convert(element, {})
    if (blocks.some((block) => !isBlank(block))) line.after.push(...blocks)
    // O Google Docs exporta a linha horizontal como um retângulo bem baixo
    else if (element.name === 'draw:line' || toPx(attr(element, 'svg:height')) < 8) line.hasRule = true
    else this.doc.warnings.push(DRAWINGS)
  }

  #readFrame(frame, line, link) {
    const box = child(frame, 'draw:text-box')
    if (box) {
      line.after.push(...this.#convert(box, {}))
      return
    }
    const formula = this.#formula(child(frame, 'draw:object'))
    if (formula) {
      line.push({ type: 'text', text: formula })
      return
    }
    const image = this.#image(frame)
    if (!image) return
    line.push({
      type: 'image',
      image,
      alt: textOf(child(frame, 'svg:title')).trim() || textOf(child(frame, 'svg:desc')),
      width: toPx(attr(frame, 'svg:width')),
      height: toPx(attr(frame, 'svg:height')),
      link,
    })
  }

  /** Id da imagem da moldura. Se houver mais de uma versão, prefere a que todo formato aceita. */
  #image(frame) {
    const sources = children(frame, 'draw:image').map((element) => {
      const data = child(element, 'office:binary-data')
      if (data) return { key: data, bytes: fromBase64(textOf(data)) }
      const href = attr(element, 'xlink:href') || ''
      return { key: href, bytes: this.zip.get(resolvePath('', decodePath(href))) }
    })
    const found = sources.filter(({ bytes }) => bytes)
    const known = found.map(({ bytes }) => sniffImage(bytes)?.type)
    const index = known.findIndex((type) => type && type !== 'image/svg+xml')
    const source = found[index < 0 ? Math.max(0, known.findIndex(Boolean)) : index]
    if (!source) {
      if (child(frame, 'draw:object') || child(frame, 'draw:object-ole')) this.doc.warnings.push(DRAWINGS)
      else if (sources.length) this.doc.warnings.push(MISSING_IMAGES)
      return null
    }
    if (!this.#images.has(source.key)) this.#images.set(source.key, addImage(this.doc, source.bytes))
    return this.#images.get(source.key)
  }

  /** Fórmula do LibreOffice como texto, na notação do próprio editor ('a over b'). */
  #formula(object) {
    const href = object && attr(object, 'xlink:href')
    const root = object && (href ? parseXml(this.zip.get(`${resolvePath('', href)}/content.xml`)) : children(object)[0])
    if (!root || !/(^|:)math$/.test(root.name)) return ''
    const prefix = root.name.replace(/math$/, '')
    return textOf(find(root, `${prefix}annotation`) || root).replace(/\s+/g, ' ').trim()
  }
}

function decodePath(href) {
  try {
    return decodeURIComponent(href)
  } catch {
    return href
  }
}

function fromBase64(text) {
  try {
    return Uint8Array.from(atob(text.replace(/\s/g, '')), (char) => char.charCodeAt(0))
  } catch {
    return null
  }
}

/** Idioma em 'pt-BR' a partir de fo:language e fo:country, que usam 'none' para o que não se aplica. */
function defaultLanguage(text) {
  const parts = [text['fo:language'], text['fo:script'], text['fo:country']]
  if (!parts[0] || parts[0] === 'none' || parts[0] === 'zxx') return ''
  return parts.filter((part) => part && part !== 'none').join('-')
}

function readMeta(root, doc) {
  const meta = child(root, 'office:meta')
  const text = (name) => textOf(child(meta, name))
  doc.meta.title = text('dc:title')
  doc.meta.author = text('meta:initial-creator') || text('dc:creator')
  doc.meta.language = text('dc:language')
  doc.pageCount = Number(attr(child(meta, 'meta:document-statistic'), 'meta:page-count')) || null
}

export async function read(bytes) {
  const zip = openZip(bytes, 'ODT')
  if (find(parseXml(zip.get('META-INF/manifest.xml')), 'manifest:encryption-data')) {
    throw new ConversionError('O ODT está protegido por senha. Abra-o no LibreOffice, salve sem senha e tente de novo.')
  }
  const content = parseXml(zip.get('content.xml'))
  const body = child(content, 'office:body')
  if (!body) throw new ConversionError('O arquivo ODT está corrompido ou incompleto.')
  const text = child(body, 'office:text')
  if (!text) {
    throw new ConversionError('Este arquivo não é um documento de texto: parece ser uma planilha ou apresentação.')
  }

  const doc = createDocument()
  const styles = new OdtStyles(content, parseXml(zip.get('styles.xml')))
  readMeta(parseXml(zip.get('meta.xml')), doc)
  doc.meta.language ||= defaultLanguage(styles.defaultText)
  new OdtReader(zip, doc, styles).read(text)
  return doc
}
