const BMP_HEADER = 14

/** Monta um .bmp a partir de um DIB: o mesmo conteúdo, sem o cabeçalho do arquivo. */
export function dibToBmp(dib) {
  if (dib.length < 40) return null
  const view = new DataView(dib.buffer, dib.byteOffset, dib.byteLength)
  const headerSize = view.getUint32(0, true)
  if (headerSize < 40 || headerSize > 124) return null
  const depth = view.getUint16(14, true)
  const masks = headerSize === 40 && view.getUint32(16, true) === 3 ? 12 : 0
  const colors = view.getUint32(32, true) || (depth <= 8 ? 1 << depth : 0)
  const bmp = new Uint8Array(BMP_HEADER + dib.length)
  const header = new DataView(bmp.buffer)
  header.setUint16(0, 0x424d)
  header.setUint32(2, bmp.length, true)
  header.setUint32(10, BMP_HEADER + headerSize + masks + colors * 4, true)
  bmp.set(dib, BMP_HEADER)
  return bmp
}

// Registros do WMF que desenham um bitmap, com a posição do DIB dentro deles
const BITMAP_RECORDS = { 0x0f43: 28, 0x0b41: 26, 0x0940: 22, 0x0d33: 24 }

/**
 * Bitmap embutido em um WMF, como .bmp, ou null se for um desenho vetorial. O WordPad e outros
 * editores antigos guardam toda imagem assim.
 */
export function bitmapFromWmf(wmf) {
  if (wmf.length < 40) return null
  const view = new DataView(wmf.buffer, wmf.byteOffset, wmf.byteLength)
  let offset = view.getUint32(0, true) === 0x9ac6cdd7 ? 22 : 0
  if (view.getUint16(offset + 2, true) !== 9) return null // tamanho do cabeçalho, em palavras: não é WMF
  offset += view.getUint16(offset + 2, true) * 2
  let largest = null
  while (offset + 6 <= wmf.length) {
    const size = view.getUint32(offset, true) * 2
    const start = BITMAP_RECORDS[view.getUint16(offset + 4, true)]
    if (size < 6 || offset + size > wmf.length) break
    if (start && size > start && size > (largest?.length || 0)) largest = wmf.subarray(offset + start, offset + size)
    offset += size
  }
  return largest && dibToBmp(largest)
}
