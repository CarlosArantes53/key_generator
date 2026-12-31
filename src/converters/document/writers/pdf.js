import pdfMake from 'pdfmake/build/pdfmake'
import { ConversionError } from '../../errors'
import { checkboxPrefix, fitImage, plainText, walkBlocks } from '../model'
import { listMarker, listSuffix } from '../numbering'
import { loadFonts } from './pdfFonts'
import { preparePictures } from './pdfPictures'
import { PX, renderTable } from './pdfTable'

// Medidas em pt. A4 com margens de 2,3 cm
const PAGE = { width: 595.28, height: 841.89, margin: 65 }
const BODY = 11
const HEADINGS = [22, 17.5, 14.5, 12.5, 11.5, 11]
const LINK_COLOR = '#1f5fa8'
const CODE_FILL = '#f2f2f2'
const BULLETS = ['disc', 'circle', 'square']
// Espaço que um título exige abaixo dele para não ficar sozinho no fim da página
const HEADING_RESERVE = 34
// Abaixo disto, recuar mais só deixaria uma letra por linha
const MIN_WIDTH = 60
const MAX_INLINE_HEIGHT = 300
// Proporções da Roboto, para apoiar a imagem na linha do texto
const ASCENT = 0.9277
const NATURAL_HEIGHT = 1.1719

/* ── Texto ── */

const textStyle = (inline, ctx) => ({
  bold: Boolean(inline.code ? inline.bold : inline.bold || ctx.bold),
  code: Boolean(inline.code),
})

/** Sem pontos de quebra, uma palavra enorme obrigaria o pdfmake a medi-la inteira a cada linha. */
const splitLongWords = (text) => text.split(/(\S{40})(?=\S{20})/u).filter(Boolean)

/** O pdfmake relê o resto do parágrafo a cada palavra: um gigante (arquivo sem quebras) vai em partes. */
const splitLongText = (text) => text.match(/[^]{1,30000}(?=\s|$)|[^]{1,30000}/g) || []

const linkTarget = (link) =>
  link.startsWith('#') ? { linkToDestination: link.slice(1), color: LINK_COLOR } : { link, color: LINK_COLOR }

function renderText(inline, ctx) {
  const decoration = [inline.underline && 'underline', inline.strike && 'lineThrough'].filter(Boolean)
  const style = {
    ...(inline.italic && { italics: true }),
    ...(inline.sub && { sub: true }),
    ...(inline.sup && { sup: true }),
    ...(decoration.length && { decoration }),
    ...(inline.code && { fontSize: ctx.size * 0.86, background: CODE_FILL }),
    ...(inline.link && linkTarget(inline.link)),
  }
  return ctx.fonts
    .split(inline.text, textStyle(inline, ctx))
    .flatMap(({ text, font, bold }) => splitLongWords(text).map((piece) => ({ text: piece, font, bold, ...style })))
}

const isSmall = (picture, { height }) => !picture.svg && height * PX <= MAX_INLINE_HEIGHT

/**
 * O pdfmake não põe imagens no meio do texto: reserva o lugar com um espaço do tamanho exato,
 * e `finishPages` desenha a imagem em cima dele.
 */
function renderInlinePicture(inline, size, ctx) {
  const width = size.width * PX
  const height = size.height * PX
  const fontSize = height / ASCENT
  return {
    text: '\u00a0',
    font: 'Roboto',
    fontSize,
    lineHeight: (height + ctx.size * 0.35) / (fontSize * NATURAL_HEIGHT),
    lineHeightMode: 'fontHeight',
    characterSpacing: width - fontSize * ctx.spaceWidth,
    wordBreak: 'break-all',
    preserveLeadingSpaces: true,
    preserveTrailingSpaces: true,
    picture: { id: inline.image, width, height, ...(inline.link && linkTarget(inline.link)) },
  }
}

function renderPicture(inline, size, ctx, alignment) {
  const { svg } = ctx.pictures[inline.image]
  return {
    ...(svg ? { svg } : { image: inline.image }),
    width: size.width * PX,
    height: size.height * PX,
    ...(inline.link && linkTarget(inline.link)),
    alignment,
    reserve: size.height * PX,
  }
}

/** Parágrafo ou título: um nó de texto, ou uma pilha deles quando há imagens grandes no meio. */
function renderParagraph(block, ctx, { prefix, bookmark, ...style }) {
  const alignment = block.align || 'left'
  const nodes = []
  let runs = prefix ? renderText({ text: prefix }, ctx) : []
  let marks = bookmark ? { bookmark } : {}
  const place = (node) => {
    nodes.push({ ...node, ...marks })
    marks = {}
  }
  const pushRuns = (added) => {
    if (added.length) Object.assign(added[0], marks)
    if (added.length) marks = {}
    runs.push(...added)
  }
  const flush = () => {
    if (runs.some(({ text }) => text.trim() || text === '\u00a0')) nodes.push({ text: runs, alignment })
    runs = []
  }

  const { children } = block
  const isAlone = prefix === undefined && children.filter(({ type }) => type !== 'anchor').length === 1
  for (const inline of children) {
    if (inline.type === 'text') {
      splitLongText(inline.text).forEach((text, i) => {
        if (i) flush()
        pushRuns(renderText({ ...inline, text }, ctx))
      })
    } else if (inline.type === 'break') {
      // O pdfmake relê as palavras que faltam a cada uma que escreve: um texto de milhares de linhas vai em partes
      if (runs.length < 200) runs.push({ text: '\n' })
      else flush()
    } else if (inline.type === 'note') {
      marks.anchors = [...(marks.anchors || []), `chamada-${inline.note}`]
      pushRuns([{ text: inline.note, sup: true, ...linkTarget(`#nota-${inline.note}`) }])
    } else if (inline.type === 'anchor') {
      marks.anchors = [...(marks.anchors || []), inline.name]
    } else if (!ctx.pictures[inline.image]) {
      pushRuns(renderText({ text: inline.alt, italic: true }, ctx))
    } else {
      const picture = ctx.pictures[inline.image]
      const size = fitImage(picture, inline, ctx.width / PX, ctx.maxHeight / PX)
      if (!isAlone && isSmall(picture, size)) {
        pushRuns([renderInlinePicture(inline, size, ctx)])
      } else {
        flush()
        place(renderPicture(inline, size, ctx, alignment))
      }
    }
  }
  if (marks.anchors && runs.length) runs.at(-1).anchors ??= marks.anchors
  flush()
  if (!nodes.length) return null
  return nodes.length === 1 ? { ...nodes[0], ...style } : { stack: nodes, ...style }
}

/* ── Blocos ── */

const paragraphGap = (ctx) => ctx.gap ?? ctx.size * 0.6

function renderHeading(block, ctx) {
  const scale = ctx.size / BODY
  const fontSize = HEADINGS[block.level - 1] * scale
  const title = plainText(block.children).replace(/\s+/g, ' ').trim()
  return renderParagraph(block, { ...ctx, size: fontSize, bold: true }, {
    bookmark: title && { title, level: block.level },
    fontSize,
    lineHeight: 1.22,
    margin: [0, fontSize * (block.level === 1 ? 1 : 0.9), 0, fontSize * 0.35],
  })
}

const isPlainItem = ({ blocks }) =>
  blocks.every((block) => (block.type === 'list' ? block.items.every(isPlainItem) : block.type === 'paragraph'))

function renderList(block, ctx) {
  const markers = block.items.map((_, i) => `${block.ordered ? listMarker(block, i) : '•'} `)
  const indent = markers.reduce((longest, { length }) => Math.max(longest, length), 3) * ctx.size * 0.45
  const isDeep = ctx.width - indent < MIN_WIDTH
  const depth = ctx.listDepth || 0
  const isCompact = block.items.every(({ blocks }) =>
    blocks.every(({ type }, i) => type === (i ? 'list' : 'paragraph'))
  )
  const itemCtx = {
    ...ctx,
    listDepth: depth + 1,
    width: isDeep ? ctx.width : ctx.width - indent,
    gap: isCompact ? 2.5 : undefined,
  }
  const items = block.items.map((item, i) => {
    const prefix = (isDeep && item.checked === undefined ? markers[i] : '') + checkboxPrefix(item)
    const [first, ...rest] = item.blocks
    const startsWithText = first.type === 'paragraph'
    const blocks = startsWithText
      ? [{ ...first, prefix }, ...rest]
      : [{ type: 'paragraph', children: [], prefix }, ...item.blocks]
    const stack = renderBlocks(blocks, itemCtx)
    // O pdfmake põe o marcador ao lado da primeira linha de texto: uma imagem sozinha ficaria sem ele
    if (stack[0]?.image || stack[0]?.svg) stack.unshift({ text: '\u00a0' })
    return {
      stack,
      margin: [0, 0, 0, i < block.items.length - 1 ? paragraphGap(itemCtx) : 0],
      ...(item.checked !== undefined && { listType: 'none' }),
    }
  })
  const margin = [0, 0, 0, paragraphGap(ctx)]
  if (isDeep) return { stack: items, margin }
  const list = block.ordered
    ? { ol: items, start: block.start, type: block.format, separator: listSuffix(block) }
    : { ul: items, type: BULLETS[depth % BULLETS.length] }
  if (depth || ctx.isCell || block.items.every(isPlainItem)) return { ...list, margin }
  // Depois de uma tabela que troca de página, o pdfmake esquece o recuo da lista se ela não estiver em uma coluna
  return { columns: [{ ...list, width: ctx.width }], margin }
}

/** Moldura de uma célula só, que se divide entre as páginas quando o conteúdo não cabe em uma. */
const frame = (stack, width, layout, margin) => ({
  table: { widths: [width], body: [[{ stack }]] },
  layout: { hLineWidth: () => 0, vLineWidth: () => 0, ...layout },
  margin,
})

function renderQuote(block, ctx) {
  const margin = [0, 2, 0, paragraphGap(ctx) + 2]
  const width = ctx.width - 14.5
  if (width < MIN_WIDTH) return { stack: renderBlocks(block.blocks, ctx), margin }
  const node = frame(
    renderBlocks(block.blocks, { ...ctx, width, isCell: true }),
    width,
    {
      vLineWidth: (i) => (i ? 0 : 2.5),
      vLineColor: () => '#c9c9c9',
      paddingLeft: () => 12,
      paddingRight: () => 0,
      paddingTop: () => 1,
      paddingBottom: () => 1,
    },
    margin
  )
  return { ...node, color: '#444444' }
}

const expandTabs = (line) => {
  let out = ''
  for (const char of line) out += char === '\t' ? ' '.repeat(4 - (out.length % 4)) : char
  return out
}

function renderCode(block, ctx) {
  const lines = block.text.split('\n').map(expandTabs)
  const texts = []
  // Em pedaços, para o pdfmake não reler o bloco inteiro a cada linha
  for (let i = 0; i < lines.length; i += 40) {
    const text = lines.slice(i, i + 40).join('\n')
    const runs = ctx.fonts.split(text, { code: true })
    texts.push({ text: runs.flatMap((run) => splitLongWords(run.text).map((piece) => ({ text: piece, font: run.font }))) })
  }
  const padding = Math.min(9, ctx.width * 0.05)
  const node = frame(
    texts,
    ctx.width - padding * 2,
    {
      fillColor: () => CODE_FILL,
      paddingLeft: () => padding,
      paddingRight: () => padding,
      paddingTop: () => 6,
      paddingBottom: () => 6,
    },
    [0, 2, 0, paragraphGap(ctx) + 3]
  )
  return { ...node, fontSize: ctx.size * 0.8, lineHeight: 1.3, preserveLeadingSpaces: true }
}

const ruler = (width) => ({
  canvas: [{ type: 'line', x1: 0, y1: 0, x2: width, y2: 0, lineWidth: 0.7, lineColor: '#b5b5b5' }],
})

function renderBlock(block, ctx) {
  switch (block.type) {
    case 'heading':
      return renderHeading(block, ctx)
    case 'paragraph':
      return renderParagraph(block, ctx, { prefix: block.prefix, margin: [0, 0, 0, paragraphGap(ctx)] })
    case 'list':
      return renderList(block, ctx)
    case 'quote':
      return renderQuote(block, ctx)
    case 'code':
      return renderCode(block, ctx)
    case 'table':
      return renderTable(block, ctx, renderBlocks)
    case 'rule':
      return { ...ruler(ctx.width), margin: [0, 8, 0, 12] }
    default:
      return null
  }
}

/**
 * Mantém os nós (títulos) na mesma página que o começo do próximo: o grupo reserva a altura dele,
 * e o próximo a devolve com uma margem negativa.
 */
function keepWithNext(nodes, next, reserve = HEADING_RESERVE) {
  const [{ pageBreak, margin }, ...rest] = nodes
  if (next) next.margin[1] -= reserve
  return {
    unbreakable: true,
    stack: [
      {
        stack: [{ ...nodes[0], margin: [0, 0, 0, margin[3]], pageBreak: undefined }, ...rest],
        margin: [0, 0, 0, next ? reserve : 0],
      },
    ],
    margin: [0, margin[1], 0, 0],
    pageBreak,
  }
}

/** Um título com imagem, ou que é um texto inteiro, pode não caber em uma página com o próximo bloco. */
const isShort = ({ children }) => !children.some(({ type }) => type === 'image') && plainText(children).length < 400

function renderBlocks(blocks, ctx) {
  const nodes = []
  let headings = []
  let breaksPage = false
  const flushHeadings = (next) => {
    if (headings.length) nodes.push(keepWithNext(headings, next, next?.reserve))
    headings = []
  }
  for (const block of blocks) {
    if (block.type === 'pagebreak') {
      flushHeadings()
      breaksPage = nodes.length > 0 && !ctx.isCell
      continue
    }
    const node = renderBlock(block, ctx)
    if (!node) continue
    if (breaksPage) node.pageBreak = 'before'
    breaksPage = false
    if (block.type === 'heading' && isShort(block)) {
      if (headings.length === 3) flushHeadings(node)
      headings.push(node)
    } else {
      flushHeadings(node)
      nodes.push(node)
    }
  }
  flushHeadings()
  // Nas pontas, vale o espaçamento da página, da célula ou do item
  if (nodes.length) {
    nodes[0].margin[1] = 0
    nodes.at(-1).margin[3] = 0
  }
  return nodes
}

function renderNotes(notes, ctx) {
  const entries = Object.entries(notes)
  if (!entries.length) return []
  const size = 9.5
  const numberWidth = 10 + `${entries.length}`.length * 6
  const noteCtx = { ...ctx, size, width: ctx.width - numberWidth }
  const nodes = entries.map(([number, blocks]) => ({
    columns: [
      { width: numberWidth, text: [{ text: number, anchors: [`nota-${number}`], ...linkTarget(`#chamada-${number}`) }] },
      { width: noteCtx.width, stack: renderBlocks(blocks, noteCtx) },
    ],
    fontSize: size,
    margin: [0, 0, 0, 0],
  }))
  return [keepWithNext([{ ...ruler(140), margin: [0, 18, 0, 8] }], nodes[0]), ...nodes]
}

/* ── Documento ── */

/** Com as páginas prontas: marca os destinos dos links, monta os marcadores e desenha as imagens do texto. */
function finishPages(pdf) {
  const done = new Set()
  const isNew = (mark) => mark && !done.has(mark) && done.add(mark)
  const outline = [{ level: 0, item: pdf.outline }]

  pdf._pdfMakePages.forEach(({ items }, pageNumber) => {
    pdf.switchToPage(pageNumber)
    const mark = ({ anchors, bookmark }, y) => {
      const top = Math.max(0, y - 8)
      if (isNew(anchors)) for (const name of anchors) pdf.addNamedDestination(name, 'XYZ', 0, top, null)
      if (isNew(bookmark)) {
        while (outline.at(-1).level >= bookmark.level) outline.pop()
        const item = outline.at(-1).item.addItem(bookmark.title, {
          pageNumber,
          top,
          left: PAGE.width,
          expanded: outline.length === 1,
        })
        outline.push({ level: bookmark.level, item })
      }
    }
    for (const { type, item } of items) {
      if (type === 'image' || type === 'svg') mark(item, item.y)
      if (type !== 'line') continue
      for (const inline of item.inlines) {
        mark(inline, item.y)
        if (!inline.picture) continue
        const { id, width, height, link, linkToDestination } = inline.picture
        const left = item.x + inline.x
        const top = item.y + item.getAscenderHeight() - height
        pdf.image(pdf.provideImage(id), left, top, { width, height })
        if (link) pdf.link(left, top, width, height, link)
        if (linkToDestination) pdf.goTo(left, top, width, height, linkToDestination)
      }
    }
  })
}

/** Todos os textos do documento, para escolher as fontes. */
function collectTexts(doc) {
  const samples = []
  for (const blocks of [doc.blocks, ...Object.values(doc.notes)]) {
    walkBlocks(blocks, (block) => {
      if (block.type === 'code') samples.push({ text: block.text, code: true })
      if (block.type === 'list' && block.items.some(({ checked }) => checked !== undefined)) samples.push({ text: '☑☐' })
      for (const inline of block.children || []) {
        if (inline.type === 'text') {
          samples.push({ text: inline.text, ...textStyle(inline, { bold: block.type === 'heading' }) })
        }
      }
    })
  }
  return samples
}

function reportDropped({ dropped }, hasPictures, warn) {
  if (!dropped) return
  const { shown, letters, scripts } = dropped
  const kinds = scripts.length ? scripts.join(', ') : 'símbolos raros'
  const instead = 'Converta para DOCX ou HTML, que mantêm esses caracteres.'
  if (letters > shown * 3 || (!shown && !hasPictures)) {
    throw new ConversionError(`O PDF não consegue mostrar quase nada deste texto (${kinds}). ${instead}`)
  }
  warn(`Alguns caracteres não aparecem no PDF e ficaram de fora (${kinds}). ${instead}`)
}

const createPdf = (fonts, definition, options) => {
  pdfMake.setFonts(fonts.definition)
  return pdfMake.createPdf(
    {
      pageSize: { width: PAGE.width, height: PAGE.height },
      pageMargins: PAGE.margin,
      version: '1.7',
      defaultStyle: { font: 'Roboto', fontSize: BODY, lineHeight: 1.36, lineHeightMode: 'css', color: '#1c1c1c' },
      ...definition,
    },
    options
  )
}

export async function write(doc, { title, warn }) {
  const basicFonts = await loadFonts([])
  const pictures = await preparePictures(doc.images, (definition) => createPdf(basicFonts, definition), warn)
  const fonts = await loadFonts(collectTexts(doc))
  reportDropped(fonts, Object.keys(pictures).length > 0, warn)

  const [space] = fonts.split(' ', {})
  const ctx = {
    fonts,
    pictures,
    size: BODY,
    width: PAGE.width - PAGE.margin * 2,
    maxHeight: (PAGE.height - PAGE.margin * 2) * 0.92,
    spaceWidth: fonts.width('\u00a0', space.face),
  }
  const pdf = createPdf(
    fonts,
    {
      content: [...renderBlocks(doc.blocks, ctx), ...renderNotes(doc.notes, ctx)],
      images: Object.fromEntries(Object.entries(pictures).map(([id, { bytes }]) => [id, bytes])),
      info: { title, author: doc.meta.author },
      language: doc.meta.language || undefined,
      displayTitle: true,
      footer: (page, pages) =>
        pages > 1 && { text: String(page), alignment: 'center', fontSize: 9, color: '#777777', margin: [0, 26, 0, 0] },
    },
    { bufferPages: true }
  )
  finishPages(await pdf.getStream())
  return pdf.getBuffer()
}
