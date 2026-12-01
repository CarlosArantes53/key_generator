/**
 * Codificador QR Code padrão ISO/IEC 18004 (100% client-side, zero dependências).
 * Suporta Versões 1 a 40, níveis de correção L/M/Q/H, modo Byte UTF-8,
 * Reed-Solomon em GF(256), avaliação das 8 máscaras por penalidade
 * e mapa semântico de papéis dos módulos para estilização avançada.
 */

export const QR_ECL_OPTIONS = [
  { id: 'L', label: 'L · 7%', desc: 'Recupera ~7% de danos (mais compacto)' },
  { id: 'M', label: 'M · 15%', desc: 'Recupera ~15% de danos (padrão equilibrado)' },
  { id: 'Q', label: 'Q · 25%', desc: 'Recupera ~25% de danos (alta robustez)' },
  { id: 'H', label: 'H · 30%', desc: 'Recupera ~30% de danos (ideal com logo central)' },
]

// Bits de formato da norma ISO/IEC 18004: M=0, L=1, H=2, Q=3
const FORMAT_ECL_BITS = {
  M: 0,
  L: 1,
  H: 2,
  Q: 3,
}

const ECC_CODEWORDS_PER_BLOCK = {
  L: [-1, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  M: [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28],
  Q: [-1, 13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  H: [-1, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
}

const NUM_ERROR_CORRECTION_BLOCKS = {
  L: [-1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],
  M: [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49],
  Q: [-1, 1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68],
  H: [-1, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81],
}

const PENALTY_N1 = 3
const PENALTY_N2 = 3
const PENALTY_N3 = 40
const PENALTY_N4 = 10

const utf8Encoder = new TextEncoder()

export function getNumRawDataModules(ver) {
  let result = (16 * ver + 128) * ver + 64
  if (ver >= 2) {
    const numAlign = Math.floor(ver / 7) + 2
    result -= (25 * numAlign - 10) * numAlign - 55
    if (ver >= 7) result -= 36
  }
  return result
}

export function getNumDataCodewords(ver, ecl) {
  return (
    Math.floor(getNumRawDataModules(ver) / 8) -
    ECC_CODEWORDS_PER_BLOCK[ecl][ver] * NUM_ERROR_CORRECTION_BLOCKS[ecl][ver]
  )
}

export function getAlignmentPatternPositions(ver) {
  if (ver === 1) return []
  const numAlign = Math.floor(ver / 7) + 2
  const step =
    ver === 32
      ? 26
      : Math.floor((ver * 4 + numAlign * 2 + 1) / (numAlign * 2 - 2)) * 2
  const result = [6]
  for (let pos = ver * 4 + 10; result.length < numAlign; pos -= step) {
    result.splice(1, 0, pos)
  }
  return result
}

function gfMul(x, y) {
  let z = 0
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d)
    z ^= ((y >>> i) & 1) * x
  }
  return z
}

function reedSolomonComputeDivisor(degree) {
  let poly = new Uint8Array([1])
  let root = 1
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1)
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j]
      next[j + 1] ^= gfMul(poly[j], root)
    }
    poly = next
    root = gfMul(root, 0x02)
  }
  return poly.slice(1)
}

function reedSolomonComputeRemainder(data, divisor) {
  const result = new Uint8Array(divisor.length)
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ result[0]
    result.copyWithin(0, 1)
    result[divisor.length - 1] = 0
    for (let j = 0; j < divisor.length; j++) {
      result[j] ^= gfMul(divisor[j], factor)
    }
  }
  return result
}

function appendBits(bitBuffer, value, length) {
  for (let i = length - 1; i >= 0; i--) {
    bitBuffer.push((value >>> i) & 1)
  }
}

function addEccAndInterleave(dataCodewords, ver, ecl) {
  const numBlocks = NUM_ERROR_CORRECTION_BLOCKS[ecl][ver]
  const blockEccLen = ECC_CODEWORDS_PER_BLOCK[ecl][ver]
  const rawCodewords = Math.floor(getNumRawDataModules(ver) / 8)
  const numShortBlocks = numBlocks - (rawCodewords % numBlocks)
  const shortBlockLen = Math.floor(rawCodewords / numBlocks)

  const blocks = []
  const rsDiv = reedSolomonComputeDivisor(blockEccLen)
  let offset = 0

  for (let i = 0; i < numBlocks; i++) {
    const datLen = shortBlockLen - blockEccLen + (i < numShortBlocks ? 0 : 1)
    const dat = dataCodewords.slice(offset, offset + datLen)
    offset += datLen
    const ecc = reedSolomonComputeRemainder(dat, rsDiv)
    if (i < numShortBlocks) {
      const padded = new Uint8Array(shortBlockLen - blockEccLen + 1)
      padded.set(dat)
      blocks.push({ dat: padded, ecc, isShort: true })
    } else {
      blocks.push({ dat, ecc, isShort: false })
    }
  }

  const result = new Uint8Array(rawCodewords)
  let outIdx = 0
  const maxDatLen = shortBlockLen - blockEccLen + (numShortBlocks < numBlocks ? 1 : 0)

  for (let col = 0; col < maxDatLen; col++) {
    for (let b = 0; b < numBlocks; b++) {
      if (!(b < numShortBlocks && col === shortBlockLen - blockEccLen)) {
        result[outIdx++] = blocks[b].dat[col]
      }
    }
  }
  for (let col = 0; col < blockEccLen; col++) {
    for (let b = 0; b < numBlocks; b++) {
      result[outIdx++] = blocks[b].ecc[col]
    }
  }
  return result
}

function buildFunctionMatrix(ver) {
  const size = ver * 4 + 17
  const modules = Array.from({ length: size }, () => new Uint8Array(size))
  const isFunction = Array.from({ length: size }, () => new Uint8Array(size))
  const roles = Array.from({ length: size }, () => new Array(size).fill('data'))

  const setFunctionModule = (x, y, isDark, role) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return
    modules[y][x] = isDark ? 1 : 0
    isFunction[y][x] = 1
    roles[y][x] = role
  }

  // Timing patterns
  for (let i = 0; i < size; i++) {
    const dark = i % 2 === 0
    setFunctionModule(6, i, dark, 'timing')
    setFunctionModule(i, 6, dark, 'timing')
  }

  // 3 Finder patterns + 1-module white separator
  const finderOrigins = [
    { x: 0, y: 0, corner: 'tl' },
    { x: size - 7, y: 0, corner: 'tr' },
    { x: 0, y: size - 7, corner: 'bl' },
  ]

  for (const { x: fx, y: fy } of finderOrigins) {
    const cx = fx + 3
    const cy = fy + 3
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const xx = cx + dx
        const yy = cy + dy
        if (xx < 0 || yy < 0 || xx >= size || yy >= size) continue
        const dist = Math.max(Math.abs(dx), Math.abs(dy))
        if (dist === 4) {
          setFunctionModule(xx, yy, false, 'separator')
        } else if (dist === 3) {
          setFunctionModule(xx, yy, true, 'finder-outer')
        } else if (dist === 2) {
          setFunctionModule(xx, yy, false, 'finder-gap')
        } else {
          setFunctionModule(xx, yy, true, 'finder-inner')
        }
      }
    }
  }

  // Alignment patterns
  const alignPos = getAlignmentPatternPositions(ver)
  const alignmentCenters = []
  const numAlign = alignPos.length

  for (let i = 0; i < numAlign; i++) {
    for (let j = 0; j < numAlign; j++) {
      const isCornerOverlap =
        (i === 0 && j === 0) ||
        (i === 0 && j === numAlign - 1) ||
        (i === numAlign - 1 && j === 0)
      if (isCornerOverlap) continue

      const ax = alignPos[i]
      const ay = alignPos[j]
      alignmentCenters.push({ x: ax, y: ay })

      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const dist = Math.max(Math.abs(dx), Math.abs(dy))
          if (dist === 2) {
            setFunctionModule(ax + dx, ay + dy, true, 'alignment-outer')
          } else if (dist === 1) {
            setFunctionModule(ax + dx, ay + dy, false, 'alignment-gap')
          } else {
            setFunctionModule(ax + dx, ay + dy, true, 'alignment-inner')
          }
        }
      }
    }
  }

  // Reserve Format Info areas (written per mask later)
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      setFunctionModule(8, i, false, 'format')
      setFunctionModule(i, 8, false, 'format')
    }
  }
  for (let i = size - 8; i < size; i++) {
    setFunctionModule(8, i, false, 'format')
    setFunctionModule(i, 8, false, 'format')
  }

  // Fixed dark module (sempre escuro em (8, size - 8))
  setFunctionModule(8, size - 8, true, 'dark-module')

  // Version Info (versions 7..40)
  if (ver >= 7) {
    let rem = ver
    for (let i = 0; i < 12; i++) {
      rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25)
    }
    const bits = (ver << 12) | rem
    for (let i = 0; i < 18; i++) {
      const dark = ((bits >>> i) & 1) !== 0
      const a = size - 11 + (i % 3)
      const b = Math.floor(i / 3)
      setFunctionModule(a, b, dark, 'version')
      setFunctionModule(b, a, dark, 'version')
    }
  }

  return { size, modules, isFunction, roles, finderOrigins, alignmentCenters }
}

function drawCodewords(modules, isFunction, allCodewords) {
  const size = modules.length
  let bitIdx = 0
  const totalBits = allCodewords.length * 8

  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j
        const upward = ((right + 1) & 2) === 0
        const y = upward ? size - 1 - vert : vert
        if (!isFunction[y][x] && bitIdx < totalBits) {
          const byteVal = allCodewords[bitIdx >>> 3]
          modules[y][x] = (byteVal >>> (7 - (bitIdx & 7))) & 1
          bitIdx++
        }
      }
    }
  }
}

function applyMask(modules, isFunction, maskPattern) {
  const size = modules.length
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (isFunction[y][x]) continue
      let invert = false
      switch (maskPattern) {
        case 0: invert = (x + y) % 2 === 0; break
        case 1: invert = y % 2 === 0; break
        case 2: invert = x % 3 === 0; break
        case 3: invert = (x + y) % 3 === 0; break
        case 4: invert = (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0; break
        case 5: invert = ((x * y) % 2) + ((x * y) % 3) === 0; break
        case 6: invert = (((x * y) % 2) + ((x * y) % 3)) % 2 === 0; break
        case 7: invert = (((x + y) % 2) + ((x * y) % 3)) % 2 === 0; break
        default: break
      }
      if (invert) modules[y][x] ^= 1
    }
  }
}

function drawFormatBits(modules, ecl, maskPattern) {
  const size = modules.length
  const data = (FORMAT_ECL_BITS[ecl] << 3) | maskPattern
  let rem = data
  for (let i = 0; i < 10; i++) {
    rem = (rem << 1) ^ ((rem >>> 9) * 0x537)
  }
  const bits = ((data << 10) | rem) ^ 0x5412

  // Cópia 1 (ao redor do finder superior esquerdo)
  for (let i = 0; i <= 5; i++) modules[i][8] = (bits >>> i) & 1
  modules[7][8] = (bits >>> 6) & 1
  modules[8][8] = (bits >>> 7) & 1
  modules[8][7] = (bits >>> 8) & 1
  for (let i = 9; i < 15; i++) modules[8][14 - i] = (bits >>> i) & 1

  // Cópia 2 (ao redor dos finders superior direito e inferior esquerdo)
  for (let i = 0; i < 8; i++) modules[8][size - 1 - i] = (bits >>> i) & 1
  for (let i = 8; i < 15; i++) modules[size - 15 + i][8] = (bits >>> i) & 1
  // Módulo escuro fixo
  modules[size - 8][8] = 1
}

function finderPenaltyCountPatterns(runHistory) {
  const n = runHistory[1]
  if (n <= 0) return 0
  const core =
    runHistory[0] >= n &&
    runHistory[2] >= n &&
    runHistory[3] === n * 3 &&
    runHistory[4] >= n &&
    runHistory[5] >= n
  let count = 0
  if (core && runHistory[0] >= n * 4) count++
  if (core && runHistory[5] >= n * 4) count++
  return count
}

function finderPenaltyAddHistory(currentRunLength, runHistory) {
  if (runHistory[0] === 0) currentRunLength += runHistory[6]
  runHistory.pop()
  runHistory.unshift(currentRunLength)
}

function getPenaltyScore(modules) {
  const size = modules.length
  let result = 0

  // Rule 1 & 3: adjacent modules in row + finder-like patterns
  for (let y = 0; y < size; y++) {
    let runColor = 0
    let runX = 0
    const runHistory = [0, 0, 0, 0, 0, 0, size]
    for (let x = 0; x < size; x++) {
      if (modules[y][x] === runColor) {
        runX++
        if (runX === 5) result += PENALTY_N1
        else if (runX > 5) result++
      } else {
        finderPenaltyAddHistory(runX, runHistory)
        if (!runColor) result += finderPenaltyCountPatterns(runHistory) * PENALTY_N3
        runColor = modules[y][x]
        runX = 1
      }
    }
    finderPenaltyAddHistory(runX + size, runHistory)
    if (!runColor) result += finderPenaltyCountPatterns(runHistory) * PENALTY_N3
  }

  // Rule 1 & 3: adjacent modules in column + finder-like patterns
  for (let x = 0; x < size; x++) {
    let runColor = 0
    let runY = 0
    const runHistory = [0, 0, 0, 0, 0, 0, size]
    for (let y = 0; y < size; y++) {
      if (modules[y][x] === runColor) {
        runY++
        if (runY === 5) result += PENALTY_N1
        else if (runY > 5) result++
      } else {
        finderPenaltyAddHistory(runY, runHistory)
        if (!runColor) result += finderPenaltyCountPatterns(runHistory) * PENALTY_N3
        runColor = modules[y][x]
        runY = 1
      }
    }
    finderPenaltyAddHistory(runY + size, runHistory)
    if (!runColor) result += finderPenaltyCountPatterns(runHistory) * PENALTY_N3
  }

  // Rule 2: 2x2 blocks of same color
  for (let y = 0; y < size - 1; y++) {
    for (let x = 0; x < size - 1; x++) {
      const color = modules[y][x]
      if (
        color === modules[y][x + 1] &&
        color === modules[y + 1][x] &&
        color === modules[y + 1][x + 1]
      ) {
        result += PENALTY_N2
      }
    }
  }

  // Rule 4: balance of dark and light modules
  let dark = 0
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (modules[y][x]) dark++
    }
  }
  const total = size * size
  const k = Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1
  result += k * PENALTY_N4

  return result
}

export function encodeQrCode(text, { ecl = 'H', minVersion = 1, mask = -1 } = {}) {
  const safeEcl = FORMAT_ECL_BITS[ecl] !== undefined ? ecl : 'H'
  const rawText = typeof text === 'string' ? text : String(text ?? '')
  const bytes = utf8Encoder.encode(rawText)

  // Selecionar menor versão compatível a partir de minVersion
  let version = -1
  const startVer = Math.max(1, Math.min(40, Number(minVersion) || 1))
  for (let ver = startVer; ver <= 40; ver++) {
    const charCountBits = ver <= 9 ? 8 : 16
    const neededBits = 4 + charCountBits + bytes.length * 8
    const capBits = getNumDataCodewords(ver, safeEcl) * 8
    if (neededBits <= capBits) {
      version = ver
      break
    }
  }

  if (version === -1) {
    throw new Error(
      `Conteúdo muito longo (${bytes.length} bytes) para um QR Code no nível de correção ${safeEcl}. Tente reduzir o texto ou usar nível L.`
    )
  }

  // Montar stream de bits em modo Byte (0100)
  const dataCapacityBytes = getNumDataCodewords(version, safeEcl)
  const dataCapacityBits = dataCapacityBytes * 8
  const charCountBits = version <= 9 ? 8 : 16
  const bitBuffer = []

  appendBits(bitBuffer, 0b0100, 4)
  appendBits(bitBuffer, bytes.length, charCountBits)
  for (let i = 0; i < bytes.length; i++) {
    appendBits(bitBuffer, bytes[i], 8)
  }

  // Terminador (até 4 zeros)
  const termLen = Math.min(4, dataCapacityBits - bitBuffer.length)
  appendBits(bitBuffer, 0, termLen)

  // Alinhamento em múltiplo de 8 bits
  const alignZeroes = (8 - (bitBuffer.length % 8)) % 8
  appendBits(bitBuffer, 0, alignZeroes)

  // Bytes de preenchimento alternados 0xEC e 0x11
  const dataCodewords = new Uint8Array(dataCapacityBytes)
  const byteLenFromBits = bitBuffer.length >>> 3
  for (let i = 0; i < byteLenFromBits; i++) {
    let val = 0
    for (let b = 0; b < 8; b++) {
      val = (val << 1) | bitBuffer[i * 8 + b]
    }
    dataCodewords[i] = val
  }
  for (let i = byteLenFromBits; i < dataCapacityBytes; i++) {
    dataCodewords[i] = (i - byteLenFromBits) % 2 === 0 ? 0xec : 0x11
  }

  const allCodewords = addEccAndInterleave(dataCodewords, version, safeEcl)
  const { size, modules, isFunction, roles, finderOrigins, alignmentCenters } =
    buildFunctionMatrix(version)

  drawCodewords(modules, isFunction, allCodewords)

  let bestMask = 0
  if (mask >= 0 && mask <= 7) {
    bestMask = mask
    applyMask(modules, isFunction, bestMask)
    drawFormatBits(modules, safeEcl, bestMask)
  } else {
    let minPenalty = Infinity
    for (let m = 0; m < 8; m++) {
      applyMask(modules, isFunction, m)
      drawFormatBits(modules, safeEcl, m)
      const penalty = getPenaltyScore(modules)
      if (penalty < minPenalty) {
        minPenalty = penalty
        bestMask = m
      }
      // Desfaz máscara antes da próxima tentativa
      applyMask(modules, isFunction, m)
    }
    applyMask(modules, isFunction, bestMask)
    drawFormatBits(modules, safeEcl, bestMask)
  }

  return {
    version,
    size,
    ecl: safeEcl,
    mask: bestMask,
    modules,
    roles,
    finderOrigins,
    alignmentCenters,
    byteLength: bytes.length,
  }
}
