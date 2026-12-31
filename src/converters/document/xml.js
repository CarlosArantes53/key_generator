import { parseDocument } from 'htmlparser2'
import { decodeText, peekAscii } from './encoding'

const OOXML = 'http://schemas.openxmlformats.org'
const OASIS = 'urn:oasis:names:tc:opendocument:xmlns'

// Cada programa escolhe os próprios prefixos: aqui eles viram sempre os usuais
const PREFIXES = {
  [`${OOXML}/wordprocessingml/2006/main`]: 'w',
  'http://purl.oclc.org/ooxml/wordprocessingml/main': 'w',
  [`${OOXML}/officeDocument/2006/relationships`]: 'r',
  'http://purl.oclc.org/ooxml/officeDocument/relationships': 'r',
  [`${OOXML}/drawingml/2006/main`]: 'a',
  'http://purl.oclc.org/ooxml/drawingml/main': 'a',
  [`${OOXML}/drawingml/2006/wordprocessingDrawing`]: 'wp',
  'http://purl.oclc.org/ooxml/drawingml/wordprocessingDrawing': 'wp',
  [`${OOXML}/drawingml/2006/picture`]: 'pic',
  'http://purl.oclc.org/ooxml/drawingml/picture': 'pic',
  [`${OOXML}/officeDocument/2006/math`]: 'm',
  'http://purl.oclc.org/ooxml/officeDocument/math': 'm',
  [`${OOXML}/markup-compatibility/2006`]: 'mc',
  [`${OOXML}/package/2006/metadata/core-properties`]: 'cp',
  [`${OOXML}/package/2006/relationships`]: '',
  [`${OOXML}/package/2006/content-types`]: '',
  'http://schemas.microsoft.com/office/word/2010/wordml': 'w14',
  'urn:schemas-microsoft-com:vml': 'v',
  'urn:schemas-microsoft-com:office:office': 'o',
  [`${OASIS}:office:1.0`]: 'office',
  [`${OASIS}:style:1.0`]: 'style',
  [`${OASIS}:text:1.0`]: 'text',
  [`${OASIS}:table:1.0`]: 'table',
  [`${OASIS}:drawing:1.0`]: 'draw',
  [`${OASIS}:meta:1.0`]: 'meta',
  [`${OASIS}:manifest:1.0`]: 'manifest',
  [`${OASIS}:xsl-fo-compatible:1.0`]: 'fo',
  [`${OASIS}:svg-compatible:1.0`]: 'svg',
  'http://www.w3.org/1999/xlink': 'xlink',
  'http://purl.org/dc/elements/1.1/': 'dc',
  'http://purl.org/dc/terms/': 'dcterms',
  'http://www.idpf.org/2007/opf': 'opf',
  'http://www.idpf.org/2007/ops': 'epub',
  'http://www.daisy.org/z3986/2005/ncx/': 'ncx',
  'urn:oasis:names:tc:opendocument:xmlns:container': 'container',
}

const isElement = (node) => node.type === 'tag' || node.type === 'script' || node.type === 'style'

function rename(name, scope, isAttribute) {
  const colon = name.indexOf(':')
  const prefix = colon < 0 ? '' : name.slice(0, colon)
  if (isAttribute && !prefix) return name
  const known = PREFIXES[scope[prefix]]
  if (known === undefined) return name
  const local = name.slice(colon + 1)
  return known ? `${known}:${local}` : local
}

function applyPrefixes(node, scope) {
  if (isElement(node)) {
    let current = scope
    for (const [name, value] of Object.entries(node.attribs)) {
      if (name === 'xmlns') current = { ...current, '': value }
      else if (name.startsWith('xmlns:')) current = { ...current, [name.slice(6)]: value }
    }
    node.name = rename(node.name, current, false)
    node.attribs = Object.fromEntries(
      Object.entries(node.attribs).map(([name, value]) => [rename(name, current, true), value])
    )
    scope = current
  }
  for (const child of node.children || []) applyPrefixes(child, scope)
}

/**
 * Lê um XML (bytes ou string) e devolve o elemento raiz, ou null.
 * Os nomes vêm com os prefixos usuais ('w:p', 'text:h', 'opf:item'), seja qual for o do arquivo.
 */
export function parseXml(source) {
  if (!source) return null
  const text =
    typeof source === 'string'
      ? source
      : decodeText(source, /^<\?xml[^>]*encoding=["']([\w-]+)["']/i.exec(peekAscii(source, 200))?.[1])
  const root = parseDocument(text, { xmlMode: true }).children.find(isElement)
  if (!root) return null
  applyPrefixes(root, {})
  return root
}

/** Elementos filhos; com `name`, só os que têm esse nome. */
export const children = (element, name) =>
  (element?.children || []).filter((node) => isElement(node) && (!name || node.name === name))

export const child = (element, name) =>
  element?.children?.find((node) => isElement(node) && node.name === name) || null

/** Todos os descendentes com esse nome, em ordem de leitura. */
export function findAll(element, name) {
  const found = []
  const visit = (node) => {
    for (const next of node.children || []) {
      if (!isElement(next)) continue
      if (next.name === name) found.push(next)
      visit(next)
    }
  }
  if (element) visit(element)
  return found
}

export const find = (element, name) => findAll(element, name)[0] || null

export const attr = (element, name) => element?.attribs?.[name]

export function textOf(node) {
  if (!node) return ''
  if (node.type === 'text') return node.data
  return (node.children || []).map(textOf).join('')
}

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }

/** Serve para texto e para atributos entre aspas duplas. */
export const escapeXml = (text) => String(text).replace(/[&<>"]/g, (char) => ESCAPES[char])
