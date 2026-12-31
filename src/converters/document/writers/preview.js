import { renderPage } from './html'

const MAX_LETTERS = 40_000
const MAX_IMAGE_BYTES = 8e6
const BLOCK_COST = 100 // em letras: cada bloco ocupa espaço na tela mesmo com pouco texto

/**
 * Começo do documento em HTML, sem scripts nem acesso à rede, para mostrar em um iframe isolado.
 * O corte alcança o interior dos blocos: um TXT sem linhas em branco é um parágrafo só.
 */
export function renderPreview(doc) {
  let letters = MAX_LETTERS
  let imageBytes = MAX_IMAGE_BYTES
  let truncated = false

  const take = (list, cut) => {
    const taken = []
    for (const part of list) {
      if (letters <= 0) {
        truncated = true
        break
      }
      taken.push(cut(part))
    }
    return taken
  }

  const cutText = (text) => {
    const start = text.slice(0, letters)
    if (start !== text) truncated = true
    letters -= text.length
    return start
  }

  const cutInline = (inline) => {
    if (inline.type === 'text') return { ...inline, text: cutText(inline.text) }
    if (inline.type !== 'image') return inline
    imageBytes -= doc.images[inline.image].bytes.length
    return imageBytes >= 0 ? inline : { type: 'text', text: '[imagem grande demais para a prévia]', italic: true }
  }

  const cutBlock = (block) => {
    letters -= BLOCK_COST
    if (block.children) return { ...block, children: take(block.children, cutInline) }
    if (block.type === 'code') return { ...block, text: cutText(block.text) }
    if (block.type === 'quote') return { ...block, blocks: take(block.blocks, cutBlock) }
    if (block.type === 'list') return { ...block, items: take(block.items, cutHolder) }
    if (block.type === 'table') {
      return { ...block, rows: take(block.rows, ({ cells }) => ({ cells: cells.map(cutHolder) })) }
    }
    return block
  }

  /** Item de lista ou célula. */
  const cutHolder = (holder) => ({ ...holder, blocks: take(holder.blocks, cutBlock) })

  const excerpt = { ...doc, blocks: take(doc.blocks, cutBlock), notes: {} }
  const policy = "default-src 'none'; img-src data:; style-src 'unsafe-inline'"
  // Sem o <base>, um clique em um link trocaria a prévia pelo site. Nova aba o iframe isolado não abre
  const head = `<meta http-equiv="Content-Security-Policy" content="${policy}"/>\n<base target="_blank"/>\n`
  return { html: renderPage(excerpt, '', head), truncated }
}
