/*
 * Das letras soltas às linhas de texto.
 *
 *   segment: trecho contínuo de uma linha
 *     { x0, x1, y, top, bottom, size, order, pieces }
 *   piece: pedaço de palavra com a mesma formatação
 *     { text, space, x0, x1, y, size, order, marks, mc, artifact }
 *     `space`: há um espaço antes dele; `marks`: as marcas de inline do modelo
 */

const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u
// Escritas sem espaço entre palavras
const UNSPACED = /[\u2e80-\u312f\u3190-\u9fff\uf900-\ufaff\uff00-\uffef]/
const COMBINING = {
  '´': '\u0301', '`': '\u0300', 'ˆ': '\u0302', '^': '\u0302', '˜': '\u0303', '~': '\u0303', '¨': '\u0308',
  '¸': '\u0327', '˚': '\u030a', 'ˇ': '\u030c', '˘': '\u0306', '¯': '\u0304', '˙': '\u0307', '˝': '\u030b', '˛': '\u0328',
}

// Distância, em relação ao corpo do texto, a partir da qual dois trechos podem ser de colunas diferentes
const WORD_GAP = 0.7

export const median = (values) => {
  if (!values.length) return 0
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[sorted.length >> 1]
}

export const inside = ({ x0, y0, x1, y1 }, x, y) => x >= x0 && x <= x1 && y >= y0 && y <= y1

/** Sequências de letras desenhadas em seguida, na mesma linha e no mesmo tamanho. */
function splitRuns(glyphs, verticals) {
  const runs = []
  let run = null
  let last = null
  let space = false
  const crossesRule = (from, to, y) => verticals.some((rule) => rule.at > from && rule.at < to && rule.from < y && rule.to > y)
  glyphs.forEach((glyph, order) => {
    if (glyph.text === ' ') {
      space = true
      return
    }
    const end = last ? last.x + last.w : 0
    const gap = glyph.x - end
    const { size } = glyph
    const follows =
      run &&
      Math.abs(glyph.y - last.y) < 0.08 * size &&
      Math.abs(size / run.size - 1) < 0.04 &&
      gap > -0.25 * size &&
      gap < WORD_GAP * size &&
      !(gap > 0.1 * size && crossesRule(end, glyph.x, glyph.y - 0.3 * size))
    if (!follows) {
      run = { x0: glyph.x, x1: glyph.x, y: glyph.y, size, glyphs: [] }
      runs.push(run)
    }
    run.glyphs.push({ ...glyph, order, spaced: space })
    run.x1 = Math.max(run.x1, glyph.x + glyph.w)
    last = glyph
    space = false
  })
  return runs
}

/** Junta as sequências de mesma linha de base e encaixa índices e expoentes na linha do texto vizinho. */
function groupLines(runs) {
  const lines = []
  for (const run of [...runs].sort((a, b) => a.y - b.y)) {
    let line = null
    for (let i = lines.length - 1; i >= 0 && lines[i].y > run.y - 60; i--) {
      if (Math.abs(lines[i].y - run.y) <= 0.3 * Math.min(lines[i].size, run.size)) {
        line = lines[i]
        break
      }
    }
    if (!line) lines.push((line = { y: run.y, size: run.size, runs: [] }))
    line.runs.push(run)
    run.line = line
    if (run.size > line.size) {
      line.size = run.size
      line.y = run.y
    }
  }

  for (const run of runs) {
    if (run.glyphs.length > 12) continue
    let best = null
    for (const line of lines) {
      if (line === run.line || run.size > 0.87 * line.size) continue
      if (run.y < line.y - 0.75 * line.size || run.y > line.y + 0.4 * line.size) continue
      for (const host of line.runs) {
        const ratio = run.size / host.size
        const distance = Math.max(run.x0 - host.x1, host.x0 - run.x1, 0)
        if (ratio > 0.87 || ratio < 0.4 || distance > 0.35 * host.size) continue
        if (!best || distance < best.distance) best = { line, distance }
      }
    }
    if (!best) continue
    run.line.runs.splice(run.line.runs.indexOf(run), 1)
    run.line = best.line
    run.line.runs.push(run)
  }
  return lines.filter((line) => line.runs.length)
}

const runText = (run) => run.glyphs.map(({ text }) => text).join('')

/** Texto desenhado duas vezes com um pequeno desvio é negrito (ou sombra) improvisado. */
function dropDuplicates(runs) {
  const kept = []
  for (const run of runs) {
    const twin = kept.slice(-6).find(
      (other) =>
        Math.abs(other.x0 - run.x0) < 0.12 * run.size &&
        Math.abs(other.y - run.y) < 0.12 * run.size &&
        Math.abs(other.size - run.size) < 0.1 * run.size &&
        runText(other) === runText(run)
    )
    if (twin) for (const glyph of twin.glyphs) glyph.doubled = true
    else kept.push(run)
  }
  return kept
}

/** Acento desenhado como letra à parte, sobre a letra (comum em PDFs antigos do LaTeX): "´" + "a" → "á". */
function composeAccents(glyphs) {
  const out = []
  for (const glyph of glyphs) {
    const last = out.at(-1)
    const accent = last && (COMBINING[last.text] ? last : COMBINING[glyph.text] ? glyph : null)
    if (accent) {
      const letter = accent === last ? glyph : last
      const middle = accent.x + accent.w / 2
      const base = { ı: 'i', ȷ: 'j' }[letter.text] || letter.text
      const composed = (base + COMBINING[accent.text]).normalize('NFC')
      if ([...composed].length === 1 && middle > letter.x - 0.05 * letter.size && middle < letter.x + letter.w + 0.05 * letter.size) {
        out[out.length - 1] = { ...letter, text: composed, spaceBefore: last.spaceBefore }
        continue
      }
    }
    out.push(glyph)
  }
  return out
}

/** Marca onde há espaço. Muitos PDFs não guardam os espaços, só a distância entre as letras. */
function markSpaces(glyphs) {
  const gapBefore = (i) => (glyphs[i].x - glyphs[i - 1].x - glyphs[i - 1].w) / Math.max(glyphs[i].size, glyphs[i - 1].size)
  const gaps = []
  let explicit = false
  for (let i = 1; i < glyphs.length; i++) {
    if (glyphs[i].spaced) explicit = true
    else gaps.push(gapBefore(i))
  }
  const tracking = gaps.length > 3 ? median(gaps) : 0 // espaçamento entre letras, em títulos espaçados
  glyphs.forEach((glyph, i) => {
    if (!i) return
    const gap = gapBefore(i)
    const wide = UNSPACED.test(glyph.text) && UNSPACED.test(glyphs[i - 1].text) ? 0.6 : explicit ? 0.22 : 0.13
    glyph.spaceBefore = gap > tracking + wide || (glyph.spaced && gap > tracking + 0.03)
  })
}

/** Texto da direita para a esquerda vem na ordem visual; devolve na ordem de leitura. */
function toReadingOrder(glyphs) {
  const rtl = glyphs.filter(({ text }) => RTL.test(text)).length
  if (!rtl) return glyphs
  const tokens = glyphs.flatMap((glyph, i) => (i && glyph.spaceBefore ? [{ text: ' ' }, glyph] : [glyph]))
  const base = rtl * 2 >= glyphs.filter(({ text }) => LETTER_OR_DIGIT.test(text)).length ? 'R' : 'L'
  const directions = tokens.map(({ text }) => (RTL.test(text) ? 'R' : LETTER_OR_DIGIT.test(text) ? 'L' : null))
  const strong = [...directions]
  directions.forEach((direction, i) => {
    if (direction) return
    const before = strong.slice(0, i).findLast(Boolean) || base
    const after = strong.slice(i).find(Boolean) || base
    directions[i] = before === after ? before : base
  })
  const groups = []
  tokens.forEach((token, i) => {
    if (groups.at(-1)?.direction === directions[i]) groups.at(-1).tokens.push(token)
    else groups.push({ direction: directions[i], tokens: [token] })
  })
  for (const group of groups) if (group.direction === 'R') group.tokens.reverse()
  if (base === 'R') groups.reverse()
  const out = []
  let space = false
  for (const token of groups.flatMap((group) => group.tokens)) {
    if (token.text === ' ') space = true
    else {
      out.push({ ...token, spaceBefore: space })
      space = false
    }
  }
  return out
}

const sameMarks = (a, b) =>
  ['bold', 'italic', 'code', 'sup', 'sub', 'underline', 'strike', 'link'].every((mark) => a[mark] === b[mark])

function buildSegment(runs, { lines: horizontals, links }) {
  const kept = dropDuplicates(runs)
  let glyphs = kept.flatMap((run) => run.glyphs)
  // O tamanho e a linha de base do segmento são os da maior parte do texto
  const weights = new Map()
  for (const run of kept) {
    const key = Math.round(run.size * 4)
    const entry = weights.get(key) || { count: 0, run }
    entry.count += run.x1 - run.x0
    weights.set(key, entry)
  }
  const main = [...weights.values()].sort((a, b) => b.count - a.count || b.run.size - a.run.size)[0].run
  const { size, y } = main
  const x0 = Math.min(...kept.map((run) => run.x0))
  const x1 = Math.max(...kept.map((run) => run.x1))
  // Sublinhado acompanha o texto; borda de tabela ou de título é mais larga ou mais longe
  const near = horizontals.filter(
    (rule) =>
      rule.weight <= Math.max(1.6, 0.14 * size) &&
      rule.at > y - 0.8 * size && rule.at < y + 0.36 * size &&
      rule.from >= x0 - 0.6 * size && rule.to <= x1 + 0.6 * size
  )

  const marksOf = (glyph) => {
    const { font } = glyph
    const middle = glyph.x + glyph.w / 2
    const marks = {}
    if (font.bold || glyph.doubled) marks.bold = true
    if (font.italic) marks.italic = true
    if (font.mono && !UNSPACED.test(glyph.text)) marks.code = true
    const raised = (y - glyph.y) / size
    if (glyph.size < 0.9 * size ? raised > 0.12 : raised > 0.25) marks.sup = true
    else if (glyph.size < 0.9 * size ? raised < -0.04 : raised < -0.2) marks.sub = true
    const link = links.find(({ rects }) => rects.some((rect) => inside(rect, middle, glyph.y - 0.3 * glyph.size)))
    if (link) marks.link = link.href
    for (const { from, to, at } of near) {
      if (from > middle || to < middle) continue
      const below = (at - glyph.y) / glyph.size
      if (below > -0.55 && below < -0.14) marks.strike = true
      else if (below >= -0.14 && below < 0.36 && !link) marks.underline = true
    }
    return marks
  }

  markSpaces(glyphs)
  glyphs = toReadingOrder(composeAccents(glyphs))
  const pieces = []
  for (const glyph of glyphs) {
    const marks = marksOf(glyph)
    const last = pieces.at(-1)
    if (
      last && !glyph.spaceBefore && last.mc === glyph.mc && last.artifact === glyph.artifact && sameMarks(last.marks, marks)
    ) {
      last.text += glyph.text
      last.x0 = Math.min(last.x0, glyph.x)
      last.x1 = Math.max(last.x1, glyph.x + glyph.w)
    } else {
      pieces.push({
        text: glyph.text, space: Boolean(glyph.spaceBefore), x0: glyph.x, x1: glyph.x + glyph.w, y: glyph.y, size: glyph.size,
        order: glyph.order, marks, mc: glyph.mc, artifact: glyph.artifact,
      })
    }
  }
  return {
    x0, x1, y, size, pieces,
    top: Math.min(...kept.map((run) => run.y - 0.8 * run.size)),
    bottom: Math.max(...kept.map((run) => run.y + 0.22 * run.size)),
    order: Math.min(...pieces.map(({ order }) => order)),
  }
}

/**
 * Monta os segmentos de linha com o texto de uma página, todo no mesmo ângulo.
 *   rules: fios da página; links: [{ href, rects }]
 */
export function buildSegments(glyphs, { rules, links }) {
  const verticals = rules.filter((rule) => !rule.horizontal && rule.to - rule.from > 5)
  const context = { lines: rules.filter((rule) => rule.horizontal), links }
  const segments = []
  for (const line of groupLines(splitRuns(glyphs, verticals))) {
    const runs = line.runs.sort((a, b) => a.x0 - b.x0)
    let group = []
    let end = -Infinity
    const flush = () => {
      if (group.length) segments.push(buildSegment(group, context))
      group = []
    }
    for (const run of runs) {
      const gap = run.x0 - end
      const divided = verticals.some((rule) => rule.at > end && rule.at < run.x0 && rule.from < run.y && rule.to > run.y - 0.6 * run.size)
      if (group.length && (gap > WORD_GAP * Math.max(line.size, run.size) || (gap > 0 && divided))) {
        flush()
        end = -Infinity
      }
      group.push(run)
      end = Math.max(end, run.x1)
    }
    flush()
  }
  return joinLeaders(segments)
}

// Pontilhado de sumário no fim ou no começo do trecho
export const LEADER = /[.·_…]{4,}$/

/** O número da página, depois do pontilhado do sumário, é da mesma linha. */
function joinLeaders(segments) {
  const out = []
  for (const segment of segments) {
    const last = out.at(-1)
    if (last && Math.abs(last.y - segment.y) < 0.3 * last.size && segment.x0 > last.x1 && LEADER.test(piecesText(last.pieces))) {
      last.pieces.push({ ...segment.pieces[0], space: true }, ...segment.pieces.slice(1))
      last.x1 = segment.x1
      last.top = Math.min(last.top, segment.top)
      last.bottom = Math.max(last.bottom, segment.bottom)
    } else {
      out.push(segment)
    }
  }
  return out
}

/** Texto em outro ângulo, girado em torno da origem para poder ser lido como o resto. */
export function rotateGlyphs(glyphs, angle) {
  const cos = Math.cos((angle * Math.PI) / 180)
  const sin = Math.sin((angle * Math.PI) / 180)
  return glyphs.map((glyph) => ({ ...glyph, x: glyph.x * cos + glyph.y * sin, y: glyph.y * cos - glyph.x * sin }))
}

export const piecesText = (pieces) => pieces.map(({ text, space }, i) => (space && i ? ' ' : '') + text).join('')

/* ── Junção das linhas de um parágrafo ── */

const CLITICS = /^(se|me|te|lhes?|nos|vos|l[oa]s?|n[oa]s?|[oa]s?)$/i
// Prefixos e palavras que mantêm o hífen e nunca são só o começo de outra palavra separada em sílabas
const HYPHENATED = /^(pós|pré|pró|recém|além|aquém|não|bem|vice|self)$/i

/** Palavras do documento, para saber se um hífen no fim da linha é da palavra ou só da separação. */
export class Vocabulary {
  words = new Set()

  add(segment) {
    const tokens = piecesText(segment.pieces).toLowerCase().split(/[^\p{L}\p{N}-]+/u)
    for (const token of tokens) if (token && !token.endsWith('-')) this.words.add(token)
  }

  /** `before` termina em hífen e `after` começa a linha seguinte: o hífen faz parte da palavra? */
  keepsHyphen(before, after) {
    const head = before.slice(0, -1).match(/[\p{L}\p{N}-]*$/u)[0]
    const tail = after.match(/^[\p{L}\p{N}-]*/u)[0]
    if (!head || !tail) return true
    if (/\p{N}$/u.test(head) || !/^\p{L}/u.test(tail)) return true
    const upper = (text) => text === text.toUpperCase()
    if (upper(tail[0]) && !(upper(head) && upper(tail) && head.length > 1)) return true
    const known = (word) => this.words.has(word.toLowerCase())
    if (known(`${head}-${tail}`)) return true
    if (known(head + tail)) return false
    if (head.includes('-') || HYPHENATED.test(head) || /^feiras?$/i.test(tail)) return true
    if (/^guarda$/i.test(head) && tail.length > 3) return true
    return CLITICS.test(tail) && (/(r|ou|am|em|ndo|[áéíóúâêô])$/i.test(head) || (known(head) && head.length > 3))
  }
}

const endsUnspaced = (text) => UNSPACED.test(text.at(-1) || '')

function lineJoint(tail, head, vocabulary) {
  const before = tail.text
  const after = head.text
  if (/[-\u2010]$/.test(before) && /[\p{L}\p{N}][-\u2010]$/u.test(before)) {
    return vocabulary.keepsHyphen(before, after) ? '' : 'hyphen'
  }
  if (endsUnspaced(before) && UNSPACED.test(after[0])) return ''
  // Endereço quebrado no meio
  if (tail.marks.link && tail.marks.link === head.marks.link && tail.marks.link.includes(before + after)) return ''
  return ' '
}

const commonMarks = (a, b) =>
  Object.fromEntries(Object.entries(a).filter(([mark, value]) => value === b[mark] && mark !== 'sup' && mark !== 'sub'))

/**
 * Inlines de um parágrafo. `lines` é uma lista de listas de pedaços; `breaks` diz depois de quais
 * linhas a quebra é proposital.
 */
export function toInlines(lines, vocabulary, breaks = new Set()) {
  const out = []
  let last = null
  lines.forEach((pieces, i) => {
    pieces.forEach((piece, k) => {
      let space = piece.space && last
      if (!k && last) {
        if (breaks.has(i - 1)) {
          out.push({ type: 'break' })
          space = false
        } else {
          const joint = last.image || piece.image ? ' ' : lineJoint(last, piece, vocabulary)
          if (joint === 'hyphen') out.at(-1).text = out.at(-1).text.slice(0, -1)
          space = joint === ' '
        }
      }
      if (space) out.push({ type: 'text', text: ' ', ...commonMarks(last.marks, piece.marks) })
      if (piece.image) out.push({ type: 'image', alt: '', ...piece.image })
      else if (piece.note) out.push({ type: 'note', note: piece.note })
      else out.push({ type: 'text', text: piece.text, ...piece.marks })
      last = piece
    })
  })
  return out
}
