import { DomUtils, parseDocument } from 'htmlparser2'
import { decodeText } from '../encoding'
import { addImage, fromDataUri, sniffImage } from '../images'
import { createDocument, plainText, walkBlocks } from '../model'
import { parseCss } from './css'
import { decodeHref, openBook, parsePage } from './epubPackage'
import { prepareHtml } from './html'

const MISSING_PAGES = 'O livro cita páginas que não estão no arquivo: elas ficaram de fora.'
const MISSING_IMAGES = 'Algumas imagens do livro não estão no arquivo e ficaram de fora.'

const isExternal = (href) => /^[a-z][a-z\d+.-]*:/i.test(href)
const isHeading = (name) => /^h[1-6]$/.test(name)

/** Regras de CSS das páginas. Quase todas usam os mesmos arquivos, que são lidos uma vez só. */
function createStyles(files) {
  const known = new Map()

  function sheetText(path, visited = new Set()) {
    if (!path || visited.has(path)) return ''
    visited.add(path)
    const text = decodeText(files.get(path))
    const imports = [...text.matchAll(/@import\s+(?:url\(\s*)?["']?([^"')\s;]+)/gi)]
    return [...imports.map(([, href]) => sheetText(files.locate(path, href), visited)), text].join('\n')
  }

  return (root, page) => {
    const sheets = DomUtils.findAll(
      ({ name, attribs }) =>
        name === 'style' || (name === 'link' && /^\s*stylesheet\s*$/i.test(attribs.rel || '') && attribs.href),
      root.children
    ).map((node) =>
      node.name === 'style' ? { text: DomUtils.textContent(node) } : { path: files.locate(page, node.attribs.href) }
    )
    const key = JSON.stringify(sheets)
    if (!known.has(key)) {
      const rules = {}
      for (const { text, path } of sheets) parseCss(text ?? sheetText(path), rules)
      known.set(key, rules)
    }
    return known.get(key)
  }
}

/** Imagens do livro, cada arquivo guardado uma vez só. */
function createImages(files, doc) {
  const known = new Map()
  const add = (key, bytes) => {
    if (!known.has(key)) known.set(key, bytes ? addImage(doc, bytes) : null)
    return known.get(key)
  }
  return {
    has: (path) => known.has(path),
    fromFile: (path) => add(path, files.get(path)),
    fromSource(page, source) {
      if (/^\s*data:/i.test(source)) return add(source, fromDataUri(source.trim()))
      const path = !isExternal(source) && files.locate(page, source)
      if (path) return this.fromFile(path)
      doc.warnings.push(MISSING_IMAGES)
      return null
    },
  }
}

/** A página é só o sumário quando, fora dos links, não sobra mais que um título. */
function isOnlyContents(root) {
  let rest = ''
  let links = 0
  const visit = (node) => {
    if (node.type === 'text') rest += node.data
    if (node.name === 'a') links++
    if (['a', 'nav', 'head', 'script', 'style'].includes(node.name) || isHeading(node.name)) return
    node.children?.forEach(visit)
  }
  visit(root)
  const hasNav = DomUtils.existsOne(({ name }) => name === 'nav', root.children)
  return (links > 0 || hasNav) && rest.replace(/[^\p{L}]+/gu, '').length <= 40
}

/** Muitos livros marcam os títulos só pela aparência: o sumário diz quais parágrafos são eles. */
function promoteTitles(blocks, entries) {
  const simplify = (text) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
  const levels = new Map(entries.map(({ label, level }) => [simplify(label), level]))
  return blocks.map((block) => {
    const text = block.children && simplify(plainText(block.children))
    const level = levels.get(text)
    if (!level) return block
    levels.delete(text)
    return block.type === 'paragraph' ? { ...block, type: 'heading', level } : block
  })
}

/** Marca o começo da página, para os links que apontam para ela inteira. */
function markStart(blocks, name) {
  const anchor = { type: 'anchor', name }
  let first = null
  walkBlocks(blocks, (block) => {
    if (block.children) first ??= block
  })
  if (first) first.children.unshift(anchor)
  else blocks.unshift({ type: 'paragraph', children: [anchor] })
}

/** Links para um trecho que não existe levam ao começo da página dele. */
function repairLinks(doc) {
  const inlines = []
  for (const blocks of [doc.blocks, ...Object.values(doc.notes)]) {
    walkBlocks(blocks, ({ children }) => inlines.push(...(children || [])))
  }
  const names = new Set(inlines.filter(({ type }) => type === 'anchor').map(({ name }) => name))
  for (const inline of inlines) {
    if (!inline.link?.startsWith('#') || names.has(inline.link.slice(1))) continue
    inline.link = inline.link.slice(0, inline.link.lastIndexOf('#') + 1)
  }
}

const isPicture = (blocks) =>
  blocks.length > 0 &&
  blocks.every(({ type, children }) => type === 'pagebreak' || (children && !plainText(children).trim())) &&
  blocks.some(({ children }) => children?.some(({ type }) => type === 'image'))

export async function read(bytes) {
  const { files, meta, pages, cover, contents, contentsPages, hasMissing } = openBook(bytes)
  const doc = createDocument()
  doc.meta = meta
  if (hasMissing) doc.warnings.push(MISSING_PAGES)
  const images = createImages(files, doc)
  const styleRules = createStyles(files)
  const footnotes = new Map()

  const prepared = []
  for (const path of pages) {
    const content = files.get(path)
    const image = sniffImage(content)
    // Uma foto pode ser a própria página: '#' é ela mesma
    const isPhoto = image && image.type !== 'image/svg+xml'
    const root = isPhoto ? parseDocument('<img src="#">') : parsePage(content)
    if (contentsPages.includes(path) && isOnlyContents(root)) continue
    const page = prepareHtml(root, {
      doc,
      footnotes,
      rules: styleRules(root, path),
      image: (source) => images.fromSource(path, source),
      anchorName: (id) => `${path}#${id}`,
      link(href) {
        if (isExternal(href.trim())) return href
        const target = files.locate(path, href)
        const id = href.includes('#') ? href.slice(href.indexOf('#') + 1).trim() : ''
        return target && `#${target}#${decodeHref(id)}`
      },
    })
    prepared.push({ path, page })
  }

  // As notas podem estar em uma página e as chamadas em outra
  const cited = new Set(prepared.flatMap(({ page }) => [...page.cited]))
  for (const entry of prepared) {
    const count = footnotes.size
    entry.page.markNotes(cited)
    entry.hasNotes = footnotes.size > count
  }

  const chapters = []
  for (const { path, page, hasNotes } of prepared) {
    const entries = contents.filter((entry) => entry.path === path)
    const blocks = promoteTitles(page.toBlocks(), entries)
    // Da página de notas, que já foram para o rodapé, pode sobrar só o título
    const isLeftover = hasNotes && blocks.every(({ type }) => ['heading', 'rule', 'pagebreak'].includes(type))
    if (!blocks.length || isLeftover) continue
    markStart(blocks, `${path}#`)
    chapters.push(blocks)
  }

  if (cover && files.get(cover) && !images.has(cover) && !isPicture(chapters[0] || [])) {
    const image = images.fromFile(cover)
    const children = [{ type: 'image', image, alt: 'Capa' }]
    if (image) chapters.unshift([{ type: 'paragraph', align: 'center', children }])
  }
  doc.blocks = chapters.flatMap((blocks) => [{ type: 'pagebreak' }, ...blocks])
  repairLinks(doc)
  return doc
}
