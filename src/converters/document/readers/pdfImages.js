import { addImage, sniffImage } from '../images'
import { piecesText } from './pdfText'

/* Imagens das páginas do PDF, com os bytes originais quando são JPEG. */

const PX_PER_PT = 96 / 72
// 300 pontos por polegada: mais que isso não aparece nem impresso
const MAX_DENSITY = 300 / 72
const MIN_SIDE = 7

const areaOf = ({ x0, y0, x1, y1 }) => (x1 - x0) * (y1 - y0)
/** O meio da forma fica dentro de `b`? */
const isInside = ({ x0, y0, x1, y1 }, b) => {
  const x = (x0 + x1) / 2
  const y = (y0 + y1) / 2
  return x > b.x0 && x < b.x1 && y > b.top && y < b.bottom
}
const isNear = (a, b) => Math.abs(a - b) < 1.5

/** Digitalizações costumam vir fatiadas: junta as imagens que se encostam pela borda inteira. */
function joinTiles(images) {
  const groups = []
  for (const image of images) {
    const touching = groups.filter((group) =>
      group.some(
        (other) =>
          (isNear(other.x0, image.x0) && isNear(other.x1, image.x1) && (isNear(other.y1, image.y0) || isNear(other.y0, image.y1))) ||
          (isNear(other.y0, image.y0) && isNear(other.y1, image.y1) && (isNear(other.x1, image.x0) || isNear(other.x0, image.x1)))
      )
    )
    for (const group of touching) groups.splice(groups.indexOf(group), 1)
    groups.push([...touching.flat(), image])
  }
  return groups
}

const unionOf = (boxes) => ({
  x0: Math.min(...boxes.map(({ x0 }) => x0)),
  y0: Math.min(...boxes.map(({ y0 }) => y0)),
  x1: Math.max(...boxes.map(({ x1 }) => x1)),
  y1: Math.max(...boxes.map(({ y1 }) => y1)),
})

/** Posição de cada objeto no arquivo. Uma atualização do PDF regrava o objeto mais adiante: vale o último. */
function indexObjects(bytes) {
  const offsets = new Map()
  const isDigit = (code) => code >= 48 && code <= 57
  const isSpace = (code) => code === 32 || code === 10 || code === 13 || code === 9
  for (let i = bytes.indexOf(111); i >= 0; i = bytes.indexOf(111, i + 1)) {
    if (bytes[i + 1] !== 98 || bytes[i + 2] !== 106 || !isSpace(bytes[i - 1])) continue // " obj"
    let at = i - 1
    while (isSpace(bytes[at])) at--
    if (!isDigit(bytes[at])) continue
    while (isDigit(bytes[at])) at--
    if (!isSpace(bytes[at])) continue
    while (isSpace(bytes[at])) at--
    const end = at + 1
    while (isDigit(bytes[at])) at--
    if (end - at > 1) offsets.set(String.fromCharCode(...bytes.subarray(at + 1, end)), i + 3)
  }
  return offsets
}

/**
 * Tira os dados da câmera (Exif). Eles podem mandar girar a foto, e o PDF ignora essa ordem.
 */
function dropExif(bytes) {
  const parts = [bytes.subarray(0, 2)]
  let at = 2
  while (bytes[at] === 0xff && bytes[at + 1] !== 0xda && at + 4 < bytes.length) {
    const next = at + 2 + ((bytes[at + 2] << 8) | bytes[at + 3])
    if (bytes[at + 1] !== 0xe1) parts.push(bytes.subarray(at, next))
    at = next
  }
  parts.push(bytes.subarray(at))
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

/** Componentes de cor de um JPEG, ou 0. */
function jpegComponents(bytes) {
  let at = 2
  while (bytes[at] === 0xff && at + 9 < bytes.length) {
    const marker = bytes[at + 1]
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return bytes[at + 9]
    at += 2 + ((bytes[at + 2] << 8) | bytes[at + 3])
  }
  return 0
}

/**
 * A página tem um gráfico ou desenho feito de formas, e não de uma imagem? Moldura ou fundo de texto e
 * enfeite pequeno não contam, nem o que fica dentro de `known` (as imagens e tabelas da página).
 */
export function hasDrawing({ shapes, boxes, segments, width, height }, known) {
  const lettersOver = ({ x0, y0, x1, y1 }) =>
    segments
      .filter((segment) => segment.x0 < x1 && segment.x1 > x0 && segment.y > y0 && segment.y - segment.size / 2 < y1)
      .reduce((sum, { pieces }) => sum + piecesText(pieces).length, 0)
  const isLoose = (shape) => {
    const w = shape.x1 - shape.x0
    const h = shape.y1 - shape.y0
    // O que vai quase de uma margem à outra é faixa, fundo da página ou coluna de tabela
    return Math.max(w, h) > 9 && w < 0.85 * width && h < 0.5 * height && lettersOver(shape) <= (shape.frame ? 0 : 80)
  }
  const own = [...shapes, ...boxes].filter((shape) => !shape.artifact && !known.some((box) => isInside(shape, box)))
  const areas = []
  for (const shape of own.filter(isLoose).sort((a, b) => a.y0 - b.y0)) {
    const area = areas.at(-1)
    if (area && shape.y0 - area.y1 < 40) Object.assign(area, unionOf([area, shape]))
    else areas.push({ ...shape })
  }
  const stepsIn = ({ x0, y0, x1, y1 }) =>
    own.reduce((sum, shape) => (isInside(shape, { x0, x1, top: y0, bottom: y1 }) ? sum + shape.steps : sum), 0)
  return areas.some((area) => Math.min(area.x1 - area.x0, area.y1 - area.y0) > 50 && stepsIn(area) > 14)
}

export class ImageReader {
  ids = new Map()
  objects = null
  failed = false

  constructor(doc, bytes) {
    this.doc = doc
    this.bytes = bytes
  }

  /** Bytes do JPEG guardado no PDF, se ele puder ser usado como está. */
  originalJpeg(ref, { width, height }) {
    this.objects ??= indexObjects(this.bytes)
    const start = this.objects.get(String(parseInt(ref, 10)))
    if (!start) return null
    const { bytes } = this
    const head = new TextDecoder('latin1').decode(bytes.subarray(start, start + 4000))
    const stream = /stream\r?\n/.exec(head)
    if (!stream) return null
    const dictionary = head.slice(0, stream.index)
    // Transparência, cores invertidas ou paleta: só decodificando
    if (!/DCTDecode/.test(dictionary) || /\/(SMask|Mask|Decode|DecodeParms|Indexed|DeviceN|Separation|Lab)\b/.test(dictionary)) return null
    const from = start + stream.index + stream[0].length
    if (bytes[from] !== 0xff || bytes[from + 1] !== 0xd8) return null
    const length = /\/Length\s+(\d+)(?!\s+\d+\s+R)/.exec(dictionary)
    let end = length ? from + Number(length[1]) : from
    if (!length) {
      do end = bytes.indexOf(0xff, end + 1)
      while (end > 0 && !(bytes[end + 1] === 0xd9 && /^\s*endstream/.test(String.fromCharCode(...bytes.subarray(end + 2, end + 14)))))
      if (end < 0) return null
      end += 2
    }
    const jpeg = bytes.subarray(from, end)
    const info = sniffImage(jpeg)
    if (info?.type !== 'image/jpeg' || info.width !== width || info.height !== height) return null
    return [1, 3].includes(jpegComponents(jpeg)) ? dropExif(jpeg) : null
  }

  /** Grava o que está no canvas. Desenhos ficam melhores (e menores) em PNG; fotos, em JPEG. */
  async encode(canvas) {
    const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height)
    const pixels = new Uint32Array(data.buffer)
    const [first] = pixels
    if ((first >>> 24 === 0 || first === 0xffffffff) && pixels.every((pixel) => pixel === first)) return null // em branco
    const isOpaque = !pixels.some((pixel) => pixel >>> 24 !== 255)
    let blob = await canvas.convertToBlob({ type: 'image/png' })
    if (isOpaque && blob.size > 100_000) {
      const photo = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.88 })
      if (photo.size < 0.4 * blob.size) blob = photo
    }
    return addImage(this.doc, new Uint8Array(await blob.arrayBuffer()))
  }

  /** Imagem única: JPEG original se estiver inteira e de pé; senão, desenhada na posição em que aparece. */
  async extract(page, image) {
    const store = image.source?.startsWith('g_') ? page.commonObjs : page.objs
    const object = image.data || (await new Promise((resolve) => store.get(image.source, resolve)))
    if (!object?.bitmap) {
      this.failed = true
      return null
    }
    const { ref } = object
    const [a, b, c, d] = image.matrix
    const isUpright = a > 0 && d < 0 && Math.abs(b) + Math.abs(c) < 0.02 * (a - d)
    const isWhole = isUpright && !image.cropped
    if (isWhole && ref && this.ids.has(ref)) return { id: this.ids.get(ref), key: ref }

    const jpeg = isWhole && ref ? this.originalJpeg(ref, image) : null
    const id = jpeg ? addImage(this.doc, jpeg) : await this.redraw(object, image)
    if (isWhole && ref) this.ids.set(ref, id)
    return { id, key: ref }
  }

  redraw({ bitmap, width, height }, { x0, y0, x1, y1, matrix }) {
    const natural = Math.max(width / Math.hypot(matrix[0], matrix[1]), height / Math.hypot(matrix[2], matrix[3]))
    const scale = Math.min(natural, MAX_DENSITY)
    const canvas = new OffscreenCanvas(Math.max(1, Math.round((x1 - x0) * scale)), Math.max(1, Math.round((y1 - y0) * scale)))
    const context = canvas.getContext('2d', { willReadFrequently: true })
    context.imageSmoothingQuality = 'high'
    context.setTransform(canvas.width / (x1 - x0), 0, 0, canvas.height / (y1 - y0), 0, 0)
    context.translate(-x0, -y0)
    context.transform(...matrix)
    // No PDF a imagem ocupa o quadrado de lado 1, com y para cima
    context.transform(1 / width, 0, 0, -1 / height, 0, 1)
    context.drawImage(bitmap, 0, 0, width, height)
    return this.encode(canvas)
  }

  /** Desenha um pedaço da página como ele aparece. */
  async renderRegion(page, scan, { x0, y0, x1, y1 }, density) {
    const scale = Math.min(MAX_DENSITY, Math.max(2, density))
    const canvas = new OffscreenCanvas(Math.max(1, Math.round((x1 - x0) * scale)), Math.max(1, Math.round((y1 - y0) * scale)))
    const viewport = page.getViewport({
      scale, rotation: (page.rotate - scan.angle + 360) % 360, offsetX: -x0 * scale, offsetY: -y0 * scale,
    })
    const canvasContext = canvas.getContext('2d', { alpha: false, willReadFrequently: true })
    await page.render({ canvasContext, viewport }).promise
    return this.encode(canvas)
  }

  /** Imagens da página que valem a pena, na forma de itens para o layout. */
  async read(page, scan, textLength) {
    const pageArea = scan.width * scan.height
    const items = []
    for (const group of joinTiles(scan.images)) {
      const box = unionOf(group)
      const { x0, y0, x1, y1 } = box
      const coverage = areaOf(box) / pageArea
      if (Math.min(x1 - x0, y1 - y0) < MIN_SIDE) continue
      if (coverage > 0.8 && textLength > 200) continue // fundo da página
      const [first] = group
      const isMask = group.some(({ mask }) => mask)
      // Estêncil pequeno é ícone; do tamanho da página, é digitalização em preto e branco
      if (isMask && (coverage < 0.25 || textLength > 200)) continue
      const extracted =
        isMask || group.length > 1
          ? { id: await this.renderRegion(page, scan, box, Math.max(...group.map((image) => image.width / Math.hypot(image.matrix[0], image.matrix[1])))) }
          : await this.extract(page, first)
      if (!extracted?.id) continue
      items.push(this.toItem(box, { ...extracted, mc: first.mc, artifact: first.artifact, coverage }))
    }
    return items
  }

  toItem({ x0, y0, x1, y1 }, { id, ...info }) {
    const inline = { image: id, width: (x1 - x0) * PX_PER_PT, height: (y1 - y0) * PX_PER_PT }
    return { kind: 'image', x0, x1, top: y0, bottom: y1, inline, ...info }
  }
}
