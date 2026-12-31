import { attr, child, children, find, findAll, parseXml, textOf } from '../xml'
import { contents, joinLink } from './docxPackage'
import { isOn } from './docxStyles'
import { decodeSymbols } from './symbols'

const CHARTS = 'Os gráficos do Word não são imagens e ficaram de fora. Para levá-los, copie e cole cada um como imagem no Word.'

const EMU_PER_PX = 9525
const isTrue = (value) => /^(1|true|on)$/i.test(value)
const PX = { pt: 4 / 3, in: 96, px: 1, cm: 96 / 2.54, mm: 96 / 25.4 }

/* ── Campos ── */

/** Link de um campo HYPERLINK "url" \l "âncora", ou null para os outros campos. */
function fieldLink(instruction) {
  const [name, ...parts] = instruction.match(/"(?:[^"\\]|\\.)*"|\S+/g) || []
  if (name?.toUpperCase() !== 'HYPERLINK') return null
  const unquote = (part = '') => part.replace(/^"|"$/g, '').replace(/\\(.)/g, '$1')
  let target = ''
  let anchor
  for (let i = 0; i < parts.length; i++) {
    const option = /^\\([a-z])$/i.exec(parts[i])?.[1].toLowerCase()
    if (option === 'l') anchor = unquote(parts[++i])
    else if (option === 'o' || option === 't') i++
    else if (!option) target ||= unquote(parts[i])
  }
  return joinLink(target, anchor)
}

/** Texto dos campos de formulário que o Word desenha sozinho, sem guardar o resultado. */
function formFieldText(fldChar) {
  const data = child(fldChar, 'w:ffData')
  const checkBox = child(data, 'w:checkBox')
  if (checkBox) return isOn(child(checkBox, 'w:checked') || child(checkBox, 'w:default')) ? '☑' : '☐'
  const list = child(data, 'w:ddList')
  const chosen = attr(child(list, 'w:result') || child(list, 'w:default'), 'w:val') || 0
  return attr(children(list, 'w:listEntry')[chosen], 'w:val') || ''
}

/* ── Fórmulas ── */

const mathValue = (element, name) => attr(child(element, name), 'm:val')

const flat = (parts) => parts.map(({ text }) => text).join('')

/** Entre parênteses quando não é um termo só. */
function grouped(parts) {
  return /^[\p{L}\p{N}.,]*$/u.test(flat(parts)) ? parts : [{ text: '(' }, ...parts, { text: ')' }]
}

function joined(lists, separator) {
  return lists.flatMap((parts, i) => (i ? [{ text: separator }, ...parts] : parts))
}

/** Fórmula em uma linha de texto: [{ text, sup?, sub? }]. */
function linearMath(element) {
  if (!element) return []
  const part = (name) => linearMath(child(element, name))
  const parts = (name) => children(element, name).map(linearMath)
  // Expoente de expoente não tem marca própria
  const script = (name, mark) => {
    const inner = part(name)
    if (!flat(inner)) return []
    return inner.some(({ sup, sub }) => sup || sub)
      ? [{ text: mark === 'sup' ? '^' : '_' }, { text: '(' }, ...inner, { text: ')' }]
      : inner.map((item) => ({ ...item, [mark]: true }))
  }
  switch (element.name) {
    case 'm:r':
      return [{ text: [...children(element, 'm:t'), ...children(element, 'w:t')].map(textOf).join('') }]
    case 'm:f':
      return [...grouped(part('m:num')), { text: '/' }, ...grouped(part('m:den'))]
    case 'm:sSup':
    case 'm:sSub':
    case 'm:sSubSup':
      return [...part('m:e'), ...script('m:sub', 'sub'), ...script('m:sup', 'sup')]
    case 'm:sPre':
      return [...script('m:sub', 'sub'), ...script('m:sup', 'sup'), ...part('m:e')]
    case 'm:limLow':
      return [...part('m:e'), ...script('m:lim', 'sub')]
    case 'm:limUpp':
      return [...part('m:e'), ...script('m:lim', 'sup')]
    case 'm:nary': {
      const sign = mathValue(child(element, 'm:naryPr'), 'm:chr') || '∫'
      return [{ text: sign }, ...script('m:sub', 'sub'), ...script('m:sup', 'sup'), { text: ' ' }, ...part('m:e')]
    }
    case 'm:rad':
      return [...script('m:deg', 'sup'), { text: '√' }, ...grouped(part('m:e'))]
    case 'm:d': {
      const properties = child(element, 'm:dPr')
      const separator = mathValue(properties, 'm:sepChr') ?? '|'
      return [
        { text: mathValue(properties, 'm:begChr') ?? '(' },
        ...joined(parts('m:e'), separator),
        { text: mathValue(properties, 'm:endChr') ?? ')' },
      ]
    }
    case 'm:func':
      return [...part('m:fName'), { text: ' ' }, ...part('m:e')]
    case 'm:acc':
      return [...part('m:e'), { text: mathValue(child(element, 'm:accPr'), 'm:chr') ?? '\u0302' }]
    case 'm:m':
      return joined(children(element, 'm:mr').map((row) => joined(children(row, 'm:e').map(linearMath), ', ')), '; ')
    case 'm:eqArr':
      return joined(parts('m:e'), '; ')
    default:
      return contents(element).flatMap(linearMath)
  }
}

/* ── Desenhos ── */

/** Visita as imagens e caixas de texto de um desenho, sem entrar no texto das caixas. */
function visitDrawing(node, visit) {
  for (const next of contents(node)) {
    visit(next)
    if (next.name !== 'w:txbxContent') visitDrawing(next, visit)
  }
}

const emu = (element, name) => Number(attr(element, name)) / EMU_PER_PX || undefined

const cssLength = (style, name) => {
  const match = new RegExp(`(?:^|;)\\s*${name}:\\s*([\\d.]+)(pt|in|px|cm|mm)\\b`, 'i').exec(style || '')
  return match ? Number(match[1]) * PX[match[2].toLowerCase()] : undefined
}

/** Corte e giro da imagem, ou null quando ela aparece inteira e em pé. */
function pictureEdits(blipFill, transform) {
  const source = child(blipFill, 'a:srcRect')
  // Aceita '12500' (milésimos de %) e '12.5%'
  const crop = ['l', 't', 'r', 'b'].map((side) => {
    const value = attr(source, side) || '0'
    return Math.min(0.99, Math.max(0, parseFloat(value) / (value.endsWith('%') ? 100 : 100000) || 0))
  })
  const turns = (((Math.round(Number(attr(transform, 'rot') || 0) / 5400000) % 4) + 4) % 4)
  const isCropped = crop.some((side) => side > 0.001) && crop[0] + crop[2] < 1 && crop[1] + crop[3] < 1
  return isCropped || turns ? { crop: isCropped ? crop : [0, 0, 0, 0], turns } : null
}

/**
 * Lê o texto de um parágrafo. `inlines` pode ter, além dos do modelo, os marcadores 'pagebreak' e
 * 'rule', que dividem o parágrafo; `boxes` são as caixas de texto, que vão depois dele.
 */
export class InlineReader {
  inlines = []
  boxes = []

  constructor(part, runFormat) {
    this.part = part
    this.shared = part.shared
    this.runFormat = runFormat
  }

  read(element, link = null) {
    for (const node of contents(element)) {
      if (node.name === 'w:r') this.#run(node, link)
      else if (node.name === 'w:hyperlink') this.read(node, this.part.link(node) || link)
      else if (node.name === 'w:fldSimple') this.read(node, fieldLink(attr(node, 'w:instr') || '') || link)
      else if (node.name === 'w:sdt') this.#checkbox(node, link)
      else if (node.name === 'w:bookmarkStart') this.inlines.push({ type: 'anchor', name: attr(node, 'w:name') })
      else if (node.name === 'm:oMath') this.#math(node, link)
      else if (node.name === 'm:oMathPara') this.read(node, link)
    }
    return this
  }

  /** Campo malformado não pode esconder nem transformar em link o resto do documento. */
  closeFields() {
    for (const field of this.part.fields) {
      this.inlines.push(...field.skipped.splice(0))
      Object.assign(field, { isCode: false, link: null })
    }
    return this
  }

  #push(inline, link) {
    // O código do campo não é texto; só o resultado, que vem depois de "separate"
    const code = this.part.fields.find((field) => field.isCode)
    if (code) {
      code.skipped.push(inline)
      return
    }
    const target = link || this.part.fields.findLast((field) => field.link)?.link
    if (target && inline.type === 'text') Object.assign(inline, { link: target, underline: false }) // o sublinhado é do link
    else if (target && inline.type === 'image') inline.link ||= target
    this.inlines.push(inline)
  }

  #text(text, format, link) {
    if (!text || format.hidden) return
    this.#push({ type: 'text', text, ...format.marks, isCodeFont: format.isCodeFont }, link)
    const { languages } = this.shared
    if (format.language) languages.set(format.language, (languages.get(format.language) || 0) + text.length)
  }

  #run(run, link) {
    const format = this.shared.styles.run(child(run, 'w:rPr'), this.runFormat)
    let hasOwnNoteMark = false
    for (const node of contents(run)) {
      switch (node.name) {
        case 'w:t':
          if (!hasOwnNoteMark) this.#text(decodeSymbols(readText(node), format.font), format, link)
          break
        case 'w:tab':
        case 'w:ptab':
          this.#text('\t', format, link)
          break
        case 'w:noBreakHyphen':
          this.#text('\u2011', format, link)
          break
        case 'w:softHyphen':
          this.#text('\u00ad', format, link)
          break
        case 'w:sym': {
          const code = parseInt(attr(node, 'w:char'), 16)
          const font = attr(node, 'w:font') || format.font
          if (code) this.#text(decodeSymbols(String.fromCharCode(code), font), format, link)
          break
        }
        case 'w:br':
          this.#push({ type: attr(node, 'w:type') === 'page' ? 'pagebreak' : 'break' }, link)
          break
        case 'w:cr':
          this.#push({ type: 'break' }, link)
          break
        case 'w:fldChar':
          this.#field(node, format, link)
          break
        case 'w:instrText': {
          const field = this.part.fields.at(-1)
          if (field?.isCode) field.instruction += textOf(node)
          break
        }
        case 'w:footnoteReference':
        case 'w:endnoteReference':
          this.#push({ type: 'note', note: `${node.name}:${attr(node, 'w:id')}` }, link)
          hasOwnNoteMark = isTrue(attr(node, 'w:customMarkFollows'))
          break
        case 'w:ruby':
          this.read(child(node, 'w:rubyBase'), link)
          this.#text('(', format, link)
          this.read(child(node, 'w:rt'), link)
          this.#text(')', format, link)
          break
        case 'w:drawing':
          if (!format.hidden) this.#drawing(node, link)
          break
        case 'w:pict':
        case 'w:object':
          if (!format.hidden) this.#legacyDrawing(node, format, link)
          break
      }
    }
  }

  #field(node, format, link) {
    const { fields } = this.part
    const type = attr(node, 'w:fldCharType')
    if (type === 'begin') {
      this.#text(formFieldText(node), format, link)
      fields.push({ instruction: '', isCode: true, link: null, skipped: [] })
    } else if (type === 'separate' && fields.length) {
      const field = fields.at(-1)
      field.isCode = false
      field.skipped = []
      field.link = fieldLink(field.instruction)
    } else if (type === 'end') {
      fields.pop()
    }
  }

  #checkbox(sdt, link) {
    const isChecked = attr(child(child(child(sdt, 'w:sdtPr'), 'w14:checkbox'), 'w14:checked'), 'w14:val')
    this.#push({ type: 'text', text: isTrue(isChecked) ? '☑' : '☐', isControl: true }, link)
  }

  #math(node, link) {
    for (const { text, sup, sub } of linearMath(node)) this.#push({ type: 'text', text, sup, sub }, link)
  }

  #image(ids, edits, inline, link) {
    const image = this.part.image(ids.filter(Boolean), edits)
    if (image) this.#push({ type: 'image', image, ...inline }, link)
  }

  #drawing(drawing, outerLink) {
    const frame = child(drawing, 'wp:inline') || child(drawing, 'wp:anchor')
    const properties = child(frame, 'wp:docPr')
    if (isTrue(attr(properties, 'hidden'))) return
    const alt = attr(properties, 'descr') || ''
    const ownLink = child(properties, 'a:hlinkClick')
    const link = (ownLink && this.part.link(ownLink)) || outerLink
    const extent = child(frame, 'wp:extent')
    const graphic = child(frame, 'a:graphic')
    const isSinglePicture = Boolean(child(child(graphic, 'a:graphicData'), 'pic:pic'))
    // Em um grupo as medidas são relativas ao tamanho interno dele
    const scale = Number(attr(extent, 'cx')) / Number(attr(find(graphic, 'a:chExt'), 'cx')) || 1

    visitDrawing(graphic, (node) => {
      if (node.name === 'w:txbxContent') {
        this.boxes.push(node)
      } else if (node.name === 'a:blip') {
        const blipFill = node.parent
        const owner = blipFill.parent
        const transform = child(owner.name === 'pic:pic' ? child(owner, 'pic:spPr') : owner, 'a:xfrm')
        const edits = pictureEdits(blipFill, transform)
        const own = child(transform, 'a:ext')
        const [box, factor] = isSinglePicture && !edits?.turns && extent ? [extent, 1] : [own, isSinglePicture ? 1 : scale]
        let size = { width: emu(box, 'cx') * factor || undefined, height: emu(box, 'cy') * factor || undefined }
        if (edits && edits.turns % 2) size = { width: size.height, height: size.width }
        const extensions = children(child(node, 'a:extLst')).flatMap((extension) => children(extension))
        const vector = extensions.find(({ name }) => name.endsWith('svgBlip'))
        this.#image([attr(node, 'r:embed'), attr(vector, 'r:embed'), attr(node, 'r:link')], edits, { alt, ...size }, link)
      } else if (/(^|:)chart$/.test(node.name)) {
        this.shared.doc.warnings.push(CHARTS)
      } else if (/(^|:)relIds$/.test(node.name)) {
        this.#diagram(attr(node, 'r:dm'))
      }
    })
  }

  /** Textos de um SmartArt, um por linha. */
  #diagram(id) {
    for (const paragraph of findAll(parseXml(this.part.bytes(id)), 'a:p')) {
      const text = findAll(paragraph, 'a:t').map(textOf).join('')
      if (!text.trim()) continue
      this.#push({ type: 'break' })
      this.#push({ type: 'text', text })
    }
  }

  #legacyDrawing(node, format, link) {
    visitDrawing(node, (next) => {
      if (next.name === 'w:txbxContent') {
        this.boxes.push(next)
      } else if (next.name === 'v:imagedata') {
        const style = attr(next.parent, 'style')
        const picture = {
          alt: attr(next.parent, 'alt') || '',
          width: cssLength(style, 'width'),
          height: cssLength(style, 'height'),
        }
        this.#image([attr(next, 'r:id'), attr(next, 'o:relid')], null, picture, link)
      } else if (next.name === 'v:textpath') {
        this.#text(attr(next, 'string'), format, link)
      } else if (attr(next, 'o:hr') === 't') {
        this.#push({ type: 'rule' })
      }
    })
  }
}

/** Texto de um w:t. Quebra de linha ali é só um espaço; na ponta, sobra da indentação do XML. */
function readText(element) {
  const text = textOf(element)
  if (!/[\r\n]/.test(text)) return text
  const isPreserved = attr(element, 'xml:space') === 'preserve'
  return (isPreserved ? text : text.replace(/^\s*[\r\n]\s*|\s*[\r\n]\s*$/g, '')).replace(/\s*[\r\n]\s*/g, ' ')
}
