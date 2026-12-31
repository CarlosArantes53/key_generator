import { isListFormat } from './numbering'

/*
 * Representação comum a todos os formatos. Guarda conteúdo e estrutura, não a aparência exata.
 *
 *   doc = { meta: { title, author, language }, blocks, images, notes, pageCount, warnings }
 *     images: { [id]: { bytes: Uint8Array, type: MIME, width, height } }   // px; ver images.js
 *     notes:  { [id]: Block[] }                                            // notas de rodapé
 *     pageCount: número de páginas quando a origem tem essa informação, senão null
 *
 *   Block =
 *     { type: 'heading', level: 1–6, children: Inline[], align? }
 *     { type: 'paragraph', children: Inline[], align? }                    // 'center' | 'right' | 'justify'
 *     { type: 'list', ordered, start, format?, items: [{ blocks: Block[], checked?: boolean }] }
 *       format: 'lower-alpha' | 'upper-alpha' | 'lower-roman' | 'upper-roman'; sem ele, 1, 2, 3 (numbering.js)
 *     { type: 'quote', blocks: Block[] }
 *     { type: 'code', text, lang? }
 *     { type: 'table', headerRows, widths: number[]|null, rows: [{ cells: Cell[] }] }
 *     { type: 'rule' }
 *     { type: 'pagebreak' }
 *   Cell = { blocks: Block[], colspan, rowspan }
 *     Como no HTML: a célula aparece só na linha em que começa. `widths` são frações que somam 1.
 *
 *   Inline =
 *     { type: 'text', text, bold?, italic?, underline?, strike?, code?, sub?, sup?, link? }
 *       link: URL absoluta ou '#nome' de uma âncora do próprio documento
 *     { type: 'break' }                                                    // quebra de linha
 *     { type: 'image', image: id, alt, width?, height?, link? }            // tamanho de exibição em px
 *     { type: 'note', note: id }                                           // chamada de nota
 *     { type: 'anchor', name }                                             // destino de links '#nome'
 *
 * Quem lê pode deixar sobras (runs partidos, parágrafos vazios, âncoras sem uso): `finishDocument`
 * limpa tudo. Depois dela, quem grava pode contar com o seguinte:
 *   - textos sem quebra de linha nem caracteres proibidos em XML, e runs vizinhos iguais já unidos;
 *   - parágrafos, títulos, itens e células sem espaços nas pontas; nenhum parágrafo ou título vazio
 *     (células podem ter `blocks: []`);
 *   - links só com http(s), mailto, tel, ftp ou '#aN' com âncora existente;
 *   - âncoras 'a1', 'a2'… e notas '1', '2'… na ordem do texto, cada nota com conteúdo e chamada uma única vez;
 *   - toda coluna de uma tabela tem ao menos uma célula que começa nela;
 *   - toda imagem citada existe em `doc.images`.
 * O documento fica em cache entre conversões: quem grava não pode alterá-lo.
 */

export const createDocument = () => ({
  meta: { title: '', author: '', language: '' },
  blocks: [],
  images: {},
  notes: {},
  pageCount: null,
  warnings: [],
})

const MARKS = ['bold', 'italic', 'underline', 'strike', 'code', 'sub', 'sup', 'link']
const SAFE_LINK = /^(https?:\/\/|mailto:|tel:|ftp:\/\/)/i
// Proibidos em XML 1.0, mais os substitutos soltos
const INVALID_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u0084\u0086-\u009F\uFFFE\uFFFF]|\p{Cs}/gu

export const cleanText = (text) => text.replace(INVALID_CHARS, '')

const sameMarks = (a, b) => MARKS.every((mark) => (a[mark] || false) === (b[mark] || false))

/** Texto corrido de uma lista de inlines, sem marcas. */
export function plainText(inlines) {
  return inlines
    .map((inline) => (inline.type === 'text' ? inline.text : inline.type === 'break' ? ' ' : ''))
    .join('')
}

/** Visita os blocos em ordem de leitura, inclusive os de dentro de listas, citações e tabelas. */
export function walkBlocks(blocks, visit) {
  for (const block of blocks) {
    visit(block)
    if (block.type === 'quote') walkBlocks(block.blocks, visit)
    else if (block.type === 'list') for (const item of block.items) walkBlocks(item.blocks, visit)
    else if (block.type === 'table') {
      for (const row of block.rows) for (const cell of row.cells) walkBlocks(cell.blocks, visit)
    }
  }
}

/** Agrupa inlines vizinhos com o mesmo link: [{ link: string|null, children }]. */
export function groupLinks(inlines) {
  const groups = []
  for (const inline of inlines) {
    const link = inline.link || null
    const last = groups.at(-1)
    if (last && last.link === link) last.children.push(inline)
    else groups.push({ link, children: [inline] })
  }
  return groups
}

/**
 * Distribui a tabela em uma grade completa, para formatos que descrevem todas as posições.
 * Cada linha cobre todas as colunas, da esquerda para a direita, com trechos
 *   { cell, col, colspan, rowspan, continued }
 * `continued` marca a continuação de uma célula que começou em uma linha acima; `cell` é null
 * nas posições que o arquivo de origem deixou sem célula.
 */
export function tableGrid(table) {
  const { rows } = table
  const owners = rows.map(() => [])
  let columns = table.widths?.length || 0
  rows.forEach(({ cells }, r) => {
    let c = 0
    for (const cell of cells) {
      while (owners[r][c]) c++
      const rowspan = Math.min(cell.rowspan, rows.length - r)
      let colspan = 1
      while (colspan < cell.colspan && !owners[r][c + colspan]) colspan++
      const segment = { cell, col: c, colspan, rowspan, row: r }
      for (let y = r; y < r + rowspan; y++) {
        for (let x = c; x < c + colspan; x++) owners[y][x] = segment
      }
      c += colspan
      columns = Math.max(columns, c)
    }
  })
  return {
    columns,
    rows: owners.map((owner, r) => {
      const segments = []
      for (let c = 0; c < columns; ) {
        const segment = owner[c]
        if (!segment) {
          segments.push({ cell: null, col: c, colspan: 1, rowspan: 1, continued: false })
          c++
          continue
        }
        const { cell, colspan, rowspan } = segment
        segments.push({ cell, col: c, colspan, rowspan, continued: segment.row < r })
        c += colspan
      }
      return segments
    }),
  }
}

/** Tamanho de exibição de uma imagem em px, sem passar dos limites e sem distorcer. */
export function fitImage(image, inline, maxWidth, maxHeight = Infinity) {
  const ratio = image.width && image.height ? image.width / image.height : null
  let width = inline.width || (inline.height && ratio ? inline.height * ratio : image.width) || 300
  let height = inline.height || (ratio ? width / ratio : image.height) || width
  const scale = Math.min(1, maxWidth / width, maxHeight / height)
  return { width: Math.max(1, width * scale), height: Math.max(1, height * scale) }
}

/** '☑ ', '☐ ' ou '' — para formatos sem lista de tarefas própria. */
export const checkboxPrefix = ({ checked }) => (checked === undefined ? '' : checked ? '☑ ' : '☐ ')

/* ── Limpeza ── */

/** Link que todo formato aceita, ou undefined. */
function finishLink(source, state) {
  const link = cleanText(source || '').trim()
  if (link.startsWith('#') && link.length > 1) {
    state.linked.add(link.slice(1))
    return link
  }
  return SAFE_LINK.test(link) ? link.replace(/\s/g, '%20') : undefined
}

function finishInlines(inlines, state) {
  const out = []
  const push = (inline) => {
    const last = out.at(-1)
    if (inline.type === 'text' && last?.type === 'text' && sameMarks(last, inline)) last.text += inline.text
    else out.push(inline)
  }
  // Une antes de limpar: as duas metades de um emoji podem ter vindo em runs separados
  for (const inline of mergeRuns(inlines)) {
    if (inline.type === 'text') {
      const marks = {}
      for (const mark of MARKS) if (inline[mark]) marks[mark] = inline[mark]
      if (marks.link) {
        marks.link = finishLink(marks.link, state)
        if (marks.link) delete marks.underline // todo formato já sublinha os links
        else delete marks.link
      }
      cleanText(inline.text)
        .split(/\r\n|[\r\n\u0085\u2028\u2029]/)
        .forEach((text, i) => {
          if (i) push({ type: 'break' })
          if (text) push({ type: 'text', text, ...marks })
        })
    } else if (inline.type === 'image') {
      if (state.doc.images[inline.image]) {
        const { link: source, ...image } = inline
        const link = finishLink(source, state)
        push({ ...image, alt: cleanText(inline.alt || '').replace(/\s+/g, ' ').trim(), ...(link && { link }) })
      }
    } else if (inline.type === 'note') {
      const blocks = finishNote(inline.note, state)
      if (blocks.length) push({ type: 'note', note: String(state.notes.push(blocks)) })
    } else {
      push(inline)
    }
  }
  return trimInlines(out)
}

/** Conteúdo de uma nota, ou [] se ela não existir ou for chamada dentro de outra. */
function finishNote(id, state) {
  if (state.insideNote || !Object.hasOwn(state.doc.notes, id)) return []
  state.insideNote = true
  const blocks = finishBlocks(state.doc.notes[id], state)
  state.insideNote = false
  return blocks
}

function trimInlines(inlines) {
  const out = [...inlines]
  const trimEdge = (first, method) => {
    for (let i = first ? 0 : out.length - 1; i >= 0 && i < out.length; ) {
      const inline = out[i]
      if (inline.type === 'text') {
        const text = inline.text[method]()
        if (text) {
          out[i] = { ...inline, text }
          return
        }
      } else if (inline.type === 'anchor') {
        i += first ? 1 : -1
        continue
      } else if (inline.type !== 'break') {
        return
      }
      out.splice(i, 1)
      if (!first) i--
    }
  }
  trimEdge(true, 'trimStart')
  trimEdge(false, 'trimEnd')
  return out
}

function finishBlocks(blocks, state) {
  const out = []
  let anchors = [] // de parágrafos vazios: passam para o próximo texto
  for (const block of blocks) {
    if (block.type === 'paragraph' || block.type === 'heading') {
      const children = [...anchors, ...finishInlines(block.children, state)]
      if (children.every(({ type }) => type === 'anchor')) {
        anchors = children
        continue
      }
      anchors = []
      const next = { type: block.type, children }
      if (['center', 'right', 'justify'].includes(block.align)) next.align = block.align
      if (block.type === 'heading') {
        next.level = Math.min(6, Math.max(1, Math.round(block.level) || 1))
        // Título já é destacado: negrito em todo ele é redundante
        const runs = children.filter(({ type }) => type === 'text')
        if (runs.every(({ bold }) => bold)) for (const run of runs) delete run.bold
        next.children = mergeRuns(children)
      }
      out.push(next)
    } else if (block.type === 'list') {
      const items = block.items
        .map((item) => readCheckbox({ ...item, blocks: finishBlocks(item.blocks, state) }))
        .filter((item) => item.blocks.length)
      if (items.length) {
        const list = { type: 'list', ordered: Boolean(block.ordered), start: block.start ?? 1, items }
        if (list.ordered && isListFormat(block.format)) list.format = block.format
        out.push(list)
      }
    } else if (block.type === 'quote') {
      const inner = finishBlocks(block.blocks, state)
      if (inner.length) out.push({ type: 'quote', blocks: inner })
    } else if (block.type === 'code') {
      const text = cleanText(block.text.replace(/\r\n?/g, '\n')).replace(/^\n+/, '').trimEnd()
      if (text) out.push({ type: 'code', text, lang: block.lang || '' })
    } else if (block.type === 'table') {
      const table = finishTable(block, state)
      if (table) out.push(table)
    } else if (block.type === 'pagebreak') {
      if (out.length && out.at(-1).type !== 'pagebreak') out.push({ type: 'pagebreak' })
    } else {
      out.push(block)
    }
  }
  while (out.at(-1)?.type === 'pagebreak') out.pop()
  return out
}

/** Caixa de seleção escrita como texto, que é como a maioria dos formatos a guarda. */
function readCheckbox(item) {
  const [first, ...rest] = item.blocks
  if (item.checked !== undefined || first?.type !== 'paragraph') return item
  const at = first.children.findIndex(({ type }) => type !== 'anchor')
  const { type, text } = first.children[at]
  if (type !== 'text' || !/^[☐☑☒]/.test(text)) return item
  const children = trimInlines(first.children.with(at, { ...first.children[at], text: text.slice(1) }))
  if (children.every((inline) => inline.type === 'anchor')) return item
  return { ...item, checked: text[0] !== '☐', blocks: [{ ...first, children }, ...rest] }
}

const mergeRuns = (inlines) =>
  inlines.reduce((out, inline) => {
    const last = out.at(-1)
    if (inline.type === 'text' && last?.type === 'text' && sameMarks(last, inline)) {
      out[out.length - 1] = { ...last, text: last.text + inline.text }
    } else {
      out.push(inline)
    }
    return out
  }, [])

function finishTable(block, state) {
  const span = (value) => Math.min(1000, Math.max(1, Math.floor(value) || 1))
  const rows = block.rows
    .map(({ cells }) => ({
      cells: cells.map((cell) => ({
        blocks: finishBlocks(cell.blocks, state),
        colspan: span(cell.colspan),
        rowspan: span(cell.rowspan),
      })),
    }))
  let headerRows = block.headerRows || 0
  // Linhas sem célula própria só existem embaixo de células mescladas: tira a linha e encurta a mescla
  for (let r = rows.length - 1; r >= 0; r--) {
    if (rows[r].cells.length) continue
    rows.splice(r, 1)
    if (r < headerRows) headerRows--
    for (let above = 0; above < r; above++) {
      for (const cell of rows[above].cells) if (above + cell.rowspan > r && cell.rowspan > 1) cell.rowspan--
    }
  }
  if (!rows.some(({ cells }) => cells.some((cell) => cell.blocks.length))) return null
  const widths = block.widths?.every((width) => width > 0) ? block.widths : null
  return finishColumns({ type: 'table', rows, widths, headerRows: Math.min(headerRows, rows.length) })
}

/**
 * Tira as colunas em que nenhuma célula começa e acerta as larguras. Muitas páginas usam colspan="100%" para
 * dizer "a linha toda", o que criaria dezenas de colunas vazias.
 */
function finishColumns(table) {
  const grid = tableGrid({ rows: table.rows })
  const segments = grid.rows.flat().filter(({ cell, continued }) => cell && !continued)
  const starts = new Set(segments.map(({ col }) => col))
  const kept = [0] // quantas colunas ficam antes de cada posição
  for (let c = 0; c < grid.columns; c++) kept.push(kept[c] + (starts.has(c) ? 1 : 0))
  for (const { cell, col, colspan, rowspan } of segments) {
    Object.assign(cell, { colspan: kept[col + colspan] - kept[col], rowspan })
  }
  if (!table.widths || table.widths.length < grid.columns) return { ...table, widths: null }
  const used = table.widths.slice(0, grid.columns)
  const total = used.reduce((sum, width) => sum + width, 0)
  const widths = Array(kept.at(-1)).fill(0)
  used.forEach((width, c) => {
    widths[kept[c + 1] - 1] += width / total
  })
  return { ...table, widths }
}

/** Âncoras sem link e links sem âncora saem; as que ficam ganham nomes curtos, válidos em todo formato. */
function resolveAnchors(blockLists, linked) {
  const names = new Map()
  const edit = (blockList, update) =>
    walkBlocks(blockList, (block) => {
      if (block.children) block.children = update(block.children)
    })
  for (const blocks of blockLists) {
    edit(blocks, (children) =>
      children.flatMap((inline) => {
        if (inline.type !== 'anchor') return [inline]
        if (!linked.has(inline.name) || names.has(inline.name)) return []
        names.set(inline.name, `a${names.size + 1}`)
        return [{ type: 'anchor', name: names.get(inline.name) }]
      })
    )
  }
  for (const blocks of blockLists) {
    edit(blocks, (children) =>
      mergeRuns(
        children.map((inline) => {
          if (!inline.link?.startsWith('#')) return inline
          const { link, ...rest } = inline
          const name = names.get(link.slice(1))
          return name ? { ...rest, link: `#${name}` } : rest
        })
      )
    )
  }
}

/** Deixa o documento lido no formato que os gravadores esperam (ver o topo deste arquivo). */
export function finishDocument(doc) {
  const state = { doc, linked: new Set(), notes: [], insideNote: false }
  const blocks = finishBlocks(doc.blocks, state)
  const notes = Object.fromEntries(state.notes.map((note, i) => [String(i + 1), note]))
  resolveAnchors([blocks, ...Object.values(notes)], state.linked)

  const used = new Set()
  for (const list of [blocks, ...Object.values(notes)]) {
    walkBlocks(list, ({ children }) => {
      for (const inline of children || []) if (inline.type === 'image') used.add(inline.image)
    })
  }
  const meta = Object.fromEntries(
    Object.entries(doc.meta).map(([key, value]) => [key, cleanText(value || '').replace(/\s+/g, ' ').trim()])
  )
  if (!/^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i.test(meta.language)) meta.language = ''
  return {
    ...doc,
    meta,
    blocks,
    notes,
    images: Object.fromEntries(Object.entries(doc.images).filter(([id]) => used.has(id))),
    warnings: [...new Set(doc.warnings)],
  }
}

/** Números mostrados na lista de arquivos. */
export function measureDocument(doc) {
  const counts = { words: 0, headings: 0, tables: 0, images: Object.keys(doc.images).length }
  const countWords = (text) => {
    counts.words += text.match(/[\p{L}\p{N}][^\s]*/gu)?.length || 0
  }
  for (const list of [doc.blocks, ...Object.values(doc.notes)]) {
    walkBlocks(list, (block) => {
      if (block.type === 'heading') counts.headings++
      else if (block.type === 'table') counts.tables++
      if (block.children) countWords(plainText(block.children))
      else if (block.type === 'code') countWords(block.text)
    })
  }
  return { ...counts, pages: doc.pageCount }
}
