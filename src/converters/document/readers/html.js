import { DomHandler, DomUtils, Parser } from 'htmlparser2'
import { decodeText, peekAscii } from '../encoding'
import { addImage, fromDataUri } from '../images'
import { createDocument } from '../model'
import { computeStyle, parseCss } from './css'
import { readFormula } from './mathml'

const SKIPPED = new Set([
  'head', 'title', 'script', 'style', 'template', 'noscript', 'iframe', 'object', 'embed', 'video', 'audio',
  'canvas', 'select', 'datalist', 'textarea', 'button', 'input', 'map', 'rp', 'dialog',
])

const BLOCKS = new Set([
  'address', 'article', 'aside', 'blockquote', 'body', 'center', 'dd', 'details', 'div', 'dl', 'dt',
  'fieldset', 'figcaption', 'figure', 'footer', 'form', 'header', 'html', 'legend', 'li', 'main',
  'menu', 'nav', 'ol', 'p', 'section', 'summary', 'tr', 'td', 'th', 'tbody', 'thead', 'tfoot', 'ul',
])

const TAG_MARKS = {
  b: 'bold', strong: 'bold', dt: 'bold', summary: 'bold',
  i: 'italic', em: 'italic', cite: 'italic', var: 'italic', dfn: 'italic',
  u: 'underline', ins: 'underline',
  s: 'strike', del: 'strike', strike: 'strike',
  code: 'code', kbd: 'code', samp: 'code', tt: 'code',
  sub: 'sub', sup: 'sup',
}

const LIST_TYPES = { a: 'lower-alpha', A: 'upper-alpha', i: 'lower-roman', I: 'upper-roman' }

const EXTERNAL_IMAGES =
  'Imagens que estavam em outros arquivos ou sites ficaram de fora: só entram as embutidas na página.'

const MAX_DEPTH = 256

/**
 * Como nos navegadores, uma tag funda demais fica ao lado da anterior, e não dentro dela. Páginas antigas
 * abrem <font> a cada parágrafo e nunca fecham: a árvore teria milhares de níveis.
 */
class PageHandler extends DomHandler {
  addNode(node) {
    const { tagStack } = this
    this.tagStack = tagStack.slice(0, MAX_DEPTH)
    super.addNode(node)
    this.tagStack = tagStack
  }
}

export function parseHtml(html, options) {
  const handler = new PageHandler(options)
  new Parser(handler, options).end(html)
  return handler.root
}

const isElement = (node) => Boolean(node.attribs)
const hasRole = ({ attribs }, epubType, role) =>
  (attribs['epub:type'] || '').split(/\s+/).includes(epubType) || attribs.role === role

/** Fluxo de blocos em construção: junta os inlines soltos em parágrafos. */
class Flow {
  blocks = []
  current = null

  constructor(context) {
    this.context = context
  }

  open(style) {
    if (this.current) return this.current
    this.current = style.heading
      ? { type: 'heading', level: style.heading, children: [], align: style.align }
      : { type: 'paragraph', children: [], align: style.align }
    this.current.children.push(...this.context.anchors.splice(0))
    this.endsWithSpace = true
    this.blocks.push(this.current)
    return this.current
  }

  flush() {
    this.current = null
  }

  push(inline, style) {
    this.open(style).children.push(inline)
    this.endsWithSpace = inline.type === 'break'
  }

  text(data, style) {
    let text = data.replace(/[ \t\r\n\f]+/g, ' ')
    if (!this.current || this.endsWithSpace) text = text.replace(/^ /, '')
    if (!text) return
    this.push({ type: 'text', text, ...style.marks }, style)
    this.endsWithSpace = text.endsWith(' ')
  }

  block(block) {
    this.flush()
    this.blocks.push(block)
  }
}

function applyStyle(style, element, css) {
  const { name, attribs } = element
  const marks = { ...style.marks }
  if (TAG_MARKS[name]) marks[TAG_MARKS[name]] = true

  const weight = css['font-weight']
  if (weight) marks.bold = weight === 'bold' || weight === 'bolder' || Number(weight) >= 600
  if (css['font-style']) marks.italic = /italic|oblique/.test(css['font-style'])
  const decoration = css['text-decoration-line'] || css['text-decoration']
  if (decoration && name !== 'a') {
    if (decoration.includes('underline')) marks.underline = true
    if (decoration.includes('line-through')) marks.strike = true
  }
  if (css['vertical-align'] === 'super') marks.sup = true
  else if (css['vertical-align'] === 'sub') marks.sub = true

  const align = css['text-align'] || (name === 'center' ? 'center' : attribs.align?.toLowerCase())
  return {
    ...style,
    marks,
    align: BLOCKS.has(name) || /^h[1-6]$/.test(name) ? align || style.align : style.align,
  }
}

/** Texto de um <pre>, com as quebras de linha como estão. */
function preformattedText(node) {
  if (node.type === 'text') return node.data
  if (node.name === 'br') return '\n'
  return (node.children || []).map(preformattedText).join('')
}

function svgSource(element) {
  // O HTML de dentro do desenho precisa dizer que é HTML
  for (const { children } of DomUtils.getElementsByTagName((name) => /^foreignobject$/i.test(name), element)) {
    for (const node of children.filter(isElement)) node.attribs.xmlns ||= 'http://www.w3.org/1999/xhtml'
  }
  if (!element.attribs.xmlns) element.attribs.xmlns = 'http://www.w3.org/2000/svg'
  // 'foreign' devolve as maiúsculas que o HTML perde (linearGradient, viewBox); o HTML de dentro precisa fechar as tags
  return DomUtils.getOuterHTML(element, { xmlMode: 'foreign' }).replace(/<((?:br|hr|img|input|wbr)\b[^>]*?)\/?>/g, '<$1/>')
}

function readImage(element, flow, style) {
  const { context } = flow
  const { attribs } = element
  const source = attribs.src || attribs['xlink:href'] || attribs.href || ''
  const image = source && context.image(source)
  const alt = attribs.alt || ''
  if (!image) {
    if (alt.trim()) flow.text(alt, { ...style, marks: { ...style.marks, italic: true } })
    return
  }
  const size = (name) => {
    const value = new RegExp(`(?:^|[;\\s])${name}\\s*:\\s*([\\d.]+)px`).exec(attribs.style || '')?.[1]
    return Number(value || /^\s*([\d.]+)(px)?\s*$/.exec(attribs[name] || '')?.[1]) || undefined
  }
  flow.push({ type: 'image', image, alt, width: size('width'), height: size('height'), link: style.marks.link }, style)
}

function readList(element, flow, style, css) {
  const items = []
  for (const node of element.children) {
    if (isElement(node) && node.name === 'li') {
      const checkbox = findCheckbox(node)
      const item = { blocks: convert(node, flow.context, style) }
      if (checkbox) item.checked = 'checked' in checkbox.attribs
      items.push(item)
    } else if (isElement(node) || node.data?.trim()) {
      // Lista solta dentro de outra (inválido, mas comum) pertence ao item anterior
      if (!items.length) items.push({ blocks: [] })
      const wrapper = { name: 'div', attribs: {}, children: [node] }
      items.at(-1).blocks.push(...convert(wrapper, flow.context, style))
    }
  }
  const start = parseInt(element.attribs.start, 10)
  const list = { type: 'list', ordered: element.name === 'ol', start: Number.isNaN(start) ? 1 : start, items }
  list.format = LIST_TYPES[element.attribs.type] || css['list-style-type']?.replace('latin', 'alpha')
  const parent = flattenedParent(element, flow)
  if (parent) parent.push(list)
  else flow.block(list)
}

/**
 * O Google Docs exporta as sublistas soltas, com o nível no nome da classe (lst-kix_abc-1).
 * Devolve os blocos do item a que a lista pertence, ou null.
 */
function flattenedParent(element, flow) {
  let level = Number(/\blst-kix_\w+-(\d)\b/.exec(element.attribs.class || '')?.[1] || 0)
  let blocks = null
  for (let last = flow.blocks.at(-1); level > 0 && last?.type === 'list'; last = blocks.at(-1)) {
    blocks = last.items.at(-1).blocks
    level--
  }
  return blocks
}

function findCheckbox(item) {
  let node = item.children.find((next) => isElement(next) || next.data?.trim())
  while (node && isElement(node) && ['p', 'label'].includes(node.name)) {
    node = node.children.find((next) => isElement(next) || next.data?.trim())
  }
  return node?.name === 'input' && node.attribs.type === 'checkbox' ? node : null
}

function readTable(element, flow, style) {
  const rows = []
  let headerRows = 0
  const visit = (parent, inHead) => {
    for (const node of parent.children.filter(isElement)) {
      if (node.name === 'caption') {
        flow.flush()
        visitChildren(node, flow, { ...style, align: 'center' })
        flow.flush()
      } else if (['thead', 'tbody', 'tfoot'].includes(node.name)) {
        visit(node, node.name === 'thead')
      } else if (node.name === 'tr') {
        const cells = node.children.filter((next) => isElement(next) && ['td', 'th'].includes(next.name))
        const isHeader = inHead || (cells.length > 0 && cells.every(({ name }) => name === 'th'))
        if (isHeader && headerRows === rows.length) headerRows++
        rows.push({ element: node, cells })
      }
    }
  }
  visit(element, false)

  // Tabela de uma célula só, ou marcada como layout, é moldura e não dado
  const isLayout = element.attribs.role === 'presentation' || element.attribs.role === 'none'
  if (isLayout || (rows.length === 1 && rows[0].cells.length === 1)) {
    for (const cell of rows.flatMap(({ cells }) => cells)) {
      flow.flush()
      visitContent(cell, flow, style)
      flow.flush()
    }
    return
  }
  flow.block({
    type: 'table',
    headerRows,
    widths: null,
    rows: rows.map(({ element: row, cells }) => {
      const rowStyle = applyStyle(style, row, computeStyle(row, flow.context.rules))
      return {
        cells: cells.map((cell) => ({
          blocks: convert(cell, flow.context, rowStyle),
          colspan: parseInt(cell.attribs.colspan, 10) || 1,
          rowspan: parseInt(cell.attribs.rowspan, 10) || 1,
        })),
      }
    }),
  })
}

/** Há livros que só marcam a nota, e não a chamada: aí vale o link curto, como '3', '[3]' ou '*'. */
const isNoteCall = (element) =>
  hasRole(element, 'noteref', 'doc-noteref') ||
  /^\s*[[(]?(\d{1,4}|[*†‡§]{1,3}|[a-z])[\])]?\s*$/i.test(DomUtils.textContent(element))

function readNoteReference(element, flow, style) {
  const { context } = flow
  const target = context.link(element.attribs.href || '')
  const note = target?.startsWith('#') && context.footnotes.get(target.slice(1))
  if (!note) return false
  const id = target.slice(1)
  if (!context.doc.notes[id]) {
    context.doc.notes[id] = [] // evita repetir se a nota citar a si mesma
    const blocks = convert(note.element, note.context, { marks: {} })
    // O número da nota, repetido no começo do texto dela, já é dado pela chamada
    const first = blocks[0]?.children?.find((inline) => inline.type === 'text')
    if (first && (first.link || first.sup)) first.text = first.text.replace(/^\s*[[(]?(\d{1,4}|\*+)[\])]?\.?\s*$/, '')
    context.doc.notes[id] = blocks
  }
  flow.push({ type: 'note', note: id }, style)
  return true
}

/** O id vira uma âncora no próximo texto. */
function registerId({ attribs }, { anchors, anchorName }) {
  if (attribs.id) anchors.push({ type: 'anchor', name: anchorName(attribs.id) })
}

function visitChildren(element, flow, style) {
  for (const node of element.children) visit(node, flow, style)
}

/** Conteúdo do elemento, sem tratar a própria tag. */
function visitContent(element, flow, style) {
  visitChildren(element, flow, applyStyle(style, element, computeStyle(element, flow.context.rules)))
}

function visit(node, flow, style) {
  if (node.type === 'text') {
    flow.text(node.data, style)
    return
  }
  if (node.type === 'cdata') {
    visitChildren(node, flow, style)
    return
  }
  if (!isElement(node) || SKIPPED.has(node.name)) return
  const { name, attribs } = node
  const { context } = flow
  const css = computeStyle(node, context.rules)
  const breaksPage = (side) => /always|page|left|right/.test(css[`break-${side}`] || css[`page-break-${side}`] || '')
  if (name === 'hr' && breaksPage('before')) {
    flow.block({ type: 'pagebreak' }) // é assim, com um <hr> escondido, que o Google Docs marca a página
    return
  }
  if ('hidden' in attribs || css.display === 'none') return
  if (context.noteElements.has(node)) return

  registerId(node, context)
  if (name === 'a' && attribs.name) context.anchors.push({ type: 'anchor', name: context.anchorName(attribs.name) })
  if (flow.current && context.anchors.length) flow.current.children.push(...context.anchors.splice(0))

  const next = applyStyle(style, node, css)
  const isBlock = BLOCKS.has(name) || /^h[1-6]$/.test(name)
  if (isBlock && breaksPage('before')) flow.block({ type: 'pagebreak' })

  if (/^h[1-6]$/.test(name)) {
    flow.flush()
    visitChildren(node, flow, { ...next, heading: Number(name[1]) })
    flow.flush()
  } else if (name === 'br') {
    // Uma quebra antes de qualquer texto não separa nada
    if (flow.current) flow.push({ type: 'break' }, style)
  } else if (name === 'hr') {
    flow.block({ type: 'rule' })
  } else if (name === 'img' || name === 'image') {
    readImage(node, flow, next)
  } else if (name === 'svg') {
    const picture = DomUtils.findOne((inner) => inner.name === 'image', node.children)
    if (picture) {
      readImage(picture, flow, next)
    } else {
      const image = addImage(context.doc, new TextEncoder().encode(svgSource(node)))
      if (image) flow.push({ type: 'image', image, alt: attribs['aria-label'] || '', link: next.marks.link }, next)
    }
  } else if (/^(\w+:)?math$/.test(name)) {
    readFormula(node, (text, marks) => flow.text(text, { ...next, marks }), next.marks)
  } else if (name === 'pre') {
    const code = DomUtils.findOne((inner) => inner.name === 'code', node.children)
    const lang = /(?:^|\s)lang(?:uage)?-([\w+#-]+)/.exec(`${attribs.class || ''} ${code?.attribs.class || ''}`)?.[1]
    flow.block({ type: 'code', text: preformattedText(node), lang })
  } else if (name === 'ul' || name === 'ol' || name === 'menu') {
    readList(node, flow, next, css)
  } else if (name === 'table') {
    readTable(node, flow, next)
  } else if (name === 'blockquote') {
    flow.block({ type: 'quote', blocks: convert(node, context, style) })
  } else if (name === 'q') {
    flow.text('“', next)
    visitChildren(node, flow, next)
    flow.text('”', next)
  } else if (name === 'a' && attribs.href) {
    if (isNoteCall(node) && readNoteReference(node, flow, style)) return
    if (hasRole(node, 'backlink', 'doc-backlink')) return
    const link = context.link(attribs.href)
    visitChildren(node, flow, link ? { ...next, marks: { ...next.marks, link } } : next)
  } else if (isBlock) {
    flow.flush()
    visitChildren(node, flow, next)
    flow.flush()
  } else {
    visitChildren(node, flow, next)
  }

  if (isBlock && breaksPage('after')) flow.block({ type: 'pagebreak' })
}

/** Converte o conteúdo do elemento em uma lista de blocos própria. */
function convert(element, context, style) {
  const flow = new Flow(context)
  registerId(element, context)
  visitContent(element, flow, style)
  return flow.blocks
}

/**
 * Prepara a conversão de uma página HTML ou XHTML já interpretada (`root` é o documento).
 *   rules: regras de parseCss
 *   footnotes: Map compartilhado entre páginas, preenchido aqui com as notas desta
 *   image(src) → id em doc.images ou null; link(href) → URL, '#nome' ou null; anchorName(id) → nome
 */
export function prepareHtml(root, { doc, rules = {}, footnotes = new Map(), image, link, anchorName = (id) => id }) {
  const context = { doc, rules, footnotes, image, link, anchorName, anchors: [], noteElements: new Set() }
  const notes = DomUtils.findAll(
    (element) =>
      element.attribs.id &&
      (hasRole(element, 'footnote', 'doc-footnote') || hasRole(element, 'endnote', 'doc-endnote')),
    root.children
  )
  const cited = new Set(
    DomUtils.findAll((element) => element.name === 'a' && isNoteCall(element), root.children)
      .map((element) => link(element.attribs.href || ''))
  )
  context.markNotes = (allCited) => {
    for (const element of notes) {
      const name = anchorName(element.attribs.id)
      if (!allCited.has(`#${name}`)) continue
      footnotes.set(name, { element, context })
      context.noteElements.add(element)
    }
    // A moldura das notas (título, linha) não faz sentido sem elas
    for (const section of DomUtils.findAll((el) => hasRole(el, 'footnotes', 'doc-endnotes'), root.children)) {
      const inside = DomUtils.findAll((el) => context.noteElements.has(el), section.children)
      if (inside.length) context.noteElements.add(section)
    }
  }
  return {
    cited,
    /** Separa as notas citadas do texto corrido. Em livros, `cited` reúne as chamadas de todas as páginas. */
    markNotes: context.markNotes,
    toBlocks: () => convert({ name: 'body', attribs: {}, children: root.children }, context, { marks: {} }),
  }
}

/** Converte uma página HTML isolada, acrescentando blocos, imagens e metadados a um documento novo. */
export function htmlToDocument(html) {
  const doc = createDocument()
  const root = parseHtml(html)
  const { findOne, findAll, textContent } = DomUtils
  const byName = (name) => (element) => element.name === name
  const metaTag = (name) =>
    findOne((el) => el.name === 'meta' && el.attribs.name?.toLowerCase() === name, root.children)?.attribs.content

  const title = findOne(byName('title'), root.children)
  doc.meta.title = title ? textContent(title) : ''
  doc.meta.author = metaTag('author') || ''
  doc.meta.language = findOne(byName('html'), root.children)?.attribs.lang || ''

  const rules = {}
  for (const style of findAll(byName('style'), root.children)) parseCss(textContent(style), rules)

  const known = new Map()
  const page = prepareHtml(root, {
    doc,
    rules,
    image(source) {
      if (!known.has(source)) {
        const bytes = fromDataUri(source)
        if (!bytes) doc.warnings.push(EXTERNAL_IMAGES)
        known.set(source, bytes && addImage(doc, bytes))
      }
      return known.get(source)
    },
    link(href) {
      const url = href.trim()
      if (!url.startsWith('#')) return url || null
      try {
        return decodeURIComponent(url)
      } catch {
        return url
      }
    },
  })
  page.markNotes(page.cited)
  doc.blocks = page.toBlocks()
  return doc
}

export async function read(bytes) {
  const head = peekAscii(bytes)
  const charset = /<meta[^>]+charset\s*=\s*["']?([\w-]+)/i.exec(head) || /<\?xml[^>]*encoding=["']([\w-]+)/i.exec(head)
  return htmlToDocument(decodeText(bytes, charset?.[1]))
}
