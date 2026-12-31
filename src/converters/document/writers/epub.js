import { IMAGE_EXTENSIONS, imageAs } from '../images'
import { plainText, walkBlocks } from '../model'
import { createZip } from '../zip'
import { CONTAINER, renderNav, renderNcx, renderOpf, renderPage, STYLE } from './epubPackage'
import { cleanSvg } from './epubSvg'
import { renderBlocks } from './html'

const XHTML = 'application/xhtml+xml'
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp']
// Leitores de livros abrem um capítulo por vez: os grandes travam, e centenas de pequenos demoram a abrir
const MAX_CHAPTERS = 150
const LONG_CHAPTER = 60000
const HUGE_CHAPTER = 200000

/* ── Divisão em capítulos ── */

/** Tamanho aproximado do bloco no arquivo. */
function weigh(block) {
  let weight = 0
  walkBlocks([block], ({ children, text }) => {
    weight += 30 + (children ? plainText(children).length + children.length * 10 : text?.length || 0)
  })
  return weight
}

const sum = (values) => values.reduce((total, value) => total + value, 0)

/** Corta a lista antes dos blocos em que `isBoundary`, sem deixar partes menores que `minimum`. */
function cut(entries, isBoundary, minimum) {
  const parts = [[]]
  let size = 0
  entries.forEach((entry, i) => {
    if (parts.at(-1).length && size >= minimum && isBoundary(entry.block, entries[i - 1].block)) {
      parts.push([])
      size = 0
    }
    // Começar um arquivo já é começar uma página
    if (entry.block.type === 'pagebreak' && !parts.at(-1).length) return
    parts.at(-1).push(entry)
    size += entry.weight
  })
  return parts.filter((part) => part.length)
}

function splitLong(entries, level) {
  const size = sum(entries.map(({ weight }) => weight))
  if (size <= LONG_CHAPTER) return [entries]
  if (level <= 6) {
    const isBoundary = ({ type, level: own }) => type === 'heading' && own <= level
    return cut(entries, isBoundary, LONG_CHAPTER / 4).flatMap((part) => splitLong(part, level + 1))
  }
  if (size <= HUGE_CHAPTER) return [entries]
  return cut(entries, (block, previous) => previous.type !== 'heading', LONG_CHAPTER)
}

/** Um capítulo por título principal ou quebra de página; os longos se dividem nos subtítulos. */
function splitChapters(blocks) {
  const entries = blocks.map((block) => ({ block, weight: weigh(block) }))
  const top = blocks.reduce((level, block) => (block.type === 'heading' ? Math.min(level, block.level) : level), 7)
  const isBoundary = ({ type, level }) => type === 'pagebreak' || (type === 'heading' && level === top)
  const total = sum(entries.map(({ weight }) => weight))
  const minimum = blocks.filter(isBoundary).length > MAX_CHAPTERS ? total / MAX_CHAPTERS : 0
  return cut(entries, isBoundary, minimum)
    .flatMap((part) => splitLong(part, top + 1))
    .map((part) => part.map(({ block }) => block))
    .map((part) => (part.at(-1).type === 'pagebreak' ? part.slice(0, -1) : part))
}

/* ── Imagens ── */

/** Imagens prontas para o livro: Map id → { id, href, type, bytes }. As que não abrem ficam de fora, com aviso. */
async function prepareImages(images, warn) {
  const ready = new Map()
  for (const [id, image] of Object.entries(images)) {
    const { bytes, type } = (await acceptImage(image)) || {}
    if (bytes) {
      ready.set(id, { id, href: `imagens/${id}.${IMAGE_EXTENSIONS[type]}`, type, bytes })
    } else {
      warn('Algumas imagens estão corrompidas e não entraram no EPUB.')
    }
  }
  return ready
}

async function acceptImage(image) {
  if (image.type === 'image/svg+xml') return { type: image.type, bytes: cleanSvg(image.bytes) }
  try {
    const bitmap = await createImageBitmap(new Blob([image.bytes], { type: image.type }))
    bitmap.close()
    return await imageAs(image, IMAGE_TYPES)
  } catch {
    return null
  }
}

/* ── Textos ── */

/** Cópia dos blocos com cada inline trocado pela lista que `change` devolve. */
function mapInlines(blocks, change) {
  const mapInner = (holder) => ({ ...holder, blocks: mapInlines(holder.blocks, change) })
  return blocks.map((block) => {
    if (block.children) return { ...block, children: block.children.flatMap(change) }
    if (block.type === 'quote') return mapInner(block)
    if (block.type === 'list') return { ...block, items: block.items.map(mapInner) }
    if (block.type === 'table') {
      return { ...block, rows: block.rows.map(({ cells }) => ({ cells: cells.map(mapInner) })) }
    }
    return block
  })
}

/** Servidor do endereço, ou null se ele for inválido. */
function hostOf(link) {
  try {
    return new URL(link).host
  } catch {
    return null
  }
}

/** Endereço que os leitores de livros aceitam: os navegadores toleram '|', '[' ou '%' soltos, eles não. */
function strictUrl(link) {
  if (link.startsWith('#')) return link
  if (hostOf(link)?.includes('%') ?? true) return null
  const [base, ...fragment] = link
    .replace(/%(?![\da-f]{2})/gi, '%25')
    .replace(/[[\]{}|\\^`"<>]/g, encodeURIComponent)
    .split('#')
  return [base, fragment.join('%23')].filter(Boolean).join('#')
}

/** Tira do texto o que o EPUB não aceita: de uma imagem que não abre, fica a descrição. */
const adaptInline = (images) => (inline) => {
  if (inline.type === 'image' && !images.has(inline.image)) {
    return inline.alt ? [{ type: 'text', text: inline.alt, italic: true }] : []
  }
  return inline.link ? [{ ...inline, link: strictUrl(inline.link) }] : [inline]
}

/* ── Páginas ── */

/** Arquivo em que está cada âncora, contando as das notas citadas nele. */
function locateAnchors(chapters, notes) {
  const files = new Map()
  const visit = (blocks, href) =>
    walkBlocks(blocks, ({ children = [] }) => {
      for (const { type, name, note } of children) {
        if (type === 'anchor') files.set(`#${name}`, href)
        if (type === 'note') visit(notes[note], href)
      }
    })
  for (const { blocks, href } of chapters) visit(blocks, href)
  return files
}

const renderReference = (number) =>
  `<sup><a id="chamada-${number}" href="#nota-${number}" epub:type="noteref" role="doc-noteref">${number}</a></sup>`

function renderNotes(numbers, notes, context) {
  if (!numbers.length) return ''
  const items = numbers.map((number) => {
    const back = `<a href="#chamada-${number}" role="doc-backlink">${number}.</a> `
    const html = renderBlocks(notes[number], context)
    const content = /^<p[ >]/.test(html) ? html.replace(/^<p[^>]*>/, (tag) => tag + back) : `<p>${back}</p>\n${html}`
    return `<aside id="nota-${number}" epub:type="footnote" role="doc-footnote">\n${content}\n</aside>`
  })
  return `<section class="notas" epub:type="footnotes">\n${items.join('\n')}\n</section>`
}

/** Imagem sozinha na primeira página é a capa. */
function findCover([first], chapters) {
  const inlines = first.blocks[0].children?.filter(({ type }) => type !== 'anchor') || []
  const isCover = chapters > 1 && first.blocks.length === 1 && inlines.length === 1 && inlines[0].type === 'image'
  return isCover ? inlines[0].image : null
}

export async function write(doc, { title, warn }) {
  const images = await prepareImages(doc.images, warn)
  // Os leitores exigem um idioma, e alguns recusam o código de "desconhecido"
  const language = doc.meta.language || 'pt-BR'
  const adapt = adaptInline(images)
  const notes = Object.fromEntries(
    Object.entries(doc.notes).map(([number, blocks]) => [number, mapInlines(blocks, adapt)])
  )
  const chapters = splitChapters(mapInlines(doc.blocks, adapt)).map((blocks, i) => {
    const id = `capitulo-${String(i + 1).padStart(3, '0')}`
    return { id, href: `${id}.xhtml`, type: XHTML, blocks }
  })
  const anchors = locateAnchors(chapters, notes)

  const contents = []
  const files = {}
  for (const { href, blocks } of chapters) {
    const cited = []
    const context = {
      imageUrl: (id) => images.get(id).href,
      link: (target) => (anchors.get(target) === href ? target : `${anchors.get(target)}${target}`),
      note(number) {
        cited.push(number)
        return renderReference(number)
      },
    }
    const marked = blocks.map((block) => {
      const label = block.type === 'heading' && plainText(block.children).replace(/\s+/g, ' ').trim()
      if (!label) return block
      const name = `titulo-${contents.length + 1}`
      contents.push({ label, level: block.level, href: `${href}#${name}` })
      return { ...block, children: [{ type: 'anchor', name }, ...block.children] }
    })
    const body = [renderBlocks(marked, context), renderNotes(cited, notes, context)].filter(Boolean).join('\n')
    const heading = blocks.find(({ type }) => type === 'heading')
    files[`OEBPS/${href}`] = renderPage({
      title: (heading && plainText(heading.children).trim()) || title,
      language,
      body,
    })
  }
  if (!contents.length) contents.push({ label: title, level: 1, href: chapters[0].href })

  const book = { identifier: `urn:uuid:${crypto.randomUUID()}`, title, author: doc.meta.author, language }
  const cover = findCover(chapters, chapters.length)
  return createZip({
    mimetype: 'application/epub+zip',
    'META-INF/container.xml': CONTAINER,
    'OEBPS/livro.opf': renderOpf({
      ...book,
      pages: chapters,
      images: [...images.values()],
      cover: images.has(cover) && cover,
    }),
    'OEBPS/sumario.xhtml': renderNav(contents, language),
    'OEBPS/sumario.ncx': renderNcx(contents, book),
    'OEBPS/estilo.css': STYLE,
    ...files,
    ...Object.fromEntries([...images.values()].map(({ href, bytes }) => [`OEBPS/${href}`, bytes])),
  })
}
