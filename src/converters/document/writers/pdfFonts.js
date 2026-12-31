import monoUrl from 'dejavu-fonts-ttf/ttf/DejaVuSansMono.ttf?url'
import monoBoldUrl from 'dejavu-fonts-ttf/ttf/DejaVuSansMono-Bold.ttf?url'
import symbolsUrl from 'dejavu-fonts-ttf/ttf/DejaVuSans.ttf?url'
import symbolsBoldUrl from 'dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf?url'
import regularUrl from 'pdfmake/fonts/Roboto/Roboto-Regular.ttf?url'
import boldUrl from 'pdfmake/fonts/Roboto/Roboto-Medium.ttf?url'
import italicUrl from 'pdfmake/fonts/Roboto/Roboto-Italic.ttf?url'
import boldItalicUrl from 'pdfmake/fonts/Roboto/Roboto-MediumItalic.ttf?url'
import { ConversionError } from '../../errors'

/* Fontes do PDF: Roboto no texto, DejaVu Sans Mono no código e DejaVu Sans no que faltar às duas. */

// Escritas da direita para a esquerda: a DejaVu tem as letras, mas o pdfmake as põe na ordem errada
const RIGHT_TO_LEFT = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefe\u{10800}-\u{10fff}\u{1e800}-\u{1efff}]/u

/** Largura de cada caractere que podemos mostrar, como fração do corpo: Map(código → largura). */
function readWidths(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const tables = {}
  for (let at = 12, end = 12 + view.getUint16(4) * 16; at < end; at += 16) {
    tables[String.fromCharCode(...bytes.subarray(at, at + 4))] = view.getUint32(at + 8)
  }
  const unitsPerEm = view.getUint16(tables.head + 18)
  const metrics = view.getUint16(tables.hhea + 34)
  const widths = new Map([[10, 0]])
  const add = (code, glyph) => {
    if (!glyph || RIGHT_TO_LEFT.test(String.fromCodePoint(code))) return
    widths.set(code, view.getUint16(tables.hmtx + Math.min(glyph, metrics - 1) * 4) / unitsPerEm)
  }

  for (let i = 0, count = view.getUint16(tables.cmap + 2); i < count; i++) {
    const at = tables.cmap + view.getUint32(tables.cmap + 8 + i * 8)
    const format = view.getUint16(at)
    if (format === 12) {
      for (let group = at + 16, end = group + view.getUint32(at + 12) * 12; group < end; group += 12) {
        const first = view.getUint32(group)
        for (let code = first; code <= view.getUint32(group + 4); code++) {
          add(code, view.getUint32(group + 8) + code - first)
        }
      }
    } else if (format === 4) {
      const size = view.getUint16(at + 6)
      for (let segment = 0; segment < size; segment += 2) {
        const last = view.getUint16(at + 14 + segment)
        const first = view.getUint16(at + 16 + size + segment)
        const delta = view.getUint16(at + 16 + size * 2 + segment)
        const offsetAt = at + 16 + size * 3 + segment
        const offset = view.getUint16(offsetAt)
        for (let code = first; code <= last && code < 0xffff; code++) {
          const glyph = offset ? view.getUint16(offsetAt + offset + (code - first) * 2) : code
          add(code, glyph && (glyph + delta) & 0xffff)
        }
      }
    }
  }
  return widths
}

const loading = new Map()

/** Baixa a fonte uma vez por sessão: { bytes, widths }. */
function loadFace(url) {
  if (!loading.has(url)) {
    const face = fetch(url)
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        return response.arrayBuffer()
      })
      .then((buffer) => {
        const bytes = new Uint8Array(buffer)
        return { bytes, widths: readWidths(bytes) }
      })
      .catch(() => {
        loading.delete(url)
        throw new ConversionError('Não foi possível carregar as fontes do PDF. Verifique a conexão e tente de novo.')
      })
    loading.set(url, face)
  }
  return loading.get(url)
}

// Hífen opcional, junções, marcas de direção e seletores de variação: sem desenho próprio
const INVISIBLE = /[\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufe00-\ufe0f\ufeff\ufffc]/g
// Um acento combinado precisa vir da mesma fonte que a letra
const CLUSTER = /\P{M}\p{M}*|\p{M}+/gu

const normalize = (text) =>
  text
    .normalize('NFC')
    .replace(INVISIBLE, '')
    .replaceAll('\t', '    ')
    .replaceAll('\u202f', '\u00a0')
    .replace(/[\u205f\u3000]/g, ' ')

const covers = (face, text) => {
  for (const char of text) if (!face.widths.has(char.codePointAt(0))) return false
  return true
}

const SCRIPTS = [
  ['emojis', /\p{Extended_Pictographic}|\p{Regional_Indicator}|\p{Emoji_Modifier}/u],
  ['chinês, japonês ou coreano', /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303f\uff00-\uffef]/u],
  ['árabe', /[\p{Script=Arabic}\u0600-\u06ff]/u],
  ['hebraico', /\p{Script=Hebrew}/u],
  [
    'outros alfabetos, como hindi e tailandês',
    /[^\P{L}\p{Script=Common}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Arabic}\p{Script=Hebrew}]/u,
  ],
]

const countLetters = (text) => text.match(/\p{L}/gu)?.length || 0

/**
 * Carrega as fontes de que os textos precisam. `samples`: [{ text, bold, code }].
 *   definition: fontes no formato do pdfmake
 *   split(text, { bold, code }) → [{ text, font, bold, face }], sem os caracteres que nenhuma fonte tem
 *   width(text, face) → largura como fração do corpo
 *   dropped: { shown, letters, scripts } com o que ficou de fora, ou null
 */
export async function loadFonts(samples) {
  const [regular, bold, italic, boldItalic] = await Promise.all(
    [regularUrl, boldUrl, italicUrl, boldItalicUrl].map(loadFace)
  )
  const hasCode = samples.some(({ code }) => code)
  const [mono, monoBold] = hasCode ? await Promise.all([monoUrl, monoBoldUrl].map(loadFace)) : []

  const primary = (style) => (style.code ? (style.bold ? monoBold : mono) : style.bold ? bold : regular)
  const lacking = samples.filter((sample) => !covers(primary(sample), normalize(sample.text)))
  const symbols = lacking.length ? await loadFace(symbolsUrl) : null
  const symbolsBold = lacking.some((sample) => sample.bold) ? await loadFace(symbolsBoldUrl) : symbols

  /** Fontes a tentar, em ordem: a do texto, depois a de símbolos. */
  const candidates = (style) =>
    [
      { font: style.code ? 'Mono' : 'Roboto', bold: Boolean(style.bold), face: primary(style) },
      symbols && { font: 'Symbols', bold: Boolean(style.bold), face: style.bold ? symbolsBold : symbols },
      symbols && { font: 'Symbols', bold: false, face: symbols },
    ].filter(Boolean)

  const split = (source, style, onMissing) => {
    const text = normalize(source)
    const options = candidates(style)
    if (covers(options[0].face, text)) return text ? [{ text, ...options[0] }] : []
    const runs = []
    for (const [cluster] of text.matchAll(CLUSTER)) {
      const option = options.find(({ face }) => covers(face, cluster))
      const last = runs.at(-1)
      if (!option) onMissing?.(cluster)
      else if (last?.face === option.face) last.text += cluster
      else runs.push({ text: cluster, ...option })
    }
    return runs
  }

  let missing = ''
  for (const sample of lacking) split(sample.text, sample, (cluster) => (missing += cluster))
  const scripts = SCRIPTS.filter(([, pattern]) => pattern.test(missing)).map(([name]) => name)
  const letters = countLetters(missing)

  const variants = (normal, strong, slanted = normal, strongSlanted = strong) =>
    normal && {
      normal: normal.bytes,
      bold: strong.bytes,
      italics: slanted.bytes,
      bolditalics: strongSlanted.bytes,
    }
  const definition = {
    Roboto: variants(regular, bold, italic, boldItalic),
    Mono: variants(mono, monoBold),
    Symbols: variants(symbols, symbolsBold),
  }

  return {
    definition: Object.fromEntries(Object.entries(definition).filter(([, faces]) => faces)),
    split,
    width: (text, face) => {
      let width = 0
      for (const char of text) width += face.widths.get(char.codePointAt(0)) || 0
      return width
    },
    dropped: missing
      ? { scripts, letters, shown: samples.reduce((sum, { text }) => sum + countLetters(text), 0) - letters }
      : null,
  }
}
