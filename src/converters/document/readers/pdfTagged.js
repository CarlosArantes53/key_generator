import { draftCode, draftText, groupParagraphs, isFull, makeLine, readMarker } from './pdfLayout'
import { CHECKBOX, findReading, firstReading, readNumber } from './pdfMarkers'
import { piecesText } from './pdfText'

/*
 * PDFs marcados ("acessíveis") trazem a árvore de estrutura do documento original: títulos, listas,
 * tabelas… Aqui ela vira os mesmos blocos provisórios de pdfLayout.js, mais listas já aninhadas
 *   { type: 'list', ordered, format, start, items: [{ blocks, checked }] }
 */

const HEADING = /^H([1-6])$/
const BLOCKS = new Set(['P', 'H', 'Title', 'L', 'Table', 'BlockQuote', 'Figure', 'Note', 'FENote', 'TOCI', 'Caption'])
const INLINE = new Set(['Span', 'Quote', 'Em', 'Strong', 'Sub', 'Link', 'Reference', 'BibEntry', 'Annot', 'Lbl', 'Ruby', 'Warichu', 'Form'])
// Destes, o pdf.js devolve todos os filhos em cada página, mesmo os que estão em outra
const WHOLE = new Set(['L', 'LI', 'LBody', 'Table', 'THead', 'TBody', 'TFoot', 'TR'])

const isElement = (node) => Boolean(node.role)
const isBlockRole = (role) => BLOCKS.has(role) || HEADING.test(role)
const elementsOf = (node) => node.children.filter(isElement)

const hasContent = (node) => (isElement(node) ? node.children.some(hasContent) : node.mc !== undefined)

/** Árvore de uma página, com as folhas trocadas por { mc, page }. */
export function readTree(node, page) {
  if (!node) return null
  const children = []
  for (const child of node.children) {
    if (child.type === 'content') children.push({ mc: Number(/_mc(\d+)$/.exec(child.id)?.[1]), page })
    else if (child.role) children.push(readTree(child, page))
  }
  return { role: node.role, alt: node.alt, colSpan: node.colSpan, rowSpan: node.rowSpan, children }
}

/* ── União das páginas ── */

function isHeader(node) {
  const cells = elementsOf(node).filter(({ role }) => role !== 'Artifact')
  return node.role === 'THead' || (node.role === 'TR' && cells.length > 0 && cells.every(({ role }) => role === 'TH'))
}

/** O cabeçalho da tabela é repetido em cada página, com as mesmas marcas. */
const isRepeated = (a, b) => isHeader(a) && hasContent(a) && hasContent(b)

/** Mesma lista ou tabela em duas páginas: os itens de uma terminam onde começam os da outra. */
function isContinued(a, b) {
  if (a.role !== b.role || !WHOLE.has(a.role)) return false
  const [before, after] = [elementsOf(a), elementsOf(b)]
  if (before.length !== after.length || before.some(({ role }, i) => role !== after[i].role)) return false
  const last = before.findLastIndex(hasContent)
  const first = after.findIndex((node, i) => hasContent(node) && !isRepeated(before[i], node))
  if (last < 0 || first < 0) return false
  if (last !== first) return last < first
  // O corte foi dentro de um item, de uma linha ou de uma seção da tabela
  return ['LI', 'TR'].includes(before[last].role) || isContinued(before[last], after[first])
}

function mergeWhole(a, b) {
  const rest = elementsOf(b)
  const children = a.children.map((child) => {
    if (!isElement(child)) return child
    const twin = rest.shift()
    if (!twin) return child
    if (isRepeated(child, twin)) return { ...child, children: [...child.children, { role: 'Artifact', children: twin.children }] }
    return WHOLE.has(child.role) ? mergeWhole(child, twin) : { ...child, children: joinChildren(child.children, twin.children) }
  })
  return { ...a, children: [...children, ...b.children.filter((child) => !isElement(child)), ...rest] }
}

function joinChildren(before, after) {
  const a = before.at(-1)
  const b = after[0]
  if (a && b && isElement(a) && isElement(b)) {
    if (isContinued(a, b)) return [...before.slice(0, -1), mergeWhole(a, b), ...after.slice(1)]
    const isContainer = (node) => !isBlockRole(node.role) && !INLINE.has(node.role) && !WHOLE.has(node.role) && node.role !== 'Code'
    if (isContainer(a) && isContainer(b) && elementsOf(a).length && elementsOf(b).length) {
      return [...before.slice(0, -1), { ...a, children: joinChildren(a.children, b.children) }, ...after.slice(1)]
    }
  }
  return [...before, ...after]
}

export const mergeTrees = (trees) => trees.reduce((a, b) => ({ ...a, children: joinChildren(a.children, b.children) }))

/* ── Da árvore aos blocos ── */

export const leavesOf = (node, skip) =>
  isElement(node) ? (skip?.(node) ? [] : node.children.flatMap((child) => leavesOf(child, skip))) : [node]

const isNote = ({ role }) => role === 'Note' || role === 'FENote'
const hasBlocks = (node) => isElement(node) && (isBlockRole(node.role) || node.children.some(hasBlocks))

/** Dá acesso ao conteúdo das páginas pelo MCID e anota o que já foi usado. */
export class TaggedPages {
  used = new Set()
  segments = new Map() // `página:mc` → segmentos, na ordem em que foram desenhados
  images = new Map()

  constructor(pages) {
    for (const page of pages) {
      const { index } = page
      for (const segment of [...page.segments].sort((a, b) => a.order - b.order)) {
        segment.page = index
        for (const { mc } of segment.pieces) this.add(this.segments, index, mc, segment)
      }
      for (const image of page.images) {
        image.page = index
        this.add(this.images, index, image.mc, image)
      }
    }
  }

  add(map, page, mc, value) {
    if (mc === null || mc === undefined) return
    const key = `${page}:${mc}`
    const list = map.get(key)
    if (!list) map.set(key, [value])
    else if (list.at(-1) !== value) list.push(value)
  }

  /** Linhas de texto e imagens das folhas dadas. */
  collect(leaves) {
    const keys = new Set(leaves.map(({ page, mc }) => `${page}:${mc}`))
    const segments = new Set()
    const images = []
    for (const key of keys) {
      this.used.add(key)
      for (const segment of this.segments.get(key) || []) segments.add(segment)
      images.push(...(this.images.get(key) || []))
    }
    const parts = [...segments].map((segment) => {
      const pieces = segment.pieces.filter(({ mc }) => keys.has(`${segment.page}:${mc}`))
      if (pieces.length === segment.pieces.length) return segment
      return { ...segment, pieces, x0: Math.min(...pieces.map(({ x0 }) => x0)), x1: Math.max(...pieces.map(({ x1 }) => x1)) }
    })
    const lines = []
    for (const part of parts) {
      const last = lines.at(-1)?.at(-1)
      if (last && last.page === part.page && Math.abs(last.y - part.y) < 0.3 * last.size && part.x0 > last.x1 - 1) lines.at(-1).push(part)
      else lines.push([part])
    }
    return { lines: lines.map(toLine), images }
  }
}

function toLine(segments) {
  const line = makeLine(segments)
  const { page, region = line, limit = region.x1 } = segments.at(-1)
  return Object.assign(line, { page, region, limit: Math.max(limit, line.x1) })
}

const positioned = (block, { page, region }) => ({ ...block, page, area: { x0: region.x0, x1: region.x1 }, tagged: true })

const imageBlock = (image) =>
  positioned({ ...image, type: 'image', textX0: image.x0 }, { page: image.page, region: image.region || image })

/** Quebras de linha propositais: a linha acabou bem antes do fim, sem que a palavra seguinte faltasse caber. */
const forcedBreaks = (lines) =>
  new Set(lines.flatMap((line, i) => (lines[i + 1] && lines[i + 1].page === line.page && lines[i + 1].y > line.y && !isFull(line, lines[i + 1], 1.5) ? [i] : [])))

const isMono = (lines) => lines.length > 0 && lines.every(({ mono }) => mono)

export class TreeBuilder {
  constructor(content, pages, context) {
    this.content = content
    this.pages = pages
    this.context = context
  }

  text(leaves, { inList, ...extra } = {}) {
    const { lines, images } = this.content.collect(leaves)
    const blocks = []
    if (lines.length) {
      const [first] = lines
      if (!inList) first.marker = readMarker(first, [])
      if (first.marker?.skip) first.x0 = first.pieces[first.marker.skip]?.x0 ?? first.x0
      blocks.push({ ...positioned(draftText(lines, forcedBreaks(lines), first.region, first.region.cell), first), ...extra })
    }
    for (const image of images) {
      const block = imageBlock(image)
      if (lines.length && image.top < lines[0].top) blocks.unshift(block)
      else blocks.push(block)
    }
    return blocks
  }

  /** Conteúdo solto, sem marca de parágrafo: vale a posição das linhas. */
  loose(leaves, { inList } = {}) {
    if (inList) return this.text(leaves, { inList })
    const { lines, images } = this.content.collect(leaves)
    return [...this.group(lines), ...images.map(imageBlock)]
  }

  group(lines) {
    const runs = []
    for (const line of lines) {
      const run = runs.at(-1)
      if (run && run[0].page === line.page && run[0].region === line.region && line.y > run.at(-1).y) run.push(line)
      else runs.push([line])
    }
    return runs.flatMap((run) => {
      const [first] = run
      for (const line of run) line.marker = readMarker(line, this.pages[line.page].dots)
      return groupParagraphs(run, first.region, this.context.pitches, { cell: first.region.cell }).map((block) => positioned(block, first))
    })
  }

  /** Blocos de uma sequência de filhos. O que não é bloco se junta em um parágrafo. */
  flow(children, options = {}) {
    const blocks = []
    let run = []
    const flush = () => {
      if (run.length) blocks.push(...this.loose(run.flatMap((node) => leavesOf(node)), options))
      run = []
    }
    children.forEach((child) => {
      if (!isElement(child) || (!hasBlocks(child) && (child.role !== 'Code' || this.isInlineCode(child, children)))) {
        run.push(child)
        return
      }
      flush()
      blocks.push(...this.block(child, options))
    })
    flush()
    return blocks
  }

  isInlineCode(node, siblings) {
    return siblings.some((other) => other !== node && isElement(other) && other.role !== 'Code' && !hasBlocks(other) && hasContent(other)) &&
      this.content.collect(leavesOf(node)).lines.length < 2
  }

  block(node, options) {
    const { role, children } = node
    const level = HEADING.exec(role)?.[1]
    if (level) return this.paragraph(node, { heading: Number(level) })
    if (role === 'Title') return this.paragraph(node, { heading: 1 })
    if (role === 'H') return this.paragraph(node, { heading: Math.min(6, Math.max(1, options.depth || 1)) })
    if (['P', 'TOCI', 'Caption'].includes(role)) return this.paragraph(node, options)
    if (isNote(node)) return this.paragraph(node, {}).map((block, i) => ({ ...block, noteText: i ? 'more' : 'first' }))
    if (role === 'L') return this.list(node, options)
    if (role === 'Table') return this.table(node, options)
    if (role === 'BlockQuote') return this.flow(children, {}).map((block) => ({ ...block, quote: true }))
    if (role === 'Figure') return this.figure(node, options)
    if (role === 'Code') return this.code(node, options)
    return this.flow(children, role === 'Sect' ? { ...options, depth: (options.depth || 0) + 1 } : options)
  }

  paragraph(node, extra) {
    const notes = []
    const inner = [] // listas, tabelas e figuras com legenda dentro do parágrafo
    const leaves = leavesOf(node, (child) => {
      if (child === node) return false
      if (isNote(child)) notes.push(child)
      else if (['L', 'Table', 'P'].includes(child.role) || (child.role === 'Figure' && hasBlocks({ role: '', children: child.children }))) inner.push(child)
      else {
        if (child.role === 'Figure') this.describe(child)
        return false
      }
      return true
    })
    // O número da nota e o primeiro parágrafo dela são um texto só
    if (isNote(node) && inner[0]?.role === 'P') leaves.push(...leavesOf(inner.shift()))
    return [
      ...this.text(leaves, extra),
      ...inner.flatMap((child) => this.block(child, extra)),
      ...notes.flatMap((note) => this.block(note, {})),
    ]
  }

  code(node, options) {
    const { lines } = this.content.collect(leavesOf(node))
    if (!isMono(lines)) return this.text(leavesOf(node), options)
    return [positioned(draftCode(lines, lines[0].region), lines[0])]
  }

  /** Leva a descrição da figura para as imagens dela. */
  describe(node) {
    if (!node.alt) return
    for (const { page, mc } of leavesOf(node)) {
      const key = `${page}:${mc}`
      for (const image of this.content.images.get(key) || []) image.alt = node.alt
      for (const { pieces } of this.content.segments.get(key) || []) {
        for (const piece of pieces) if (piece.image && piece.mc === mc) piece.image = { ...piece.image, alt: node.alt }
      }
    }
  }

  figure(node, options) {
    this.describe(node)
    const inner = []
    const leaves = leavesOf(node, (child) => {
      const isInner = child !== node && isBlockRole(child.role)
      if (isInner) inner.push(child)
      return isInner
    })
    const { lines, images } = this.content.collect(leaves)
    return [...images.map(imageBlock), ...this.group(lines), ...inner.flatMap((child) => this.block(child, options))]
  }

  list(node, { inList } = {}) {
    const blocks = []
    let list = null
    const entries = elementsOf(node).map((child) => (child.role === 'LI' ? this.listItem(child) : { role: child.role, body: this.flow([child], { inList: true }) }))
    entries.forEach(({ role, body, literal, readings, checked }, i) => {
      if (role || literal) {
        // Lista aninhada direto na lista: pertence ao item de cima
        if (list && role === 'L') list.items.at(-1).blocks.push(...body)
        else blocks.push(...body)
        if (literal) list = null
        return
      }
      if (!body.length && !readings) return
      const ordered = Boolean(readings)
      const continues = list?.ordered === ordered && (!ordered || findReading(readings, { format: list.format, value: list.start + list.items.length }))
      if (!continues) {
        const following = entries.slice(i + 1).find((entry) => entry.readings)?.readings
        const { format, value = 1 } = ordered ? firstReading(readings, following) : {}
        const { page, area, x0, top, bottom } = body[0] || {}
        list = { type: 'list', ordered, format, start: value, items: [], page, area, x0, top, bottom, tagged: true }
        blocks.push(list)
      }
      list.items.push({ blocks: body, checked })
      list.bottom = body.at(-1)?.bottom ?? list.bottom
    })
    return inList ? blocks : blocks.filter(({ items }) => !items || items.length)
  }

  listItem(node) {
    const label = elementsOf(node).find(({ role }) => role === 'Lbl')
    const mark = label ? this.content.collect(leavesOf(label)).lines.map(({ pieces }) => piecesText(pieces)).join('') : null
    const body = this.flow(node.children.filter((other) => other !== label), { inList: true })
    return { body, ...readItem(mark, body) }
  }

  table(node, options) {
    const captions = elementsOf(node).filter(({ role }) => role === 'Caption')
    const rowNodes = []
    const visit = (parent, isHead) => {
      for (const child of elementsOf(parent)) {
        if (child.role === 'TR') rowNodes.push({ node: child, isHead })
        else if (child.role === 'Artifact') this.content.collect(leavesOf(child))
        else if (!captions.includes(child)) visit(child, child.role === 'THead')
      }
    }
    visit(node, false)
    if (!rowNodes.length) return this.flow(node.children, options)

    const owner = rowNodes.map(() => [])
    const rows = rowNodes.map(({ node: row, isHead }, r) => {
      const cellNodes = elementsOf(row).filter(({ role }) => role === 'TH' || role === 'TD')
      for (const child of elementsOf(row)) if (child.role === 'Artifact') this.content.collect(leavesOf(child))
      const cells = cellNodes.map((cell) => {
        let col = 0
        while (owner[r][col]) col++
        const colspan = Math.min(200, cell.colSpan || 1)
        const rowspan = Math.min(rowNodes.length - r, cell.rowSpan || 1)
        for (let y = r; y < r + rowspan; y++) for (let x = col; x < col + colspan; x++) owner[y][x] = true
        const items = this.content.collect(leavesOf(cell)).lines
        return { col, colspan, rowspan, items, drafts: this.flow(cell.children, {}) }
      })
      return { cells, isHeader: isHead || (cellNodes.length > 0 && cellNodes.every(({ role }) => role === 'TH')) }
    })
    const lines = rows.flatMap(({ cells }) => cells.flatMap(({ items }) => items))
    if (!lines.length) return this.flow(node.children, options)
    let count = Math.max(...owner.map((row) => row.length))
    if (!this.gridAt(lines[0], count)) {
      // Mesclas mal marcadas deixam colunas vazias sobrando no fim
      count = Math.max(...rows.flatMap(({ cells }) => cells.filter(({ items }) => items.length).map(({ col }) => col + 1)))
      for (const row of rows) {
        row.cells = row.cells.filter(({ col }) => col < count)
        for (const cell of row.cells) cell.colspan = Math.min(cell.colspan, count - cell.col)
      }
    }
    let headerRows = rows.findIndex(({ isHeader }) => !isHeader)
    if (headerRows < 0) headerRows = rows.length > 1 ? 1 : 0
    const grid = this.gridAt(lines[0], count)
    const block = positioned(
      {
        type: 'table', rows, headerRows: headerRows || undefined, columns: grid || textColumns(rows, count), ruled: Boolean(grid),
        x0: Math.min(...lines.map(({ x0 }) => x0)), top: lines[0].top, bottom: lines.at(-1).bottom,
      },
      lines[0]
    )
    return [...captions.flatMap((child) => this.block(child, options)), block]
  }

  /** Colunas da tabela desenhada onde está a linha de texto dada. */
  gridAt({ page, y, x0 }, count) {
    return this.pages[page].tables.find(
      ({ columns, top, bottom, x0: left, x1: right }) => columns.length === count && y > top && y < bottom && x0 > left - 2 && x0 < right
    )?.columns
  }
}

/** Limites das colunas pelo texto delas, ou null se as colunas se misturam. */
function textColumns(rows, count) {
  const extents = Array.from({ length: count }, () => ({ x0: Infinity, x1: -Infinity }))
  for (const { cells } of rows) {
    for (const { col, colspan, items } of cells) {
      if (colspan > 1) continue
      for (const item of items) {
        extents[col].x0 = Math.min(extents[col].x0, item.x0)
        extents[col].x1 = Math.max(extents[col].x1, item.x1)
      }
    }
  }
  if (extents.some((extent, i) => extent.x1 < extent.x0 || (i && extent.x0 < extents[i - 1].x1 - 1))) return null
  const bounds = extents.slice(1).map((extent, i) => (extents[i].x1 + extent.x0) / 2)
  return extents.map((extent, i) => [bounds[i - 1] ?? extent.x0, bounds[i] ?? extent.x1])
}

/**
 * Lê o marcador do item, que pode vir separado (Lbl) ou no começo do texto: { readings, checked, literal }.
 *   readings: as do número, nas listas numeradas; literal: o marcador ficou escrito no texto
 */
function readItem(mark, body) {
  const first = body[0]
  const box = first?.type === 'text' && first.lines[0].pieces.length > 1 && first.lines[0].pieces[0].text
  if (CHECKBOX.test(box) && !/[\p{L}\p{N}]/u.test(mark || '')) {
    first.lines[0].pieces.shift()
    return { checked: box !== '☐' }
  }
  if (mark === null && first?.type === 'text') {
    const marker = readMarker(first.lines[0], [])
    if (!marker) return { literal: /^\(?[a-z\d.]{1,4}[).]$/i.test(first.lines[0].pieces[0].text) }
    first.lines[0].pieces = first.lines[0].pieces.slice(marker.skip)
    return { readings: marker.readings }
  }
  const text = mark?.trim() || ''
  if (CHECKBOX.test(text)) return { checked: text !== '☐' }
  if (!/[\p{L}\p{N}]/u.test(text) || text === 'o') return {}
  const digits = /^\(?(\d{1,4})[.)]?$/.exec(text)?.[1]
  const readings = digits ? [{ value: Number(digits) }] : readNumber(text)
  if (readings.length) return { readings }
  // "1.2" e "I –" não têm equivalente no modelo: ficam escritos no texto
  if (first?.type === 'text') {
    const [line] = first.lines
    line.pieces = [{ ...line.pieces[0], text, space: false, marks: {} }, { ...line.pieces[0], space: true }, ...line.pieces.slice(1)]
  }
  return { literal: true }
}

/* ── Confiança ── */

const textLength = (pieces) => pieces.reduce((sum, { text }) => sum + text.length, 0)

/**
 * A árvore só vale se cobrir quase todo o texto da página e tiver uma estrutura de verdade:
 * há geradores que marcam a página inteira como um parágrafo, ou cada linha como um.
 */
export function isTrusted(page) {
  if (!page.tree) return false
  const marked = new Set()
  let blocks = 0
  const visit = (node, inBlock) => {
    if (!isElement(node)) {
      marked.add(node.mc)
      return
    }
    const isBlock = isBlockRole(node.role) || ['LI', 'TD', 'TH', 'Code'].includes(node.role)
    if (isBlock && !inBlock && hasContent(node)) blocks++
    for (const child of node.children) visit(child, inBlock || (isBlock && !['L', 'Table', 'LI', 'BlockQuote'].includes(node.role)))
  }
  visit(page.tree, false)
  const pieces = page.segments.flatMap((segment) => segment.pieces)
  const total = textLength(pieces)
  const artifact = textLength(pieces.filter((piece) => piece.artifact))
  const covered = textLength(pieces.filter(({ mc, artifact: isArtifact }) => !isArtifact && marked.has(mc)))
  if (!total) return blocks > 0
  if (artifact > 0.3 * total && artifact > 300) return false
  return covered >= 0.9 * (total - artifact) && blocks > 0 && page.segments.length / blocks < 40
}

/** Parágrafos que continuam uns nos outros são linhas marcadas uma a uma. */
export function isFragmented(blocks) {
  const texts = blocks.filter(({ type, heading }) => type === 'text' && !heading)
  const cut = texts.filter((block, i) => {
    const next = texts[i + 1]
    if (!next || next.page !== block.page || block.lines.length > 1) return false
    return /[\p{Ll},]$/u.test(piecesText(block.lines[0].pieces)) && /^\p{Ll}/u.test(piecesText(next.lines[0].pieces))
  })
  return texts.length > 5 && cut.length > 0.25 * texts.length
}
