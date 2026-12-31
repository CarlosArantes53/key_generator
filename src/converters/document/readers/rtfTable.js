import { BlockFlow, isBlank } from './odtRtfFlow'

/** Posições mais próximas que isto (em twips) são a mesma coluna: cada linha arredonda de um jeito. */
const TOLERANCE = 45

const DEFAULT_WIDTH = 1000

/** Descrição de linha vazia, como a deixada por \trowd. */
export const createRow = () => ({ left: 0, isHeader: false, cells: [], pending: {} })

/**
 * Tabela em construção. O RTF não tem colunas: cada linha diz onde termina cada uma de suas
 * células, e as mesclas horizontais aparecem só como uma célula mais larga.
 */
export class RtfTable {
  flow = new BlockFlow() // célula aberta
  #cells = []
  #rows = []

  get hasOpenRow() {
    return this.#cells.length > 0
  }

  endCell() {
    this.#cells.push(this.flow.blocks)
    this.flow = new BlockFlow()
  }

  /** `row`: a descrição em vigor (ver createRow). */
  endRow(row) {
    if (!this.flow.blocks.every(isBlank)) this.endCell()
    this.flow = new BlockFlow()
    if (!this.#cells.length) return
    let right = row.left
    const cells = this.#cells.map((blocks, i) => {
      const definition = row.cells[i] || {}
      const left = right
      right = Math.max(left + 1, definition.right ?? left + DEFAULT_WIDTH)
      return { ...definition, left, right, blocks }
    })
    this.#rows.push({ isHeader: row.isHeader, cells })
    this.#cells = []
  }

  /** Blocos que a tabela vira quando termina. */
  finish(row) {
    this.endRow(row)
    if (!this.#rows.length) return []
    // Tabela de uma célula só é moldura, e não dado
    if (this.#rows.length === 1 && this.#rows[0].cells.length === 1) return this.#rows[0].cells[0].blocks

    this.#rows.filter(({ isHeader }) => isHeader).forEach(dropRowBold)
    const { edges, indexOf } = this.#columns()
    const headerRows = this.#rows.findIndex(({ isHeader }) => !isHeader)
    return [
      {
        type: 'table',
        headerRows: headerRows < 0 ? this.#rows.length : headerRows,
        widths: edges.slice(1).map((edge, i) => edge - edges[i]),
        rows: this.#placeCells(indexOf),
      },
    ]
  }

  /** Bordas de coluna de todas as linhas, juntas. */
  #columns() {
    const positions = this.#rows.flatMap(({ cells }) => [cells[0].left, ...cells.map(({ right }) => right)])
    const edges = []
    const indexes = new Map()
    let last = -Infinity
    for (const position of [...new Set(positions)].sort((a, b) => a - b)) {
      if (position - last > TOLERANCE) {
        edges.push(position)
        last = position
      }
      indexes.set(position, edges.length - 1)
    }
    return { edges, indexOf: (position) => indexes.get(position) }
  }

  #placeCells(indexOf) {
    let above = new Map() // coluna → célula que ainda pode crescer para baixo
    return this.#rows.map((row) => {
      const cells = []
      const open = new Map()
      let column = indexOf(row.cells[0].left)
      if (column > 0) cells.push({ blocks: [], colspan: column, rowspan: 1 })
      for (const { right, blocks, horizontal, vertical } of row.cells) {
        const colspan = Math.max(1, indexOf(right) - column)
        const start = column
        column += colspan
        const previous = cells.at(-1)
        const merged = vertical === 'continue' && above.get(start)
        if (horizontal === 'continue' && previous) {
          previous.colspan += colspan
          previous.blocks.push(...blocks)
        } else if (merged?.colspan === colspan) {
          merged.rowspan++
          merged.blocks.push(...blocks)
          open.set(start, merged)
        } else {
          const cell = { blocks, colspan, rowspan: 1 }
          cells.push(cell)
          if (vertical) open.set(start, cell)
        }
      }
      above = open
      return { cells }
    })
  }
}

/** O cabeçalho da tabela já é destacado: negrito em todo ele é redundante. */
function dropRowBold({ cells }) {
  const runs = cells
    .flatMap(({ blocks }) => blocks.flatMap(({ children = [] }) => children))
    .filter(({ type, text }) => type === 'text' && text.trim())
  if (runs.every(({ bold }) => bold)) for (const run of runs) delete run.bold
}
