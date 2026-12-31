import { plainText, tableGrid } from '../model'

/** Área de texto de uma página A4 com margens de 2 cm, em px. */
export const PAGE_WIDTH = (17 / 2.54) * 96
export const PAGE_HEIGHT = (25.7 / 2.54) * 96

const CHAR_WIDTH = 7

/** Largura do conteúdo, em caracteres. */
function longestLine(blocks, images) {
  let longest = 0
  for (const block of blocks) {
    if (block.children) longest = Math.max(longest, plainText(block.children).length, ...imageLengths(block.children, images))
    else if (block.type === 'code') longest = Math.max(longest, ...block.text.split('\n').map((line) => line.length))
    else if (block.type === 'list') longest = Math.max(longest, ...block.items.map((item) => longestLine(item.blocks, images) + 4))
    else if (block.type === 'quote') longest = Math.max(longest, longestLine(block.blocks, images))
    else if (block.type === 'table') longest = MAX_LINE
  }
  return longest
}

const imageLengths = (inlines, images) =>
  inlines
    .filter((inline) => inline.type === 'image')
    .map((inline) => (inline.width || images[inline.image].width || 0) / CHAR_WIDTH)

const MIN_LINE = 6
const MAX_LINE = 45

/**
 * Grade da tabela (ver tableGrid) com a fração de largura de cada coluna. Quando o documento não
 * traz as larguras, estima pelo conteúdo: nestes formatos quem abre o arquivo não as calcula.
 */
export function layoutTable(table, images) {
  const grid = tableGrid(table)
  if (table.widths) return { ...grid, widths: table.widths }
  const lengths = Array(grid.columns).fill(MIN_LINE)
  for (const segment of grid.rows.flat()) {
    if (!segment.cell || segment.continued || segment.colspan > 1) continue
    lengths[segment.col] = Math.max(lengths[segment.col], Math.min(MAX_LINE, longestLine(segment.cell.blocks, images)))
  }
  const total = lengths.reduce((sum, length) => sum + length, 0)
  return { ...grid, widths: lengths.map((length) => length / total) }
}

/** O bloco começa com texto, que pode levar o marcador do item da lista? */
export function startsWithText(blocks) {
  const [first] = blocks
  return first.type === 'quote' ? startsWithText(first.blocks) : !['list', 'table'].includes(first.type)
}
