import { bitmapFromWmf } from './wmf'

const ascii = (bytes, start, end) => String.fromCharCode(...bytes.subarray(start, end))

function jpegSize(bytes, view) {
  let offset = 2
  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset++
      continue
    }
    const marker = bytes[offset + 1]
    if (marker === 0xff) {
      offset++
    } else if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { width: view.getUint16(offset + 7), height: view.getUint16(offset + 5) }
    } else if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      offset += 2
    } else {
      offset += 2 + view.getUint16(offset + 2)
    }
  }
  return null
}

function webpSize(bytes, view) {
  const chunk = ascii(bytes, 12, 16)
  if (chunk === 'VP8X') {
    const uint24 = (at) => view.getUint16(at, true) | (bytes[at + 2] << 16)
    return { width: uint24(24) + 1, height: uint24(27) + 1 }
  }
  if (chunk === 'VP8L') {
    const bits = view.getUint32(21, true)
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 }
  }
  return { width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff }
}

function svgSize(bytes) {
  const head = new TextDecoder().decode(bytes.subarray(0, 4096))
  const tag = /<svg\b[^>]*>/i.exec(head)?.[0]
  if (!tag) return null
  const length = (name) => parseFloat(new RegExp(`\\s${name}=["']([\\d.]+)(?:px)?["']`, 'i').exec(tag)?.[1]) || 0
  const box = /viewBox=["']\s*[-\d.e]+[\s,]+[-\d.e]+[\s,]+([\d.e]+)[\s,]+([\d.e]+)/i.exec(tag)
  return { width: length('width') || Number(box?.[1]) || 300, height: length('height') || Number(box?.[2]) || 150 }
}

/** Reconhece a imagem pelo conteúdo: { type, width, height }, ou null se não for um formato conhecido. */
export function sniffImage(bytes) {
  if (bytes.length < 12) return null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const describe = (type, size) => (size?.width && size?.height ? { type, ...size } : null)
  try {
    if (view.getUint32(0) === 0x89504e47) {
      return describe('image/png', { width: view.getUint32(16), height: view.getUint32(20) })
    }
    if (view.getUint16(0) === 0xffd8) return describe('image/jpeg', jpegSize(bytes, view))
    if (ascii(bytes, 0, 4) === 'GIF8') {
      return describe('image/gif', { width: view.getUint16(6, true), height: view.getUint16(8, true) })
    }
    if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 12) === 'WEBP') {
      return describe('image/webp', webpSize(bytes, view))
    }
    if (ascii(bytes, 0, 2) === 'BM') {
      return describe('image/bmp', {
        width: Math.abs(view.getInt32(18, true)),
        height: Math.abs(view.getInt32(22, true)),
      })
    }
    return describe('image/svg+xml', svgSize(bytes))
  } catch {
    return null // cabeçalho cortado
  }
}

const UNSUPPORTED = 'Algumas imagens estão corrompidas ou usam um formato que o navegador não abre (como EMF, WMF ou TIFF) e ficaram de fora.'

/** Guarda a imagem no documento e devolve o id para `{ type: 'image', image: id }`, ou null com aviso. */
export function addImage(doc, source) {
  const bytes = bitmapFromWmf(source) || source
  const info = sniffImage(bytes)
  if (!info) {
    doc.warnings.push(UNSUPPORTED)
    return null
  }
  const id = `img${Object.keys(doc.images).length + 1}`
  doc.images[id] = { bytes, ...info }
  return id
}

/** Desenha a fonte (ImageBitmap, canvas…) e devolve os bytes de um PNG. */
async function encodePng(source, width = source.width, height = source.height) {
  const canvas = new OffscreenCanvas(width, height)
  canvas.getContext('2d').drawImage(source, 0, 0, width, height)
  const blob = await canvas.convertToBlob({ type: 'image/png' })
  return new Uint8Array(await blob.arrayBuffer())
}

/**
 * Devolve a imagem em um dos tipos aceitos pelo formato de saída, recodificando em PNG se preciso.
 * null quando não dá para converter (SVG não pode ser desenhado em um worker, por exemplo).
 */
export async function imageAs(image, acceptedTypes) {
  if (acceptedTypes.includes(image.type)) return image
  if (image.type === 'image/svg+xml' || typeof OffscreenCanvas === 'undefined') return null
  try {
    const bitmap = await createImageBitmap(new Blob([image.bytes], { type: image.type }))
    const bytes = await encodePng(bitmap)
    const { width, height } = bitmap
    bitmap.close()
    return { bytes, type: 'image/png', width, height }
  } catch {
    return null
  }
}

export const IMAGE_EXTENSIONS = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/bmp': 'bmp',
  'image/svg+xml': 'svg',
}

export function toBase64(bytes) {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(binary)
}

export const toDataUri = ({ type, bytes }) => `data:${type};base64,${toBase64(bytes)}`

/** Bytes de um data: URI, ou null. */
export function fromDataUri(uri) {
  const match = /^data:([^,]*),(.*)$/is.exec(uri)
  if (!match) return null
  try {
    // Como no navegador, um % solto (width="100%" em um SVG) fica como está; decodeURIComponent recusaria
    const content = match[2]
      .replace(/[^\0-\x7f]+/g, encodeURIComponent)
      .replace(/%([\da-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    const binary = /;\s*base64\s*$/i.test(match[1]) ? atob(content) : content
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i)
    return bytes
  } catch {
    return null
  }
}
