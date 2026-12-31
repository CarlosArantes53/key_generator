import { codeText } from './pdfLayout'
import { romanValue } from './pdfMarkers'
import { groupRows } from './pdfTables'
import { median, piecesText } from './pdfText'

/*
 * O que só dá para decidir olhando o documento inteiro: cabeçalhos e rodapés repetidos, tamanho do
 * texto normal, títulos, notas de rodapé e parágrafos que continuam na página seguinte.
 */

const NUMERAL = /\d+|(?<![\p{L}\p{N}])[ivxl]+(?![\p{L}\p{N}])/giu
const numeralValue = (text) => (/\d/.test(text) ? Number(text) : romanValue(text))

const share = (values) => {
  const counts = new Map()
  for (const value of values) counts.set(value, (counts.get(value) || 0) + 1)
  return Math.max(...counts.values()) / values.length
}

/* ── Cabeçalhos e rodapés ── */

/** Os números do texto são os mesmos em todas as páginas ou acompanham o número delas? */
const numbersFollowPages = (entries) =>
  entries[0].numbers.every(
    (_, k) => share(entries.map(({ numbers, page }) => numbers[k] - page)) >= 0.75 || share(entries.map(({ numbers }) => numbers[k])) >= 0.75
  )

const repeatsEnough = (count, total) => count >= 3 || (count === 2 && total <= 4)

/**
 * Tira o texto que se repete no alto e no pé das páginas, como títulos correntes e números de página.
 * Cada página é { index, height, segments }.
 */
export function dropRepeatedLines(pages) {
  const groups = new Map()
  for (const page of pages) {
    const rows = groupRows(page.segments)
    const zones = [
      ['top', rows.slice(0, 4).filter((row) => row.y < 0.17 * page.height)],
      ['bottom', rows.slice(-4).reverse().filter((row) => row.y > 0.83 * page.height)],
    ]
    page.margins = zones.map(([zone, candidates]) => {
      candidates.forEach((row, depth) => {
        const text = piecesText(row.segments.flatMap(({ pieces }, i) => (i ? [{ ...pieces[0], space: true }, ...pieces.slice(1)] : pieces)))
        const y = zone === 'top' ? row.y : page.height - row.y
        row.entry = { page: page.index, numbers: (text.match(NUMERAL) || []).map(numeralValue), text, y, row, depth }
        const pattern = `${zone}|${text.toLowerCase().replace(NUMERAL, '#').replace(/\s+/g, ' ')}`
        if (!groups.has(pattern)) groups.set(pattern, [])
        groups.get(pattern).push(row.entry)
      })
      return candidates
    })
  }

  const markRepeated = (entries) => {
    // Mesma altura em todas as páginas, com alguma folga
    const y = median(entries.map((entry) => entry.y))
    const level = entries.filter((entry) => Math.abs(entry.y - y) < 5)
    if (!repeatsEnough(new Set(level.map(({ page }) => page)).size, pages.length)) return false
    if (!numbersFollowPages(level)) return false
    level.forEach((entry, i) => {
      entry.repeated = true
      entry.first = !i
    })
    return true
  }
  for (const entries of groups.values()) {
    if (markRepeated(entries)) continue
    const exact = Map.groupBy(entries, ({ text }) => text)
    if (exact.size > 1) for (const same of exact.values()) markRepeated(same)
  }

  for (const page of pages) {
    const dropped = new Set()
    for (const candidates of page.margins) {
      // De fora para dentro: uma linha só é cabeçalho se tudo antes dela também for
      for (let i = 0; i < candidates.length && candidates[i].entry.repeated; i++) {
        const row = candidates[i]
        const next = candidates[i + 1]
        // Cabeçalho de uma tabela que ocupa todas as páginas: fica o da primeira
        if (row.entry.first && row.segments.length > 1 && next?.segments.length > 1 && !next.entry.repeated) break
        for (const segment of row.segments) dropped.add(segment)
      }
    }
    delete page.margins
    page.segments = page.segments.filter((segment) => !dropped.has(segment))
  }
}

/** Tira imagens que se repetem no mesmo lugar em várias páginas: logotipos e fundos. */
export function dropRepeatedImages(pages) {
  const places = new Map()
  const placeOf = ({ key, x0, top }) => `${key}|${Math.round(x0 / 6)}|${Math.round(top / 6)}`
  for (const page of pages) {
    for (const place of new Set(page.images.filter(({ key }) => key).map(placeOf))) places.set(place, (places.get(place) || 0) + 1)
  }
  for (const page of pages) {
    page.images = page.images.filter((image) => {
      const count = image.key ? places.get(placeOf(image)) : 1
      return count < 3 || count < 0.4 * pages.length
    })
  }
}

/* ── Títulos ── */

/** Tamanho do texto corrido e proporção de texto em negrito e em fonte de máquina de escrever. */
export function measureText(pages) {
  const sizes = new Map()
  const totals = { all: 0, bold: 0, code: 0 }
  for (const { segments } of pages) {
    for (const { pieces } of segments) {
      for (const { text, size, marks } of pieces) {
        const key = Math.round(size * 2) / 2
        sizes.set(key, (sizes.get(key) || 0) + text.length)
        totals.all += text.length
        if (marks.bold) totals.bold += text.length
        if (marks.code) totals.code += text.length
      }
    }
  }
  const body = [...sizes].sort((a, b) => b[1] - a[1])[0]?.[0] || 10
  return { body, boldShare: totals.bold / (totals.all || 1), codeShare: totals.code / (totals.all || 1) }
}

const blockText = ({ lines }) => lines.map(({ pieces }) => piecesText(pieces)).join(' ')
const normalize = (text) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')

/** Tamanho do texto corrido, sem contar tabelas e código, e os tamanhos maiores que também são de texto corrido. */
function textSizes(blocks, fallback) {
  const sizes = new Map()
  let total = 0
  for (const block of blocks) {
    if (block.type !== 'text' || block.turned) continue
    const { length } = blockText(block)
    const key = Math.round(block.size * 2) / 2
    const entry = sizes.get(key) || { letters: 0, count: 0 }
    sizes.set(key, { letters: entry.letters + length, count: entry.count + 1 })
    total += length
  }
  const [body] = [...sizes].sort((a, b) => b[1].letters - a[1].letters)[0] || [fallback]
  const isRunning = (size) => {
    const { letters, count } = sizes.get(Math.round(size * 2) / 2)
    return letters > 100 * count && (count > 2 || letters > 0.15 * total)
  }
  return { body: total > 300 ? body : fallback, isRunning }
}

/** Define `heading` (1 a 6) nos blocos que são títulos, pelo tamanho, pelo negrito e pelos marcadores do PDF. */
export function classifyHeadings(blocks, measures, outline) {
  const { boldShare } = measures
  const { body, isRunning } = textSizes(blocks, measures.body)
  const candidates = []
  const hasMarked = blocks.some(({ tagged, heading }) => tagged && heading)
  blocks.forEach((block, i) => {
    if (block.type !== 'text' || block.heading || block.turned || (block.marker && block.marker.type !== 'number')) return
    const text = blockText(block)
    const letters = text.match(/\p{L}/gu)?.length || 0
    if (letters < 2 || text.length > 250 || block.lines.length > 5) return
    const entry = outline.find((item) => item.page === block.page && normalize(item.title) === normalize(text))
    // Se o PDF já marca os títulos, só falta o que é grande demais para ser texto comum (como o título do Word)
    const isMarked = block.tagged && hasMarked
    const isLarge = !isRunning(block.size) && block.size >= (isMarked ? body * 1.4 : Math.max(body * 1.12, body + 1))
    const next = blocks[i + 1]
    const isBold =
      !isMarked && block.bold && boldShare < 0.4 && block.size >= body * 0.95 && block.lines.length < 3 && text.length < 160 &&
      !/[.,;]$/.test(text.replace(/^[\d.]+\s/, '')) && Boolean(next) && next.type !== 'rule'
    if (!entry && !isLarge && !isBold) return
    const depth = /^(\d+(?:\.\d+)*)\.?\s+\p{L}/u.exec(text)?.[1].split('.').length || 1
    candidates.push({ block, entry, depth, large: isLarge, size: isLarge || entry ? block.size : body, bold: block.bold })
  })

  // Estilos do maior para o menor; tamanhos quase iguais são o mesmo
  const sizes = []
  for (const size of candidates.map((candidate) => candidate.size).sort((a, b) => b - a)) {
    if (!sizes.length || size < sizes.at(-1) * 0.95) sizes.push(size)
  }
  const styleOf = ({ size, depth }) => sizes.findLastIndex((other) => size <= other * 1.0001) * 10 + Math.min(depth, 9)
  const styles = [...new Set(candidates.map(styleOf))].sort((a, b) => a - b)

  // Os marcadores (sumário do PDF) dizem o nível verdadeiro de cada estilo
  const known = new Map()
  for (const [style, own] of Map.groupBy(candidates.filter(({ entry }) => entry), styleOf)) {
    known.set(style, median(own.map(({ entry }) => entry.depth)))
  }
  let level = 0
  const levels = new Map()
  for (const style of styles) {
    level = known.has(style) ? Math.max(known.get(style), 1) : level + 1
    levels.set(style, Math.min(6, level))
  }
  for (const candidate of candidates) candidate.block.heading = candidate.entry?.depth ?? levels.get(styleOf(candidate))
}

/* ── Notas de rodapé ── */

/** Linhas de texto de um bloco provisório, inclusive as de listas e tabelas. */
function linesOf(block) {
  if (block.lines) return block.lines
  if (block.items) return block.items.flatMap((item) => item.blocks.flatMap(linesOf))
  return (block.rows || []).flatMap(({ cells }) =>
    cells.flatMap(({ drafts, items }) => (drafts ? drafts.flatMap(linesOf) : items.flatMap((item) => (item.pieces ? [item] : linesOf(item)))))
  )
}

const BACKLINK = /^(↩|↵|↑|⏎)\ufe0e?$/
// "m²" e "x²" não são chamadas de nota
const POWER = /(^|[^\p{L}])([kcdm]?m|[a-z])$/iu

/** Números e sinais sobrescritos que podem chamar uma nota. */
const noteCalls = (blocks) =>
  blocks.flatMap((block) =>
    linesOf(block).flatMap(({ pieces }, i) =>
      pieces.flatMap((piece, k) =>
        piece.marks.sup && (k || i) && /^(\d{1,3}|[*†‡§]+)$/.test(piece.text) && !(k && !piece.space && !piece.marks.link && POWER.test(pieces[k - 1].text))
          ? [{ piece, block }]
          : []
      )
    )
  )

function endsWithBacklink({ type, lines }) {
  const pieces = type === 'text' ? lines.at(-1).pieces : []
  return pieces.length > 1 && BACKLINK.test(pieces.at(-1).text)
}

/** Lista numerada de um PDF marcado em que todos os itens são citados no texto e têm um link de volta. */
const isNoteList = ({ type, ordered, items, start }, calls) =>
  type === 'list' && ordered &&
  items.every(
    (item, i) => item.blocks[0]?.type === 'text' && endsWithBacklink(item.blocks.at(-1)) && calls.some(({ piece }) => piece.text === String(start + i))
  )

const noteItems = ({ items, start, region, page }) =>
  items.flatMap((item, i) =>
    item.blocks.map((block, k) => ({ page, ...block, region, ...(k ? { noteText: 'more' } : { noteNumber: String(start + i) }) }))
  )

const hasBacklink = (block) => Boolean(block.noteNumber) || endsWithBacklink(block)

/** Linhas da nota, sem o número que a abre nem o link de volta. */
function noteLines(block) {
  return block.lines
    .map((line, i) => {
      const from = i || block.noteNumber ? 0 : 1
      const isLast = i === block.lines.length - 1
      return { ...line, pieces: line.pieces.slice(from, isLast && endsWithBacklink(block) ? -1 : undefined), ...(!i && { marker: null }) }
    })
    .filter(({ pieces }) => pieces.length)
}

/**
 * Separa as notas do pé de cada página, em letra menor e começando pelo número citado no texto,
 * e as do fim do documento que têm um link de volta (↩).
 */
export function extractNotes(blocks, body) {
  const notes = {}
  const rest = []
  const allCalls = noteCalls(blocks)
  const flat = blocks.flatMap((block) => (isNoteList(block, allCalls) ? noteItems(block) : [block]))
  for (const own of Map.groupBy(flat, ({ page }) => page).values()) {
    const pageCalls = noteCalls(own)
    const isSmall = (block) => block?.type === 'text' && (block.size < 0.95 * body || block.noteText || hasBacklink(block))
    const continuesNote = (block, region) => isSmall(block) && block.noteText !== 'first' && block.region === region
    let current = null
    own.forEach((block, i) => {
      const isText = block.type === 'text'
      const calls = isText && hasBacklink(block) ? allCalls : pageCalls
      const first = block.lines?.[0].pieces[0]
      const mark = block.noteNumber || first?.text.replace(/[.)]$/, '')
      const call =
        isText && !block.heading && (isSmall(block) || first.marks.sup) &&
        calls.find(({ piece, block: from }) => !piece.note && piece.text === mark && flat.indexOf(from) < flat.indexOf(block))
      const lines = call && noteLines(block)
      // Um número sozinho, sem texto nele nem depois, não é uma nota
      if (call && (lines.length || continuesNote(own[i + 1], block.region))) {
        const id = `p${block.page}-${mark}`
        call.piece.note = id
        if (rest.at(-1)?.type === 'rule') rest.pop() // o fio que separa as notas do texto
        current = { blocks: lines.length ? [{ ...block, lines, marker: null }] : [], region: block.region }
        notes[id] = current.blocks
      } else if (current && continuesNote(block, current.region)) {
        if (endsWithBacklink(block)) block.lines.at(-1).pieces.pop()
        current.blocks.push(block)
      } else {
        current = null
        rest.push(block)
      }
    })
  }
  return { notes, blocks: rest }
}

/* ── Continuação entre colunas e páginas ── */

const cellText = ({ items }) => items.map(({ pieces }) => (pieces ? piecesText(pieces) : '')).join(' ')
const rowText = ({ cells }) => cells.map(cellText).join('|')

function continuesTable(a, b) {
  if (a.type !== 'table' || b.type !== 'table' || a.page === b.page || a.columns?.length !== b.columns?.length || !a.columns) return false
  const shift = a.x0 - b.x0
  return a.columns.every(([from], c) => Math.abs(from - b.columns[c][0] - shift) < 8)
}

function continuesParagraph(a, b) {
  if (a.type !== 'text' || b.type !== 'text' || a.heading || b.heading || b.marker) return false
  if (Math.abs(a.size - b.size) > 0.05 * a.size || a.align === 'center' || b.align === 'center') return false
  const last = a.lines.at(-1)
  const text = piecesText(last.pieces)
  if (/[\p{L}\p{N}][-\u2010]$/u.test(text)) return true
  if (/[.!?:;…]["”’»)\]]*$/.test(text)) return false
  const isFull = last.x1 > last.limit - 0.2 * (last.limit - a.area.x0)
  return isFull || /^\p{Ll}/u.test(piecesText(b.lines[0].pieces))
}

const isCode = ({ type, lines, heading }) => type === 'code' || (type === 'text' && !heading && lines.every(({ mono }) => mono))

const joinAnchors = (a, b) => (a.anchors || b.anchors ? { anchors: [...(a.anchors || []), ...(b.anchors || [])] } : {})

/**
 * Emenda parágrafos, tabelas e trechos de código cortados pela mudança de coluna ou de página.
 * `endsEarly(página)` diz se a página acabou antes do fim, sinal de quebra proposital.
 */
export function joinRegions(blocks, endsEarly) {
  const out = []
  for (const block of blocks) {
    const last = out.at(-1)
    if (last && last.region !== block.region) {
      if (isCode(last) && isCode(block) && (last.type === 'code' || block.type === 'code')) {
        const lines = [...last.lines, ...block.lines]
        out[out.length - 1] = { ...last, type: 'code', lines, text: codeText(lines), page: block.page, region: block.region }
        continue
      }
      if (continuesTable(last, block)) {
        const repeated = block.rows.findIndex((row, i) => !last.rows[i] || rowText(row) !== rowText(last.rows[i]))
        const rows = [...last.rows, ...block.rows.slice(Math.max(0, repeated))]
        out[out.length - 1] = { ...last, rows, page: block.page, region: block.region, ...joinAnchors(last, block) }
        continue
      }
      if (continuesParagraph(last, block)) {
        const breaks = new Set([...last.breaks, ...[...block.breaks].map((line) => line + last.lines.length)])
        out[out.length - 1] = { ...last, lines: [...last.lines, ...block.lines], breaks, page: block.page, region: block.region, ...joinAnchors(last, block) }
        continue
      }
      if (block.page > last.page && endsEarly(last.page)) out.push({ type: 'pagebreak', page: block.page, x0: 0, area: { x0: 0 } })
    }
    out.push(block)
  }
  return out
}
