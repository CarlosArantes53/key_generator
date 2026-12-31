import { DomUtils, parseDocument } from 'htmlparser2'
import { decodeText } from '../encoding'

const NAMESPACES = { xmlns: 'http://www.w3.org/2000/svg', 'xmlns:xlink': 'http://www.w3.org/1999/xlink' }
const FOREIGN = /^(sodipodi|inkscape|rdf|cc|dc|i|x|a|graph|sketch|serif):/

const cleanChildren = (element) => {
  for (const node of [...element.children]) {
    if (!node.attribs) continue
    // Programas de desenho guardam dados próprios, que nenhum leitor de livros mostra
    if (FOREIGN.test(node.name) || /^(svg:)?(script|metadata)$/.test(node.name)) DomUtils.removeElement(node)
    else cleanElement(node)
  }
}

function cleanElement(element) {
  element.name = element.name.replace(/^svg:/, '')
  for (const name of Object.keys(element.attribs)) {
    const isScript = /^on[a-z]+$/.test(name) || /^\s*javascript:/i.test(element.attribs[name])
    if (FOREIGN.test(name) || isScript) delete element.attribs[name]
  }
  cleanChildren(element)
}

/** SVG bem formado, que os leitores de livros exigem e os navegadores não. Null se não houver um <svg>. */
export function cleanSvg(bytes) {
  const text = decodeText(bytes)
  const declarations = [...text.matchAll(/<!ENTITY\s+([\w-]+)\s+["']([^"']*)["']/g)]
  const entities = new Map(declarations.map(([, name, value]) => [name, value]))
  const expanded = text.replace(/&([\w-]+);/g, (entity, name) => entities.get(name) ?? entity)
  const root = parseDocument(expanded, { xmlMode: true })
  const svg = root.children.find(({ name }) => name === 'svg' || name === 'svg:svg')
  if (!svg) return null
  cleanElement(svg)
  for (const name of Object.keys(svg.attribs)) if (name.startsWith('xmlns:')) delete svg.attribs[name]
  Object.assign(svg.attribs, NAMESPACES)
  return new TextEncoder().encode(DomUtils.getOuterHTML(svg, { xmlMode: true }))
}
