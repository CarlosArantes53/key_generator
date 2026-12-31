const HEX = new Int8Array(256).fill(-1)
for (let i = 0; i < 16; i++) HEX['0123456789abcdef'.charCodeAt(i)] = HEX['0123456789ABCDEF'.charCodeAt(i)] = i

/** Decodifica os dígitos hexadecimais entre `start` e `end`, pulando o resto. */
export function decodeHex(bytes, start, end) {
  const out = new Uint8Array((end - start) >> 1)
  let length = 0
  let high = -1
  for (let i = start; i < end; i++) {
    const digit = HEX[bytes[i]]
    if (digit < 0) continue
    if (high < 0) {
      high = digit
    } else {
      out[length++] = (high << 4) | digit
      high = -1
    }
  }
  return out.subarray(0, length)
}
