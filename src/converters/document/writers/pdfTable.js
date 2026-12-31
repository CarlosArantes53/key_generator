import { fitImage, tableGrid } from '../model'

export const PX = 0.75

const LINE_COLOR = '#b5b5b5'
const HEADER_FILL = '#f0f0f0'
const LINE_WIDTH = 0.5
const MIN_SCALE = 0.6
// Palavras maiores que isto (endereços, códigos) podem ser partidas em vez de alargar a coluna
const LONGEST_WORD = 11
// Linhas mais altas que isto podem ser divididas entre duas páginas
const TALL_ROW = 180
// Um cabeçalho mais alto que isto não se repete: tomaria o lugar do conteúdo
const TALL_HEADER = 120
// O que sobra de uma página para uma imagem abaixo do cabeçalho repetido
const MAX_IMAGE_HEIGHT = 450

const sum = (values) => values.reduce((total, value) => total + value, 0)

/** Larguras do texto em pt: a da maior palavra (min) e a da maior linha (max). */
function measureInlines(inlines, ctx) {
  let word = 0
  let line = 0
  const size = { min: 0, max: 0 }
  const endWord = () => {
    size.min = Math.max(size.min, Math.min(word, LONGEST_WORD * ctx.size))
    word = 0
  }
  const endLine = () => {
    endWord()
    size.max = Math.max(size.max, line)
    line = 0
  }
  for (const inline of inlines) {
    if (inline.type === 'break') {
      endLine()
    } else if (inline.type === 'image') {
      const picture = ctx.pictures[inline.image]
      if (picture) line += fitImage(picture, inline, ctx.width / PX).width * PX
      size.min = Math.max(size.min, 3 * ctx.size)
    } else if (inline.type === 'text') {
      const scale = ctx.size * (inline.sub || inline.sup ? 0.6 : 1)
      for (const { text, face } of ctx.fonts.split(inline.text, { bold: ctx.bold || inline.bold, code: inline.code })) {
        for (const part of text.split(/(\s+)/)) {
          const width = ctx.fonts.width(part, face) * scale
          line += width
          if (part.trim()) word += width
          else if (part) endWord()
        }
      }
    }
  }
  endLine()
  return size
}

function measureBlocks(blocks, ctx) {
  const sizes = blocks.map((block) => {
    if (block.children) return measureInlines(block.children, ctx)
    if (block.type === 'code') {
      const lines = block.text.split('\n')
      return { min: 6 * ctx.size, max: Math.max(...lines.map(({ length }) => length)) * ctx.size * 0.5 + 16 }
    }
    if (block.type === 'quote') return indented(measureBlocks(block.blocks, ctx), 16)
    if (block.type === 'list') {
      return indented(measureBlocks(block.items.flatMap((item) => item.blocks), ctx), ctx.size * 2)
    }
    if (block.type === 'table') {
      const { min, max } = measureColumns(tableGrid(block), block.headerRows, ctx)
      return { min: sum(min), max: sum(max) }
    }
    return { min: 0, max: 0 }
  })
  return { min: Math.max(0, ...sizes.map(({ min }) => min)), max: Math.max(0, ...sizes.map(({ max }) => max)) }
}

const indented = ({ min, max }, width) => ({ min: min + width, max: max + width })

/** Larguras mínima e ideal de cada coluna, com as margens internas. */
function measureColumns({ columns, rows }, headerRows, ctx, padding = 5) {
  const edges = padding * 2 + 1
  const size = { min: Array(columns).fill(edges), max: Array(columns).fill(edges) }
  const spanning = []
  rows.forEach((segments, r) => {
    for (const { cell, col, colspan, continued } of segments) {
      if (!cell || continued) continue
      const measured = indented(measureBlocks(cell.blocks, { ...ctx, bold: r < headerRows }), edges)
      if (colspan > 1) spanning.push({ col, colspan, measured })
      for (const key of colspan > 1 ? [] : ['min', 'max']) size[key][col] = Math.max(size[key][col], measured[key])
    }
  })
  for (const { col, colspan, measured } of spanning) {
    for (const key of ['min', 'max']) {
      const lacking = (measured[key] - sum(size[key].slice(col, col + colspan))) / colspan
      if (lacking > 0) for (let c = col; c < col + colspan; c++) size[key][c] += lacking
    }
  }
  return size
}

/** Reparte a largura: quem pede menos que a sua cota leva o que pediu, e os outros dividem o que sobrar. */
function share(wanted, available) {
  const widths = [...wanted]
  let open = wanted.map((_, c) => c)
  let rest = available
  while (open.length) {
    const quota = rest / open.length
    const large = open.filter((c) => wanted[c] > quota)
    if (large.length === open.length) {
      for (const c of open) widths[c] = quota
      break
    }
    for (const c of open) if (wanted[c] <= quota) rest -= wanted[c]
    open = large
  }
  return widths
}

/** Larguras finais, que nunca somam mais que `available`. */
function fitColumns({ min, max }, widths, available) {
  if (sum(min) >= available) return share(min, available)
  if (!widths && sum(max) <= available) return max
  const wanted = widths ? widths.map((width) => width * available) : share(max, available)
  // Colunas mais estreitas que a própria maior palavra tomam espaço das que têm folga
  const lacking = sum(wanted.map((width, c) => Math.max(0, min[c] - width)))
  const slack = sum(wanted.map((width, c) => Math.max(0, width - min[c])))
  return wanted.map((width, c) => (width < min[c] ? min[c] : width - ((width - min[c]) * lacking) / slack))
}

/** Altura aproximada do conteúdo de uma célula, em pt. */
function estimateHeight(blocks, width, ctx) {
  const lineHeight = ctx.size * 1.4
  const lines = (length) => Math.ceil((length * ctx.size * 0.52) / Math.max(width, ctx.size)) * lineHeight
  return sum(
    blocks.map((block) => {
      if (block.children) {
        let length = 0
        let height = 6
        for (const inline of block.children) {
          const picture = inline.type === 'image' && ctx.pictures[inline.image]
          if (picture) height += fitImage(picture, inline, width / PX, ctx.maxHeight / PX).height * PX
          else if (inline.type === 'text') length += inline.text.length
          else if (inline.type === 'break') height += lineHeight
        }
        return height + lines(length)
      }
      if (block.type === 'code') return 20 + sum(block.text.split('\n').map((line) => lines(line.length + 1)))
      if (block.type === 'quote') return estimateHeight(block.blocks, width, ctx)
      if (block.type === 'list') return sum(block.items.map((item) => estimateHeight(item.blocks, width - 16, ctx)))
      if (block.type === 'table') {
        const inside = width / Math.max(...block.rows.map(({ cells }) => cells.length))
        return sum(block.rows.map(({ cells }) => Math.max(...cells.map((cell) => estimateHeight(cell.blocks, inside, ctx)))))
      }
      return lineHeight
    })
  )
}

export function renderTable(table, ctx, renderBlocks) {
  const grid = tableGrid(table)
  const { columns, rows } = grid
  const padding = Math.min(5, (ctx.width / columns) * 0.12)
  let size = Math.min(ctx.size, 10)
  let limits = measureColumns(grid, table.headerRows, { ...ctx, size }, padding)
  const scale = Math.max(MIN_SCALE, ctx.width / sum(limits.min))
  if (scale < 1) {
    size *= scale
    limits = measureColumns(grid, table.headerRows, { ...ctx, size }, padding)
  }
  const widths = fitColumns(limits, table.widths, ctx.width - LINE_WIDTH)
  const inside = widths.map((width) => Math.max(1, width - padding * 2 - LINE_WIDTH))

  const heights = Array(rows.length).fill(0)
  let crossesHeader = false
  const body = rows.map((segments, r) =>
    segments.flatMap(({ cell, col, colspan, rowspan, continued }) => {
      const covered = Array.from({ length: colspan - 1 }, () => ({}))
      if (!cell || continued) return [cell ? {} : { text: '' }, ...covered]
      const width = sum(inside.slice(col, col + colspan)) + (colspan - 1) * (padding * 2 + LINE_WIDTH)
      const maxHeight = Math.min(ctx.maxHeight, MAX_IMAGE_HEIGHT)
      const cellCtx = { ...ctx, size, width, maxHeight, bold: r < table.headerRows, isCell: true }
      heights[r] = Math.max(heights[r], estimateHeight(cell.blocks, width, cellCtx) / rowspan)
      if (r < table.headerRows && r + rowspan > table.headerRows) crossesHeader = true
      const node = { stack: renderBlocks(cell.blocks, cellCtx) }
      if (colspan > 1) node.colSpan = colspan
      if (rowspan > 1) node.rowSpan = rowspan
      if (r < table.headerRows) node.fillColor = HEADER_FILL
      return [node, ...covered]
    })
  )

  // Só na tabela de fora: vários cabeçalhos repetidos, um dentro do outro, encheriam a página
  const repeatsHeader =
    !ctx.isCell &&
    !crossesHeader &&
    table.headerRows < rows.length &&
    sum(heights.slice(0, table.headerRows)) < TALL_HEADER
  const keepsRows = heights.every((height) => height < TALL_ROW)
  const top = heights.slice(0, repeatsHeader ? table.headerRows + 1 : 1)
  return {
    table: {
      widths: inside,
      body,
      headerRows: repeatsHeader ? table.headerRows : 0,
      keepWithHeaderRows: keepsRows ? 1 : 0,
      dontBreakRows: keepsRows,
    },
    layout: {
      hLineWidth: () => LINE_WIDTH,
      vLineWidth: () => LINE_WIDTH,
      hLineColor: () => LINE_COLOR,
      vLineColor: () => LINE_COLOR,
      paddingLeft: () => padding,
      paddingRight: () => padding,
      paddingTop: () => Math.min(3, padding),
      paddingBottom: () => Math.min(3, padding),
    },
    fontSize: size,
    margin: [0, 3, 0, 10],
    // Altura do que o pdfmake mantém junto no começo da tabela
    reserve: keepsRows ? sum(top) + top.length * 8 : undefined,
  }
}
