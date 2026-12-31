import { BULLET, CHECKBOX, DASH, isNextNumber, readNumber } from './pdfMarkers'
import { median, piecesText } from './pdfText'
import { findAlignedTables, groupRows } from './pdfTables'

/*
 * Ordem de leitura e parágrafos pela posição do texto. O resultado são blocos provisórios, na ordem:
 *   { type: 'text', lines, breaks, marker?, align?, size, bold, x0, area, top, bottom }
 *   { type: 'code', text } | { type: 'image', ... } | { type: 'table', table } | { type: 'rule' }
 * `area` é a região (coluna, célula ou página) em que o bloco está.
 */

const SENTENCE_END = /[.!?:;…]["”’»)\]]*$/
// Ninguém quebra a linha de propósito depois destas palavras
const CONNECTOR = /(^|\s)(e|ou|que|se|com|para|por|em|sem|sob|sobre|[ao]s?|d[aeo]s?|n[ao]s?|pel[ao]s?|and|or|of|the|to|in|an|for|by|with|that|this|from)$/
const NOTE_MARK = /^(\d{1,3}|[*†‡§¶]{1,3})$/

const overlap = (a0, a1, b0, b1) => Math.min(a1, b1) - Math.max(a0, b0)
const center = ({ x0, x1 }) => (x0 + x1) / 2

/* ── Colunas ── */

/** Posições x que dividem o maior trecho de página entre texto à esquerda e texto à direita. */
function gutterCandidates(items) {
  const edges = []
  for (const item of items) {
    let right = Infinity
    let height = 0
    for (const other of items) {
      if (other.x0 < item.x1 - 1 || other.x0 >= right) continue
      const shared = overlap(item.top, item.bottom, other.top, other.bottom)
      if (shared <= 0) continue
      right = other.x0
      height = shared
    }
    if (right - item.x1 >= 5 && right < Infinity) edges.push([item.x1, height], [right, -height])
  }
  edges.sort((a, b) => a[0] - b[0])
  const spans = []
  let weight = 0
  edges.forEach(([x, change], i) => {
    weight += change
    if (edges[i + 1]?.[0] > x + 0.5) spans.push({ x: (x + edges[i + 1][0]) / 2, weight })
  })
  return spans
    .filter(({ weight: own }, i) => own > (spans[i - 1]?.weight || 0) && own >= (spans[i + 1]?.weight || 0))
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 8)
    .map(({ x }) => x)
}

function describeSide(items) {
  const rows = groupRows(items.filter(({ pieces }) => pieces))
  const others = items.filter(({ kind }) => kind === 'image' || kind === 'table')
  const x0 = Math.min(...items.map((item) => item.x0))
  const width = Math.max(...items.map((item) => item.x1)) - x0
  const top = Math.min(...items.map((item) => item.top))
  const height = Math.max(...items.map((item) => item.bottom)) - top
  // Só o que tem texto: em uma tabela sobra espaço entre as células
  const lengths = rows.map(({ segments }) => segments.reduce((sum, segment) => sum + segment.x1 - segment.x0, 0))
  const start = median(rows.map(({ segments }) => segments[0].x0))
  return {
    rows, others, width,
    fill: rows.length ? median(lengths) / width : 1,
    steady: rows.filter(({ segments }) => Math.abs(segments[0].x0 - start) < 1).length / rows.length,
    density: (rows.reduce((sum, row) => sum + row.size * 1.3, 0) + others.reduce((sum, item) => sum + item.bottom - item.top, 0)) / height,
    bullets: rows.filter(({ segments }) => BULLET.test(segments[0].pieces[0].text[0] || '')).length,
  }
}

/** Dois lados são colunas de texto independentes, e não linhas de uma tabela ou formulário? */
function areColumns(leftItems, rightItems, known) {
  if (!leftItems.length || !rightItems.length) return false
  const sides = [describeSide(leftItems), describeSide(rightItems)]
  const [small, large] = sides[0].rows.length <= sides[1].rows.length ? sides : [sides[1], sides[0]]
  if (sides.some(({ width, rows }) => width < 7 * (rows[0]?.size || 10))) return false
  if (!large.rows.length) return false
  // Mesma divisão de outro trecho do documento
  if (known && small.rows.length > 1 && sides.every(({ fill }) => fill > 0.6)) return true
  // Uma imagem ao lado do texto só forma coluna se tiver legenda; sozinha, o texto a contorna
  if (small.rows.length < 3) return small.rows.length > 0 && small.others.length > 0 && large.rows.length > 2
  if (sides.every(({ bullets }) => bullets > 1)) return true
  const matched =
    small.rows.filter((row) => large.rows.some((other) => Math.abs(other.y - row.y) < 0.15 * row.size)).length / small.rows.length
  if (matched < 0.5) return true
  // Linhas emparelhadas: só são colunas se os dois lados tiverem jeito de texto corrido
  return sides.every(
    ({ fill, density, steady, width, rows }) => rows.length > 3 && fill > 0.72 && density > 0.45 && steady > 0.6 && width > 10 * rows[0].size
  )
}

function cutBands(items, x, known) {
  const bands = []
  let open = null
  for (const item of [...items].sort((a, b) => a.top - b.top)) {
    if (item.x0 < x - 1 && item.x1 > x + 1) {
      bands.push({ items: [item] })
      open = null
    } else {
      if (!open) bands.push((open = { items: [] }))
      open.items.push(item)
    }
  }
  for (const band of bands) {
    band.left = band.items.filter((item) => center(item) < x)
    band.right = band.items.filter((item) => center(item) >= x)
    band.columns = areColumns(band.left, band.right, known)
  }
  return bands
}

const areaOf = (items) => ({ x0: Math.min(...items.map(({ x0 }) => x0)), x1: Math.max(...items.map(({ x1 }) => x1)) })

/**
 * Divide os itens em regiões, na ordem de leitura: { items, x0, x1, column }.
 * `gutters` guarda as divisões já encontradas no documento.
 */
export function splitRegions(items, gutters = [], area = areaOf(items), column = false) {
  for (const x of items.length > 3 ? gutterCandidates(items) : []) {
    const bands = cutBands(items, x, gutters.some((other) => Math.abs(other - x) < 8))
    if (!bands.some(({ columns }) => columns)) continue
    gutters.push(x)
    const regions = []
    let flow = []
    const flush = () => {
      if (flow.length) regions.push(...splitRegions(flow, gutters, area, column))
      flow = []
    }
    for (const band of bands) {
      if (!band.columns) {
        flow.push(...band.items)
        continue
      }
      flush()
      for (const side of [band.left, band.right]) regions.push(...splitRegions(side, gutters, areaOf(side), true))
    }
    flush()
    return regions
  }
  return items.length ? [{ items, ...area, column }] : []
}

/* ── Linhas ── */

export function makeLine(segments) {
  const main = segments.reduce((a, b) => (b.x1 - b.x0 > a.x1 - a.x0 ? b : a))
  const pieces = segments.flatMap((segment, i) =>
    i ? [{ ...segment.pieces[0], space: true }, ...segment.pieces.slice(1)] : segment.pieces
  )
  const words = pieces.filter(({ text }) => /[\p{L}\p{N}]/u.test(text))
  const all = (mark) => words.length > 0 && words.every(({ marks }) => marks[mark])
  return {
    pieces,
    y: main.y,
    size: main.size,
    x0: Math.min(...segments.map(({ x0 }) => x0)),
    x1: Math.max(...segments.map(({ x1 }) => x1)),
    top: Math.min(...segments.map(({ top }) => top)),
    bottom: Math.max(...segments.map(({ bottom }) => bottom)),
    bold: all('bold'),
    mono: pieces.every(({ marks }) => marks.code),
  }
}

/**
 * Marcador de lista no começo da linha: { x0, skip, type, symbol ou readings, weak, isInitial }.
 *   skip: quantos pedaços ele ocupa; weak: pode ser outra coisa; isInitial: pode ser a letra de um nome ('J.')
 */
export function readMarker(line, dots) {
  const { pieces, size } = line
  const [first, second] = pieces
  // Navegadores desenham as bolinhas em vez de escrevê-las
  const dot = dots.find(
    (shape) =>
      shape.x1 < line.x0 - 0.15 * size && shape.x0 > line.x0 - 3 * size &&
      (shape.y0 + shape.y1) / 2 > line.y - 0.8 * size && (shape.y0 + shape.y1) / 2 < line.y + 0.05 * size
  )
  if (pieces.length > 1 && second.space) {
    const marker = { x0: first.x0, skip: 1 }
    if (CHECKBOX.test(first.text) && dot) return { ...marker, x0: dot.x0, type: 'bullet', symbol: first.text }
    if (BULLET.test(first.text)) return { ...marker, type: 'bullet', symbol: first.text }
    const readings = readNumber(first.text)
    if (readings.length) return { ...marker, type: 'number', readings, weak: true, isInitial: /^[a-z]\.$/i.test(first.text) }
    const wide = second.x0 - first.x1 > 0.45 * size
    if (DASH.test(first.text) && (first.text !== 'o' || (wide && first.marks.code))) {
      return { ...marker, type: 'bullet', symbol: first.text, weak: !wide }
    }
  }
  if (BULLET.test(first.text[0] || '') && [...first.text].length > 1 && first.text[0] !== '·') {
    const rest = { ...first, text: first.text.slice(1), space: true, x0: first.x0 + 0.6 * size }
    line.pieces = [{ ...first, text: first.text[0], x1: first.x0 + 0.5 * size }, rest, ...pieces.slice(1)]
    return { x0: first.x0, skip: 1, type: 'bullet', symbol: first.text[0] }
  }
  return dot ? { x0: dot.x0, skip: 0, type: 'bullet', symbol: '•' } : null
}

const firstWordWidth = ({ pieces }) => {
  let end = 0
  while (pieces[end + 1] && !pieces[end + 1].space) end++
  return pieces[end].x1 - pieces[0].x0
}

/** A linha foi até onde dava: a primeira palavra da seguinte não caberia nela. */
export const isFull = (line, next, slack = 0.1) =>
  line.x1 + 0.22 * line.size + firstWordWidth(next) > line.limit - slack * line.size

/** Marcador de lista longe do texto não é uma coluna de tabela. */
function joinLooseMarker(row) {
  const [first, second, ...others] = row.segments
  if (!second || first.pieces.length > 1) return row
  const marker = readMarker(makeLine([first, second]), [])
  // "a." sozinho e longe do resto pode ser o fim de uma palavra quebrada na coluna estreita
  if (!marker || (marker.isInitial && second.x0 - first.x1 > 3 * first.size)) return row
  const pieces = [...first.pieces, { ...second.pieces[0], space: true }, ...second.pieces.slice(1)]
  return { ...row, segments: [{ ...second, x0: first.x0, pieces }, ...others] }
}

/** Prepara as linhas de uma região: limites, marcadores e amostras do espaçamento entre linhas. */
export function prepareRegion(region, page, context) {
  const segments = region.items.filter(({ pieces }) => pieces)
  region.rows = groupRows(segments)
  const blocks = region.items.filter(({ kind }) => kind === 'image' || kind === 'table')
  const size = median(segments.map((segment) => segment.size))
  const horizontals = page.rules.filter(
    (rule) => rule.horizontal && rule.at > region.rows[0]?.top - 40 && rule.at < region.rows.at(-1)?.bottom + 40
  )
  region.dots = page.dots
  region.bars = page.bars || []
  region.tables = region.cell
    ? []
    : findAlignedTables(
        region.rows.map(joinLooseMarker),
        { horizontals, boxes: page.boxes }
      )
  for (const { table } of region.tables) {
    for (const { cells } of table.rows) {
      for (const { col, items } of cells) {
        const column = (table.columns[col].region ??= { x0: table.columns[col][0], x1: -Infinity, cell: true })
        for (const item of items) {
          column.x1 = Math.max(column.x1, item.x1)
          item.region = column
        }
      }
    }
  }
  const inTable = (index) => region.tables.some(({ from, to }) => index >= from && index <= to)
  region.lines = region.rows
    .filter((_, i) => !inTable(i))
    .map(({ segments: own }) => {
      const line = makeLine(own)
      line.marker = readMarker(line, page.dots)
      if (line.marker?.skip) line.x0 = line.pieces[line.marker.skip].x0
      const [first, second] = line.pieces
      line.noteMark = Boolean(second) && NOTE_MARK.test(first.text) && (first.marks.sup || first.size < 0.8 * line.size)
      // Ao lado de uma figura, a linha termina antes dela
      const beside = blocks.filter((block) => block.x0 > line.x1 - 2 && overlap(block.top, block.bottom, line.top, line.bottom) > 0)
      line.limit = Math.min(region.x1, ...beside.map((block) => block.x0 - 0.5 * size))
      for (const segment of own) Object.assign(segment, { limit: line.limit, region })
      return line
    })
  region.lines.slice(1).forEach((line, i) => {
    const previous = region.lines[i]
    const pitch = line.y - previous.y
    if (Math.abs(line.size - previous.size) > 0.05 * line.size || pitch > 3.2 * line.size || line.marker || line.mono) return
    if (isFull(previous, line)) context.addPitch(line.size, pitch)
  })
}

/** Espaçamento normal entre as linhas de um parágrafo, por tamanho de letra. */
export class Pitches {
  samples = new Map()
  limits = new Map()

  addPitch(size, pitch) {
    const key = Math.round(size * 2)
    if (!this.samples.has(key)) this.samples.set(key, [])
    this.samples.get(key).push(pitch)
  }

  /** Distância máxima entre duas linhas do mesmo parágrafo. Só pode ser pedida depois da última amostra. */
  limit(size) {
    const key = Math.round(size * 2)
    if (!this.limits.has(key)) this.limits.set(key, this.measure(size))
    return this.limits.get(key)
  }

  measure(size) {
    const samples = this.samples.get(Math.round(size * 2)) || []
    if (samples.length > 2) return median(samples) * 1.18 + 0.3
    const ratios = [...this.samples].flatMap(([key, pitches]) => pitches.map((pitch) => (2 * pitch) / key))
    return size * (ratios.length > 2 ? Math.max(1.4, median(ratios) * 1.15) : 1.55)
  }
}

/* ── Parágrafos ── */

const startsBold = ({ pieces, marker }) => Boolean(pieces[marker?.skip || 0]?.marks.bold)
const endsBold = ({ pieces }) => Boolean(pieces.at(-1).marks.bold)

const continuesList = (a, b) => a && b && a.type === b.type && (a.readings ? isNextNumber(a.readings, b.readings) : a.symbol === b.symbol)

/** No meio de uma frase, "3)" ou "-" no começo da linha é só texto que quebrou ali. */
function isListStart({ marker }, next, first, isMidSentence) {
  if (!marker.weak || continuesList(first.marker, marker) || continuesList(marker, next?.marker)) return true
  // À esquerda do marcador do item atual, é a volta a uma lista de fora
  return !isMidSentence && (!marker.isInitial || first.marker?.x0 - marker.x0 > 3)
}

/** Como a linha `b` continua a linha `a`: 'join', 'break' (quebra de linha proposital) ou 'new' (outro parágrafo). */
function relation(a, b, next, paragraph, area, context) {
  const { size } = a
  const gap = b.y - a.y
  const full = isFull(a, b)
  const text = piecesText(a.pieces)
  const isMidSentence = full && !SENTENCE_END.test(text) && /^[\p{Ll}\p{N}(]/u.test(b.pieces[0].text)
  // Um expoente ou uma fórmula pode afastar as linhas no meio do parágrafo
  if (gap > context.limit(size) * (isMidSentence ? 1.4 : 1) || Math.abs(b.size - size) > 0.06 * size) return 'new'
  if ((b.marker && isListStart(b, next, paragraph[0], full && !SENTENCE_END.test(text))) || b.noteMark || /[.·_…]{4,}/.test(text)) return 'new'
  if (!full && ((a.bold && !startsBold(b)) || (b.bold && !endsBold(a)))) return 'new'
  const short = () => {
    if (SENTENCE_END.test(text)) return 'new'
    if (CONNECTOR.test(text)) return 'join'
    return /^\p{Ll}/u.test(b.pieces[0].text) ? 'join' : 'break'
  }
  const shift = (b.marker?.x0 ?? b.x0) - a.x0
  const tolerance = 0.6 * size
  if (Math.abs(shift) <= tolerance) return full ? 'join' : short()
  const isCentered = Math.abs(center(a) - center(b)) < 0.3 * size && Math.max(a.x0, b.x0) > area.x0 + size
  const isRight = Math.abs(a.x1 - b.x1) < 1 && Math.min(a.x0, b.x0) > area.x0 + 3 * size
  if (isCentered || isRight) return full ? 'join' : short()
  if (shift > 0) {
    if (!full) return 'new'
    // Recuo na segunda linha é recuo pendente se a terceira também o tem; senão começa outro parágrafo
    if (next && next.y - b.y < context.limit(size) && Math.abs(next.x0 - b.x0) <= tolerance) return 'join'
    return paragraph.length === 1 && !next ? 'join' : 'new'
  }
  if (paragraph.length > 1) return 'new'
  return full ? 'join' : short()
}

function alignment(lines, area, cell) {
  const { size } = lines[0]
  const left = lines.map(({ x0 }) => x0 - area.x0)
  const right = lines.map(({ x1 }) => area.x1 - x1)
  if (lines.every((_, i) => Math.abs(left[i] - right[i]) < Math.max(3, 0.35 * size)) && Math.min(...left) > 1.2 * size) {
    return 'center'
  }
  if (cell) return undefined
  if (Math.max(...right.map(Math.abs)) < 2 && Math.min(...left) > Math.max(4 * size, 0.2 * (area.x1 - area.x0))) return 'right'
  const isJustified =
    lines.length > 2 && right.slice(0, -1).every((gap) => Math.abs(gap - right[0]) < 1) && left.slice(2).every((gap) => Math.abs(gap - left[1]) < 1)
  return isJustified ? 'justify' : undefined
}

/** Linhas de código: recupera o recuo e as linhas em branco pela posição. */
export function codeText(lines) {
  const width = median(lines.flatMap(({ pieces }) => pieces.map(({ x0, x1, text }) => (x1 - x0) / [...text].length))) || 1
  const start = Math.min(...lines.map(({ pieces }) => pieces[0].x0))
  // Entre páginas a diferença é negativa
  const pitch = Math.min(...lines.slice(1).map((line, i) => line.y - lines[i].y).filter((gap) => gap > 0))
  return lines
    .map((line, i) => {
      const blank = i ? Math.min(3, Math.round((line.y - lines[i - 1].y) / pitch) - 1) : 0
      let column = 0
      let text = '\n'.repeat(Math.max(0, blank))
      for (const piece of line.pieces) {
        const target = Math.round((piece.x0 - start) / width)
        const spaces = piece.space || !column ? Math.max(column ? 1 : 0, target - column) : 0
        text += ' '.repeat(spaces) + piece.text
        column += spaces + [...piece.text].length
      }
      return text
    })
    .join('\n')
}

export const draftText = (lines, breaks, area, cell) => ({
  type: 'text',
  lines,
  breaks,
  marker: lines[0].marker,
  align: alignment(lines, area, cell),
  size: lines[0].size,
  bold: lines.every(({ bold }) => bold),
  x0: lines[0].marker ? lines[0].marker.x0 : lines[0].x0,
  textX0: lines[0].x0,
  area,
  top: lines[0].top,
  bottom: lines.at(-1).bottom,
})

export const draftCode = (lines, area) => ({
  type: 'code', lines, text: codeText(lines), size: lines[0].size, x0: lines[0].x0, textX0: lines[0].x0, area,
  top: lines[0].top, bottom: lines.at(-1).bottom,
})

/** Citações com um fio à esquerda. */
function markQuotes(blocks, bars) {
  for (const { at, from, to } of bars) {
    const quoted = blocks.filter(
      (block) =>
        block.type === 'text' && at < block.x0 - 2 && at > block.x0 - 3 * block.size &&
        from < block.top + 0.4 * block.size && to > block.bottom - 0.4 * block.size
    )
    if (!quoted.length) continue
    const { size, top } = quoted[0]
    const fits = to - from > 1.25 * size && from > top - 2.5 * size && to < quoted.at(-1).bottom + 2.5 * size
    if (fits) for (const block of quoted) block.quote = true
  }
}

/** Agrupa linhas em parágrafos e trechos de código. */
export function groupParagraphs(lines, area, context, { cell = false } = {}) {
  const blocks = []
  for (let i = 0; i < lines.length; ) {
    if (lines[i].mono) {
      let end = i + 1
      while (end < lines.length && lines[end].mono && lines[end].y - lines[end - 1].y < 3.2 * lines[i].size) end++
      const own = lines.slice(i, end)
      if (own.length > 1) {
        blocks.push(draftCode(own, area))
        i = end
        continue
      }
    }
    const paragraph = [lines[i]]
    const breaks = new Set()
    let k = i + 1
    for (; k < lines.length; k++) {
      const how = lines[k].mono && lines[k + 1]?.mono ? 'new' : relation(lines[k - 1], lines[k], lines[k + 1], paragraph, area, context)
      if (how === 'new') break
      if (how === 'break') breaks.add(paragraph.length - 1)
      if (lines[k].marker) Object.assign(lines[k], { x0: lines[k].marker.x0, marker: null })
      paragraph.push(lines[k])
    }
    blocks.push(draftText(paragraph, breaks, area, cell))
    i = k
  }
  return blocks
}

/** Blocos provisórios de uma região já preparada, com imagens e tabelas intercaladas pela altura. */
export function layoutRegion(region, context) {
  const { lines, tables, items, x0, x1, cell, dots } = region
  const area = { x0, x1 }
  // Uma tabela no meio das linhas separa os parágrafos
  const cuts = tables.map(({ table }) => table.top).sort((a, b) => a - b)
  const groups = [...cuts, Infinity].map((cut, i) => lines.filter((line) => line.y < cut && line.y >= (cuts[i - 1] ?? -Infinity)))
  const blocks = groups.flatMap((group) => groupParagraphs(group, area, context, { cell }))
  markQuotes(blocks, region.bars)
  const inserted = [
    ...items.filter(({ kind, top }) => kind && !(kind === 'rule' && tables.some(({ table }) => top > table.top - 12 && top < table.bottom + 12))),
    ...tables.map(({ table }) => ({ ...table, dots })),
  ].sort((a, b) => a.top - b.top || a.x0 - b.x0)
  for (const item of inserted) {
    const block = { ...item, type: item.kind, textX0: item.x0, area }
    const at = blocks.findIndex((other) => other.top >= item.top - 2)
    if (at < 0) blocks.push(block)
    else blocks.splice(at, 0, block)
  }
  return blocks
}
