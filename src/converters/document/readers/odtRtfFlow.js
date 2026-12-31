import { walkBlocks } from '../model'

/** Bloco que não mostraria nada: parágrafo só com espaços, quebras ou âncoras. */
export const isBlank = ({ children }) =>
  Boolean(children) &&
  children.every(({ type, text }) => (type === 'text' ? !text.trim() : type === 'break' || type === 'anchor'))

// Em twips: diferença de recuo que ainda é o mesmo nível
const SAME_INDENT = 100

/**
 * Posição de uma lista aberta em relação a um item: maior que zero se ela é mais funda, zero se é a do
 * item. Entre numerações diferentes o nível não diz nada, e quem decide é o recuo.
 */
function depthOver(open, { key, level, indent }) {
  const distance = open.key === key ? 0 : open.indent - indent
  return Math.abs(distance) > SAME_INDENT ? distance : open.level - level
}

/**
 * Monta a estrutura a partir de parágrafos soltos. ODT e RTF não têm blocos de citação nem de
 * código, e marcam o nível de cada item em vez de aninhar as listas.
 */
export class BlockFlow {
  blocks = []
  #lists = [] // listas abertas, da mais externa para a mais interna: { key, level, indent, next, list }
  #quote = null
  #code = null

  add(...blocks) {
    // Uma linha em branco no meio de uma lista ou citação não a encerra
    if (!blocks.every(isBlank)) {
      this.#lists = []
      this.#quote = null
    }
    this.#code = null
    this.blocks.push(...blocks)
  }

  /** Parágrafo vazio com borda; vários seguidos são um traço só. */
  rule() {
    if (this.blocks.at(-1)?.type !== 'rule') this.add({ type: 'rule' })
  }

  /** Fluxo de dentro da citação aberta, ou de uma nova. */
  quote() {
    const flow = this.#quote || new BlockFlow()
    if (!this.#quote) this.add({ type: 'quote', blocks: flow.blocks })
    this.#quote = flow
    return flow
  }

  code(text) {
    if (this.#code) {
      this.#code.text += `\n${text}`
      return
    }
    const block = { type: 'code', text }
    this.add(block)
    this.#code = block
  }

  /**
   * Item de lista. Os níveis podem pular; outro formato, ou numeração fora de sequência, começa outra lista.
   * `key` diz de que numeração é o item, quando o arquivo as distingue.
   */
  item({ key, level, indent, ordered, format, number, blocks, checked }) {
    this.#quote = null
    this.#code = null
    const place = { key, level, indent }
    const continues = ({ list, next }) => list.ordered === ordered && list.format === format && (!ordered || next === number)
    while (this.#lists.length && depthOver(this.#lists.at(-1), place) > 0) this.#lists.pop()
    const last = this.#lists.at(-1)
    const isSibling = Boolean(last) && depthOver(last, place) === 0
    if (isSibling) this.#lists.pop()
    let list = isSibling && continues(last) ? last.list : null
    if (!list) {
      list = { type: 'list', ordered, format, start: ordered ? number : 1, items: [] }
      const parent = this.#lists.at(-1)?.list.items.at(-1).blocks || this.blocks
      parent.push(list)
    }
    this.#lists.push({ ...place, next: number + 1, list })
    list.items.push(checked === undefined ? { blocks } : { blocks, checked })
  }

  /** Acrescenta blocos ao último item da lista aberta escolhida por `matches`; false se não houver. */
  continueItem(blocks, matches) {
    const index = this.#lists.findLastIndex(matches)
    if (index < 0) return false
    this.#lists.length = index + 1
    this.#lists[index].list.items.at(-1).blocks.push(...blocks)
    return true
  }
}

const textRuns = ({ children }) => children.filter(({ type, text }) => type === 'text' && text.trim())

const isCodeLine = (block) =>
  block.type === 'paragraph' &&
  (!block.align || block.align === 'justify') &&
  block.children.every(({ type }) => ['text', 'break', 'anchor'].includes(type)) &&
  textRuns(block).length > 0 &&
  textRuns(block).every(({ code }) => code)

const codeText = ({ children }) =>
  children.map((inline) => (inline.type === 'text' ? inline.text : inline.type === 'break' ? '\n' : '')).join('')

/** Troca por um bloco de código os parágrafos seguidos em fonte monoespaçada, como os colados de um editor. */
function joinCodeLines(blocks) {
  const out = []
  for (let i = 0; i < blocks.length; ) {
    let end = i
    let lines = 0
    for (let j = i; j < blocks.length && (isCodeLine(blocks[j]) || (j > i && isBlank(blocks[j]))); j++) {
      if (isBlank(blocks[j])) continue
      lines++
      end = j + 1
    }
    if (lines > 1) {
      out.push({ type: 'code', text: blocks.slice(i, end).map(codeText).join('\n') })
      i = end
    } else {
      out.push(blocks[i++])
    }
  }
  blocks.splice(0, blocks.length, ...out)
}

/**
 * Decide o que a fonte monoespaçada quer dizer: em um documento quase todo nela, é só a fonte
 * do texto; nos outros, é código. As notas contam junto: uma só com um comando não é um documento.
 */
export function settleCode({ blocks: body, notes }) {
  let total = 0
  let code = 0
  const runs = []
  const lists = [body, ...Object.values(notes)]
  for (const blocks of [...lists]) {
    walkBlocks(blocks, (block) => {
      for (const run of block.children ? textRuns(block) : []) {
        total += run.text.length
        if (!run.code) continue
        code += run.text.length
        runs.push(run)
      }
      if (block.type === 'quote') lists.push(block.blocks)
      else if (block.type === 'table') lists.push(...block.rows.flatMap(({ cells }) => cells.map((cell) => cell.blocks)))
    })
  }
  if (code > total * 0.6) for (const run of runs) delete run.code
  else if (code) lists.forEach(joinCodeLines)
}

/** O título do documento (`isTitle`) fica acima dos capítulos: se houver um, eles descem um nível. */
export function placeUnderTitle(headings) {
  const chapters = headings.filter(({ isTitle }) => !isTitle)
  if (chapters.length < headings.length && chapters.some(({ block }) => block.level === 1)) {
    for (const { block } of chapters) block.level++
  }
}
