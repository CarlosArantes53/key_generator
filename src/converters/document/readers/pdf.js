import { ConversionError } from '../../errors'
import { createDocument } from '../model'
import { buildBlocks } from './pdfBlocks'
import { CORRUPTED, openPdf } from './pdfEngine'
import { ImageReader, hasDrawing } from './pdfImages'
import { Pitches, groupParagraphs, layoutRegion, makeLine, prepareRegion, splitRegions } from './pdfLayout'
import { apply, boxOf, corners, scanPage } from './pdfPage'
import { classifyHeadings, dropRepeatedImages, dropRepeatedLines, extractNotes, joinRegions, measureText } from './pdfStructure'
import { extractRuledTables } from './pdfTables'
import { TaggedPages, TreeBuilder, isFragmented, isTrusted, leavesOf, mergeTrees, readTree } from './pdfTagged'
import { Vocabulary, buildSegments, inside, median, piecesText, rotateGlyphs } from './pdfText'

const WARNINGS = {
  scanned:
    'Este PDF tem páginas digitalizadas, sem texto. Elas foram mantidas como imagens, porque o conversor não reconhece texto em imagens (OCR).',
  ocr:
    'Este PDF é digitalizado. Usamos o texto que um programa de reconhecimento (OCR) já tinha gravado nele: confira se há erros. As figuras das páginas ficaram de fora.',
  layout:
    'O PDF guarda só a posição das letras: colunas e tabelas foram remontadas a partir dela. Confira o resultado.',
  fonts: 'Algumas fontes deste PDF não dizem quais são as letras, só como desenhá-las. Parte do texto pode ter saído trocada.',
  images: 'Algumas imagens do PDF estão danificadas e ficaram de fora.',
  drawings:
    'Este PDF tem gráficos ou desenhos feitos de linhas, e não de imagens. Só o texto deles foi mantido: se precisar do desenho, use uma captura de tela.',
  pages: 'Algumas páginas deste PDF estão danificadas e ficaram de fora.',
}

/* ── Metadados ── */

const JUNK_TITLE =
  /^(microsoft (word|powerpoint|excel)\b.*|\(?(anonymous|unspecified)\)?|untitled.*|sem t[íi]tulo.*|documento?\s*\d*|about:blank|https?:.*|(slide|layout|presentation|apresenta[cç][aã]o) ?\d*)$/i
const FILE_NAME = /\.(docx?|dotx?|pdf|indd|qxd|tex|dvi|pptx?|xlsx?|odt|rtf|cdr|ai|html?|txt|p65|pmd)$/i
const JUNK_AUTHOR = /^\(?(anonymous|unknown|unspecified|user|usu[aá]rio|admin(istra(tor|dor))?|owner|author|autor)\)?$/i

async function readMeta(pdf) {
  const { info, metadata } = await pdf.getMetadata().catch(() => ({ info: {} }))
  if (info.IsXFAPresent && !info.IsAcroFormPresent) {
    throw new ConversionError(
      'Este PDF é um formulário do Adobe LiveCycle (XFA), que só o Acrobat abre. Imprima-o como PDF no Acrobat e converta a cópia.'
    )
  }
  const text = (value) => (Array.isArray(value) ? value.join(', ') : typeof value === 'string' ? value : '').trim()
  const title = text(info.Title) || text(metadata?.get('dc:title'))
  const author = text(info.Author) || text(metadata?.get('dc:creator'))
  return {
    title: JUNK_TITLE.test(title) || FILE_NAME.test(title) ? '' : title,
    author: JUNK_AUTHOR.test(author) ? '' : author,
    language: text(info.Language),
    producer: text(info.Producer),
  }
}

/* ── Links internos e marcadores ── */

/** Resolve destinos do PDF e guarda os que viram âncora: { name, page, x, y } em coordenadas do PDF. */
class Destinations {
  targets = new Map()

  constructor(pdf) {
    this.pdf = pdf
  }

  async resolve(dest) {
    try {
      const explicit = typeof dest === 'string' ? await this.pdf.getDestination(dest) : dest
      if (!Array.isArray(explicit)) return null
      const [target, mode, ...args] = explicit
      const page = Number.isInteger(target) ? target : await this.pdf.getPageIndex(target)
      const y = { XYZ: args[1], FitH: args[0], FitBH: args[0], FitR: args[3] }[mode?.name] ?? null
      return { page, x: mode?.name === 'XYZ' ? args[0] : null, y }
    } catch {
      return null // destino que não existe mais
    }
  }

  async linkTo(dest) {
    const target = await this.resolve(dest)
    if (!target) return null
    const name = `p${target.page}-${target.y === null ? 'top' : Math.round(target.y)}`
    this.targets.set(name, target)
    return `#${name}`
  }
}

async function readOutline(pdf, destinations) {
  const entries = []
  const visit = async (items, depth) => {
    for (const { title, dest, items: children } of items) {
      if (entries.length > 3000) return
      const target = dest && (await destinations.resolve(dest))
      if (target) entries.push({ title, page: target.page, depth })
      await visit(children, depth + 1)
    }
  }
  await visit((await pdf.getOutline().catch(() => null)) || [], 1)
  return entries
}

async function readLinks(page, { matrix }, destinations) {
  const links = []
  for (const { subtype, url, dest, rect } of await page.getAnnotations().catch(() => [])) {
    if (subtype !== 'Link') continue
    const href = url || (dest && (await destinations.linkTo(dest)))
    if (!href) continue
    const box = boxOf(corners(matrix, rect))
    const last = links.at(-1)
    if (last?.href === href) last.rects.push(box)
    else links.push({ href, rects: [box] })
  }
  return links
}

/* ── Leitura das páginas ── */

/** Separa o texto que se vê do que foi escondido atrás da digitalização por um programa de OCR. */
function chooseText({ glyphs, images, width, height }) {
  const covers = images.filter(({ over }) => over > 0)
  const area = covers.reduce((sum, { x0, y0, x1, y1 }) => sum + (x1 - x0) * (y1 - y0), 0)
  const covered = area > 0.75 * width * height ? Math.min(...covers.map(({ over }) => over)) : 0
  const visible = glyphs.filter(({ hidden }, i) => !hidden && i >= covered)
  const ocr = glyphs.length - visible.length > Math.max(20, visible.length)
  return { ocr, glyphs: ocr ? glyphs : visible, visible: visible.filter(({ text }) => text !== ' ').length }
}

/** Texto em outros ângulos: cada trecho guarda a caixa que ocupa na página e, em `turned`, a leitura na horizontal. */
function turnedSegments(glyphs) {
  return [...Map.groupBy(glyphs, ({ angle }) => angle)].flatMap(([angle, own]) =>
    buildSegments(rotateGlyphs(own, angle), { rules: [], links: [] }).map((segment) => {
      const { x0, x1, top, bottom } = segment
      const cos = Math.cos((angle * Math.PI) / 180)
      const sin = Math.sin((angle * Math.PI) / 180)
      const box = boxOf(corners([cos, sin, -sin, cos, 0, 0], [x0, top, x1, bottom]))
      return { ...segment, x0: box.x0, x1: box.x1, top: box.y0, bottom: box.y1, y: box.y1, angle, turned: segment }
    })
  )
}

/** Endereço da área clicável que cobre a imagem, se houver. */
const linkOver = ({ x0, x1, top, bottom }, links) =>
  links.find(({ rects }) => rects.some((rect) => inside(rect, (x0 + x1) / 2, (top + bottom) / 2)))?.href

const isUpright = ({ angle }) => Math.abs(angle) <= 3

/** Imagem baixa no meio de uma linha (um ícone, uma fórmula) faz parte do texto dela. */
function placeInlineImages(segments, images) {
  return images.filter((image) => {
    const height = image.bottom - image.top
    const middle = (image.top + image.bottom) / 2
    const near = segments.filter(
      (segment) =>
        height < 2 * segment.size && middle > segment.top && middle < segment.bottom &&
        image.x0 > segment.x0 - 1.5 * segment.size - (image.x1 - image.x0) && image.x0 < segment.x1 + 1.5 * segment.size
    )
    if (!near.length) return true
    const segment = near.reduce((a, b) => (Math.abs(b.x0 - image.x0) < Math.abs(a.x0 - image.x0) ? b : a))
    const at = segment.pieces.findIndex((piece) => piece.x0 > (image.x0 + image.x1) / 2)
    const following = segment.pieces[at]
    if (following) following.space ||= following.x0 - image.x1 > 0.15 * segment.size
    const piece = {
      text: '', space: true, x0: image.x0, x1: image.x1, y: segment.y, size: segment.size, marks: {}, mc: image.mc, image: image.inline,
    }
    segment.pieces.splice(at < 0 ? segment.pieces.length : at, 0, piece)
    segment.x0 = Math.min(segment.x0, image.x0)
    segment.x1 = Math.max(segment.x1, image.x1)
    return false
  })
}

/** Figuras vetoriais (gráficos, diagramas) dos PDFs marcados viram imagem, com o texto de dentro delas. */
async function drawFigures(page, scan, tree, segments, pictures, images) {
  const figures = []
  const visit = (node) => {
    if (node.role === 'Figure' && !node.children.some(({ role }) => role === 'Figure')) figures.push(node)
    else for (const child of node.children) if (child.role) visit(child)
  }
  visit(tree)
  const drawn = []
  for (const figure of figures) {
    const own = new Set(leavesOf(figure, ({ role }) => role === 'Caption').map(({ mc }) => mc))
    const isOwn = ({ mc }) => own.has(mc)
    if (!own.size || pictures.some(isOwn)) continue
    const art = [...scan.shapes, ...scan.boxes].filter(isOwn)
    const texts = segments.filter(({ pieces }) => pieces.every(isOwn))
    if (art.length < 3) continue
    const box = boxOf([...art.map(({ x0, y0, x1, y1 }) => [x0, y0, x1, y1]), ...texts.map(({ x0, top, x1, bottom }) => [x0, top, x1, bottom])]
      .flatMap(([x0, y0, x1, y1]) => [[x0, y0], [x1, y1]]))
    if (Math.min(box.x1 - box.x0, box.y1 - box.y0) < 20) continue
    const id = await images.renderRegion(page, scan, box, 2.5)
    if (!id) continue
    for (const text of texts) segments.splice(segments.indexOf(text), 1)
    figure.alt ||= texts.map(({ pieces }) => piecesText(pieces)).join(' ')
    drawn.push(images.toItem(box, { id, mc: [...own][0] }))
  }
  return drawn
}

async function readPage(page, index, { pdfjs, layers, destinations, images }) {
  const scan = await scanPage(page, pdfjs, layers)
  const { rules, boxes, shapes, width, height, matrix } = scan
  const { ocr, glyphs, visible } = chooseText(scan)
  const links = await readLinks(page, scan, destinations)
  const segments = [
    ...buildSegments(glyphs.filter(isUpright), { rules, links }),
    ...turnedSegments(glyphs.filter((glyph) => !isUpright(glyph) && glyph.text !== ' ')),
  ]
  if (ocr) {
    // O OCR mede cada linha por conta própria: iguala os tamanhos quase iguais
    const usual = median(segments.map(({ size }) => size))
    for (const segment of segments) if (Math.abs(segment.size / usual - 1) < 0.3) segment.size = usual
  }
  const pictures = ocr ? [] : await images.read(page, scan, visible)
  const tree = readTree(await page.getStructTree().catch(() => null), index)
  if (tree && !ocr) pictures.push(...(await drawFigures(page, scan, tree, segments, pictures, images)))
  for (const picture of pictures) picture.inline.link = linkOver(picture, links)
  page.cleanup()
  return {
    index, width, height, matrix, rules, boxes, shapes, segments, ocr, tree,
    images: placeInlineImages(segments, pictures),
    scanned: visible < 200 && pictures.some(({ coverage }) => coverage > 0.7),
    letters: glyphs.length,
    unknown: scan.unknown,
    // Desenhos do tamanho de um marcador de lista
    dots: [...shapes, ...boxes].filter(({ x0, y0, x1, y1 }) => Math.max(x1 - x0, y1 - y0) < 9 && Math.abs(x1 - x0 - y1 + y0) < 1.5),
  }
}

// Erros do pdf.js ao ler o arquivo; os demais não são culpa dele
const isDamage = ({ name }) => /Exception$/.test(name)

/** Ocupa o lugar de uma página que não pôde ser lida. */
const brokenPage = (index) => ({
  index, width: 0, height: 0, matrix: [1, 0, 0, 1, 0, 0], rules: [], boxes: [], shapes: [], segments: [], images: [], dots: [], letters: 0, unknown: 0,
  broken: true,
})

async function readPages(pdf, context) {
  const pages = []
  for (let index = 0; index < pdf.numPages; index++) {
    try {
      pages.push(await readPage(await pdf.getPage(index + 1), index, context))
    } catch (error) {
      if (!isDamage(error)) throw error
      pages.push(brokenPage(index))
    }
  }
  if (pages.every(({ broken }) => broken)) throw new ConversionError(CORRUPTED)
  return pages
}

/* ── Montagem ── */

/** Se quase tudo está em negrito, ele não destaca nada: é a letra normal do documento. */
function dropCommonBold(pages) {
  if (measureText(pages).boldShare < 0.6) return
  for (const { segments } of pages) for (const { pieces } of segments) for (const { marks } of pieces) delete marks.bold
}

/** Fios soltos no meio do texto, que separam assuntos. */
function findDividers(pages) {
  for (const page of pages) {
    const { segments } = page
    page.dividers = page.rules.filter(
      ({ horizontal, at, from, to }) =>
        horizontal && to - from > 0.25 * page.width &&
        segments.some(({ y }) => y < at) && segments.some(({ y }) => y > at) &&
        // Encostado no texto é sublinhado; com um fio vertical na ponta, é moldura
        !page.rules.some((rule) => !rule.horizontal && rule.from < at + 3 && rule.to > at - 3 && (Math.abs(rule.at - from) < 3 || Math.abs(rule.at - to) < 3)) &&
        !page.boxes.some((box) => (Math.abs(box.y0 - at) < 3 || Math.abs(box.y1 - at) < 3) && box.x0 < to && box.x1 > from) &&
        !segments.some(({ y, size, x0, x1 }) => at > y - size && at < y + 0.5 * size && x0 < to && x1 > from)
    )
  }
  const isRepeated = (rule, page) =>
    pages.filter((other) => other !== page && other.dividers.some(({ at, from }) => Math.abs(at - rule.at) < 3 && Math.abs(from - rule.from) < 3)).length > 1
  for (const page of pages) {
    const own = page.dividers.length > 6 ? [] : page.dividers.filter((rule) => !isRepeated(rule, page))
    page.lines = own.map(({ at, from, to }) => ({ kind: 'rule', x0: from, x1: to, top: at - 1, bottom: at + 1 }))
  }
  for (const page of pages) delete page.dividers
}

/** Lado de uma moldura: tem um fio horizontal saindo da ponta. */
const isFrameSide = ({ at, from, to }, rules) =>
  rules.some(
    (rule) =>
      rule.horizontal && Math.min(Math.abs(rule.at - from), Math.abs(rule.at - to)) < 3 && Math.min(Math.abs(rule.from - at), Math.abs(rule.to - at)) < 3
  )

/** Divide a página em regiões de texto e mede o espaçamento das linhas de cada uma. */
function measurePage(page, context) {
  const { tables, items } = extractRuledTables([...page.segments, ...page.images], page)
  const isFree = ({ x0, top }) => !tables.some((table) => x0 > table.x0 - 6 && x0 < table.x1 && top > table.top - 6 && top < table.bottom + 6)
  page.tables = tables
  page.hasDrawing = !page.ocr && hasDrawing(page, [...page.images, ...tables])
  for (const { rows } of tables) {
    for (const cell of rows.flatMap(({ cells }) => cells)) {
      for (const item of cell.items) Object.assign(item, { limit: cell.x1 - 3, region: { x0: cell.x0, x1: cell.x1, cell: true } })
    }
  }
  page.loose = items.filter(({ turned }) => turned)
  page.lines = page.lines.filter(isFree)
  page.bars = [
    ...page.rules.filter(({ horizontal }) => !horizontal),
    ...page.boxes.filter(({ x0, y0, x1, y1 }) => x1 - x0 < 7 && y1 - y0 > 10).map(({ x0, y0, y1 }) => ({ at: x0, from: y0, to: y1 })),
  ].filter((bar) => bar.to - bar.from > 10 && isFree({ x0: bar.at, top: (bar.from + bar.to) / 2 }) && !isFrameSide(bar, page.rules))
  page.regions = splitRegions([...items.filter(({ turned }) => !turned), ...page.lines], context.gutters)
  for (const region of page.regions) prepareRegion(region, page, context.pitches)
}

function layoutPage(page, context) {
  const blocks = page.regions.flatMap((region) =>
    layoutRegion(region, context.pitches).map((block) => ({ ...block, page: page.index, region }))
  )
  for (const group of Map.groupBy(page.loose, ({ angle }) => angle).values()) {
    const segments = group.map(({ turned }) => turned)
    const x0 = Math.min(...segments.map((segment) => segment.x0))
    const x1 = Math.max(...segments.map((segment) => segment.x1))
    const region = { items: segments, x0, x1 }
    prepareRegion(region, { rules: [], boxes: [], dots: [] }, { addPitch() {} })
    blocks.push(...layoutRegion(region, context.pitches).map((block) => ({ ...block, page: page.index, region, turned: true })))
  }
  return blocks
}

/** Páginas marcadas em sequência, lidas como um documento só. */
function layoutTagged(pages, allPages, context) {
  const content = new TaggedPages(pages)
  const builder = new TreeBuilder(content, allPages, context)
  const blocks = builder.flow([mergeTrees(pages.map(({ tree }) => tree))])
  const broken = [...Map.groupBy(blocks, ({ page }) => page)].filter(([, own]) => isFragmented(own))
  if (broken.length) {
    for (const [index] of broken) allPages[index].isTrusted = false
    return null
  }
  for (const block of blocks) block.region = allPages[block.page]
  for (const page of pages) {
    const isLeft = ({ mc, artifact }) => !artifact && !content.used.has(`${page.index}:${mc}`)
    const rest = page.segments.flatMap((segment) => {
      const pieces = segment.pieces.filter(isLeft)
      return pieces.length ? [Object.assign(makeLine([{ ...segment, pieces }]), { region: segment.region, limit: segment.limit })] : []
    })
    const isWorthy = (image) => isLeft(image) || (image.artifact && Math.min(image.x1 - image.x0, image.bottom - image.top) > 24)
    const pictures = page.images.filter((image) => isWorthy(image) && !content.used.has(`${page.index}:${image.mc}`))
    const area = { x0: 0, x1: page.width }
    const extra = [
      ...groupParagraphs(rest, area, context.pitches),
      ...[...pictures, ...page.lines].map((item) => ({ ...item, type: item.kind, textX0: item.x0, area })),
    ]
    for (const block of extra) {
      const at = blocks.findIndex((other) => other.page > page.index || (other.page === page.index && other.top >= block.top))
      blocks.splice(at < 0 ? blocks.length : at, 0, { ...block, page: page.index, region: page, tagged: true })
    }
  }
  return blocks
}

/** Blocos provisórios do documento, em ordem de leitura. */
function layoutDocument(pages, context) {
  const blocks = []
  for (let i = 0; i < pages.length; ) {
    let end = i
    while (end < pages.length && pages[end].isTrusted) end++
    const run = pages.slice(i, end)
    const tagged = run.length && layoutTagged(run, pages, context)
    if (tagged) {
      blocks.push(...tagged)
      i = end
    } else if (!pages[i].isTrusted) {
      blocks.push(...layoutPage(pages[i], context))
      i++
    }
  }
  return blocks
}

/** Página que acaba bem antes do fim do espaço usado pelas outras. */
function earlyEndings(pages) {
  const ends = pages.map(({ segments, images }) => Math.max(0, ...[...segments, ...images].map(({ bottom }) => bottom)))
  const usual = [...ends].sort((a, b) => a - b)[Math.floor(0.9 * (ends.length - 1))]
  // Em apresentações e digitalizações, cada página é uma unidade
  return (index) => pages[index].width > pages[index].height || pages[index].scanned || ends[index] < usual - 0.2 * pages[index].height
}

/** O Chrome grava os destinos dos links sem contar a margem da página. */
const smallestMargin = (pages) => Math.min(100, ...pages.flatMap(({ segments }) => segments.flatMap(({ x0, top }) => [x0, top])))

/** Prende cada âncora ao bloco que está na altura do destino. */
function placeAnchors(blocks, pages, { targets }, margin) {
  const flatten = (block) => {
    if (block.type === 'list') return block.items.flatMap((item) => item.blocks.flatMap(flatten))
    return block.type === 'rule' ? [] : [block]
  }
  const byPage = Map.groupBy(blocks.flatMap(flatten), ({ page }) => page)
  for (const [name, { page, x, y }] of targets) {
    const own = byPage.get(page)
    if (!own?.length) continue
    const [left, top] = y === null ? [0, 0] : apply(pages[page].matrix, x ?? 0, y).map((value) => value + margin)
    const distance = (block) =>
      (block.bottom < top + 1 ? 2 * (top - block.bottom) + 50 : Math.max(0, block.top - top)) +
      (x && (left > block.area.x1 || left < block.area.x0 - 40) ? 1000 : 0)
    const block = own.reduce((a, b) => (distance(b) < distance(a) ? b : a))
    ;(block.anchors ??= []).push(name)
  }
}

/** Cabeçalhos, rodapés e enfeites que o próprio PDF separa do conteúdo. */
function dropArtifacts(page) {
  page.segments = page.segments.filter((segment) => {
    segment.pieces = segment.pieces.filter(({ artifact }) => !artifact)
    return segment.pieces.length
  })
}

/** Fio embaixo de um título é acabamento, não separação. */
const isUsefulRule = (block, i, blocks) =>
  block.type !== 'rule' || Boolean(i && blocks[i + 1] && !blocks[i - 1].heading && blocks[i - 1].type !== 'rule')

async function buildDocument(pdfjs, pdf, bytes) {
  const doc = createDocument()
  const { producer, ...meta } = await readMeta(pdf)
  doc.meta = meta
  doc.pageCount = pdf.numPages

  const destinations = new Destinations(pdf)
  const outline = await readOutline(pdf, destinations)
  const images = new ImageReader(doc, bytes)
  const layers = await pdf.getOptionalContentConfig()
  const pages = await readPages(pdf, { pdfjs, layers, destinations, images })

  for (const page of pages) {
    page.isTrusted = isTrusted(page)
    if (page.isTrusted) dropArtifacts(page)
  }
  dropRepeatedLines(pages)
  dropRepeatedImages(pages)
  findDividers(pages)
  dropCommonBold(pages)
  const context = { vocabulary: new Vocabulary(), pitches: new Pitches(), gutters: [] }
  for (const page of pages) {
    for (const segment of page.segments) context.vocabulary.add(segment)
    measurePage(page, context)
  }
  const measures = measureText(pages)
  const laid = layoutDocument(pages, context)
  placeAnchors(laid, pages, destinations, /^Skia/.test(producer) ? smallestMargin(pages) : 0)
  const { notes, blocks } = extractNotes(laid, measures.body)
  classifyHeadings(blocks, measures, outline)
  const joined = joinRegions(blocks.filter(isUsefulRule), earlyEndings(pages))
  doc.blocks = buildBlocks(joined, context)
  for (const [id, own] of Object.entries(notes)) doc.notes[id] = buildBlocks(own, context)

  const letters = pages.reduce((sum, page) => sum + page.letters, 0)
  const unknown = pages.reduce((sum, page) => sum + page.unknown, 0)
  const flags = {
    scanned: pages.some(({ scanned }) => scanned),
    ocr: pages.some(({ ocr }) => ocr),
    layout: laid.some(({ type, tagged }) => type === 'table' && !tagged) || pages.some((page) => !page.isTrusted && page.regions.some(({ column }) => column)),
    fonts: unknown > 0.02 * letters,
    images: images.failed,
    drawings: pages.some((page) => page.hasDrawing),
    pages: pages.some(({ broken }) => broken),
  }
  doc.warnings.push(...Object.keys(WARNINGS).filter((name) => flags[name]).map((name) => WARNINGS[name]))
  return doc
}

export async function read(bytes) {
  const { pdfjs, pdf } = await openPdf(bytes)
  try {
    return await buildDocument(pdfjs, pdf, bytes)
  } catch (error) {
    throw isDamage(error) ? new ConversionError(CORRUPTED) : error
  } finally {
    await pdf.loadingTask.destroy()
  }
}
