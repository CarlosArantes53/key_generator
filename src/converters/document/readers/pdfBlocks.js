import { layoutRegion, prepareRegion } from './pdfLayout'
import { CHECKBOX, findReading, firstReading, isNextNumber } from './pdfMarkers'
import { median, toInlines } from './pdfText'

/* Dos blocos provisórios do leitor de PDF aos blocos do modelo. */

/** Pontilhado de sumário vira reticências. */
function collapseLeaders(pieces) {
  const out = []
  for (const piece of pieces) {
    const last = out.at(-1)
    if (/^[.·…]+$/.test(piece.text) && last?.dots) {
      last.dots += piece.text.length
      last.text = last.dots > 4 ? '…' : last.text + (piece.space ? ' ' : '') + piece.text
      last.x1 = piece.x1
    } else if (/^[.·…]+$/.test(piece.text)) {
      out.push({ ...piece, dots: piece.text.length, text: piece.text.length > 4 ? '…' : piece.text })
    } else {
      out.push(/[.·]{5,}/.test(piece.text) ? { ...piece, text: piece.text.replace(/[.·]{5,}/g, ' … ') } : piece)
    }
  }
  return out
}

const linePieces = ({ pieces }) => (pieces.some(({ text }) => /[.·…]/.test(text)) ? collapseLeaders(pieces) : pieces)

function textBlock({ lines, breaks, heading, align, anchors }, context, skip = 0) {
  const own = lines.map(linePieces)
  own[0] = own[0].slice(skip)
  const children = [
    ...anchorsOf({ anchors }),
    ...toInlines(own, context.vocabulary, heading ? undefined : breaks),
  ]
  return heading ? { type: 'heading', level: heading, children, align } : { type: 'paragraph', children, align }
}

/* ── Listas ── */

const relative = (block) => block.x0 - block.area.x0
const isHanging = ({ lines, textX0, size }) => lines.length > 1 && Math.abs(lines[1].x0 - textX0) < 0.5 * size

const isSibling = (block, other) =>
  other?.marker?.type === block.marker.type && !other.heading && Math.abs(relative(other) - relative(block)) < block.size

/** Leituras do próximo número da mesma lista. */
const followingNumber = (blocks, i) => {
  const isAlike = ({ format }) => blocks[i].marker.readings.some((own) => own.format === format)
  return blocks.slice(i + 1, i + 60).find((other) => isSibling(blocks[i], other) && other.marker.readings.some(isAlike))?.marker.readings
}

/** Um "1.", "a)" ou "-" no começo do parágrafo só é marcador de lista se houver outros itens ou recuo pendente. */
function isListItem(blocks, i, level) {
  const block = blocks[i]
  const { marker } = block
  if (!marker || block.heading) return false
  if (!marker.weak) return true
  if (isHanging(block) && !marker.isInitial) return true
  if (marker.type === 'bullet') {
    return (
      !/[–—]/.test(marker.symbol) &&
      [blocks[i - 1], blocks[i + 1]].some((other) => isSibling(block, other) && other.marker.symbol === marker.symbol)
    )
  }
  return Boolean(level?.ordered && findReading(marker.readings, level.next)) || isNextNumber(marker.readings, followingNumber(blocks, i) || [])
}

function itemState({ lines, marker }) {
  const pieces = lines[0].pieces.slice(marker.skip)
  const symbol = [marker.symbol, pieces[0]?.text].find((text) => CHECKBOX.test(text))
  if (!symbol) return { skip: marker.skip }
  return { skip: marker.skip + (symbol === marker.symbol ? 0 : 1), checked: symbol !== '☐' }
}

/** Monta os blocos do modelo, aninhando as listas pelo recuo dos marcadores. */
export function buildBlocks(blocks, context) {
  const root = []
  for (let i = 0; i < blocks.length; ) {
    const { quote } = blocks[i]
    let end = i + 1
    while (end < blocks.length && Boolean(blocks[end].quote) === Boolean(quote)) end++
    const built = nestLists(blocks.slice(i, end), context)
    root.push(...(quote ? [{ type: 'quote', blocks: built }] : built))
    i = end
  }
  return root
}

function nestLists(blocks, context) {
  const root = []
  let levels = []
  const container = () => (levels.length ? levels.at(-1).items.at(-1).blocks : root)
  blocks.forEach((block, i) => {
    const tolerance = 0.7 * (block.size || 10)
    const x = relative(block)
    const textX = block.textX0 - block.area.x0
    // Mesmo nível: marcadores ou textos alinhados ("9." e "10." só têm os textos)
    const isSame = (level) => Math.abs(level.x - x) <= tolerance || Math.abs(level.textX - textX) < 0.5 * tolerance
    if (isListItem(blocks, i, levels.findLast(isSame))) {
      const { marker } = block
      const ordered = marker.type === 'number'
      while (levels.length && !isSame(levels.at(-1)) && (levels.some(isSame) || x < levels.at(-1).x)) levels.pop()
      let level = levels.at(-1)
      if (level && isSame(level) && (level.ordered !== ordered || (ordered && !findReading(marker.readings, level.next)))) {
        levels.pop()
        level = null
      }
      if (!level || !isSame(level)) {
        const { format, value = 1 } = ordered ? firstReading(marker.readings, followingNumber(blocks, i)) : {}
        const list = { type: 'list', ordered, format, start: value, items: [] }
        container().push(list)
        level = { x, ordered, items: list.items, next: { format, value } }
        levels.push(level)
      }
      level.textX = textX
      level.next.value++
      const { skip, checked } = itemState(block)
      const item = { blocks: [textBlock({ ...block, align: undefined }, context, skip)] }
      if (checked !== undefined) item.checked = checked
      level.items.push(item)
      return
    }
    if (block.heading || block.type === 'rule') levels = []
    while (levels.length && x < levels.at(-1).textX - tolerance) levels.pop()
    container().push(...modelBlocks(block, context))
  })
  return root
}

function modelBlocks(block, context) {
  if (block.type === 'text') return [textBlock(block, context)]
  if (block.type === 'code') {
    // Código não aceita âncoras: vão em um parágrafo vazio, e finishDocument as passa para o texto seguinte
    return [{ type: 'paragraph', children: anchorsOf(block) }, { type: 'code', text: block.text }]
  }
  if (block.type === 'table') return [buildTable(block, context)]
  if (block.type === 'image') {
    const image = { type: 'image', alt: block.alt || '', ...block.inline }
    return [{ type: 'paragraph', children: [...anchorsOf(block), image], align: imageAlignment(block) }]
  }
  if (block.type === 'list') {
    const items = block.items.map(({ blocks, checked }) => {
      const item = { blocks: buildBlocks(blocks, context) }
      return checked === undefined ? item : { ...item, checked }
    })
    return [{ type: 'list', ordered: block.ordered, format: block.format, start: block.start, items }]
  }
  return [{ type: block.type }]
}

const anchorsOf = ({ anchors = [] }) => anchors.map((name) => ({ type: 'anchor', name }))

function imageAlignment({ x0, x1, area }) {
  const left = x0 - area.x0
  const right = area.x1 - x1
  if (left < 12) return undefined
  if (Math.abs(left - right) < 6) return 'center'
  return right < 3 && left > 60 ? 'right' : undefined
}

/* ── Tabelas ── */

/** Alinhamento das colunas: compara as pontas do texto de cada célula e a folga até as bordas. */
function columnAlignments(columns, headers, bounds) {
  return columns.map((extents, c) => {
    if (!extents.length) return undefined
    if (bounds) {
      const [from, to] = bounds[c]
      if (extents.every(({ x0, x1 }) => x0 - from > 14 && to - x1 < 0.3 * (x0 - from))) return 'right'
    }
    // Com o cabeçalho, para decidir também quando todas as células têm a mesma largura
    const all = [...headers[c], ...extents]
    const steady = (edge) => {
      const middle = median(all.map(edge))
      return all.filter((extent) => Math.abs(edge(extent) - middle) < 1.5).length / all.length
    }
    const start = steady(({ x0 }) => x0)
    const end = steady(({ x1 }) => x1)
    const middle = steady(({ x0, x1 }) => (x0 + x1) / 2)
    if (all.length < 3 || Math.max(end, middle) < 0.8 || start >= Math.max(end, middle)) return undefined
    return end >= middle ? 'right' : 'center'
  })
}

const isBoldRow = ({ cells }) => {
  const lines = cells.flatMap(({ items }) => items.flatMap(({ pieces }) => pieces || []))
  return lines.length > 0 && lines.every(({ marks, text }) => marks.bold || !/[\p{L}\p{N}]/u.test(text))
}

/** Quantas linhas do começo são cabeçalho: em negrito ou com outro fundo, ao contrário das demais. */
function countHeaderRows(rows) {
  const body = rows.slice(1)
  const usual = body.length > 1 ? median(body.map(({ fill }) => (fill ? 1 : 0))) : 0
  const isHeader = (row) => (isBoldRow(row) && !body.every(isBoldRow)) || (row.fill && !usual)
  let count = 0
  while (count < Math.min(3, rows.length - 1) && isHeader(rows[count])) count++
  return count
}

function buildTable({ rows, columns, dots, anchors, ruled, headerRows = countHeaderRows(rows) }, context) {
  const count = Math.max(...rows.flatMap(({ cells }) => cells.map(({ col, colspan }) => col + colspan)))
  const extents = Array.from({ length: count }, () => [])
  const headers = Array.from({ length: count }, () => [])
  const built = rows.map(({ cells }, r) => ({
    cells: cells.map((cell) => {
      const texts = cell.items.filter(({ pieces }) => pieces)
      const extent = texts.length ? { x0: Math.min(...texts.map(({ x0 }) => x0)), x1: Math.max(...texts.map(({ x1 }) => x1)) } : null
      if (extent && cell.colspan === 1) (r < headerRows ? headers : extents)[cell.col].push(extent)
      const blocks = cell.drafts ? buildBlocks(cell.drafts, context) : cellBlocks(cell, dots, context)
      return { blocks, colspan: cell.colspan, rowspan: cell.rowspan, col: cell.col, extent }
    }),
  }))
  const aligns = columnAlignments(extents, headers, ruled && columns)
  for (const { cells } of built) {
    for (const cell of cells) {
      const own = extents[cell.col]
      if (!aligns[cell.col] || cell.colspan > 1 || !cell.extent || cell.blocks.some(({ type }) => type !== 'paragraph')) continue
      const edge = aligns[cell.col] === 'right' ? ({ x1 }) => x1 : ({ x0, x1 }) => (x0 + x1) / 2
      if (Math.abs(edge(cell.extent) - median(own.map(edge))) < 1.5) for (const block of cell.blocks) block.align = aligns[cell.col]
    }
  }
  built.flatMap(({ cells }) => cells).flatMap(({ blocks }) => blocks).find(({ type }) => type === 'paragraph')?.children.unshift(...anchorsOf({ anchors }))
  return {
    type: 'table',
    headerRows,
    widths: columns && columns.map(([from, to]) => to - from),
    rows: built.map(({ cells }) => ({ cells: cells.map(({ blocks, colspan, rowspan }) => ({ blocks, colspan, rowspan })) })),
  }
}

function cellBlocks(cell, dots, context) {
  if (!cell.items.length) return []
  const starts = cell.items.map(({ x0 }) => x0)
  const padding = Math.min(12, Math.max(0, Math.min(...starts) - cell.x0))
  const region = { items: cell.items, x0: cell.x0 + padding, x1: cell.x1 - padding, cell: true }
  return regionBlocks(region, dots, context)
}

function regionBlocks(region, dots, context) {
  prepareRegion(region, { rules: [], boxes: [], dots }, { addPitch() {} })
  return buildBlocks(layoutRegion(region, context.pitches), context)
}
