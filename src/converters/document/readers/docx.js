import { ConversionError } from '../../errors'
import { createDocument } from '../model'
import { attr, child, children, findAll, textOf } from '../xml'
import { openZip } from '../zip'
import { InlineReader } from './docxInline'
import { Part, applyEdits, contents, findMainPath, readMetadata } from './docxPackage'
import { Numbering, Styles, hasHeaderLook, isMonospace, isOn, twips } from './docxStyles'

const EMBEDDED_FILES = 'Uma parte do texto está em outro arquivo embutido no documento e não pôde ser lida. Abra-o no Word e salve de novo.'

/* ── Montagem dos blocos ── */

// Em twips: diferença de recuo que ainda é o mesmo nível, e a maior entre um item e o texto que o continua
const SAME_INDENT = 100
const CONTINUATION_INDENT = 500

const isBlank = (inlines) =>
  inlines.every(({ type, text }) => type === 'anchor' || type === 'break' || (type === 'text' && !text.trim()))

// Caixas de seleção em parágrafos sem numeração: duas seguidas já são uma lista, uma sozinha não
const TASKS = 'tasks'

/** Monta listas, citações e blocos de código a partir de parágrafos soltos em sequência. */
class Flow {
  blocks = []
  items = [] // itens de lista abertos, do mais externo ao mais interno
  carried = [] // inlines à espera do próximo parágrafo
  #quote = null
  #quoteIndent = 0
  #code = null
  #blankItem = null

  /** position = { number, indent, ownIndent, isQuote }; `number` vem de Numbering.next */
  place(block, position) {
    const { number, ownIndent = 0 } = position
    // Título, código ou tabela com o mesmo recuo da citação aberta faz parte dela
    const isInQuote = this.#quote && ownIndent > 0 && Math.abs(ownIndent - this.#quoteIndent) < SAME_INDENT
    if (position.isQuote || isInQuote) {
      if (!this.#quote) {
        this.#quote = new Flow()
        this.#quoteIndent = position.indent
        // Só o recuo próprio põe a citação dentro de um item: o do estilo é da citação
        this.#container({ indent: number ? 0 : ownIndent }).push({ type: 'quote', blocks: this.#quote.blocks })
      }
      this.#quote.place(block, number ? { ...position, isQuote: false } : { indent: ownIndent })
      return
    }
    this.#quote = null
    this.#openBlankItem(position)
    const target = number?.isList ? this.#openItem(position) : this.#container(position)
    // O Word grava uma linha de código por parágrafo; com quebras dentro, o bloco já está completo
    const isLine = block.type === 'code' && !block.text.includes('\n')
    const code = this.#code
    if (isLine && code && target.at(-1) === code && code.isFontOnly === block.isFontOnly) {
      code.text += `\n${block.text}`
      return
    }
    target.push(block)
    this.#code = isLine ? block : null
  }

  /** Item sem texto: só existe se algo vier dentro dele. A contagem já andou. */
  placeBlankItem(position) {
    this.#quote = null
    this.#code = null
    this.#blankItem = position
  }

  get isInCode() {
    return Boolean(this.#code)
  }

  endCode() {
    this.#code = null
  }

  /** Bloco que nunca fica dentro de listas nem de citações. */
  placeOutside(block) {
    this.items.length = 0
    this.#quote = null
    this.#code = null
    this.#blankItem = null
    this.blocks.push(block)
  }

  #openBlankItem(position) {
    const blank = this.#blankItem
    this.#blankItem = null
    if (!blank) return
    const { number, indent } = position
    const isInside =
      number?.key === blank.number.key ? number.level > blank.number.level : indent > blank.indent + SAME_INDENT
    if (isInside) this.#openItem(blank)
  }

  #openItem({ number, indent }) {
    const { items } = this
    const same = items.findLastIndex(({ key, level }) => key === number.key && level <= number.level)
    const isSibling = items[same]?.level === number.level
    let depth = isSibling ? same : same + 1
    // Entre numerações diferentes, só o recuo diz se uma está dentro ou ao lado da outra
    while (!isSibling && depth < items.length && items[depth].indent + SAME_INDENT < indent) depth++

    const sibling = items[depth]
    items.length = depth
    const parent = items.at(-1)?.item.blocks || this.blocks
    const { ordered, format, value, checked, key, level } = number
    const continues =
      sibling &&
      sibling.list.ordered === ordered &&
      sibling.list.format === format &&
      (!ordered || value === sibling.value + 1) &&
      (sibling.key === key ? sibling.level === level : Math.abs(sibling.indent - indent) <= SAME_INDENT)
    const list = continues ? sibling.list : { type: 'list', ordered, format, start: ordered ? value : 1, items: [], key }
    if (!continues) parent.push(list)
    const item = { blocks: [], ...(checked !== undefined && { checked }) }
    list.items.push(item)
    items.push({ key, level, value, indent, list, item })
    return item.blocks
  }

  /**
   * Onde entra um bloco sem marcador: no item cujo texto está alinhado com ele, ou fora da lista.
   * O que tem número próprio ('Cláusula 2') só entra em um item se estiver mais recuado que ele.
   */
  #container({ number, indent, isIndented = indent > 0 }) {
    const { items } = this
    let depth = items.findLastIndex(({ key, level }) => key === number?.key && level < number.level)
    if (depth < 0 && isIndented) {
      depth = items.findLastIndex((entry) => entry.indent <= indent + (number ? -SAME_INDENT : SAME_INDENT))
      if (depth >= 0 && indent - items[depth].indent > CONTINUATION_INDENT) depth = -1
    }
    items.length = depth + 1
    return depth < 0 ? this.blocks : items[depth].item.blocks
  }

  /** Aproveita o que sobrou esperando um próximo parágrafo que não veio. */
  finish() {
    const rest = this.carried.splice(0).filter(({ type }) => type !== 'pagebreak' && type !== 'rule')
    const last = this.blocks.at(-1)
    if (!isBlank(rest)) this.blocks.push({ type: 'paragraph', children: rest })
    else if (last?.children) last.children.push(...rest.filter(({ type }) => type === 'anchor'))
    return this.blocks.flatMap((block) => (block.key === TASKS && block.items.length === 1 ? block.items[0].blocks : [block]))
  }
}

/* ── Parágrafos ── */

const firstText = (inlines) => inlines.find(({ type }) => type !== 'anchor')

/** "☐ Comprar pão": controle de caixa no começo de um parágrafo com um só, seguido de texto. */
function isTask(inlines) {
  const first = firstText(inlines)
  return (
    Boolean(first?.isControl) &&
    inlines.filter(({ isControl }) => isControl).length === 1 &&
    !isBlank(inlines.filter((inline) => inline !== first))
  )
}

const codeText = (inlines) =>
  inlines.map(({ type, text }) => (type === 'text' ? text : type === 'break' ? '\n' : '')).join('')

/** Parágrafo inteiro em fonte de largura fixa, sem nada que um bloco de código não leve. */
function isCodeLine(inlines) {
  const texts = inlines.filter(({ type, text }) => type === 'text' && text.trim())
  return (
    texts.length > 0 &&
    texts.every(({ isCodeFont, link }) => isCodeFont && !link) &&
    !inlines.some(({ type }) => type === 'image' || type === 'note')
  )
}

/** Divide o parágrafo nos marcadores: [{ before: 'pagebreak' | 'rule' | null, inlines }]. */
function splitAtMarkers(inlines) {
  const parts = [{ before: null, inlines: [] }]
  for (const inline of inlines) {
    if (inline.type === 'pagebreak' || inline.type === 'rule') parts.push({ before: inline.type, inlines: [] })
    else parts.at(-1).inlines.push(inline)
  }
  return parts
}

// Marca de parágrafo apagada em uma revisão, ou letra capitular: o texto continua no próximo
function joinsNext(pPr) {
  const mark = child(pPr, 'w:rPr')
  const dropCap = attr(child(pPr, 'w:framePr'), 'w:dropCap')
  return Boolean(child(mark, 'w:del') || child(mark, 'w:moveFrom')) || (dropCap !== undefined && dropCap !== 'none')
}

function readParagraph(element, flow, part, { isInner = false } = {}) {
  const { shared } = part
  const { styles, numbering } = shared
  const pPr = child(element, 'w:pPr')
  const format = styles.paragraph(pPr, numbering)
  const reader = new InlineReader(part, format.run).read(element).closeFields()

  const inlines = [...flow.carried.splice(0), ...reader.inlines]
  if (joinsNext(pPr)) {
    flow.carried = inlines
    return
  }

  const number = format.numId === null ? null : numbering.next(format.numId, format.level)
  const position = {
    number,
    indent: format.indent,
    ownIndent: format.ownIndent,
    isIndented: format.indent > Math.max(0, styles.normal.paragraph.indent || 0),
    isQuote: format.isQuote && format.heading === null,
    // A linha em branco no meio do código só tem a fonte na marca de parágrafo
    isCode: format.isCode || styles.run(child(pPr, 'w:rPr'), format.run).isCodeFont,
  }
  if (format.pageBreakBefore && !isInner) flow.placeOutside({ type: 'pagebreak' })

  const parts = splitAtMarkers(inlines)
  let next = position
  for (const { before, inlines: content } of parts) {
    // Célula, nota e caixa de texto não quebram a página
    if (before && !(isInner && before === 'pagebreak')) flow.placeOutside({ type: before })
    if (parts.length > 1 && isBlank(content)) {
      flow.carried.push(...content.filter(({ type }) => type === 'anchor'))
      continue
    }
    placeText(content, format, next, flow, part, isInner)
    next = { ...position, number: null } // o marcador da lista vale só para a primeira parte
  }
  for (const box of reader.boxes) {
    for (const block of readBlocks(box, part, { isInner })) flow.place(block, { indent: format.indent })
  }
  if (shared.pageEnds.has(child(pPr, 'w:sectPr')) && !isInner) flow.placeOutside({ type: 'pagebreak' })
}

function placeText(inlines, format, position, flow, part, isInner) {
  const { number } = position
  const { headings } = part.shared
  if (isBlank(inlines)) {
    flow.carried.push(...inlines.filter(({ type }) => type === 'anchor'))
    if (position.isCode && flow.isInCode) {
      flow.place({ type: 'code', text: codeText(inlines), isFontOnly: !format.isCode }, position)
    } else if (number?.isList && format.heading === null) {
      flow.placeBlankItem(position)
    } else if (format.hasLine) {
      flow.place({ type: 'rule' }, { indent: format.indent })
    } else {
      flow.endCode()
    }
    return
  }

  const label = number && (format.heading !== null ? number.ordered : !number.isList) ? number.label : ''
  const content = label ? [{ type: 'text', text: label }, ...inlines] : inlines

  if (format.heading !== null) {
    const block = { type: 'heading', level: format.heading, children: content, align: format.align }
    headings.push({ block, isTitle: format.isTitle, isSubtitle: format.isSubtitle })
    flow.place(block, { indent: format.ownIndent ?? 0, ownIndent: format.ownIndent })
    return
  }
  const isPureText = !inlines.some(({ type }) => type === 'image' || type === 'note')
  if ((format.isCode && isPureText) || (!number && !position.isQuote && isCodeLine(inlines))) {
    flow.carried.push(...inlines.filter(({ type }) => type === 'anchor'))
    flow.place({ type: 'code', text: codeText(content), isFontOnly: !format.isCode }, position)
    return
  }
  const block = { type: 'paragraph', children: content, align: format.align }
  if (!number && !isInner && isTask(content)) {
    // A caixa é o marcador: o texto do item começa depois dela
    const indent = position.indent + format.hanging
    flow.place(block, { ...position, indent, number: { key: TASKS, level: 0, ordered: false, isList: true } })
  } else {
    flow.place(block, position)
  }
}

/* ── Tabelas ── */

/** Medida em twips; 0 quando é porcentagem ou automática. */
const width = (element) => {
  const isAbsolute = [undefined, 'dxa'].includes(attr(element, 'w:type'))
  return isAbsolute ? twips(attr(element, 'w:w')) || 0 : 0
}

const spanOf = (element) => Math.min(1000, Math.max(1, Number(attr(element, 'w:val')) || 1))

const isMerged = (element) => element && attr(element, 'w:val') !== 'restart'

/** Larguras das colunas: da grade da tabela ou, sem ela, das células de uma linha completa. */
function readWidths(table, rows) {
  const grid = children(child(table, 'w:tblGrid'), 'w:gridCol').map((column) => twips(attr(column, 'w:w')) || 0)
  const columns = Math.max(0, ...rows.map(({ columns: count }) => count))
  if (grid.length === columns && grid.every((value) => value > 0)) return grid
  const complete = rows.find(({ widths }) => widths.length === columns && widths.every((value) => value > 0))
  return complete?.widths || null
}

function readRow(element, part, above) {
  const properties = child(element, 'w:trPr')
  const cells = []
  const widths = []
  const open = new Map() // coluna → célula que pode continuar na próxima linha
  let column = 0
  const skip = (name) => {
    const count = Number(attr(child(properties, name), 'w:val')) || 0
    if (count > 0) cells.push({ blocks: [], colspan: count, rowspan: 1 })
    column += Math.max(0, count)
  }

  skip('w:gridBefore')
  for (const cellElement of contents(element).filter(({ name }) => name === 'w:tc')) {
    const cellProperties = child(cellElement, 'w:tcPr')
    if (child(cellProperties, 'w:cellDel')) continue
    const colspan = spanOf(child(cellProperties, 'w:gridSpan'))
    const vertical = child(cellProperties, 'w:vMerge')
    const continued = isMerged(vertical) && above.get(column)
    if (isMerged(child(cellProperties, 'w:hMerge')) && cells.length) {
      cells.at(-1).colspan += colspan
    } else if (continued) {
      continued.rowspan++
      open.set(column, continued)
    } else {
      const cell = { blocks: readCell(cellElement, part), colspan, rowspan: 1 }
      cells.push(cell)
      if (vertical) open.set(column, cell)
      widths.push(colspan === 1 ? width(child(cellProperties, 'w:tcW')) : 0)
    }
    column += colspan
  }
  skip('w:gridAfter')
  return { cells, widths, open, columns: column, isHeader: Boolean(isOn(child(properties, 'w:tblHeader'))) }
}

/** Um comando sozinho em uma célula é um termo em código, não um bloco. */
function readCell(element, part) {
  const blocks = readBlocks(element, part, { isInner: true })
  const [first] = blocks
  if (blocks.length !== 1 || !first.isFontOnly || first.text.includes('\n')) return blocks
  return [{ type: 'paragraph', children: [{ type: 'text', text: first.text, code: true }] }]
}

const cellRuns = ({ cells }) =>
  cells.map(({ blocks }) =>
    blocks.flatMap((block) => (block.children || []).filter(({ type, text }) => type === 'text' && text.trim()))
  )

/** Primeira linha que o Word destaca pelo estilo, ou em que o autor pôs tudo em negrito. */
function looksLikeHeader(properties, rows, styles) {
  const look = child(properties, 'w:tblLook')
  const flag = attr(look, 'w:firstRow') ?? (parseInt(attr(look, 'w:val'), 16) & 0x20 ? '1' : '0')
  if (rows.length < 2 || !/^(1|true|on)$/i.test(flag)) return false
  if (hasHeaderLook(styles.resolve(attr(child(properties, 'w:tblStyle'), 'w:val')))) return true
  const runs = cellRuns(rows[0])
  return runs.length > 1 && runs.every((cell) => cell.length > 0 && cell.every(({ bold }) => bold))
}

function readTable(element, flow, part) {
  const properties = child(element, 'w:tblPr')
  const rows = []
  let open = new Map()
  for (const node of contents(element)) {
    if (node.name === 'w:bookmarkStart') flow.carried.push({ type: 'anchor', name: attr(node, 'w:name') })
    if (node.name !== 'w:tr' || child(child(node, 'w:trPr'), 'w:del')) continue
    const row = readRow(node, part, open)
    open = row.open
    rows.push(row)
  }
  let headerRows = rows.findIndex(({ isHeader }) => !isHeader)
  if (headerRows < 0) headerRows = rows.length
  if (!headerRows && looksLikeHeader(properties, rows, part.shared.styles)) headerRows = 1

  // Cabeçalho já é destacado: negrito nele todo é redundante
  for (const row of rows.slice(0, headerRows)) {
    const runs = cellRuns(row).flat()
    if (runs.every(({ bold }) => bold)) for (const run of runs) run.bold = false
  }
  const indent = width(child(properties, 'w:tblInd'))
  flow.place({ type: 'table', headerRows, widths: readWidths(element, rows), rows }, { indent, ownIndent: indent })
}

/* ── Documento ── */

/** Blocos de um corpo de texto: documento, célula, nota ou caixa de texto. */
function readBlocks(element, part, options) {
  const flow = new Flow()
  const visit = (parent) => {
    for (const node of contents(parent)) {
      if (node.name === 'w:p') readParagraph(node, flow, part, options)
      else if (node.name === 'w:tbl') readTable(node, flow, part)
      else if (node.name === 'w:bookmarkStart') flow.carried.push({ type: 'anchor', name: attr(node, 'w:name') })
      else if (node.name === 'm:oMathPara') readParagraph({ ...node, children: [node] }, flow, part, options)
      else if (node.name === 'w:altChunk') part.shared.doc.warnings.push(EMBEDDED_FILES)
    }
  }
  visit(element)
  return flow.finish()
}

/** Seções depois das quais o texto recomeça em outra página: quem decide é o tipo da seguinte. */
function findPageEnds(body) {
  const sections = findAll(body, 'w:sectPr').filter(({ parent }) => parent.name !== 'w:sectPrChange')
  const startsPage = (section) => !['continuous', 'nextColumn'].includes(attr(child(section, 'w:type'), 'w:val'))
  return new Set(sections.filter((_, i) => sections[i + 1] && startsPage(sections[i + 1])))
}

const NOTE_PARTS = [
  ['footnotes', 'w:footnote', 'w:footnoteReference'],
  ['endnotes', 'w:endnote', 'w:endnoteReference'],
]

function readNotes(main) {
  const notes = {}
  for (const [type, name, reference] of NOTE_PARTS) {
    const part = main.related(type)
    for (const element of children(part?.root, name)) {
      // Os outros tipos são os traços que separam as notas do texto
      if (['normal', undefined].includes(attr(element, 'w:type'))) {
        notes[`${reference}:${attr(element, 'w:id')}`] = readBlocks(element, part, { isInner: true })
      }
    }
  }
  return notes
}

/** Um título do documento fica acima dos capítulos: desce os demais um nível. */
function shiftHeadings(headings) {
  const hasTitle = headings.some(({ isTitle }) => isTitle)
  const chapters = headings.filter(({ isTitle, isSubtitle }) => !isTitle && !isSubtitle)
  if (hasTitle && chapters.some(({ block }) => block.level === 1)) for (const { block } of chapters) block.level++
}

/** Texto quase todo em Courier aplicado à mão: é a letra do documento, não código. */
function isTypewritten(body) {
  let total = 0
  let monospace = 0
  for (const run of findAll(body, 'w:r')) {
    const length = children(run, 'w:t').reduce((sum, node) => sum + textOf(node).length, 0)
    total += length
    if (isMonospace(attr(child(child(run, 'w:rPr'), 'w:rFonts'), 'w:ascii'))) monospace += length
  }
  return monospace > total * 0.95
}

// 'x-none' é o "sem idioma" do Word
const mostUsed = (counts) =>
  [...counts].filter(([language]) => !language.startsWith('x-')).sort((a, b) => b[1] - a[1])[0]?.[0]

export async function read(bytes) {
  const zip = openZip(bytes, 'DOCX')
  const path = findMainPath(zip)
  const doc = createDocument()
  const shared = { zip, doc, images: new Map(), pendingEdits: [], languages: new Map(), headings: [] }
  const main = path && new Part(shared, path)
  const body = child(main?.root, 'w:body')
  if (!body) {
    throw new ConversionError('Este arquivo não tem o texto de um documento do Word. Abra-o no Word e salve de novo como DOCX.')
  }

  shared.styles = new Styles(main.related('styles')?.root)
  shared.numbering = new Numbering(main.related('numbering')?.root, shared.styles)
  shared.styles.isMonospaceBody ||= isTypewritten(body)
  shared.pageEnds = findPageEnds(body)
  doc.blocks = readBlocks(body, main)
  doc.notes = readNotes(main)
  shiftHeadings(shared.headings)
  for (const { image, ...edits } of shared.pendingEdits) doc.images[image] = await applyEdits(doc.images[image], edits)

  const { pageCount, ...meta } = readMetadata(shared)
  doc.pageCount = pageCount
  doc.meta = { ...meta, language: meta.language || mostUsed(shared.languages) || '' }
  return doc
}
