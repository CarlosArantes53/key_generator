import { toDataUri } from '../images'
import { groupLinks, tableGrid } from '../model'
import { listMarker } from '../numbering'

// Endereço solto vira link sozinho, e uma barra de escape dentro dele faria parte do link
const BARE_URL = /(https?:\/\/[^\s<]*[^\s<?!.,:*_~'")\]])/

/** Escapa só o que viraria marcação, para o texto continuar legível. */
const escapeText = (text) =>
  text
    .split(BARE_URL)
    .map((part, i) =>
      i % 2
        ? part
        : part
            .replace(/[\\`*[\]<~]/g, '\\$&')
            // Sublinhado no meio de palavra (nome_de_arquivo) não é ênfase
            .replace(/(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, '\\_')
            .replace(/&(?=#?\w+;)/g, '\\&')
    )
    .join('')

/** Marcações que só valem no começo da linha: # título, - item, 1. item, > citação, --- */
const escapeLineStart = (line) =>
  line.replace(/^(\s*)(#{1,6}(?=\s|$)|[-+](?=\s|$)|>|={3,}|-{3,}|\|)/, '$1\\$2').replace(/^(\s*\d{1,9})([.)])(?=\s|$)/, '$1\\$2')

const longestFence = (text) => (text.match(/`+/g) || []).reduce((longest, run) => Math.max(longest, run.length), 0)

function codeSpan(text) {
  const fence = '`'.repeat(longestFence(text) + 1)
  const padding = /^`|`$/.test(text) ? ' ' : ''
  return `${fence}${padding}${text}${padding}${fence}`
}

const EMPHASIS = [
  ['strike', '~~', 'del'],
  ['italic', '*', 'em'],
  ['bold', '**', 'strong'],
]
const TAGS = [
  ['sub', 'sub'],
  ['sup', 'sup'],
  ['underline', 'u'],
]

const isWord = (char) => /[\p{L}\p{N}]/u.test(char)

/** `previous` e `next` são os caracteres vizinhos no arquivo final ('' nas pontas da linha). */
function renderText(inline, previous, next) {
  // Espaço na borda anula a ênfase: fica do lado de fora
  const core = inline.text.trim()
  if (!core) return inline.text
  const [before, after] = [/^\s*/.exec(inline.text)[0], inline.text.slice(inline.text.trimEnd().length)]
  let content = inline.code ? codeSpan(core) : escapeText(core)

  const hasTag = TAGS.some(([mark]) => inline[mark])
  const left = hasTag || before ? ' ' : previous
  const right = hasTag || after ? ' ' : next
  // Os sinais não valem entre uma letra e uma pontuação, nem encostados em outros sinais: usa HTML
  const isPlain =
    !/[*~]/.test(left + right) &&
    !(isWord(left) && !isWord(content[0])) &&
    !(isWord(right) && !isWord(content.at(-1)))
  for (const [mark, sign, tag] of EMPHASIS) {
    if (inline[mark]) content = isPlain ? sign + content + sign : `<${tag}>${content}</${tag}>`
  }
  for (const [mark, tag] of TAGS) if (inline[mark]) content = `<${tag}>${content}</${tag}>`
  return before + content + after
}

/** Primeiro caractere que o inline vai escrever, para a regra acima. */
function firstChar(inline) {
  if (inline?.type !== 'text' || inline.link) return ' '
  const hasSign = EMPHASIS.some(([mark]) => inline[mark])
  return hasSign && inline.text[0].trim() ? '*' : inline.text[0]
}

function createRenderer(doc) {
  const references = new Map() // imagens vão no fim do arquivo, para não atrapalhar a leitura

  const renderInline = (inline, previous, next, lineBreak) => {
    if (inline.type === 'text') return renderText(inline, previous, next)
    if (inline.type === 'break') return lineBreak
    if (inline.type === 'note') return `[^${inline.note}]`
    if (inline.type !== 'image') return ''
    if (!references.has(inline.image)) references.set(inline.image, `imagem${references.size + 1}`)
    return `![${escapeText(inline.alt)}][${references.get(inline.image)}]`
  }

  const renderInlines = (inlines, lineBreak = '\\\n') => {
    // Lista, e não um texto só: ler a ponta dele a cada passo copiaria tudo, e um parágrafo pode ser o arquivo inteiro
    const parts = []
    groupLinks(inlines.filter(({ type }) => type !== 'anchor')).forEach(({ link, children }, g, groups) => {
      const url = link && !link.startsWith('#') && link.replace(/[()<>\\]/g, (char) => `%${char.charCodeAt(0).toString(16)}`)
      if (url && children.length === 1 && children[0].text === link && /^https?:/.test(link)) {
        parts.push(`<${url}>`)
        return
      }
      if (url) parts.push('[')
      children.forEach((inline, i) => {
        const previous = (url && !i) || !parts.length ? ' ' : parts.at(-1).at(-1)
        const next = children[i + 1] || (url ? null : groups[g + 1]?.children[0])
        parts.push(renderInline(inline, previous, firstChar(next), lineBreak))
      })
      if (url) parts.push(`](${url})`)
    })
    return parts.join('')
  }

  const paragraph = (inlines) => renderInlines(inlines).split('\n').map(escapeLineStart).join('\n')

  const indent = (text, prefix, first = prefix) =>
    text
      .split('\n')
      .map((line, i) => (i ? (line ? prefix + line : prefix.trimEnd()) : first + line))
      .join('\n')

  const renderList = ({ ordered, start, items }) => {
    // Lista numerada que não começa em 1 só é reconhecida depois de uma linha em branco
    const isTight = items.every(({ blocks }) =>
      blocks.every((block, i) => (i ? block.type === 'list' && (!block.ordered || block.start === 1) : block.type === 'paragraph'))
    )
    return items
      .map(({ blocks, checked }, i) => {
        const marker = ordered ? `${start + i}. ` : '- '
        const task = checked === undefined ? '' : checked ? '[x] ' : '[ ] '
        return indent(task + renderBlocks(blocks, isTight ? '\n' : '\n\n'), ' '.repeat(marker.length), marker)
      })
      .join(isTight ? '\n' : '\n\n')
  }

  const renderTable = (table) => {
    const { rows, columns } = tableGrid(table)
    const lines = rows.map((segments) => {
      const line = Array(columns).fill('')
      for (const { cell, col, continued } of segments) if (cell && !continued) line[col] = renderCell(cell.blocks)
      return `| ${line.join(' | ')} |`
    })
    // A tabela do Markdown sempre tem cabeçalho: sem um, usa uma linha vazia
    if (!table.headerRows) lines.unshift(`|${'  |'.repeat(columns)}`)
    const rules = Array.from({ length: columns }, (_, c) => {
      const aligns = new Set(rows.map((segments) => segments.find(({ col }) => col === c)?.cell?.blocks[0]?.align))
      return (aligns.size === 1 && { center: ':---:', right: '---:' }[[...aligns][0]]) || '---'
    })
    lines.splice(1, 0, `| ${rules.join(' | ')} |`)
    return lines.join('\n')
  }

  const renderCell = (blocks) =>
    blocks
      .map((block) => {
        if (block.children) return renderInlines(block.children, '<br>')
        if (block.type === 'list') {
          return block.items
            .map((item, i) => `${block.ordered ? listMarker(block, i) : '•'} ${renderCell(item.blocks)}`)
            .join('<br>')
        }
        if (block.type === 'quote') return renderCell(block.blocks)
        if (block.type === 'code') return block.text.split('\n').map(codeSpan).join('<br>')
        if (block.type === 'table') {
          return block.rows.map(({ cells }) => cells.map((cell) => renderCell(cell.blocks)).join(' · ')).join('<br>')
        }
        return ''
      })
      .filter(Boolean)
      .join('<br>')
      .replace(/\\?\|/g, '\\|')

  const renderBlock = (block) => {
    switch (block.type) {
      case 'heading':
        return `${'#'.repeat(block.level)} ${renderInlines(block.children, ' ').replace(/(#+)$/, '\\$1')}`
      case 'paragraph':
        return paragraph(block.children)
      case 'list':
        return renderList(block)
      case 'quote':
        return indent(renderBlocks(block.blocks), '> ')
      case 'code': {
        const fence = '`'.repeat(Math.max(2, longestFence(block.text)) + 1)
        return `${fence}${block.lang}\n${block.text}\n${fence}`
      }
      case 'table':
        return renderTable(block)
      case 'rule':
        return '***' // '- ---' seria uma linha, e não um item com uma linha
      default:
        return ''
    }
  }

  const renderBlocks = (blocks, separator = '\n\n') => {
    const parts = []
    blocks.forEach((block, i) => {
      const text = renderBlock(block)
      if (!text) return
      // Duas listas seguidas virariam uma só
      if (block.type === 'list' && blocks[i - 1]?.type === 'list') parts.push('<!-- -->')
      parts.push(text)
    })
    return parts.join(separator)
  }

  return {
    renderBlocks,
    indent,
    renderReferences: () =>
      [...references].map(([id, name]) => `[${name}]: <${toDataUri(doc.images[id])}>`).join('\n\n'),
  }
}

export async function write(doc) {
  const { renderBlocks, indent, renderReferences } = createRenderer(doc)
  const body = renderBlocks(doc.blocks)
  const notes = Object.entries(doc.notes)
    .map(([number, blocks]) => indent(renderBlocks(blocks), '    ', `[^${number}]: `))
    .join('\n\n')
  return `${[body, notes, renderReferences()].filter(Boolean).join('\n\n')}\n`
}
