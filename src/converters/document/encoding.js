const BOMS = [
  ['utf-8', [0xef, 0xbb, 0xbf]],
  ['utf-16le', [0xff, 0xfe]],
  ['utf-16be', [0xfe, 0xff]],
]

/** Em UTF-16, quase toda letra ocidental leva um byte zero, sempre do mesmo lado. */
function guessUtf16(bytes) {
  const sample = bytes.subarray(0, 1000)
  const zeros = [0, 0]
  sample.forEach((byte, i) => {
    if (!byte) zeros[i % 2]++
  })
  const [isBigEndian, isLittleEndian] = zeros.map((count) => count > sample.length / 4)
  if (isBigEndian === isLittleEndian) return null
  return isBigEndian ? 'utf-16be' : 'utf-16le'
}

/**
 * Decodifica um arquivo de texto: UTF-16 e BOM, depois a codificação declarada no próprio arquivo,
 * depois UTF-8 e, se não for UTF-8, Windows-1252.
 */
export function decodeText(bytes, declared) {
  const bom = BOMS.find(([, signature]) => signature.every((byte, i) => bytes[i] === byte))
  const unicode = bom ? bom[0] : guessUtf16(bytes)
  if (unicode) return new TextDecoder(unicode).decode(bytes)
  if (declared && !/^utf-?16/i.test(declared)) {
    try {
      return new TextDecoder(declared, { fatal: true }).decode(bytes)
    } catch {
      // Declaração errada ou desconhecida: tenta as próximas
    }
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    // Um byte estragado ou um corte no meio de uma letra não muda a codificação do resto
    const text = new TextDecoder('utf-8').decode(bytes)
    const count = (pattern) => text.match(pattern)?.length || 0
    return count(/[^\0-\x7f\ufffd]/g) > count(/\ufffd/g) ? text : new TextDecoder('windows-1252').decode(bytes)
  }
}

/** Começo do arquivo lido como ASCII, para procurar a declaração de codificação. */
export const peekAscii = (bytes, length = 2048) => new TextDecoder('latin1').decode(bytes.subarray(0, length))
