/* Fontes de símbolos: nelas, a letra gravada é outra coisa na tela ('ü' em Wingdings é ✔). */

// Códigos 0x20–0x7E e 0xA0–0xFE da fonte Symbol
const SYMBOL_LOW =
  ' !∀#∃%&∋()∗+,−./0123456789:;<=>?≅ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ[∴]⊥_‾αβχδεφγηιϕκλμνοπθρστυϖωξψζ{|}∼'
const SYMBOL_HIGH =
  '€ϒ′≤⁄∞ƒ♣♦♥♠↔←↑→↓°±″≥×∝∂•÷≠≡≈…⏐⎯↵ℵℑℜ℘⊗⊕∅∩∪⊃⊇⊄⊂⊆∈∉∠∇®©™∏√⋅¬∧∨⇔⇐⇑⇒⇓◊〈®©™∑⎛⎜⎝⎡⎢⎣⎧⎨⎩⎪•〉∫⌠⎮⌡⎞⎟⎠⎤⎥⎦⎫⎬⎭'

const DINGBATS = {
  wingdings: {
    0x20: ' ', 0x21: '✏', 0x22: '✂', 0x28: '☎', 0x29: '✆', 0x2a: '✉', 0x46: '☞', 0x4a: '☺', 0x4c: '☹',
    0x6c: '●', 0x6e: '■', 0x6f: '☐', 0x71: '❑', 0x72: '❒', 0x75: '◆', 0x76: '❖', 0x77: '⬥', 0x9f: '•',
    0xa1: '○', 0xa7: '▪', 0xa8: '☐', 0xab: '★', 0xd8: '➢', 0xdf: '←', 0xe0: '→', 0xe1: '↑', 0xe2: '↓',
    0xe8: '➔', 0xf0: '⇨', 0xfb: '✘', 0xfc: '✔', 0xfd: '☒', 0xfe: '☑',
  },
  'wingdings 2': { 0x20: ' ', 0x4f: '✗', 0x50: '✓', 0x52: '☑', 0x53: '☒', 0x54: '☒', 0xa3: '☐' },
  'wingdings 3': { 0x20: ' ', 0x75: '▲', 0x7d: '▶', 0x84: '◆' },
  webdings: { 0x20: ' ', 0x34: '▶', 0x61: '✔', 0x63: '☐', 0x72: '✖' },
}

// Marcadores do Word que sobrevivem até em textos colados em outra fonte
const PASTED_BULLETS = { 0xb7: '•', 0xa7: '▪' }

export const isSymbolFont = (font) => /^(symbol|wingdings( [23])?|webdings)$/i.test(font)

/** Caractere de verdade para um código (0x20–0xFF) de uma fonte de símbolos. */
export function decodeSymbol(code, font) {
  const dingbats = DINGBATS[font.toLowerCase()]
  return (dingbats ? dingbats[code] : code < 0xa0 ? SYMBOL_LOW[code - 0x20] : SYMBOL_HIGH[code - 0xa0]) || '•'
}

/** O Word guarda os símbolos dessas fontes na área de uso privado do Unicode (U+F020 a U+F0FF). */
export const decodePrivateUse = (text, font) =>
  text.replace(/[\uf020-\uf0ff]/g, (char) => {
    const code = char.charCodeAt(0) & 0xff
    return isSymbolFont(font) ? decodeSymbol(code, font) : PASTED_BULLETS[code] || char
  })

/** Texto escrito com a fonte dada, já com os caracteres que aparecem na tela. */
export function decodeSymbols(text, font) {
  const decoded = isSymbolFont(font) ? text.replace(/[\x20-\xff]/g, (char) => decodeSymbol(char.charCodeAt(0), font)) : text
  return decodePrivateUse(decoded, font)
}
