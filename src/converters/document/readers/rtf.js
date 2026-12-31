import { ConversionError } from '../../errors'
import { addImage } from '../images'
import { createDocument } from '../model'
import { formatNumber } from '../numbering'
import { dibToBmp } from '../wmf'
import { BlockFlow, isBlank, placeUnderTitle, settleCode } from './odtRtfFlow'
import { isCodeStyle, isCompoundLabel, isMonospace, styleRole } from './odtRtfStyle'
import { codePageOf, decoderFor, languageOf, tryUtf8 } from './rtfCharsets'
import { decodeHex } from './rtfHex'
import { MATH_MODES, MATH_WORDS } from './rtfMath'
import { RtfTable, createRow } from './rtfTable'
import { decodePrivateUse, decodeSymbol, isSymbolFont } from './symbols'

/*
 * O RTF é uma sequência de comandos (\b, \par…), texto e grupos { }. Cada grupo herda o estado do
 * que o contém e o devolve intacto ao fechar. A leitura usa uma pilha própria, sem recursão: há
 * arquivos com milhares de grupos abertos e outros com dezenas de MB de imagens em hexadecimal.
 */

const DEFAULT_CHARS = Object.freeze({ font: undefined }) // font undefined: a padrão do documento
const DEFAULT_PARAGRAPH = Object.freeze({ style: 0, depth: 0, indent: 0, firstLine: 0, list: 0, level: 0 })

const MARKS = ['bold', 'italic', 'underline', 'strike', 'sub', 'sup']
// Códigos de \levelnfc
const LIST_FORMATS = { 1: 'upper-roman', 2: 'lower-roman', 3: 'upper-alpha', 4: 'lower-alpha' }
const MAX_DEPTH = 8 // tabelas dentro de tabelas
const TWIPS_PER_PX = 15

const DRAWINGS = 'Desenhos feitos no editor ficaram de fora: só o texto deles foi mantido.'
const CHECKBOXES = { '☐': false, '☑': true, '☒': true }

/** Texto corrido com o próprio conjunto de blocos: o corpo, uma nota ou uma caixa de texto. */
class Story {
  flow = new BlockFlow()
  tables = [] // tabelas abertas, da mais externa para a mais interna
  #rows = []
  #lastChars = null
  #lastLink = null

  constructor(isMain = false) {
    this.isMain = isMain
    this.takeLine()
  }

  /** Conteúdo do parágrafo que termina. */
  takeLine() {
    const line = { inlines: this.inlines, marker: this.marker, after: this.after, isSplit: this.isSplit }
    this.inlines = []
    this.marker = null // texto do marcador da lista, que o arquivo traz pronto
    this.after = [] // blocos ancorados no parágrafo
    this.isSplit = false // continuação de um parágrafo cortado por quebra de página
    return line
  }

  get hasContent() {
    return this.after.length > 0 || !isBlank({ children: this.inlines })
  }

  write(text, chars, link, createRun) {
    const last = this.inlines.at(-1)
    if (last?.type === 'text' && chars === this.#lastChars && link === this.#lastLink) {
      last.text += text
      return
    }
    this.inlines.push({ type: 'text', text, ...createRun() })
    this.#lastChars = chars
    this.#lastLink = link
  }

  /** Descrição da linha da tabela nessa profundidade (a partir de 1). */
  row(depth) {
    return (this.#rows[depth] ||= createRow())
  }

  resetRow(depth) {
    this.#rows[depth] = createRow()
  }

  /** Onde entram os parágrafos da profundidade dada: 0 é fora de tabelas. Abre e fecha as que faltam. */
  flowAt(depth) {
    while (this.tables.length > depth) {
      const row = this.row(this.tables.length)
      const table = this.tables.pop()
      ;(this.tables.at(-1)?.flow || this.flow).add(...table.finish(row))
    }
    while (this.tables.length < depth) this.tables.push(new RtfTable())
    return depth ? this.tables[depth - 1].flow : this.flow
  }
}

/** Link de um campo HYPERLINK "url" \l "âncora", ou null para os outros campos. */
function fieldLink(code) {
  const parts = code.match(/"[^"]*"|\\[a-z]|[^\s"\\]\S*/gi) || []
  if (parts.shift()?.toUpperCase() !== 'HYPERLINK') return null
  const unquote = (part = '') => part.replace(/"/g, '').replaceAll('\\\\', '\\').trim()
  let target = ''
  let anchor = ''
  while (parts.length) {
    const part = parts.shift()
    if (/^\\l$/i.test(part)) anchor = unquote(parts.shift())
    else if (/^\\[ot]$/i.test(part)) parts.shift()
    else if (part[0] !== '\\') target ||= unquote(part)
  }
  return target + (anchor && `#${anchor}`) || null
}

/** Texto dos campos que o editor desenha sem gravar o resultado. */
function fieldText({ code, checkbox }) {
  if (/^\s*FORMCHECKBOX/i.test(code)) return (checkbox?.result ?? checkbox?.initial) ? '☑' : '☐'
  const symbol = /^\s*SYMBOL\s+(0x[\da-f]+|\d+)/i.exec(code)
  if (!symbol) return ''
  const font = /\\f\s+"?([^"\\]+)/i.exec(code)?.[1].trim() || ''
  const number = Number(symbol[1])
  return isSymbolFont(font) ? decodeSymbol(number & 0xff, font) : String.fromCodePoint(number)
}

/** Número que o rótulo mostra ('3.' é 3; 'c)', em uma lista de letras, também). Sem ele, vale o `counted`. */
function labelNumber(label, format, counted = 1) {
  if (!format) return Number(/^\D*(\d{1,9})\D*$/.exec(label)?.[1] ?? counted)
  const text = /[a-z]+/i.exec(label)?.[0]
  if (!text || formatNumber(counted, format) === text) return counted
  for (let number = 1; number < 1000; number++) if (formatNumber(number, format) === text) return number
  return counted
}

function findLast(bytes, text) {
  const codes = Array.from(text, (char) => char.charCodeAt(0))
  let at = bytes.lastIndexOf(codes[0])
  while (at > 0 && !codes.every((code, i) => bytes[at + i] === code)) at = bytes.lastIndexOf(codes[0], at - 1)
  return at
}

const NO_STYLE = { name: '', chars: DEFAULT_CHARS, role: null }

class RtfReader {
  codePage = 1252
  defaultFont = 0
  defaultLanguage = 0
  fonts = new Map()
  styles = new Map() // 's1' (parágrafo) ou 'c1' (caractere)
  lists = new Map() // \listid → níveis
  overrides = new Map() // \ls → { id, levels, starts }: a definição usada e o que muda nela
  list = { id: null, levels: [], starts: [] } // em leitura, nas tabelas de listas
  level = { format: 0, start: 1 }
  startsSection = false
  written = 0

  #position = 0
  #stack = []
  #skip = 0 // caracteres que ainda substituem o último \u
  #buffer = new Uint8Array(1024)
  #length = 0
  #rawBits = 0
  #escapedBits = 0
  #counters = new Map()
  #languages = new Map()
  #headings = []

  constructor(bytes, doc) {
    this.bytes = bytes
    this.doc = doc
    this.story = new Story(true)
    /*
     * sink: para onde vai o texto (null descarta); mode: comandos que mudam de sentido ali dentro;
     * onClose: chamado ao fechar o grupo, com o estado dele
     */
    this.state = {
      chars: DEFAULT_CHARS, paragraph: DEFAULT_PARAGRAPH, unicodeSkip: 1, link: null, sink: this.write, mode: null,
      picture: null, frame: null, property: null, field: null, onClose: null,
    }
  }

  read(start) {
    this.#position = start
    this.#scan()
    this.#flushBytes()
    const isCut = this.#stack.length > 0
    while (this.#stack.length) this.#close()
    this.#finishStory(this.state)
    this.doc.blocks = this.story.flow.blocks
    if (isCut && !this.doc.blocks.length) throw new ConversionError('O arquivo RTF está corrompido ou incompleto.')
    settleCode(this.doc)
    placeUnderTitle(this.#headings)
    const [language] = [...this.#languages].sort((a, b) => b[1] - a[1])[0] || []
    this.doc.meta.language = languageOf(language) || languageOf(this.defaultLanguage)
  }

  /* ── Leitura dos bytes ── */

  #scan() {
    const { bytes } = this
    const lastParagraph = findLast(bytes, '\\par')
    while (this.#position < bytes.length) {
      const byte = bytes[this.#position]
      if (byte === 0x5c) {
        this.#control()
      } else if (byte === 0x7b) {
        this.#open()
      } else if (byte === 0x7d) {
        this.#position++
        this.#close()
        // Uma chave a mais no meio do arquivo não pode esconder os parágrafos que vêm depois
        if (!this.#stack.length && this.#position > lastParagraph) return
      } else if (this.state.mode === 'picture') {
        const end = this.#nextSpecial()
        this.state.picture.chunks.push(decodeHex(bytes, this.#position, end))
        this.#position = end
      } else {
        this.#literal()
      }
    }
  }

  /** Posição do próximo \, { ou }. */
  #nextSpecial() {
    const { bytes } = this
    let at = this.#position
    while (at < bytes.length && bytes[at] !== 0x5c && bytes[at] !== 0x7b && bytes[at] !== 0x7d) at++
    return at
  }

  #literal() {
    const end = this.#nextSpecial()
    for (; this.#position < end; this.#position++) {
      const byte = this.bytes[this.#position]
      if (byte === 0x09) {
        this.#flushBytes()
        this.put('\t')
      } else if (byte >= 0x20) {
        // Quebras de linha no arquivo não são texto
        this.#rawBits |= byte
        this.#putByte(byte)
      }
    }
  }

  #open() {
    this.#flushBytes()
    this.#skip = 0
    this.#position++
    const { mode } = this.state
    this.#stack.push(this.state)
    this.state = { ...this.state, onClose: null }
    // {\upr{texto antigo}{\*\ud{o mesmo em Unicode}}}: só vale o segundo
    if (mode === 'alternatives' && !this.#follows('\\*\\ud')) this.skipGroup()
    else if (mode === 'styles') this.#openStyle()
  }

  #follows(text) {
    return Array.from(text).every((char, i) => this.bytes[this.#position + i] === char.charCodeAt(0))
  }

  #close() {
    this.#flushBytes()
    this.#skip = 0
    const closed = this.state
    this.state = this.#stack.pop() || closed
    closed.onClose?.(closed)
  }

  /** Avança até a chave que fecha o grupo atual, sem interpretar nada. */
  skipGroup() {
    const { bytes } = this
    let depth = 0
    for (;;) {
      this.#position = this.#nextSpecial()
      const byte = bytes[this.#position]
      if (byte === undefined || (byte === 0x7d && !depth)) return
      if (byte === 0x5c) {
        const [word, value] = this.#word()
        if (word === 'bin') this.#position += Math.max(0, value || 0)
      } else {
        depth += byte === 0x7b ? 1 : -1
        this.#position++
      }
    }
  }

  /** Lê o comando que começa na barra: [palavra, parâmetro] ou [símbolo]. */
  #word() {
    const { bytes } = this
    let at = this.#position + 1
    let word = ''
    while ((bytes[at] >= 0x61 && bytes[at] <= 0x7a) || (bytes[at] >= 0x41 && bytes[at] <= 0x5a)) {
      word += String.fromCharCode(bytes[at++])
    }
    if (!word) {
      this.#position = Math.min(bytes.length, at + 1)
      return [at < bytes.length ? String.fromCharCode(bytes[at]) : '']
    }
    const isNegative = bytes[at] === 0x2d && bytes[at + 1] >= 0x30 && bytes[at + 1] <= 0x39
    if (isNegative) at++
    let value
    while (bytes[at] >= 0x30 && bytes[at] <= 0x39) value = (value || 0) * 10 + bytes[at++] - 0x30
    if (bytes[at] === 0x20) at++ // o espaço que separa o comando do texto
    this.#position = at
    return [word, isNegative ? -value : value]
  }

  #control() {
    const [word, value] = this.#word()
    if (word === "'") {
      const [byte] = decodeHex(this.bytes, this.#position, this.#position + 2)
      if (byte === undefined) return
      this.#position += 2
      this.#escapedBits |= byte
      this.#putByte(byte)
      return
    }
    if (word === '\\' || word === '{' || word === '}') {
      this.#putByte(word.charCodeAt(0))
      return
    }
    this.#flushBytes()
    if (word === 'bin') {
      const end = Math.min(this.bytes.length, this.#position + Math.max(0, value || 0))
      if (this.state.mode === 'picture') this.state.picture.chunks.push(this.bytes.subarray(this.#position, end))
      this.#position = end
    } else if (word === '*') {
      this.#optionalDestination()
    } else if (word === 'u') {
      this.#unicode(value || 0)
    } else if (SYMBOLS[word] !== undefined) {
      this.put(SYMBOLS[word])
    } else {
      this.#run(word, value)
    }
  }

  #run(word, value) {
    const own = MODE_WORDS[this.state.mode]
    const action = (own && Object.hasOwn(own, word) && own[word]) || (Object.hasOwn(WORDS, word) && WORDS[word])
    if (action) {
      this.#skip = 0
      action(this, value)
    } else if (/^ul(?!c$)/.test(word)) {
      this.setChars({ underline: value !== 0 }) // \uld, \ulwave, \ulth…
    }
  }

  /** \* marca um destino que pode ser ignorado por quem não o conhece. */
  #optionalDestination() {
    if (this.bytes[this.#position] !== 0x5c) return
    const start = this.#position
    const [word] = this.#word()
    this.#position = start
    if (!OPTIONAL_DESTINATIONS.has(word)) this.skipGroup()
  }

  #unicode(value) {
    const code = value < 0 ? value + 0x10000 : value
    this.#skip = 0
    if (code > 0 && code <= 0x10ffff) {
      const char = code > 0xffff ? String.fromCodePoint(code) : String.fromCharCode(code)
      this.put(decodePrivateUse(char, this.#font()?.name || ''))
    }
    this.#skip = this.state.unicodeSkip
  }

  /* ── Texto ── */

  #putByte(byte) {
    if (this.#skip) {
      this.#skip--
      return
    }
    if (this.#length === this.#buffer.length) {
      const larger = new Uint8Array(this.#length * 2)
      larger.set(this.#buffer)
      this.#buffer = larger
    }
    this.#buffer[this.#length++] = byte
  }

  // Um caractere pode ocupar vários \'xx: só decodifica quando a sequência de bytes acaba
  #flushBytes() {
    if (!this.#length) {
      this.#rawBits = this.#escapedBits = 0
      return
    }
    const bytes = this.#buffer.subarray(0, this.#length)
    const isRaw = this.#rawBits > 0x7f && this.#escapedBits <= 0x7f
    this.#length = this.#rawBits = this.#escapedBits = 0
    if (this.state.sink) this.state.sink(this.#decode(bytes, isRaw))
  }

  #decode(bytes, isRaw) {
    const font = this.#font()
    if (font && isSymbolFont(font.name)) return Array.from(bytes, (byte) => decodeSymbol(byte, font.name)).join('')
    const codePage = this.#codePageFor(font)
    // Alguns geradores gravam UTF-8 direto, o que o formato não prevê
    const isSingleByte = codePage >= 1250 && codePage <= 1258
    return (isRaw && isSingleByte && tryUtf8(bytes)) || decoderFor(codePage)(bytes)
  }

  #font() {
    const { font } = this.state.chars
    return font === null ? null : this.fonts.get(font ?? this.defaultFont)
  }

  #codePageFor(font) {
    if (!font) return this.codePage
    const codePage = font.codePage || codePageOf(font.charset) || this.codePage
    if (font.charset !== 0 || this.codePage === 1252) return codePage
    // Conjunto "ocidental" em um arquivo de outra região: se nenhuma fonte diz a região, o gerador
    // só não sabia escolher o conjunto
    this.hasRegionalFonts ??= [...this.fonts.values()].some(({ charset }) => codePageOf(charset) === this.codePage)
    return this.hasRegionalFonts ? codePage : this.codePage
  }

  /** Um caractere que não depende da fonte. */
  put(text) {
    if (this.#skip) this.#skip--
    else this.state.sink?.(text)
  }

  write = (text) => {
    const { chars, link, paragraph } = this.state
    if (!text || chars.isHidden || chars.isDeleted) return
    this.written += text.length
    const language = chars.language ?? this.defaultLanguage
    if (language) this.#languages.set(language, (this.#languages.get(language) || 0) + text.length)
    this.story.write(text, chars, link, () => {
      const run = Object.fromEntries(MARKS.filter((mark) => chars[mark]).map((mark) => [mark, true]))
      const isStyleFont = (chars.font ?? this.defaultFont) === (this.styleOf(paragraph.style).chars.font ?? this.defaultFont)
      if (chars.isCode || (!isStyleFont && isMonospace(this.#font()?.name || ''))) run.code = true
      if (link) {
        run.link = link
        delete run.underline // todo link já vem sublinhado
      }
      return run
    })
  }

  get isText() {
    return this.state.sink === this.write
  }

  setChars(changes) {
    this.state.chars = { ...this.state.chars, ...changes }
  }

  setParagraph(changes) {
    this.state.paragraph = { ...this.state.paragraph, ...changes }
  }

  /** Junta o texto do grupo atual e o entrega quando ele fecha. */
  capture(done) {
    let captured = ''
    this.state.sink = (text) => {
      captured += text
    }
    this.state.mode = null
    this.state.onClose = () => done(captured)
  }

  /* ── Estilos ── */

  #openStyle() {
    const style = { key: 's0', name: '', base: null }
    Object.assign(this.state, {
      mode: 'style',
      style,
      chars: DEFAULT_CHARS,
      paragraph: DEFAULT_PARAGRAPH,
      sink: (text) => {
        style.name += text
      },
      onClose: ({ chars, paragraph }) => {
        const name = style.name.replace(/;\s*$/, '').trim()
        this.styles.set(style.key, { name, base: style.base, chars, outline: paragraph.outline })
      },
    })
  }

  styleOf(number) {
    const style = this.styles.get(`s${number}`)
    if (!style) return NO_STYLE
    if (style.role === undefined) {
      style.role = null // corta o ciclo se dois estilos se basearem um no outro
      style.role = styleRole(style.name) || (style.base === null ? null : this.styleOf(style.base).role)
    }
    return style
  }

  /* ── Parágrafos ── */

  endParagraph(paragraph = this.state.paragraph, minimumDepth = 0) {
    const { story } = this
    const isInRow = story.tables[0]?.hasOpenRow
    const depth = Math.max(minimumDepth, paragraph.depth, isInRow ? 1 : 0)
    if (!depth) story.flowAt(0)
    if (story.isMain && !story.tables.length && (paragraph.breakBefore || this.startsSection)) {
      story.flow.add({ type: 'pagebreak' })
      this.startsSection = false
    }
    const flow = story.flowAt(depth)
    const { inlines, marker, after, isSplit } = story.takeLine()
    this.#place(flow, inlines, paragraph, isSplit ? null : this.#listItem(paragraph, marker))
    if (after.length) flow.add(...after)
  }

  #place(flow, inlines, paragraph, item) {
    const style = this.styleOf(paragraph.style)
    const outline = paragraph.outline ?? style.outline
    const role = outline < 9 ? 'heading' : style.role?.role // 9: corpo do texto
    const block = { type: 'paragraph', children: inlines, align: paragraph.align }

    if (isBlank(block)) {
      if (role === 'code') flow.code('')
      else if (paragraph.isRuled && !item) flow.rule()
      else flow.add(block)
      return
    }
    if (role === 'heading' || role === 'quote') {
      // O destaque que vem do estilo já é dado pelo próprio bloco
      for (const mark of MARKS) if (style.chars[mark]) for (const inline of inlines) delete inline[mark]
    }
    const isLabelInText = Boolean(item) && (role === 'heading' ? item.ordered : isCompoundLabel(item.label))
    if (isLabelInText) inlines.unshift({ type: 'text', text: `${item.label} ` })
    if (role === 'heading') {
      Object.assign(block, { type: 'heading', level: outline < 9 ? outline + 1 : style.role.level })
      this.#headings.push({ block, isTitle: Boolean(style.role?.isTitle) })
      flow.add(block)
      return
    }
    const target = role === 'quote' ? flow.quote() : flow
    const isPlain = inlines.every(({ type }) => type !== 'image' && type !== 'note')
    const isCode = role === 'code' && isPlain
    const text = isCode && inlines.map((inline) => (inline.type === 'break' ? '\n' : inline.text || '')).join('')
    const content = isCode ? { type: 'code', text } : block
    if (item && !isLabelInText) {
      target.item({ ...item, indent: paragraph.indent, blocks: [content] })
      return
    }
    // Parágrafo sem marcador, alinhado ao texto do item: continua nele. Com um número digitado à mão, a
    // primeira linha começa mais à esquerda
    const left = paragraph.indent + Math.min(0, paragraph.firstLine)
    const isAligned = ({ indent }) => left > 0 && Math.abs(indent - left) <= TWIPS_PER_PX
    if (!item && target.continueItem([content], isAligned)) return
    if (isCode) flow.code(text)
    else target.add(block)
  }

  /** { key, level, ordered, format, number, label, checked } do marcador do parágrafo, ou null se não houver. */
  #listItem({ list, level, numbering }, marker) {
    const label = (marker || '').trim()
    if (!list && !numbering && !label) return null
    const isSymbol = !/[\p{L}\p{N}]/u.test(label) || label === 'o' // 'o' em Courier New é uma bolinha
    if (!list) {
      if (numbering?.isContinuation) return null
      const ordered = label ? !isSymbol : numbering.ordered
      const format = numbering?.format
      const number = labelNumber(label, format, numbering?.next)
      if (numbering) numbering.next = number + 1
      // A numeração antiga não tem nome nem nível: só o recuo diz onde o item está
      return { key: Symbol('pn'), level: 0, ordered, format, number, label, checked: CHECKBOXES[label] }
    }
    const counted = this.#count(list, level)
    if (counted?.format === 255) return null
    const ordered = counted ? counted.format !== 23 : !isSymbol
    // Numeração que não aparece: o nível existe, mas sem texto
    if (ordered && marker !== null && !label) return null
    const format = LIST_FORMATS[counted?.format]
    const number = labelNumber(label, format, counted?.number)
    return { key: counted?.id ?? `ls${list}`, level, ordered, format, number, label, checked: CHECKBOXES[label] }
  }

  /** Avança a contagem do nível: { id, format, number }, ou null se a lista não estiver definida. */
  #count(list, level) {
    const override = this.overrides.get(list)
    const definition = override?.levels[level] || this.lists.get(override?.id)?.[level]
    if (!definition) return null
    if (!this.#counters.has(override.id)) this.#counters.set(override.id, [])
    const counters = this.#counters.get(override.id)
    const start = override.starts[level]
    if (start !== undefined && !override.isStarted) counters.length = Math.min(counters.length, level)
    override.isStarted = true
    counters[level] = counters[level] === undefined ? start ?? definition.start : counters[level] + 1
    counters.length = level + 1
    // Para o Word, um nível pulado já teve o primeiro item
    for (let outer = 0; outer < level; outer++) counters[outer] ??= override.starts[outer] ?? this.lists.get(override.id)?.[outer]?.start
    return { id: override.id, format: definition.format, number: counters[level] }
  }

  addBreak() {
    if (this.isText) this.story.inlines.push({ type: 'break' })
  }

  breakPage() {
    const { story } = this
    if (!this.isText || !story.isMain || this.state.paragraph.depth || story.tables[0]?.hasOpenRow) return
    if (story.hasContent) {
      this.endParagraph()
      story.isSplit = true
    }
    story.flowAt(0).add({ type: 'pagebreak' })
  }

  endSection() {
    if (this.story.hasContent) this.endParagraph()
    this.startsSection = true
  }

  /* ── Tabelas ── */

  get rowDepth() {
    return Math.max(1, this.state.paragraph.depth)
  }

  endCell(depth) {
    this.endParagraph(this.state.paragraph, depth)
    this.story.tables[depth - 1].endCell()
  }

  endRow(depth) {
    if (this.story.hasContent) this.endParagraph(this.state.paragraph, depth)
    this.story.flowAt(depth)
    this.story.tables[depth - 1].endRow(this.story.row(depth))
  }

  /* ── Notas, caixas de texto e imagens ── */

  openStory(done) {
    const outer = this.story
    this.story = new Story()
    Object.assign(this.state, {
      chars: DEFAULT_CHARS,
      paragraph: DEFAULT_PARAGRAPH,
      link: null,
      sink: this.write,
      mode: null,
      frame: null,
      onClose: (closed) => {
        this.#finishStory(closed)
        const { blocks } = this.story.flow
        this.story = outer
        done(blocks)
      },
    })
  }

  #finishStory({ paragraph }) {
    if (this.story.hasContent) this.endParagraph(paragraph)
    this.story.flowAt(0)
  }

  openNote() {
    const id = `note${Object.keys(this.doc.notes).length}`
    this.doc.notes[id] = []
    this.openStory((blocks) => {
      this.doc.notes[id] = blocks
      this.story.inlines.push({ type: 'note', note: id })
    })
  }

  openTextBox() {
    const { frame } = this.state
    this.openStory((blocks) => {
      if (blocks.every(isBlank)) return
      if (frame) frame.hasContent = true
      this.story.after.push(...blocks)
    })
  }

  openPicture() {
    const isInShape = this.state.mode === 'shape' && this.state.frame
    Object.assign(this.state, {
      mode: 'picture',
      sink: null,
      frame: isInShape ? this.state.frame : { alt: '' },
      picture: { chunks: [], scaleX: 100, scaleY: 100 },
      onClose: ({ picture, frame, chars, link }) => {
        if (!chars.isHidden && !chars.isDeleted) this.#addPicture(picture, frame, link)
      },
    })
  }

  #addPicture({ kind, chunks, width, height, scaleX, scaleY }, frame, link) {
    const data = chunks.length === 1 ? chunks[0] : new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0))
    if (chunks.length > 1) {
      let at = 0
      for (const chunk of chunks) {
        data.set(chunk, at)
        at += chunk.length
      }
    }
    if (!data.length) return
    frame.hasContent = true
    const image = addImage(this.doc, (kind === 'dib' && dibToBmp(data)) || data)
    if (!image) return
    const size = (goal, scale) => (goal > 0 && scale > 0 ? (goal * scale) / 100 / TWIPS_PER_PX : undefined)
    frame.image = { type: 'image', image, alt: frame.alt, width: size(width, scaleX), height: size(height, scaleY), link }
    this.story.inlines.push(frame.image)
    this.written++
  }

  openShape() {
    const frame = { alt: '' }
    this.state.frame = frame
    this.state.onClose = () => {
      // Linhas (20) e conectores (32 a 40) não têm o que mostrar em texto corrido
      const isLine = frame.kind === 20 || (frame.kind >= 32 && frame.kind <= 40)
      if (!frame.hasContent && frame.kind !== undefined && ![75, 202].includes(frame.kind) && !isLine) {
        this.doc.warnings.push(DRAWINGS)
      }
    }
  }

  /** Propriedade de forma ou imagem: {\sp{\sn nome}{\sv valor}}. */
  openPropertyValue() {
    const { property, frame } = this.state
    const name = frame && property?.name
    if (name === 'wzDescription') {
      this.capture((text) => {
        frame.alt = text
        if (frame.image) frame.image.alt = text
      })
    } else if (name === 'shapeType') {
      this.capture((text) => {
        frame.kind = Number(text)
      })
    } else if (name !== 'pib') {
      this.skipGroup()
    }
  }

  /* ── Campos ── */

  openField() {
    const { sink, mode } = this.state
    const field = { code: '', sink, mode, written: this.written }
    Object.assign(this.state, {
      field,
      sink: null,
      onClose: () => {
        if (this.written === field.written) sink?.(fieldText(field))
      },
    })
  }

  openFieldResult() {
    const { field } = this.state
    if (!field) return
    this.state.sink = field.sink
    this.state.mode = field.mode
    this.state.link = fieldLink(field.code) || this.state.link
  }
}

/* ── Comandos ── */

const SYMBOLS = {
  '~': '\u00a0', _: '\u2011', '-': '\u00ad', ' ': ' ', '\t': '\t',
  tab: '\t', emdash: '—', endash: '–', emspace: '\u2003', enspace: '\u2002', qmspace: '\u2005',
  lquote: '‘', rquote: '’', ldblquote: '“', rdblquote: '”', bullet: '•',
  zwj: '\u200d', zwnj: '\u200c', zwbo: '\u200b', zwnbo: '\u2060', ltrmark: '\u200e', rtlmark: '\u200f',
}

const isOn = (value) => value !== 0

const toggle = (mark) => (reader, value) => reader.setChars({ [mark]: isOn(value) })
const align = (value) => (reader) => reader.setParagraph({ align: value })
const skip = (reader) => reader.skipGroup()
const inText = (action) => (reader, value) => {
  if (reader.isText) action(reader, value)
}

const paragraphBorder = (reader) => {
  reader.isParagraphBorder = true
  reader.setParagraph({ isRuled: true })
}
const otherBorder = (reader) => {
  reader.isParagraphBorder = false
}
const noBorder = (reader) => {
  if (reader.isParagraphBorder) reader.setParagraph({ isRuled: false })
}

const pending = (changes) => (reader) => Object.assign(reader.story.row(reader.rowDepth).pending, changes)
const picture = (changes) => (reader, value) => {
  if (reader.state.picture) Object.assign(reader.state.picture, changes(value))
}

const WORDS = {
  // Documento
  mac: (reader) => (reader.codePage = 10000),
  pc: (reader) => (reader.codePage = 437),
  pca: (reader) => (reader.codePage = 850),
  ansicpg: (reader, value) => (reader.codePage = value || 1252),
  deff: (reader, value) => (reader.defaultFont = value || 0),
  deflang: (reader, value) => (reader.defaultLanguage = value),
  nofpages: (reader, value) => (reader.doc.pageCount = value || null),

  // Texto
  plain: (reader) => (reader.state.chars = DEFAULT_CHARS),
  b: toggle('bold'),
  i: toggle('italic'),
  ulnone: (reader) => reader.setChars({ underline: false }),
  strike: toggle('strike'),
  striked: toggle('strike'),
  v: toggle('isHidden'),
  deleted: toggle('isDeleted'),
  super: (reader, value) => reader.setChars({ sup: isOn(value), sub: false }),
  sub: (reader, value) => reader.setChars({ sub: isOn(value), sup: false }),
  nosupersub: (reader) => reader.setChars({ sup: false, sub: false }),
  // Em meios-pontos, 6 por padrão: menos de 2 pontos é só ajuste fino
  up: (reader, value = 6) => reader.setChars({ sup: value >= 4, sub: value <= -4 }),
  dn: (reader, value = 6) => reader.setChars({ sub: value >= 4, sup: value <= -4 }),
  f: (reader, value) => reader.setChars({ font: value }),
  cs: (reader, value) => reader.setChars({ isCode: isCodeStyle(reader.styles.get(`c${value}`)?.name || '') }),
  lang: (reader, value) => reader.setChars({ language: value }),
  uc: (reader, value = 1) => (reader.state.unicodeSkip = Math.max(0, value)),

  // Parágrafo
  pard: (reader) => (reader.state.paragraph = DEFAULT_PARAGRAPH),
  ql: align(undefined),
  qc: align('center'),
  qr: align('right'),
  qj: align('justify'),
  li: (reader, value = 0) => reader.setParagraph({ indent: value }),
  fi: (reader, value = 0) => reader.setParagraph({ firstLine: value }),
  s: (reader, value = 0) => reader.setParagraph({ style: value }),
  outlinelevel: (reader, value = 0) => reader.setParagraph({ outline: value }),
  ls: (reader, value = 0) => reader.setParagraph({ list: value }),
  ilvl: (reader, value = 0) => reader.setParagraph({ level: Math.min(8, Math.max(0, value)) }),
  pagebb: (reader, value) => reader.setParagraph({ breakBefore: isOn(value) }),
  intbl: (reader) => reader.setParagraph({ depth: Math.max(1, reader.state.paragraph.depth) }),
  itap: (reader, value = 1) => reader.setParagraph({ depth: Math.min(MAX_DEPTH, Math.max(0, value)) }),
  brdrt: paragraphBorder,
  brdrb: paragraphBorder,
  brdrl: otherBorder,
  brdrr: otherBorder,
  brdrnone: noBorder,
  brdrnil: noBorder,
  par: inText((reader) => reader.endParagraph()),
  '\r': inText((reader) => reader.endParagraph()),
  '\n': inText((reader) => reader.endParagraph()),
  line: (reader) => reader.addBreak(),
  lbr: (reader) => reader.addBreak(),
  page: (reader) => reader.breakPage(),
  sect: inText((reader) => reader.endSection()),
  sbknone: (reader) => (reader.startsSection = false),
  sbkcol: (reader) => (reader.startsSection = false),

  // Tabelas
  trowd: (reader) => reader.story.resetRow(reader.rowDepth),
  trhdr: (reader) => (reader.story.row(reader.rowDepth).isHeader = true),
  trleft: (reader, value = 0) => (reader.story.row(reader.rowDepth).left = value),
  clmrg: pending({ horizontal: 'continue' }),
  clvmgf: pending({ vertical: 'start' }),
  clvmrg: pending({ vertical: 'continue' }),
  cellx(reader, value) {
    const row = reader.story.row(reader.rowDepth)
    row.cells.push({ ...row.pending, right: value })
    row.pending = {}
  },
  cell: inText((reader) => reader.endCell(1)),
  row: inText((reader) => reader.endRow(1)),
  nestcell: inText((reader) => reader.endCell(Math.max(2, reader.rowDepth))),
  nestrow: inText((reader) => reader.endRow(Math.max(2, reader.rowDepth))),

  // Imagens
  wmetafile: picture(() => ({ kind: 'wmf' })),
  dibitmap: picture(() => ({ kind: 'dib' })),
  picwgoal: picture((width) => ({ width })),
  pichgoal: picture((height) => ({ height })),
  picscalex: picture((scaleX) => ({ scaleX })),
  picscaley: picture((scaleY) => ({ scaleY })),
}

for (const side of ['t', 'b', 'l', 'r']) {
  WORDS[`clbrdr${side}`] = otherBorder
  WORDS[`trbrdr${side}`] = otherBorder
}

/** Comandos que abrem um destino: valem para o resto do grupo em que aparecem. */
const DESTINATIONS = {
  fonttbl(reader) {
    reader.setChars({ font: null })
    Object.assign(reader.state, {
      mode: 'fonts',
      sink: (text) => {
        if (reader.font) reader.font.name = (reader.font.name + text).replace(/;.*$/, '')
      },
    })
  },
  stylesheet: (reader) => Object.assign(reader.state, { mode: 'styles', sink: null }),
  listtable: (reader) => Object.assign(reader.state, { mode: 'lists', sink: null }),
  listoverridetable: (reader) => Object.assign(reader.state, { mode: 'lists', sink: null }),
  pn(reader) {
    const numbering = { ordered: true, next: 1 }
    Object.assign(reader.state, {
      mode: 'numbering',
      sink: null,
      numbering,
      onClose: () => reader.setParagraph({ numbering }),
    })
  },
  listtext: (reader) => reader.capture((text) => (reader.story.marker = text)),
  pntext: (reader) => reader.capture((text) => (reader.story.marker = text)),

  // Dados do documento, na codificação dele e não na de uma fonte
  info(reader) {
    reader.state.sink = null
    reader.setChars({ font: null })
  },
  title: (reader) => reader.capture((text) => (reader.doc.meta.title = text)),
  author: (reader) => reader.capture((text) => (reader.doc.meta.author = text)),

  upr: (reader) => Object.assign(reader.state, { mode: 'alternatives', outerMode: reader.state.mode }),
  ud: (reader) => (reader.state.mode = reader.state.outerMode),

  field: (reader) => reader.openField(),
  fldinst(reader) {
    const { field } = reader.state
    if (!field) return
    reader.state.mode = null
    reader.state.sink = (text) => {
      field.code += text
    }
  },
  fldrslt: (reader) => reader.openFieldResult(),
  formfield: (reader) => Object.assign(reader.state, { mode: 'form', sink: null }),

  footnote: (reader) => reader.openNote(),
  bkmkstart: (reader) => reader.capture((text) => reader.story.inlines.push({ type: 'anchor', name: text.trim() })),

  pict: (reader) => reader.openPicture(),
  picprop: (reader) => Object.assign(reader.state, { mode: 'shape', sink: null }),
  shp: (reader) => reader.openShape(),
  shpinst: (reader) => Object.assign(reader.state, { mode: 'shape', sink: null }),
  do: (reader) => Object.assign(reader.state, { mode: 'shape', sink: null }),
  sp: (reader) => (reader.state.property = { name: '' }),
  sn(reader) {
    const { property } = reader.state
    if (property) reader.capture((text) => (property.name = text.trim()))
  },
  sv: (reader) => reader.openPropertyValue(),
  shptxt: (reader) => reader.openTextBox(),
  dptxbxtext: (reader) => reader.openTextBox(),
  object: (reader) => Object.assign(reader.state, { objectSink: reader.state.sink, sink: null }),
  result: (reader) => (reader.state.sink = reader.state.objectSink),

  // Só avisam que o conteúdo é de um programa mais novo
  shppict: () => {},
  nesttableprops: () => {},
  moMath: () => {},
  moMathPara: () => {},
}

const OPTIONAL_DESTINATIONS = new Set([...Object.keys(DESTINATIONS), 'cs'])

for (const name of [
  'colortbl', 'filetbl', 'header', 'headerl', 'headerr', 'headerf', 'footer', 'footerl', 'footerr', 'footerf',
  'ftnsep', 'ftnsepc', 'ftncn', 'aftnsep', 'aftnsepc', 'aftncn', 'xe', 'tc', 'rxe', 'txe', 'private', 'template',
  // Cópias do mesmo conteúdo para programas antigos
  'nonshppict', 'shprslt', 'nonesttables', 'mmathPict',
]) {
  DESTINATIONS[name] = skip
}

Object.assign(WORDS, DESTINATIONS, MATH_WORDS)

const checkbox = (name) => (reader, value) => {
  const { field } = reader.state
  if (field) field.checkbox = { ...field.checkbox, [name]: value === 25 ? undefined : value } // 25: não preenchido
}

const MODE_WORDS = {
  fonts: {
    f(reader, value) {
      reader.font = { name: '', charset: 1 }
      reader.fonts.set(value, reader.font)
    },
    fcharset: (reader, value) => reader.font && (reader.font.charset = value),
    cpg: (reader, value) => reader.font && (reader.font.codePage = value),
  },
  style: {
    s: (reader, value) => (reader.state.style.key = `s${value}`),
    cs: (reader, value) => (reader.state.style.key = `c${value}`),
    sbasedon: (reader, value) => (reader.state.style.base = value === 222 ? null : value), // 222: nenhum
  },
  lists: {
    list: (reader) => Object.assign(reader, { list: { id: null, levels: [] }, level: { format: 0, start: 1 } }),
    listoverride: (reader) =>
      Object.assign(reader, { list: { id: null, levels: [], starts: [] }, level: { format: 0, start: 1 } }),
    lfolevel(reader) {
      if (!reader.list.starts) return
      reader.level = null // sem um \listlevel dentro, muda só o número inicial
      reader.list.starts.push(undefined)
    },
    listlevel(reader) {
      const { levels, starts } = reader.list
      reader.level = { format: 0, start: 1 }
      levels[starts ? starts.length - 1 : levels.length] = reader.level
    },
    levelnfc: (reader, value) => reader.level && (reader.level.format = value),
    levelnfcn: (reader, value) => reader.level && (reader.level.format = value),
    levelstartat(reader, value) {
      if (reader.level) reader.level.start = value
      else reader.list.starts[reader.list.starts.length - 1] = value
    },
    listid(reader, value) {
      reader.list.id = value
      if (!reader.list.starts) reader.lists.set(value, reader.list.levels)
    },
    ls: (reader, value) => reader.list.starts && reader.overrides.set(value, reader.list),
  },
  numbering: {
    pnlvlblt: (reader) => (reader.state.numbering.ordered = false),
    pnlcltr: (reader) => (reader.state.numbering.format = 'lower-alpha'),
    pnucltr: (reader) => (reader.state.numbering.format = 'upper-alpha'),
    pnlcrm: (reader) => (reader.state.numbering.format = 'lower-roman'),
    pnucrm: (reader) => (reader.state.numbering.format = 'upper-roman'),
    pnlvlcont: (reader) => (reader.state.numbering.isContinuation = true),
    pnstart: (reader, value) => (reader.state.numbering.next = value),
    pntxta: skip,
    pntxtb: skip,
  },
  form: { ffres: checkbox('result'), ffdefres: checkbox('initial') },
  ...MATH_MODES,
}

const SIGNATURE = '{\\rtf'

export async function read(bytes) {
  const start = bytes.findIndex((byte) => byte === 0x7b)
  const head = String.fromCharCode(...bytes.subarray(start, start + SIGNATURE.length))
  // Antes da assinatura só se admitem espaços e a marca de UTF-8
  if (start < 0 || start > 16 || head !== SIGNATURE) {
    throw new ConversionError('Este arquivo não é um RTF. Abra-o no programa em que foi criado e salve de novo como RTF.')
  }
  const doc = createDocument()
  new RtfReader(bytes, doc).read(start)
  return doc
}
