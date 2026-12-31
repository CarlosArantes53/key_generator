import { attr, child, children } from '../xml'
import { isCodeStyle, isMonospace, styleRole } from './odtRtfStyle'
import { decodeSymbols } from './symbols'

const PX = { cm: 96 / 2.54, mm: 96 / 25.4, in: 96, inch: 96, pt: 96 / 72, pc: 16, px: 1 }

/** '2.5cm' → px, ou undefined. */
export function toPx(length) {
  const match = /^\s*(-?[\d.]+)\s*(cm|mm|inch|in|pt|pc|px)\s*$/.exec(length || '')
  return match ? Number(match[1]) * PX[match[2]] : undefined
}

/** Marcas que as propriedades de texto definem; as que não aparecem são herdadas. */
function marksOf(text) {
  const marks = {}
  const weight = text['fo:font-weight']
  if (weight) marks.bold = weight === 'bold' || Number(weight) >= 600
  if (text['fo:font-style']) marks.italic = text['fo:font-style'] !== 'normal'
  const underline = text['style:text-underline-style']
  if (underline) marks.underline = underline !== 'none'
  const strike = text['style:text-line-through-style'] || text['style:text-line-through-type']
  if (strike) marks.strike = strike !== 'none'
  const position = text['style:text-position']
  if (position) {
    marks.sup = /^\s*(super|[1-9])/.test(position)
    marks.sub = /^\s*(sub|-[1-9])/.test(position)
  }
  return marks
}

const ALIGNMENTS = { center: 'center', right: 'right', end: 'right', justify: 'justify' }

const breaksPage = (value) => ['page', 'even-page', 'odd-page'].includes(value)

const isDrawn = (border) => border !== undefined && border !== 'none' && !/^0(\D|$)/.test(border)

const CHECKBOXES = { '☐': false, '☑': true, '☒': true }
const LIST_FORMATS = { a: 'lower-alpha', A: 'upper-alpha', i: 'lower-roman', I: 'upper-roman' }

/** Estilos de um ODT, com a herança (style:parent-style-name) já resolvida. */
export class OdtStyles {
  #elements = new Map() // 'família:nome' → elemento
  #resolved = new Map()
  #fonts = new Map()
  #lists = new Map()
  #outline = null
  #automatic

  /** `content` e `styles` são as raízes de content.xml e styles.xml. */
  constructor(content, styles) {
    this.#automatic = child(content, 'office:automatic-styles')
    // Os estilos automáticos de styles.xml são dos cabeçalhos e repetem nomes: ficam de fora
    for (const group of [child(styles, 'office:styles'), this.#automatic]) {
      for (const element of children(group)) {
        const name = attr(element, 'style:name')
        const family = attr(element, 'style:family')
        if (element.name === 'style:style') this.#elements.set(`${family}:${name}`, element)
        else if (element.name === 'style:default-style') this.#elements.set(`${family}:`, element)
        else if (element.name === 'text:list-style') this.#lists.set(name, element)
        else if (element.name === 'text:outline-style') this.#outline = element
      }
    }
    for (const root of [styles, content]) {
      for (const font of children(child(root, 'office:font-face-decls'), 'style:font-face')) {
        this.#fonts.set(attr(font, 'style:name'), attr(font, 'svg:font-family') || '')
      }
    }
    /** Propriedades de texto que valem para o documento todo. */
    this.defaultText = child(this.#elements.get('paragraph:'), 'style:text-properties')?.attribs || {}
  }

  #font(text) {
    const name = text['style:font-name'] || ''
    const family = this.#fonts.get(name) || text['fo:font-family'] || name
    return family.split(',')[0].replace(/['"]/g, '').trim()
  }

  /** Estilo com os ancestrais, do mais geral para o mais específico. */
  #resolve(family, name, describe) {
    const key = `${family}:${name || ''}`
    if (!this.#resolved.has(key)) {
      const chain = []
      for (let next = name; next; next = attr(chain[0], 'style:parent-style-name')) {
        const element = this.#elements.get(`${family}:${next}`)
        if (!element || chain.includes(element)) break
        chain.unshift(element)
      }
      this.#resolved.set(key, describe.call(this, chain))
    }
    return this.#resolved.get(key)
  }

  paragraph(name) {
    return this.#resolve('paragraph', name, (chain) => {
      const text = propertiesOf(chain, 'text')
      const paragraph = propertiesOf(chain, 'paragraph')
      const outline = lastOf(chain, 'style:default-outline-level')
      return {
        marks: marksOf(text),
        // O destaque que vem do estilo do título ou da citação já é dado pelo próprio bloco
        ownMarks: marksOf(propertiesOf(chain.filter((element) => element.parent === this.#automatic), 'text')),
        font: this.#font({ ...this.defaultText, ...text }),
        role: Number(outline) ? { role: 'heading', level: Number(outline) } : namesOf(chain).map(styleRole).find(Boolean),
        align: ALIGNMENTS[paragraph['fo:text-align']],
        breakBefore: breaksPage(paragraph['fo:break-before']) || Boolean(lastOf(chain, 'style:master-page-name')),
        breakAfter: breaksPage(paragraph['fo:break-after']),
        isRuled: ['fo:border', 'fo:border-top', 'fo:border-bottom'].some((side) => isDrawn(paragraph[side])),
        listStyle: lastOf(chain, 'style:list-style-name'),
      }
    })
  }

  text(name) {
    return this.#resolve('text', name, (chain) => {
      const text = propertiesOf(chain, 'text')
      const font = this.#font(text)
      const marks = marksOf(text)
      if (font) marks.code = isMonospace(font)
      if (namesOf(chain).some(isCodeStyle)) marks.code = true
      return { marks, font, isHidden: text['text:display'] === 'none' }
    })
  }

  /** Largura da coluna: { width } em px ou { share } em partes do total. */
  column(name) {
    return this.#resolve('table-column', name, (chain) => {
      const column = propertiesOf(chain, 'table-column')
      return { width: toPx(column['style:column-width']), share: parseFloat(column['style:rel-column-width']) || undefined }
    })
  }

  table(name) {
    return this.#resolve('table', name, (chain) => ({
      breakBefore:
        breaksPage(propertiesOf(chain, 'table')['fo:break-before']) || Boolean(lastOf(chain, 'style:master-page-name')),
    }))
  }

  isHiddenSection(name) {
    return this.#resolve('section', name, (chain) => propertiesOf(chain, 'section')['text:display'] === 'none')
  }

  /** Marcador de um nível (a partir de 0) de um estilo de lista. */
  listLevel(name, level) {
    return this.#describeLevel(this.#lists.get(name), level)
  }

  outlineLevel(level) {
    return this.#describeLevel(this.#outline, level)
  }

  #describeLevel(list, index) {
    const element = children(list).find((item) => attr(item, 'text:level') === String(index + 1))
    if (element?.name !== 'text:list-level-style-number' && element?.name !== 'text:outline-level-style') {
      const font = this.#font(child(element, 'style:text-properties')?.attribs || {})
      return { ordered: false, start: 1, checked: CHECKBOXES[decodeSymbols(attr(element, 'text:bullet-char') || '', font)] }
    }
    return {
      ordered: true,
      isShown: Boolean(attr(element, 'style:num-format')),
      format: LIST_FORMATS[attr(element, 'style:num-format')],
      start: Number(attr(element, 'text:start-value') ?? 1),
      prefix: attr(element, 'style:num-prefix') || '',
      suffix: attr(element, 'style:num-suffix') || '',
      shown: Number(attr(element, 'text:display-levels')) || 1,
    }
  }
}

const propertiesOf = (chain, kind) =>
  Object.assign({}, ...chain.map((element) => child(element, `style:${kind}-properties`)?.attribs))

const lastOf = (chain, name) => chain.reduce((value, element) => attr(element, name) ?? value, undefined)

/** Nomes do estilo e dos ancestrais, a partir do próprio. */
const namesOf = (chain) =>
  chain
    .toReversed()
    .flatMap((element) => [attr(element, 'style:display-name'), attr(element, 'style:name')])
    .filter(Boolean)
