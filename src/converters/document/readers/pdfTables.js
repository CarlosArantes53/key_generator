import { LEADER, median, piecesText } from './pdfText'

/*
 * Tabelas pela posição: primeiro as desenhadas com fios ou fundos de célula, depois as que só têm
 * colunas alinhadas. As duas devolvem
 *   { x0, x1, top, bottom, columns: [x0, x1][], rows: [{ fill, cells: [{ x0, x1, top, bottom, colspan, rowspan, items }] }] }
 */

const TOUCH = 3

/** Agrupa valores próximos e devolve a média de cada grupo, em ordem. */
function cluster(values, tolerance) {
  const groups = []
  for (const value of [...values].sort((a, b) => a - b)) {
    const group = groups.at(-1)
    if (group && value - group.at(-1) <= tolerance) group.push(value)
    else groups.push([value])
  }
  return groups.map((group) => group.reduce((sum, value) => sum + value, 0) / group.length)
}

/** Emenda os pedaços de um mesmo fio (cada célula costuma desenhar a própria borda). */
function mergeRules(rules) {
  const merged = []
  for (const rule of [...rules].sort((a, b) => a.at - b.at || a.from - b.from)) {
    const twin = merged.findLast(
      (other) => rule.at - other.at <= 1.6 && rule.from <= other.to + TOUCH && rule.to >= other.from - TOUCH
    )
    if (twin) {
      twin.from = Math.min(twin.from, rule.from)
      twin.to = Math.max(twin.to, rule.to)
      twin.weight = Math.max(twin.weight, rule.weight)
    } else {
      merged.push({ ...rule })
    }
  }
  return merged
}

/** Grupos de fios que se tocam: cada um pode ser uma tabela. */
function connectedGrids(horizontals, verticals) {
  const parent = new Map([...horizontals, ...verticals].map((rule) => [rule, rule]))
  const rootOf = (rule) => {
    while (parent.get(rule) !== rule) rule = parent.get(rule)
    return rule
  }
  for (const h of horizontals) {
    for (const v of verticals) {
      if (v.at >= h.from - TOUCH && v.at <= h.to + TOUCH && h.at >= v.from - TOUCH && h.at <= v.to + TOUCH) {
        parent.set(rootOf(h), rootOf(v))
      }
    }
  }
  const groups = new Map()
  for (const rule of parent.keys()) {
    const root = rootOf(rule)
    if (!groups.has(root)) groups.set(root, { horizontals: [], verticals: [] })
    groups.get(root)[rule.horizontal ? 'horizontals' : 'verticals'].push(rule)
  }
  return [...groups.values()].filter((grid) => grid.horizontals.length && grid.verticals.length)
}

const covers = (rules, at, from, to) =>
  rules.some((rule) => Math.abs(rule.at - at) <= TOUCH && Math.min(rule.to, to) - Math.max(rule.from, from) >= 0.6 * (to - from))

function gridCells({ horizontals, verticals }) {
  // Tabelas abertas nos lados: a ponta dos fios fecha a grade
  const xs = cluster([...verticals.map(({ at }) => at), ...horizontals.flatMap(({ from, to }) => [from, to])], TOUCH + 1)
  const ys = cluster([...horizontals.map(({ at }) => at), ...verticals.flatMap(({ from, to }) => [from, to])], TOUCH + 1)
  const columns = xs.length - 1
  const rows = ys.length - 1
  if (columns < 2 || rows < 1 || columns > 80 || rows > 600) return null

  // Células vizinhas sem fio entre elas são uma só
  const owner = Array.from({ length: rows }, () => Array(columns).fill(null))
  const cells = []
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      if (owner[r][c]) continue
      let colspan = 1
      while (c + colspan < columns && !owner[r][c + colspan] && !covers(verticals, xs[c + colspan], ys[r], ys[r + 1])) colspan++
      let rowspan = 1
      const openBelow = (row) => {
        for (let x = c; x < c + colspan; x++) {
          if (owner[row][x] || covers(horizontals, ys[row], xs[x], xs[x + 1])) return false
          if (x > c && covers(verticals, xs[x], ys[row], ys[row + 1])) return false
        }
        return true
      }
      while (r + rowspan < rows && openBelow(r + rowspan)) rowspan++
      const cell = {
        row: r, col: c, colspan, rowspan, items: [],
        x0: xs[c], x1: xs[c + colspan], top: ys[r], bottom: ys[r + rowspan],
      }
      cells.push(cell)
      for (let y = r; y < r + rowspan; y++) for (let x = c; x < c + colspan; x++) owner[y][x] = cell
    }
  }
  const weights = ys.map((y) => Math.max(0, ...horizontals.filter(({ at }) => Math.abs(at - y) <= TOUCH).map(({ weight }) => weight)))
  return { xs, ys, cells, weights }
}

const isInside = (item, box) => {
  const x = (item.x0 + item.x1) / 2
  const y = (item.top + item.bottom) / 2
  return x > box.x0 && x < box.x1 && y > box.top && y < box.bottom
}

/** Linhas de texto (por linha de base) de um conjunto de segmentos. */
export function groupRows(segments) {
  const rows = []
  for (const segment of [...segments].sort((a, b) => a.y - b.y)) {
    const row = rows.at(-1)
    if (row && segment.y - row.y <= 0.3 * Math.min(segment.size, row.size)) {
      row.segments.push(segment)
      row.top = Math.min(row.top, segment.top)
      row.bottom = Math.max(row.bottom, segment.bottom)
    } else {
      rows.push({ y: segment.y, size: segment.size, top: segment.top, bottom: segment.bottom, segments: [segment] })
    }
  }
  for (const row of rows) row.segments.sort((a, b) => a.x0 - b.x0)
  return rows
}

/**
 * Tabelas com fio só no cabeçalho e nas colunas guardam várias linhas em cada célula da grade.
 * Se as células têm textos curtos alinhados linha a linha, cada linha de texto é uma linha da tabela.
 */
function splitOpenRow(cells) {
  if (cells.some(({ rowspan, items }) => rowspan > 1 || items.some((item) => !item.pieces))) return [cells]
  const columns = cells.map((cell) => groupRows(cell.items))
  const [first] = columns
  if (first.length < 2 || !columns.slice(1).some((rows) => rows.length > 1)) return [cells]
  const baselines = first.map(({ y }) => y)
  const aligned = columns.every((rows) =>
    rows.every(({ y, size }) => baselines.some((other) => Math.abs(other - y) < 0.3 * size))
  )
  if (!aligned) return [cells]
  // Texto que chega até a borda provavelmente só quebrou de linha dentro da célula
  let short = 0
  let total = 0
  cells.forEach((cell, c) => {
    for (const row of columns[c].slice(0, -1)) {
      total++
      if (cell.x1 - row.segments.at(-1).x1 > 0.25 * (cell.x1 - cell.x0) + row.size) short++
    }
  })
  if (short < 0.7 * total) return [cells]
  return baselines.map((y, r) => {
    const top = r ? (baselines[r - 1] + y) / 2 : cells[0].top
    const bottom = r < baselines.length - 1 ? (y + baselines[r + 1]) / 2 : cells[0].bottom
    return cells.map((cell, c) => ({
      ...cell,
      top,
      bottom,
      items: columns[c].find((row) => Math.abs(row.y - y) < 0.3 * row.size)?.segments || [],
    }))
  })
}

/** Fio mais grosso embaixo da primeira linha do que entre as outras: ela é o cabeçalho. */
function heavyHeader({ ys, weights }) {
  const usual = median(weights.slice(2, -1))
  return ys.length > 4 && weights[1] > 1.4 * usual && usual > 0 ? 1 : undefined
}

function gridToTable(grid, items, boxes) {
  const { xs, ys, cells } = grid
  const area = { x0: xs[0], x1: xs.at(-1), top: ys[0], bottom: ys.at(-1) }
  const own = items.filter((item) => isInside(item, area))
  for (const cell of cells) cell.items = own.filter((item) => isInside(item, cell))
  const filled = cells.filter((cell) => cell.items.length)
  // Grade quase toda vazia é gráfico ou enfeite
  if (filled.length < 2 || filled.length < 0.2 * cells.length) return null
  if (filled.every((cell) => cell.col === filled[0].col)) return null

  const areas = boxes
    .filter(({ color }) => color !== '#ffffff')
    .map(({ x0, y0, x1, y1, color }) => ({ x0: x0 - 1, x1: x1 + 1, top: y0 - 1, bottom: y1 + 1, color }))
  const fillOf = (cell) => areas.find((area) => isInside({ ...cell, bottom: cell.top + 6 }, area))?.color
  const rows = []
  for (let r = 0; r < ys.length - 1; r++) {
    const own = cells.filter((cell) => cell.row === r)
    if (!own.length) {
      rows.push({ cells: [] })
      continue
    }
    const fill = own.every((cell) => fillOf(cell)) ? fillOf(own[0]) : null
    const spanned = cells.some((cell) => cell.row < r && cell.row + cell.rowspan > r)
    for (const part of spanned ? [own] : splitOpenRow(own)) rows.push({ cells: part, fill })
  }
  return { ...area, columns: xs.slice(1).map((x, c) => [xs[c], x]), rows, used: own, headerRows: heavyHeader(grid) }
}

/** Tabelas desenhadas. Devolve { tables, items }, em que `items` já tem as tabelas no lugar do conteúdo delas. */
export function extractRuledTables(items, { rules, boxes, dots, width, height }) {
  const tables = []
  let rest = items
  const collect = (candidates) => {
    const merged = {
      horizontals: mergeRules(candidates.filter((rule) => rule.horizontal)),
      verticals: mergeRules(candidates.filter((rule) => !rule.horizontal)),
    }
    const grids = connectedGrids(
      merged.horizontals.filter(({ from, to }) => to - from > 8),
      merged.verticals.filter(({ from, to }) => to - from > 5)
    )
      .map(gridCells)
      .filter(Boolean)
      // Das menores para as maiores: uma tabela dentro de outra vira conteúdo da célula
      .sort((a, b) => (a.xs.at(-1) - a.xs[0]) * (a.ys.at(-1) - a.ys[0]) - (b.xs.at(-1) - b.xs[0]) * (b.ys.at(-1) - b.ys[0]))
    for (const grid of grids) {
      const table = gridToTable(grid, rest, boxes)
      if (!table) continue
      const { used, ...item } = table
      tables.push({ kind: 'table', ruled: true, dots, ...item })
      rest = [...rest.filter((other) => !used.includes(other)), tables.at(-1)]
    }
  }
  collect(rules)

  // Tabelas sem fio, só com o fundo das células pintado
  const free = boxes.filter(
    (box) =>
      (box.x1 - box.x0) * (box.y1 - box.y0) < 0.5 * width * height &&
      Math.min(box.x1 - box.x0, box.y1 - box.y0) > 6 &&
      !tables.some((table) => box.x0 >= table.x0 - TOUCH && box.x1 <= table.x1 + TOUCH && box.y0 >= table.top - TOUCH && box.y1 <= table.bottom + TOUCH)
  )
  if (free.length > 3 && free.length < 3000) {
    collect(
      free.flatMap(({ x0, y0, x1, y1 }) => [
        { horizontal: true, at: y0, from: x0, to: x1, weight: 0 },
        { horizontal: true, at: y1, from: x0, to: x1, weight: 0 },
        { horizontal: false, at: x0, from: y0, to: y1, weight: 0 },
        { horizontal: false, at: x1, from: y0, to: y1, weight: 0 },
      ])
    )
  }
  return { tables, items: rest }
}

/* ── Tabelas só com alinhamento ── */

/** Vãos livres de uma linha: o que sobra entre os segmentos. */
const gapsOf = ({ segments }) => {
  const gaps = []
  let end = -Infinity
  for (const { x0, x1 } of segments) {
    gaps.push([end, x0])
    end = Math.max(end, x1)
  }
  return [...gaps, [end, Infinity]]
}

const intersectGaps = (a, b, minimum) =>
  a.flatMap(([a0, a1]) =>
    b.map(([b0, b1]) => [Math.max(a0, b0), Math.min(a1, b1)]).filter(([from, to]) => to - from >= minimum)
  )

const separators = (gaps) => gaps.filter(([from, to]) => from > -Infinity && to < Infinity)

const spread = (values) => {
  const middle = median(values)
  return values.filter((value) => Math.abs(value - middle) <= 2.5).length / values.length
}

function isAligned(rows, columns) {
  return columns.every(([from, to]) => {
    const cells = rows.flatMap(({ segments }) => {
      const own = segments.filter(({ x0, x1 }) => x0 >= from - 1 && x1 <= to + 1)
      return own.length ? [{ x0: own[0].x0, x1: own.at(-1).x1 }] : []
    })
    if (cells.length < 2) return true
    const starts = spread(cells.map(({ x0 }) => x0))
    const ends = spread(cells.map(({ x1 }) => x1))
    const centers = spread(cells.map(({ x0, x1 }) => (x0 + x1) / 2))
    return Math.max(starts, ends, centers) >= 0.75
  })
}

function growTable(rows, start) {
  const { size } = rows[start]
  let gaps = gapsOf(rows[start])
  if (!separators(gaps).length) return null
  let last = start
  let multiple = 1
  let pending = gaps // com as linhas de um só trecho lidas depois de `last`
  for (let i = start + 1; i < rows.length; i++) {
    const row = rows[i]
    if (row.top - rows[i - 1].bottom > 2 * size) break
    const next = intersectGaps(pending, gapsOf(row), 0.45 * size)
    if (row.segments.length > 1) {
      if (!separators(next).length) break
      gaps = pending = next
      multiple++
      last = i
    } else if (separators(next).length === separators(gaps).length) {
      pending = next
    } else if (i - last > 1) {
      break // uma linha que atravessa as colunas pode ser um subtítulo da tabela; duas já são texto
    }
  }
  // Última célula com texto quebrado em mais de uma linha
  while (last + 1 < rows.length && rows[last + 1].y - rows[last].y < 1.7 * size) {
    const next = intersectGaps(gaps, gapsOf(rows[last + 1]), 0.45 * size)
    const edges = separators(gaps)
    if (separators(next).length !== edges.length || !edges.some(([, to]) => Math.abs(rows[last + 1].segments[0].x0 - to) < 1.5)) break
    last++
  }
  const inner = separators(gaps)
  const own = rows.slice(start, last + 1)
  const x0 = Math.min(...own.map(({ segments }) => segments[0].x0))
  const x1 = Math.max(...own.flatMap(({ segments }) => segments.map((segment) => segment.x1)))
  // Vãos que só existem porque a coluna está vazia não separam nada
  const edges = inner.filter(([, to], i) => {
    const from = i ? inner[i - 1][1] : x0
    return own.some(({ segments }) => segments.some((segment) => segment.x0 >= from - 1 && segment.x1 <= to + 1))
  })
  const bounds = [x0, ...edges.map(([from, to]) => (from + to) / 2), x1]
  const columns = bounds.slice(1).map((to, i) => [bounds[i], to])
  return { start, end: last, columns, multiple }
}

/** As células da linha de baixo continuam o texto das de cima? */
function continuesCells(above, below, columns) {
  const inColumn = ({ segments }, [from, to]) => segments.filter(({ x0 }) => x0 >= from - 1 && x0 < to)
  const pairs = columns.map((column) => [inColumn(above, column), inColumn(below, column)]).filter(([, lower]) => lower.length)
  const texts = pairs.map((pair) => pair.map((segments) => segments.map(({ pieces }) => piecesText(pieces)).join(' ')))
  return texts.every(([upper]) => upper && !/[.!?:;]$/.test(upper)) && texts.some(([, lower]) => /^\p{Ll}/u.test(lower))
}

/** Junta as linhas de texto que são uma linha só da tabela. */
function tableRows(rows, columns, horizontals) {
  const x0 = columns[0][0]
  const x1 = columns.at(-1)[1]
  const lines = horizontals
    .filter((rule) => Math.min(rule.to, x1) - Math.max(rule.from, x0) > 0.6 * (x1 - x0))
    .map(({ at }) => at)
  const ruledBetween = isRuledBetween(lines)
  const divided = rows.slice(1).filter((row, i) => ruledBetween(rows[i], row)).length
  const byRules = divided >= 0.5 * (rows.length - 1) && divided > 1
  const pitches = rows.slice(1).map((row, i) => row.y - rows[i].y)
  const smallest = Math.min(...pitches)
  const wraps = Math.max(...pitches) > 1.25 * smallest

  const groups = [[rows[0]]]
  rows.slice(1).forEach((row, i) => {
    const previous = rows[i]
    const emptyStart = row.segments[0].x0 >= columns[0][1] - 1
    const tight = pitches[i] <= 1.15 * smallest
    const wrapped = wraps
      ? row.segments.length < previous.segments.length || emptyStart || continuesCells(previous, row, columns)
      : emptyStart && row.y - previous.y < 1.35 * row.size
    if (!ruledBetween(previous, row) && (byRules || (tight && wrapped))) groups.at(-1).push(row)
    else groups.push([row])
  })
  // Fio embaixo da primeira linha e de mais nenhuma: ela é o cabeçalho
  const ruled = groups.slice(1).map((group, i) => ruledBetween(groups[i].at(-1), group[0]))
  return { groups, headerRows: groups.length > 2 && ruled[0] && !ruled.slice(1).some(Boolean) ? 1 : undefined }
}

const isRuledBetween = (lines) => (a, b) => lines.some((at) => at > a.y - 0.2 * a.size && at < b.y - 0.3 * b.size)

/**
 * Procura tabelas sem fios verticais em linhas consecutivas de uma região.
 * Devolve [{ from, to, table }], com os índices das linhas que cada uma ocupa.
 */
export function findAlignedTables(rows, { horizontals, boxes }) {
  const found = []
  for (let i = 0; i < rows.length; i++) {
    if (rows[i].segments.length < 2 || LEADER.test(piecesText(rows[i].segments[0].pieces))) continue
    // O cabeçalho pode ter células mescladas, que escondem colunas: tenta também começar logo abaixo
    const best = [i, i + 1, i + 2]
      .filter((start) => rows[start]?.segments.length > 1)
      .map((start) => growTable(rows, start))
      .filter((grown) => grown && grown.columns.length > 1 && isAligned(rows.slice(grown.start, grown.end + 1), grown.columns))
      .sort((a, b) => b.columns.length - a.columns.length || a.start - b.start)[0]
    if (!best) continue
    const { columns } = best
    const x0 = columns[0][0]
    const x1 = columns.at(-1)[1]
    const own = rows.slice(best.start, best.end + 1)
    const ruled = horizontals.filter(
      ({ at, from, to }) =>
        at > own[0].top - 30 && at < own.at(-1).bottom + 10 && Math.min(to, x1) - Math.max(from, x0) > 0.6 * (x1 - x0)
    ).length
    if (best.multiple < (ruled > 1 ? 2 : 3)) continue
    if (own.filter(({ segments }) => LEADER.test(piecesText(segments[0].pieces))).length > 1) continue

    let from = best.start
    while (from > i && rows[from].y - rows[from - 1].y < 2.6 * rows[from].size) from--
    const { groups: body, headerRows } = tableRows(own, columns, horizontals)
    const groups = [...rows.slice(from, best.start).map((row) => [row]), ...body]
    const table = {
      kind: 'table', headerRows: headerRows && headerRows + best.start - from, x0, x1, top: rows[from].top, bottom: own.at(-1).bottom, columns,
      rows: groups.map((group) => {
        const segments = group.flatMap((row) => row.segments)
        const top = Math.min(...group.map((row) => row.top))
        const bottom = Math.max(...group.map((row) => row.bottom))
        const byColumn = Map.groupBy(segments, ({ x0: start }) => {
          const c = columns.findIndex(([, right]) => start < right - 1)
          return c < 0 ? columns.length - 1 : c
        })
        const cells = []
        columns.forEach(([left], c) => {
          if (cells.length && cells.at(-1).col + cells.at(-1).colspan > c) return
          const items = byColumn.get(c) || []
          const end = Math.max(left, ...items.map((segment) => segment.x1))
          let colspan = 1
          while (c + colspan < columns.length && !byColumn.has(c + colspan) && columns[c + colspan][0] < end - 2) colspan++
          cells.push({ col: c, colspan, rowspan: 1, items, x0: left, x1: columns[c + colspan - 1][1], top, bottom })
        })
        const middle = (top + bottom) / 2
        const fill = boxes.find((box) => box.color !== '#ffffff' && box.y0 < middle && box.y1 > middle && box.x0 <= x0 + 2 && box.x1 >= x1 - 2)
        return { cells, fill: fill?.color }
      }),
    }
    found.push({ from, to: best.end, table })
    i = best.end
  }
  return found
}
