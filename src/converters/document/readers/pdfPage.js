/*
 * Percorre as instruções de desenho de uma página e anota o que importa para remontar o documento.
 * Tudo sai em pontos (1/72 de polegada), com a origem no canto superior esquerdo e y para baixo,
 * já com a página girada para a posição de leitura.
 *
 *   glyphs: { text, x, y, w, size, angle, font, mc, hidden, artifact }   // (x, y) na linha de base
 *   rules:  { horizontal, at, from, to, weight }                          // fios e bordas
 *   boxes:  { x0, y0, x1, y1, color, mc, artifact, steps, frame }         // retângulos preenchidos
 *   shapes: { x0, y0, x1, y1, mc, artifact, steps, frame }                // desenhos que não são fio nem retângulo
 *   images: { x0, y0, x1, y1, matrix, source, data, width, height, mask, cropped, over, mc, artifact }
 *     `over`: quantas letras já estavam desenhadas quando a imagem foi pintada
 *     `steps`: quantos traços a forma tem; `frame`: parece um retângulo, que pode ser a moldura ou o fundo de um texto
 *
 * `mc` é o MCID do conteúdo marcado, que liga o desenho à árvore de estrutura dos PDFs marcados.
 */

const THIN = 3
const DEGREES = 180 / Math.PI

// Marcadores do Wingdings: sem isto viram letras soltas ("§", "Ø"…)
const WINGDINGS = {
  0x6c: '●', 0x6e: '■', 0x6f: '☐', 0x71: '☐', 0x72: '☐', 0x76: '❖', 0x9f: '•', 0xa1: '○', 0xa7: '▪', 0xa8: '☐',
  0xd8: '➢', 0xe0: '→', 0xf0: '⇨', 0xfb: '☒', 0xfc: '✓', 0xfd: '☒', 0xfe: '☑',
}

const CJK_FONT = /gothic|mincho|song|ming|hei|kai|myeongjo|batang|dotum/i

function describeFont(font) {
  const name = (font?.name || '').replace(/^[A-Z]{6}\+/, '')
  return {
    name,
    unit: font?.fontMatrix?.[0] || 0.001,
    vertical: Boolean(font?.vertical),
    // Fontes desenhadas glifo a glifo (Type 3) às vezes só têm altura nos próprios desenhos
    boxHeight: font?.isType3Font && font.bbox ? (font.bbox[3] - font.bbox[1]) * Math.abs(font.fontMatrix?.[3] || 0) : 0,
    bold:
      Boolean(font?.bold || font?.black) ||
      /bold|black|heavy|demi(?!l)|-medi(?!um)|[-,]b(d|lk)\b|^(cm|ec|sf)[a-z]*bx/i.test(name) ||
      (/medium/i.test(name) && !CJK_FONT.test(name)),
    italic:
      Boolean(font?.italic) ||
      /ital|obli|slant|kursiv|[-,](bold|semibold|medium|light|black)?it\b|^(cm|ec|sf)(bx)?(ti|sl|mi)\d/i.test(name),
    mono:
      (Boolean(font?.isMonospace) || /courier|mono(?!type)|consol|menlo|typewriter|^(cm|ec|sf)tt/i.test(name)) &&
      !CJK_FONT.test(name),
    wingdings: /wingdings/i.test(name),
  }
}

// Letra sem equivalente em Unicode: o PDF guarda o desenho, mas não diz qual é
const UNKNOWN = /[\ufffd\ue000-\uf8ff]/

function glyphText(unicode, font, normalize) {
  const code = unicode.charCodeAt(0)
  if (font.wingdings && WINGDINGS[code & 0xff]) return WINGDINGS[code & 0xff]
  if (code === 0xf0b7) return '•' // Symbol
  if (code === 0xad) return '-' // muitas fontes trocam o hífen comum pelo opcional
  if (/^[\s\u00a0]*$/.test(unicode)) return ' '
  // Letras árabes desenhadas em cada posição da palavra voltam a ser a letra comum
  return normalize(unicode.replace(/[\p{Cc}\p{Cf}]/gu, '')).replace(/[\ufb1d-\ufdff\ufe70-\ufefc]/g, (char) => char.normalize('NFKC'))
}

const intersect = (a, b) => ({
  x0: Math.max(a.x0, b.x0),
  y0: Math.max(a.y0, b.y0),
  x1: Math.min(a.x1, b.x1),
  y1: Math.min(a.y1, b.y1),
})

export const boxOf = (points) => ({
  x0: Math.min(...points.map(([x]) => x)),
  y0: Math.min(...points.map(([, y]) => y)),
  x1: Math.max(...points.map(([x]) => x)),
  y1: Math.max(...points.map(([, y]) => y)),
})

export const apply = ([a, b, c, d, e, f], x, y) => [a * x + c * y + e, b * x + d * y + f]

export const corners = (matrix, [x0, y0, x1, y1]) => [
  apply(matrix, x0, y0),
  apply(matrix, x1, y0),
  apply(matrix, x1, y1),
  apply(matrix, x0, y1),
]

/** O contorno ocupa quase todo o retângulo em volta dele? */
function fillsBox(points) {
  const { x0, y0, x1, y1 } = boxOf(points)
  const twiceArea = points.reduce((sum, [x, y], i) => {
    const [nextX, nextY] = points[(i + 1) % points.length]
    return sum + x * nextY - nextX * y
  }, 0)
  return Math.abs(twiceArea) / 2 > 0.93 * (x1 - x0) * (y1 - y0)
}

/** Trechos de um caminho: { points, curved, steps }. Os códigos são os de DrawOPS do pdf.js. */
function subpaths(path, matrix) {
  const out = []
  let current = null
  const add = (x, y) => current?.points.push(apply(matrix, x, y))
  for (let i = 0; i < path.length; ) {
    const op = path[i++]
    if (current) current.steps++
    if (op === 0) {
      current = { points: [], curved: false, steps: 1 }
      out.push(current)
      add(path[i], path[i + 1])
      i += 2
    } else if (op === 1) {
      add(path[i], path[i + 1])
      i += 2
    } else if (op === 2 || op === 3) {
      const count = op === 2 ? 3 : 2
      for (let k = 0; k < count; k++) add(path[i + 2 * k], path[i + 2 * k + 1])
      if (current) current.curved = true
      i += 2 * count
    } else if (current?.points.length) {
      current.points.push(current.points[0])
    }
  }
  return out.filter(({ points }) => points.length > 1)
}

const isStraight = ([ax, ay], [bx, by]) => Math.abs(ax - bx) < 0.5 || Math.abs(ay - by) < 0.5

function interpret({ fnArray, argsArray }, base, size, { pdfjs, fontOf, isVisible }) {
  const { OPS, Util, normalizeUnicode } = pdfjs
  const scan = { glyphs: [], rules: [], boxes: [], shapes: [], images: [], unknown: 0 }
  const initial = () => ({
    ctm: base,
    clip: { x0: 0, y0: 0, x1: size.width, y1: size.height },
    font: null, fontSize: 0, charSpacing: 0, wordSpacing: 0, stretch: 1, leading: 0, rise: 0, mode: 0,
    textMatrix: [1, 0, 0, 1, 0, 0], x: 0, y: 0, lineX: 0, lineY: 0,
    lineWidth: 1, color: '#000000', opaque: true,
  })
  let state = initial()
  let clipping = false
  const stack = []
  const marks = []
  let mark = { mc: null, artifact: false, hidden: false }

  const beginMark = (next) => {
    marks.push(mark)
    mark = { ...mark, ...next }
  }
  const save = () => stack.push({ ...state })
  const restore = () => {
    if (stack.length) state = stack.pop()
  }
  const concat = (matrix) => {
    state.ctm = Util.transform(state.ctm, matrix)
  }
  const moveText = (x, y) => {
    state.x = state.lineX += x
    state.y = state.lineY += y
  }
  const setFont = (id, fontSize) => {
    state.font = fontOf(id)
    state.fontSize = fontSize
  }

  const addRule = (box, weight) => {
    const horizontal = box.x1 - box.x0 >= box.y1 - box.y0
    const { x0, y0, x1, y1 } = intersect(box, {
      x0: state.clip.x0 - 1, y0: state.clip.y0 - 1, x1: state.clip.x1 + 1, y1: state.clip.y1 + 1,
    })
    if (x1 < x0 || y1 < y0) return
    scan.rules.push(
      horizontal
        ? { horizontal, at: (y0 + y1) / 2, from: x0, to: x1, weight }
        : { horizontal, at: (x0 + x1) / 2, from: y0, to: y1, weight }
    )
  }
  const addFill = (box) => {
    const width = box.x1 - box.x0
    const height = box.y1 - box.y0
    if (Math.min(width, height) <= THIN) {
      if (Math.max(width, height) > THIN) addRule(box, Math.min(width, height))
      else if (Math.min(width, height) > 0.8) scan.shapes.push({ ...box, mc: mark.mc, steps: 4 }) // marcador de lista quadrado
      return
    }
    const visible = intersect(box, state.clip)
    if (visible.x1 > visible.x0 && visible.y1 > visible.y0) {
      scan.boxes.push({ ...visible, color: state.color, mc: mark.mc, artifact: mark.artifact, steps: 4, frame: true })
    }
  }
  const addShape = (points, steps) => {
    const box = intersect(boxOf(points), state.clip)
    if (box.x1 > box.x0 && box.y1 > box.y0) scan.shapes.push({ ...box, mc: mark.mc, artifact: mark.artifact, steps, frame: fillsBox(points) })
  }

  const drawPath = (path, { fills, strokes }) => {
    if (mark.hidden || !state.opaque) return
    for (const { points, curved, steps } of subpaths(path, state.ctm)) {
      const straight = !curved && points.every((point, i) => !i || isStraight(points[i - 1], point))
      if (fills) {
        if (straight && points.length <= 6) addFill(boxOf(points))
        else addShape(points, steps)
      }
      if (!strokes) continue
      if (!straight) {
        if (!fills) addShape(points, steps)
        continue
      }
      const weight = state.lineWidth * Math.sqrt(Math.abs(state.ctm[0] * state.ctm[3] - state.ctm[1] * state.ctm[2]))
      points.forEach((point, i) => {
        if (i) addRule(boxOf([points[i - 1], point]), weight)
      })
    }
  }

  const addImage = (image) => {
    if (mark.hidden || !state.opaque) return
    const full = boxOf(corners(state.ctm, [0, 0, 1, 1]))
    if (Math.min(full.x1 - full.x0, full.y1 - full.y0) <= THIN) {
      addFill(full) // imagem esticada para servir de fio
      return
    }
    const box = intersect(full, state.clip)
    if (box.x1 <= box.x0 || box.y1 <= box.y0) return
    const cropped = (box.x1 - box.x0) * (box.y1 - box.y0) < 0.97 * (full.x1 - full.x0) * (full.y1 - full.y0)
    scan.images.push({ ...box, ...image, matrix: state.ctm, cropped, mc: mark.mc, artifact: mark.artifact, over: scan.glyphs.length })
  }

  const showText = (glyphs) => {
    const { font, fontSize, stretch } = state
    if (!font || !fontSize) return
    const matrix = Util.transform(state.ctm, state.textMatrix)
    const sign = Math.sign(fontSize)
    const rowScale = Math.hypot(matrix[2], matrix[3])
    const along = font.vertical
      ? [-matrix[2] * sign, -matrix[3] * sign]
      : [matrix[0] * sign * stretch, matrix[1] * sign * stretch]
    const lengthScale = Math.hypot(...along)
    const angle = Math.round(Math.atan2(along[1], along[0]) * DEGREES)
    let height = Math.abs(fontSize) * rowScale
    if (font.boxHeight && Math.abs(fontSize) * font.unit * 1000 <= 1.5) height *= font.boxHeight

    for (const glyph of glyphs) {
      if (typeof glyph === 'number') {
        const shift = (-glyph * fontSize) / 1000
        if (font.vertical) state.y += shift
        else state.x += shift * stretch
        continue
      }
      const advance = (font.vertical ? -glyph.vmetric[0] : glyph.width) * font.unit * fontSize
      const spacing = state.charSpacing + (glyph.isSpace ? state.wordSpacing : 0)
      const [x, y] = apply(matrix, state.x, state.y + state.rise)
      const w = Math.abs(advance) * lengthScale
      const text = glyphText(glyph.unicode, font, normalizeUnicode)
      if (!text || UNKNOWN.test(text)) scan.unknown++
      if (font.vertical) state.y -= advance - spacing
      else state.x += (advance + spacing) * stretch
      if (!text || mark.hidden) continue
      const middleX = x + (along[0] / lengthScale) * (w / 2)
      const middleY = y + (along[1] / lengthScale) * (w / 2)
      const { clip } = state
      if (middleX < clip.x0 - 1 || middleX > clip.x1 + 1 || middleY < clip.y0 - 1 || middleY - height > clip.y1) continue
      scan.glyphs.push({
        text, x, y, w, size: height, angle, font,
        mc: mark.mc, artifact: mark.artifact, hidden: state.mode === 3,
      })
    }
  }

  const FILLS = new Set([OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke])
  const STROKES = new Set([
    OPS.stroke, OPS.closeStroke, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke,
  ])

  const handlers = {
    [OPS.save]: save,
    [OPS.restore]: restore,
    [OPS.transform]: (...matrix) => concat(matrix),
    [OPS.paintFormXObjectBegin](matrix, box) {
      save()
      if (matrix) concat(matrix)
      if (box) state.clip = intersect(state.clip, boxOf(corners(state.ctm, box)))
    },
    [OPS.paintFormXObjectEnd]: restore,
    [OPS.beginGroup]: save,
    [OPS.endGroup]: restore,
    [OPS.beginAnnotation](id, rect, transform, matrix) {
      stack.length = 0
      state = initial()
      concat(transform)
      concat(matrix)
    },
    [OPS.endAnnotation]() {
      state = initial()
    },
    [OPS.setGState](entries) {
      for (const [key, value] of entries) {
        if (key === 'Font') setFont(...value)
        else if (key === 'LW') state.lineWidth = value
        else if (key === 'ca') state.opaque = value > 0.05
      }
    },
    [OPS.setLineWidth](width) {
      state.lineWidth = width
    },
    [OPS.setFillRGBColor](color) {
      state.color = color
    },
    [OPS.setFillColorN]() {
      state.color = 'pattern'
    },

    [OPS.beginText]() {
      state.textMatrix = [1, 0, 0, 1, 0, 0]
      state.x = state.y = state.lineX = state.lineY = 0
    },
    [OPS.setCharSpacing](spacing) {
      state.charSpacing = spacing
    },
    [OPS.setWordSpacing](spacing) {
      state.wordSpacing = spacing
    },
    [OPS.setHScale](scale) {
      state.stretch = scale / 100
    },
    [OPS.setLeading](leading) {
      state.leading = leading
    },
    [OPS.setFont]: setFont,
    [OPS.setTextRenderingMode](mode) {
      state.mode = mode
    },
    [OPS.setTextRise](rise) {
      state.rise = rise
    },
    [OPS.moveText]: moveText,
    [OPS.setLeadingMoveText](x, y) {
      state.leading = -y
      moveText(x, y)
    },
    [OPS.setTextMatrix](matrix) {
      state.textMatrix = matrix
      state.x = state.y = state.lineX = state.lineY = 0
    },
    [OPS.nextLine]: () => moveText(0, -state.leading),
    [OPS.showText]: showText,

    [OPS.clip]() {
      clipping = true
    },
    [OPS.eoClip]() {
      clipping = true
    },
    [OPS.constructPath](fn, [path], box) {
      if (clipping && box) state.clip = intersect(state.clip, boxOf(corners(state.ctm, box)))
      clipping = false
      if (path && fn !== OPS.endPath) drawPath(path, { fills: FILLS.has(fn), strokes: STROKES.has(fn) })
    },
    [OPS.shadingFill]() {
      const { x0, y0, x1, y1 } = state.clip
      if (!mark.hidden) addShape([[x0, y0], [x1, y1]], 4)
    },

    [OPS.paintImageXObject]: (source, width, height) => addImage({ source, width, height }),
    [OPS.paintInlineImageXObject]: (data) => addImage({ data, width: data.width, height: data.height }),
    [OPS.paintImageMaskXObject]: ({ width, height }) => addImage({ mask: true, width, height }),
    [OPS.paintSolidColorImageMask]() {
      if (!mark.hidden) addFill(boxOf(corners(state.ctm, [0, 0, 1, 1])))
    },

    [OPS.beginMarkedContent]: (tag) => beginMark(tag === 'Artifact' ? { artifact: true, mc: null } : {}),
    [OPS.beginMarkedContentProps](tag, value) {
      if (tag === 'OC') beginMark({ hidden: mark.hidden || !isVisible(value) })
      else if (tag === 'Artifact') beginMark({ artifact: true, mc: null })
      else beginMark(Number.isInteger(value) ? { artifact: false, mc: value } : {})
    },
    [OPS.endMarkedContent]() {
      if (marks.length) mark = marks.pop()
    },
  }

  fnArray.forEach((fn, i) => handlers[fn]?.(...(argsArray[i] || [])))
  return scan
}

/** Ângulo (0, 90, 180 ou 270) em que está a maior parte do texto da página. */
function dominantAngle(glyphs) {
  const counts = new Map()
  for (const { angle } of glyphs) {
    const quarter = (Math.round(angle / 90) * 90 + 360) % 360
    if (Math.abs(angle - Math.round(angle / 90) * 90) <= 3) counts.set(quarter, (counts.get(quarter) || 0) + 1)
  }
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] || 0
}

/** Matriz que gira a página de modo que o texto no ângulo dado fique na horizontal. */
const turnMatrix = (angle, { width, height }) =>
  ({ 90: [0, -1, 1, 0, 0, width], 180: [-1, 0, 0, -1, width, height], 270: [0, 1, -1, 0, height, 0] })[angle]

/** Lê o desenho de uma página do pdf.js. `layers` é a configuração de camadas opcionais do documento. */
export async function scanPage(page, pdfjs, layers) {
  const operators = await page.getOperatorList()
  const viewport = page.getViewport({ scale: 1 })
  const fonts = new Map()
  const context = {
    pdfjs,
    fontOf(id) {
      if (!fonts.has(id)) fonts.set(id, describeFont(page.commonObjs.has(id) ? page.commonObjs.get(id) : null))
      return fonts.get(id)
    },
    isVisible: (group) => !group || layers.isVisible(group),
  }
  let size = { width: viewport.width, height: viewport.height }
  let matrix = viewport.transform
  let scan = interpret(operators, matrix, size, context)
  const angle = dominantAngle(scan.glyphs)
  if (angle) {
    matrix = pdfjs.Util.transform(turnMatrix(angle, size), matrix)
    if (angle !== 180) size = { width: size.height, height: size.width }
    scan = interpret(operators, matrix, size, context)
  }
  return { ...scan, ...size, matrix, angle }
}
