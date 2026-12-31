import { DomUtils } from 'htmlparser2'
import { ConversionError } from '../../errors'
import { decodeText, peekAscii } from '../encoding'
import { attr, parseXml, textOf } from '../xml'
import { openZip, resolvePath } from '../zip'
import { parseHtml } from './html'

// Embaralham só as fontes, para ninguém as copiar do livro: o texto continua legível
const FONT_OBFUSCATION = new Set(['http://www.idpf.org/2008/embedding', 'http://ns.adobe.com/pdf/enc#RC'])

/** Descendentes pelo nome sem prefixo: há livros antigos sem namespace, ou com os nomes em maiúsculas. */
const named = (element, name) =>
  DomUtils.findAll((node) => node.name.split(':').pop().toLowerCase() === name, element?.children || [])

const cleanLabel = (node) => textOf(node).replace(/\s+/g, ' ').trim()
const types = (element) => `${attr(element, 'epub:type') || ''} ${attr(element, 'properties') || ''}`.split(/\s+/)

export function parsePage(bytes) {
  const text = decodeText(bytes, /<\?xml[^>]*encoding=["']([\w-]+)/i.exec(peekAscii(bytes))?.[1])
  return parseHtml(text, {
    recognizeSelfClosing: true,
    recognizeCDATA: true,
    lowerCaseAttributeNames: false,
    // XHTML já é todo em minúsculas, e o SVG depende das maiúsculas (linearGradient)
    lowerCaseTags: /<BODY\b/.test(text),
  })
}

export function decodeHref(href) {
  try {
    return decodeURIComponent(href)
  } catch {
    return href
  }
}

/** Nomes com acento gravados em UTF-8 sem a marca que o .zip pede chegam lidos como Latin-1. */
function repairName(path) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(path, (char) => char.charCodeAt(0)))
  } catch {
    return path
  }
}

/** Arquivos do livro, achados pelos endereços que ele mesmo usa. */
function openContainer(bytes) {
  const zip = openZip(bytes, 'EPUB')
  // macOS separa a letra do acento, e nem todo programa respeita maiúsculas e minúsculas
  const key = (path) => path.normalize('NFC').toLowerCase()
  const paths = new Map()
  for (const path of zip.paths) {
    for (const name of [path, repairName(path)]) if (!paths.has(key(name))) paths.set(key(name), path)
  }
  return {
    paths: zip.paths,
    get: zip.get,
    /** Caminho no .zip do arquivo citado em `from`, ou null se ele não existir. */
    locate(from, href) {
      const target = href.trim().replace(/[?#].*$/s, '')
      if (!target) return from
      const candidates = [decodeHref(target), target].map((path) => paths.get(key(resolvePath(from, path))))
      return candidates.find(Boolean) || null
    },
  }
}

function assertUnprotected(files) {
  const encrypted = named(parseXml(files.get('META-INF/encryption.xml')), 'encrypteddata')
  const hidesContent = encrypted.some((entry) => {
    const algorithm = attr(named(entry, 'encryptionmethod')[0], 'Algorithm')
    const path = attr(named(entry, 'cipherreference')[0], 'URI') || ''
    return !FONT_OBFUSCATION.has(algorithm) && !/\.(ttf|otf|ttc|woff2?)$/i.test(path)
  })
  if (hidesContent || files.get('META-INF/rights.xml') || files.get('META-INF/sinf.xml')) {
    throw new ConversionError(
      'Este livro tem proteção contra cópia (DRM) e não pode ser convertido. Só dá para converter livros sem essa proteção.'
    )
  }
}

function findPackage(files) {
  const roots = named(parseXml(files.get('META-INF/container.xml')), 'rootfile')
  const declared = roots.map((root) => files.locate('', attr(root, 'full-path') || '')).filter(Boolean)
  const path = declared[0] || files.paths.find((name) => /\.opf$/i.test(name))
  const root = path && parseXml(files.get(path))
  if (!root) {
    throw new ConversionError('O arquivo não é um EPUB válido: falta a parte que descreve o livro e a ordem dos capítulos.')
  }
  return { path, root }
}

/** Itens do sumário: [{ path, label, level }]. */
function readContents(files, nav, ncx) {
  const entries = []
  const add = (from, href, label, level) => {
    const path = href && files.locate(from, href)
    if (path && label) entries.push({ path, label, level })
  }
  if (nav) {
    const contents = named(parsePage(files.get(nav)), 'nav').find((element) => types(element).includes('toc'))
    const visit = (element, level) => {
      for (const node of element?.children || []) {
        if (node.name === 'a') add(nav, attr(node, 'href'), cleanLabel(node), level)
        else visit(node, node.name === 'ol' ? level + 1 : level)
      }
    }
    visit(contents, 0)
  }
  if (!entries.length && ncx) {
    const visit = (element, level) => {
      for (const node of element?.children || []) {
        const isPoint = node.name?.endsWith('navPoint')
        if (isPoint) {
          const source = attr(named(node, 'content')[0], 'src')
          add(ncx, source, cleanLabel(named(node, 'navlabel')[0]), level + 1)
        }
        visit(node, isPoint ? level + 1 : level)
      }
    }
    visit(parseXml(files.get(ncx)), 0)
  }
  return entries
}

/** As páginas fora da sequência (linear="no") vão para o fim, menos as do começo, como a capa. */
function readingOrder(spine) {
  const first = spine.findIndex(({ isLinear }) => isLinear)
  const isAside = ({ isLinear }, i) => !isLinear && first >= 0 && i > first
  return [...spine.filter((page, i) => !isAside(page, i)), ...spine.filter(isAside)].map(({ path }) => path)
}

/**
 * Abre o livro: { files, meta, pages, cover, contents, contentsPages, hasMissing }
 *   pages: caminhos das páginas em ordem de leitura; contentsPages: as que são o sumário
 *   cover: caminho da imagem de capa ou null; contents: itens do sumário
 */
export function openBook(bytes) {
  const files = openContainer(bytes)
  assertUnprotected(files)
  const { path: base, root } = findPackage(files)

  const items = new Map()
  for (const item of named(root, 'item')) {
    const path = files.locate(base, attr(item, 'href') || '')
    items.set(attr(item, 'id'), { path, type: attr(item, 'media-type'), item })
  }
  const withProperty = (name) => [...items.values()].find(({ item }) => types(item).includes(name))?.path
  const references = named(root, 'reference')
  const guide = (type) =>
    references
      .filter((reference) => attr(reference, 'type')?.toLowerCase() === type)
      .map((reference) => files.locate(base, attr(reference, 'href') || ''))

  const spine = named(root, 'itemref').map((ref) => ({
    path: items.get(attr(ref, 'idref'))?.path,
    isLinear: attr(ref, 'linear') !== 'no',
  }))
  let pages = [...new Set(readingOrder(spine.filter(({ path }) => path)))]
  if (!pages.length) {
    pages = files.paths
      .filter((path) => /\.x?html?$/i.test(path))
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
  }

  const nav = withProperty('nav')
  const ncx = [...items.values()].find(({ type }) => type === 'application/x-dtbncx+xml')?.path
  const metadata = named(root, 'metadata')[0]
  const values = (name) => named(metadata, name).map(cleanLabel).filter(Boolean)
  const coverId = attr(named(metadata, 'meta').find((meta) => attr(meta, 'name') === 'cover'), 'content')
  // Há livros que põem ali o nome do arquivo, e não o id dele
  const oldCover = coverId && (items.get(coverId)?.path || files.locate(base, coverId))
  return {
    files,
    meta: {
      title: values('title')[0],
      author: [...new Set(values('creator'))].join(', '),
      language: values('language')[0],
    },
    pages,
    cover: withProperty('cover-image') || oldCover || null,
    contents: readContents(files, nav, ncx),
    contentsPages: [nav, ...guide('toc')],
    hasMissing: spine.some(({ path }) => !path),
  }
}
