/*
 * CSS mínimo para achar negrito, itálico, alinhamento e numeração em páginas que não usam as tags próprias
 * (exportações do Google Docs, EPUBs do Calibre…). Só entende seletores simples: p, .classe, p.classe.
 */

const RELEVANT = new Set([
  'font-weight',
  'font-style',
  'text-decoration',
  'text-decoration-line',
  'text-align',
  'vertical-align',
  'display',
  'list-style-type',
  'break-before',
  'break-after',
  'page-break-before',
  'page-break-after',
])

function parseDeclarations(text) {
  const style = {}
  for (const declaration of (text || '').split(';')) {
    const colon = declaration.indexOf(':')
    if (colon < 0) continue
    const property = declaration.slice(0, colon).trim().toLowerCase()
    if (!RELEVANT.has(property)) continue
    style[property] = declaration.slice(colon + 1).replace(/!important/i, '').trim().toLowerCase()
  }
  return style
}

/** Junta as regras do texto em `rules` ({ [seletor]: declarações }) e o devolve. */
export function parseCss(text, rules = {}) {
  const source = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/<!--|-->/g, '')
  let at = 0
  while (at < source.length) {
    const open = source.indexOf('{', at)
    if (open < 0) break
    let depth = 1
    let end = open + 1
    while (end < source.length && depth) {
      if (source[end] === '{') depth++
      else if (source[end] === '}') depth--
      end++
    }
    // Um @import ou @charset antes do seletor termina em ';'
    const selector = source.slice(at, open).split(';').pop().trim()
    // @media e parecidos valem só em algumas situações: ficam de fora
    if (!selector.startsWith('@')) {
      const style = parseDeclarations(source.slice(open + 1, end - 1))
      delete style.display // esconder por classe costuma ser menu ou aba: o texto interessa
      if (Object.keys(style).length) {
        for (const name of selector.split(',')) {
          const key = name.trim()
          if (/^[\w-]*(\.[\w-]+)?$/.test(key) && key) rules[key] = { ...rules[key], ...style }
        }
      }
    }
    at = end
  }
  return rules
}

/** Declarações que valem para o elemento, da menos para a mais específica. */
export function computeStyle(element, rules) {
  const { name, attribs } = element
  const classes = (attribs.class || '').split(/\s+/).filter(Boolean)
  return Object.assign(
    {},
    rules[name],
    ...classes.map((item) => rules[`.${item}`]),
    ...classes.map((item) => rules[`${name}.${item}`]),
    attribs.style ? parseDeclarations(attribs.style) : null
  )
}
