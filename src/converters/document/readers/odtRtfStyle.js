/** Nome de estilo sem acentos nem os escapes do ODT ('Heading_20_1' → 'heading 1'). */
const plainName = (name) =>
  name
    .replace(/_([0-9a-f]{2})_/gi, (_, code) => String.fromCharCode(parseInt(code, 16)))
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

const HEADING = /^(?:heading|titulo|titre|uberschrift|titolo|encabezado|kop) ?([1-9])$/

const ROLES = [
  [{ role: 'heading', level: 1, isTitle: true }, /^(title|titulo|titre|titel|titolo)$/],
  [{ role: 'heading', level: 2, isTitle: true }, /^(subtitle|subtitulo|sous titre|untertitel|sottotitolo)$/],
  [
    { role: 'quote' },
    /^((intense |block )?quote|quotations?|block text|citacao( ?(intensa|longa|direta))?|cita( ?(destacada|intensa))?|citation( intense)?|(intensives )?zitat|citazione( intensa)?)$/,
  ],
  [
    { role: 'code' },
    /^((html )?preformatted( text)?|(source )?code( block)?|pre ?formatacao ?html|texto pre ?formatado|(bloco de )?codigo( fonte)?|html con formato previo|html preformate|html vorformatiert)$/,
  ],
  [{ role: 'rule' }, /^(horizontal line|linha horizontal)$/],
]

/**
 * O que um estilo de parágrafo representa, pelo nome que Word, LibreOffice e Google Docs lhe dão:
 * { role: 'heading' | 'quote' | 'code' | 'rule', level?, isTitle? }, ou null.
 */
export function styleRole(name) {
  const plain = plainName(name)
  const level = HEADING.exec(plain)?.[1]
  if (level) return { role: 'heading', level: Number(level) }
  return ROLES.find(([, pattern]) => pattern.test(plain))?.[0] || null
}

export const isCodeStyle = (name) =>
  /^(source text|(inline )?code( char)?|codigo|verbatim char|teletype|user entry|(html ?(code|keyboard|sample|typewriter))|codigo ?html)$/.test(
    plainName(name)
  )

// Pelo nome: fontes asiáticas de texto também se declaram como de largura fixa
export const isMonospace = (font) =>
  /courier|consolas|\bmono(space)?\b|menlo|monaco|lucida console|typewriter|fixedsys|cascadia|(source|fira) code|inconsolata/i.test(font)

/**
 * Rótulo que uma lista comum não reproduz ('1.2', 'Cláusula 3'): precisa ir para o texto.
 * Os demais têm um único número, letra ou símbolo.
 */
export const isCompoundLabel = (label) => (label.match(/[\p{L}\p{N}]+/gu) || []).length > 1
