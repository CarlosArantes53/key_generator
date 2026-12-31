import { formatNumber } from '../numbering'
import { attr, child, children, find } from '../xml'
import { decodeSymbols } from './symbols'

const OFF = /^(0|false|off|none)$/i

/** Liga/desliga do Word: a tag sozinha liga, w:val="0" desliga e a ausência herda (undefined). */
export const isOn = (element) => (element ? !OFF.test(attr(element, 'w:val') ?? '1') : undefined)

const TWIPS = { pt: 20, in: 1440, cm: 1440 / 2.54, mm: 144 / 2.54, pc: 240, pi: 240 }

/** Medida em twips. O padrão estrito aceita unidade ('1.27cm'); o usual é só o número. */
export function twips(value) {
  const match = /^(-?[\d.]+)([a-z]{2})?$/i.exec(value ?? '')
  return match ? Number(match[1]) * (TWIPS[match[2]?.toLowerCase()] || 1) : undefined
}

const integer = (value) => {
  const number = parseInt(value, 10)
  return Number.isNaN(number) ? undefined : number
}

/* ── Estilos ── */

const HEADING = /^(?:heading|t[ií]tulo|ttulo|titre|[uü]?berschrift|titolo|encabezado|kop|rubrik|overskrift|nag[lł][oó]wek|заголовок|标题|見出し)\s*([1-9])$/i
const TITLE = /^(?:title|t[ií]tulo|ttulo)$/i
const SUBTITLE = /^(?:subtitle|subt[ií]tulo|subttulo)$/i
const QUOTE = /^(?:(?:intense ?)?quot(?:e|ations?)|block ?(?:text|quot(?:e|ation))|cita[cç][aã]o(?: ?(?:intensa|direta|longa))?|citao(?:intensa)?)$/i
const CODE =
  /^(?:html ?(?:code|preformatted|keyboard|sample|typewriter)|(?:source|inline|program) ?(?:code|text)|code(?: ?(?:block|char|text|inline|line|snippet|listing))?|code ?block|verbatim ?(?:char)?|listing|preformatted ?text|c[oó]digo(?:[ -]?fonte)?|texto pr[eé]-?formatado)$/i
const MONOSPACE =
  /\bmono\b|mono$|courier|consolas|menlo|monaco|lucida (?:console|sans typewriter)|andale|fixedsys|terminal|inconsolata|(?:source|fira) code|cascadia|typewriter|roboto mono|ocr/i

export const isMonospace = (font) => MONOSPACE.test(font || '')

const ALIGNMENTS = { center: 'center', right: 'right', end: 'right', both: 'justify', distribute: 'justify' }

const defined = (props) => Object.fromEntries(Object.entries(props).filter(([, value]) => value !== undefined))

function runProperties(rPr) {
  if (!rPr) return {}
  const fonts = child(rPr, 'w:rFonts')
  const underline = attr(child(rPr, 'w:u'), 'w:val')
  const strikes = [isOn(child(rPr, 'w:strike')), isOn(child(rPr, 'w:dstrike'))]
  return defined({
    bold: isOn(child(rPr, 'w:b')),
    italic: isOn(child(rPr, 'w:i')),
    strike: strikes.includes(true) || (strikes.includes(false) ? false : undefined),
    underline: underline && underline !== 'none',
    vertical: attr(child(rPr, 'w:vertAlign'), 'w:val'),
    hidden: isOn(child(rPr, 'w:vanish')),
    // Fonte de tema não tem nome aqui, mas anula a herdada
    font: attr(fonts, 'w:asciiTheme') ? '' : attr(fonts, 'w:ascii') ?? attr(fonts, 'w:hAnsi'),
    language: attr(child(rPr, 'w:lang'), 'w:val'),
  })
}

const hasBorder = (borders, sides) =>
  sides.some((side) => !['nil', 'none', undefined].includes(attr(child(borders, side), 'w:val')))

function paragraphProperties(pPr) {
  if (!pPr) return {}
  const numbering = child(pPr, 'w:numPr')
  const indent = child(pPr, 'w:ind')
  const borders = child(pPr, 'w:pBdr')
  return defined({
    align: attr(child(pPr, 'w:jc'), 'w:val'),
    outline: integer(attr(child(pPr, 'w:outlineLvl'), 'w:val')),
    numId: attr(child(numbering, 'w:numId'), 'w:val'),
    level: integer(attr(child(numbering, 'w:ilvl'), 'w:val')),
    indent: twips(attr(indent, 'w:left') ?? attr(indent, 'w:start')),
    hanging: twips(attr(indent, 'w:hanging')),
    pageBreakBefore: isOn(child(pPr, 'w:pageBreakBefore')),
    // Com borda também dos lados é uma caixa, não uma linha
    hasLine: borders
      ? hasBorder(borders, ['w:top', 'w:bottom', 'w:between']) && !hasBorder(borders, ['w:left', 'w:right'])
      : undefined,
  })
}

/** Título pelo nível de tópico ou pelo nome, no estilo ou no mais próximo de que ele deriva. */
function headingLevel(chain) {
  for (const { names, paragraph } of chain) {
    if (paragraph.outline !== undefined) return paragraph.outline < 9 ? paragraph.outline + 1 : null
    for (const name of names) {
      if (HEADING.test(name)) return Number(HEADING.exec(name)[1])
      if (TITLE.test(name)) return 1
      if (SUBTITLE.test(name)) return 2
    }
  }
  return null
}

export class Styles {
  #byId = new Map()
  #resolved = new Map()

  constructor(root) {
    const defaults = child(root, 'w:docDefaults')
    this.defaults = {
      names: [],
      run: runProperties(child(child(defaults, 'w:rPrDefault'), 'w:rPr')),
      paragraph: paragraphProperties(child(child(defaults, 'w:pPrDefault'), 'w:pPr')),
    }
    for (const style of children(root, 'w:style')) {
      const id = attr(style, 'w:styleId')
      const type = attr(style, 'w:type') || 'paragraph'
      this.#byId.set(id, {
        id,
        names: [attr(child(style, 'w:name'), 'w:val'), id].filter(Boolean),
        parent: attr(child(style, 'w:basedOn'), 'w:val'),
        run: runProperties(child(style, 'w:rPr')),
        paragraph: paragraphProperties(child(style, 'w:pPr')),
        element: style,
      })
      if (type === 'paragraph' && !OFF.test(attr(style, 'w:default') ?? '0')) this.normalId = id
    }
    this.normal = this.resolve(this.normalId)
    // Documento todo datilografado em Courier: a fonte não quer dizer código
    this.isMonospaceBody = isMonospace(this.normal.run.font ?? this.defaults.run.font)
  }

  /** Estilo com tudo o que herda. */
  resolve(id) {
    if (!this.#resolved.has(id)) this.#resolved.set(id, this.#build(id))
    return this.#resolved.get(id)
  }

  #build(id) {
    const chain = []
    for (let next = id; next && !chain.some((style) => style.id === next); next = chain.at(-1).parent) {
      // Estilo citado mas não descrito: sobra o que o nome diz
      chain.push(this.#byId.get(next) || { id: next, names: [next], run: {}, paragraph: {} })
    }
    const names = chain.flatMap((style) => style.names)
    const heading = headingLevel(chain)
    const isTitle = heading === 1 && names.some((name) => TITLE.test(name)) && !names.some((name) => HEADING.test(name))
    return {
      ids: chain.map((style) => style.id),
      elements: chain.map((style) => style.element).filter(Boolean),
      heading,
      isTitle,
      isSubtitle: heading === 2 && names.some((name) => SUBTITLE.test(name)),
      isQuote: names.some((name) => QUOTE.test(name)),
      isCode: names.some((name) => CODE.test(name)),
      run: Object.assign({}, ...chain.map((style) => style.run).reverse()),
      paragraph: Object.assign({}, ...chain.map((style) => style.paragraph).reverse()),
    }
  }

  /** Tudo o que decide o papel do parágrafo: estilo, numeração e formatação direta. */
  paragraph(pPr, numbering) {
    const id = attr(child(pPr, 'w:pStyle'), 'w:val') ?? this.normalId
    const style = this.resolve(id)
    const own = paragraphProperties(pPr)
    const inherited = { ...this.defaults.paragraph, ...style.paragraph }

    const heading = own.outline === undefined ? style.heading : own.outline < 9 ? own.outline + 1 : null
    const numId = own.numId ?? inherited.numId
    const levelIndex = own.level ?? inherited.level ?? numbering.linkedLevel(numId, style.ids) ?? 0
    const level = numbering.level(numId, levelIndex)
    // O recuo da numeração vale mais que o do estilo, a não ser que ela venha do próprio estilo
    const indents = own.numId === undefined ? [inherited.indent, level?.indent] : [level?.indent, inherited.indent]
    const isStructural = heading !== null || style.isQuote
    const base = { ...this.defaults.run, ...style.run }
    // Número digitado à mão ('b)' e uma tabulação): o parágrafo começa à esquerda, onde está o número
    const hanging = level ? 0 : own.hanging ?? inherited.hanging ?? 0
    return {
      heading,
      isTitle: style.isTitle && heading === 1,
      isSubtitle: style.isSubtitle && heading === 2,
      isQuote: style.isQuote,
      isCode: style.isCode && heading === null,
      align: ALIGNMENTS[style.isQuote ? own.align : own.align ?? inherited.align],
      indent: (own.indent ?? indents.find((indent) => indent !== undefined) ?? 0) - hanging,
      hanging,
      ownIndent: own.indent,
      numId: level ? numId : null,
      level: levelIndex,
      pageBreakBefore: own.pageBreakBefore ?? inherited.pageBreakBefore ?? false,
      hasLine: own.hasLine ?? inherited.hasLine ?? false,
      // A aparência do título e da citação é dada pelo papel deles, não vira marca no texto
      run: isStructural ? { language: base.language, hidden: base.hidden } : base,
    }
  }

  /** Formatação final de um trecho. `inherited` é o `run` do parágrafo. */
  run(rPr, inherited) {
    const own = runProperties(rPr)
    const styleId = attr(child(rPr, 'w:rStyle'), 'w:val')
    const style = styleId ? this.resolve(styleId) : null
    const character = style?.run || {}
    const value = (name) => own[name] ?? character[name] ?? inherited[name]
    // Ligado no estilo do parágrafo e no do trecho, um anula o outro (ECMA-376, 17.7.3)
    const toggle = (name) => own[name] ?? Boolean(character[name]) !== Boolean(inherited[name])
    const font = value('font') || ''
    const isCodeFont = !this.isMonospaceBody && isMonospace(font)
    const marks = {
      bold: toggle('bold'),
      italic: toggle('italic'),
      strike: toggle('strike'),
      underline: value('underline'),
      sup: value('vertical') === 'superscript',
      sub: value('vertical') === 'subscript',
      code: isCodeFont || Boolean(style?.isCode),
    }
    return {
      marks,
      font,
      language: value('language'),
      hidden: toggle('hidden'),
      isCodeFont: isCodeFont && !style?.isCode,
    }
  }
}

/* ── Numeração ── */

const LEVELS = 9
// Letra ou número além do próprio contador: 'Cláusula %1', '%1.%2'. Lista comum perderia esse texto
const isPlainNumber = (text, index) => new RegExp(`^[^\\p{L}\\p{N}%]*%${index + 1}[^\\p{L}\\p{N}%]*$`, 'u').test(text)
const CHECKBOXES = { '☐': false, '☑': true, '☒': true }

const LIST_FORMATS = { lowerLetter: 'lower-alpha', upperLetter: 'upper-alpha', lowerRoman: 'lower-roman', upperRoman: 'upper-roman' }

function wordNumber(value, format) {
  if (format === 'none') return ''
  if (format === 'decimalZero') return String(value).padStart(2, '0')
  if (format === 'ordinal') return `${value}º`
  return formatNumber(value, LIST_FORMATS[format])
}

function readLevel(element) {
  const value = (name) => attr(child(element, name), 'w:val')
  const format = value('w:numFmt') || 'decimal'
  const text = value('w:lvlText') ?? ''
  return {
    start: integer(value('w:start')) ?? 1,
    format,
    text: format === 'bullet' ? decodeSymbols(text, runProperties(child(element, 'w:rPr')).font) : text,
    suffix: value('w:suff') || 'tab',
    restart: integer(value('w:lvlRestart')),
    isLegal: isOn(child(element, 'w:isLgl')),
    styleId: value('w:pStyle'),
    indent: paragraphProperties(child(element, 'w:pPr')).indent,
  }
}

export class Numbering {
  #abstracts = new Map()
  #nums = new Map()
  #counters = new Map()
  #started = new Set()

  constructor(root, styles) {
    const styleLinks = new Map()
    for (const element of children(root, 'w:abstractNum')) {
      const id = attr(element, 'w:abstractNumId')
      const levels = []
      for (const level of children(element, 'w:lvl')) levels[integer(attr(level, 'w:ilvl')) ?? 0] = readLevel(level)
      this.#abstracts.set(id, { id, levels, linkTo: attr(child(element, 'w:numStyleLink'), 'w:val') })
      const styleLink = attr(child(element, 'w:styleLink'), 'w:val')
      if (styleLink) styleLinks.set(styleLink, id)
    }
    for (const element of children(root, 'w:num')) {
      const overrides = []
      for (const override of children(element, 'w:lvlOverride')) {
        const level = child(override, 'w:lvl')
        overrides[integer(attr(override, 'w:ilvl')) ?? 0] = {
          level: level && readLevel(level),
          start: integer(attr(child(override, 'w:startOverride'), 'w:val')),
        }
      }
      this.#nums.set(attr(element, 'w:numId'), {
        abstractId: attr(child(element, 'w:abstractNumId'), 'w:val'),
        overrides,
      })
    }
    // Lista definida em um estilo de lista: a definição real está em outra numeração
    for (const num of this.#nums.values()) {
      const linkTo = this.#abstracts.get(num.abstractId)?.linkTo
      if (!linkTo) continue
      const styleNum = this.#nums.get(styles.resolve(linkTo).paragraph.numId)
      num.abstractId = styleLinks.get(linkTo) ?? styleNum?.abstractId ?? num.abstractId
    }
  }

  /** Definição de um nível, ou null quando não há numeração ali. */
  level(numId, index) {
    const num = this.#nums.get(numId)
    const levels = num && this.#abstracts.get(num.abstractId)?.levels
    if (!levels || !(index >= 0 && index < LEVELS)) return null
    const base = num.overrides[index]?.level || levels[index]
    if (!base) return null
    const start = num.overrides[index]?.start ?? base.start
    return start === base.start ? base : { ...base, start }
  }

  /** Nível ligado a um dos estilos, para estilos que só citam a numeração. */
  linkedLevel(numId, styleIds) {
    if (!this.#nums.has(numId)) return undefined
    for (let index = 0; index < LEVELS; index++) {
      if (styleIds.includes(this.level(numId, index)?.styleId)) return index
    }
    return undefined
  }

  /**
   * Avança a contagem e descreve o parágrafo numerado, ou null se nada aparece na frente dele.
   *   isList: cabe em uma lista comum. Senão `label` precisa ir para o texto ('Cláusula 2', '1.3')
   */
  next(numId, index) {
    const level = this.level(numId, index)
    if (!level || (level.format !== 'bullet' && !level.text) || (level.format === 'none' && !/[^%\d\s]/.test(level.text))) {
      return null
    }
    const { abstractId, overrides } = this.#nums.get(numId)
    const isBullet = level.format === 'bullet' || !level.text.includes('%')
    const counters = this.#count(abstractId, numId, index, level, overrides)
    const label = level.text.replace(/%([1-9])/g, (_, digit) => {
      const other = Number(digit) - 1
      const format = level.isLegal && other < index ? 'decimal' : this.level(numId, other)?.format
      return wordNumber(counters[other] ?? this.level(numId, other)?.start ?? 1, format)
    })
    return {
      key: abstractId,
      level: index,
      ordered: !isBullet,
      format: isBullet ? undefined : LIST_FORMATS[level.format],
      value: counters[index],
      isList: isBullet ? !/\p{L}{2}/u.test(level.text) : isPlainNumber(level.text, index),
      label: label + (level.suffix === 'nothing' ? '' : ' '),
      checked: isBullet ? CHECKBOXES[level.text] : undefined,
    }
  }

  // A contagem é da definição, não do numId: duas numerações da mesma definição continuam uma à outra
  #count(abstractId, numId, index, level, overrides) {
    if (!this.#counters.has(abstractId)) this.#counters.set(abstractId, [])
    const counters = this.#counters.get(abstractId)
    if (!this.#started.has(numId)) {
      this.#started.add(numId)
      overrides.forEach((override, i) => {
        if (override.start !== undefined) counters[i] = undefined
      })
    }
    counters[index] = counters[index] === undefined ? level.start : counters[index] + 1
    // Para o Word, um nível pulado já teve o primeiro item: depois de um 'a)' sem '1.' vem o '2.'
    for (let outer = 0; outer < index; outer++) counters[outer] ??= this.level(numId, outer)?.start
    for (let deeper = index + 1; deeper < LEVELS; deeper++) {
      const restart = this.level(numId, deeper)?.restart ?? LEVELS
      if (index < restart) counters[deeper] = undefined
    }
    return counters
  }
}

/** A primeira linha do estilo de tabela tem aparência própria (negrito ou fundo)? */
export function hasHeaderLook(style) {
  return style.elements.some((element) =>
    children(element, 'w:tblStylePr').some(
      (part) =>
        attr(part, 'w:type') === 'firstRow' &&
        (isOn(child(child(part, 'w:rPr'), 'w:b')) || Boolean(find(child(part, 'w:tcPr'), 'w:shd')))
    )
  )
}
