import { checkboxPrefix, groupLinks, tableGrid } from '../model'
import { listMarker } from '../numbering'

function renderInlines(inlines) {
  return groupLinks(inlines)
    .map(({ link, children }) => {
      const text = children
        .map((inline) => {
          if (inline.type === 'text') return inline.text
          if (inline.type === 'break') return '\n'
          if (inline.type === 'note') return `[${inline.note}]`
          return inline.type === 'image' && inline.alt ? `[${inline.alt}]` : ''
        })
        .join('')
      const url = link && !link.startsWith('#') ? link.replace(/^(mailto|tel):/i, '') : ''
      return url && !text.includes(url) ? `${text} (${url})` : text
    })
    .join('')
}

const indent = (text, prefix) => {
  const padding = ' '.repeat(prefix.length)
  return text
    .split('\n')
    .map((line, i) => (i ? line && padding + line : prefix + line))
    .join('\n')
}

function renderTable(table) {
  const { rows, columns } = tableGrid(table)
  const texts = rows.map((segments) => {
    const line = Array(columns).fill('')
    for (const { cell, col, continued } of segments) {
      if (cell && !continued) line[col] = renderBlocks(cell.blocks).replace(/\s*\n\s*/g, ' ')
    }
    return line
  })
  const widths = Array.from({ length: columns }, (_, c) => texts.reduce((width, line) => Math.max(width, line[c].length), 0))
  // Colunas alinhadas só ajudam se a linha couber na tela
  const isNarrow = widths.reduce((sum, width) => sum + width + 3, 0) <= 100
  return texts
    .map((line) => line.map((text, c) => (isNarrow ? text.padEnd(widths[c]) : text)).join(' | ').trimEnd())
    .join('\n')
}

function renderBlock(block) {
  switch (block.type) {
    case 'heading':
    case 'paragraph':
      return renderInlines(block.children)
    case 'list':
      return block.items
        .map((item, i) => {
          const marker = block.ordered ? `${listMarker(block, i)} ` : '- '
          const isTight = item.blocks.every(({ type }, n) => type === (n ? 'list' : 'paragraph'))
          return indent(checkboxPrefix(item) + renderBlocks(item.blocks, isTight ? '\n' : '\n\n'), marker)
        })
        .join('\n')
    case 'quote':
      return indent(renderBlocks(block.blocks), '    ')
    case 'code':
      return block.text
    case 'table':
      return renderTable(block)
    case 'rule':
      return '-'.repeat(40)
    default:
      return ''
  }
}

const renderBlocks = (blocks, separator = '\n\n') => blocks.map(renderBlock).filter(Boolean).join(separator)

export async function write(doc, { warn }) {
  const images = Object.keys(doc.images).length
  if (images) warn('O TXT não guarda imagens: elas ficaram de fora.')
  const notes = Object.entries(doc.notes).map(([number, blocks]) => indent(renderBlocks(blocks), `[${number}] `))
  const parts = [renderBlocks(doc.blocks), notes.length && `${'-'.repeat(40)}\n\n${notes.join('\n')}`]
  return `${parts.filter(Boolean).join('\n\n')}\n`
}
