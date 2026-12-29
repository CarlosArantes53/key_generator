import { Color, Matrix3, Matrix4, SRGBColorSpace } from 'three'

/*
 * Representação comum a todos os formatos:
 *   doc  = { parts, unit, up, warnings }
 *   part = { name, positions, index, normals|null, colors|null, color|null, group }
 * `colors` (por vértice) e `color` (peça inteira) são RGB linear; `group` junta as peças
 * que formam um mesmo objeto, para que montagens não se separem no fatiador.
 */

/** Erro cuja mensagem pode ser mostrada como está ao usuário. */
export class ConversionError extends Error {}

export const MM_PER_UNIT = { micron: 0.001, mm: 1, cm: 10, m: 1000, in: 25.4, ft: 304.8 }
export const DEFAULT_COLOR = new Color('#b4bcc4').toArray()

const tempColor = new Color()

export function hexToLinear(hex) {
  const match = /^#?([0-9a-f]{6})/i.exec(hex || '')
  return match ? tempColor.set(`#${match[1]}`).toArray() : null
}

export function linearToHex(r, g, b) {
  const clamp = (v) => Math.min(1, Math.max(0, v))
  return `#${tempColor.setRGB(clamp(r), clamp(g), clamp(b)).getHexString(SRGBColorSpace).toUpperCase()}`
}

export function srgbToLinear(value) {
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
}

/** Une vértices idênticos. `arrays` são atributos de 3 componentes; o primeiro é a posição. */
export function weld(arrays) {
  const count = arrays[0].length / 3
  const words = arrays.map((array) => {
    const copy = new Float32Array(array.length)
    for (let i = 0; i < copy.length; i++) copy[i] = array[i] + 0 // -0 vira 0
    return new Uint32Array(copy.buffer)
  })
  let size = 16
  while (size < count * 2) size *= 2
  const table = new Int32Array(size).fill(-1)
  const index = new Uint32Array(count)
  const source = new Uint32Array(count)
  let unique = 0

  for (let i = 0; i < count; i++) {
    let hash = 0
    for (const word of words) {
      for (let k = 0; k < 3; k++) {
        hash = Math.imul(hash ^ word[i * 3 + k], 0x9e3779b1)
        hash ^= hash >>> 15
      }
    }
    let slot = hash & (size - 1)
    while (true) {
      const candidate = table[slot]
      if (candidate === -1) {
        table[slot] = unique
        source[unique] = i
        index[i] = unique++
        break
      }
      const j = source[candidate]
      if (
        words.every(
          (word) =>
            word[i * 3] === word[j * 3] &&
            word[i * 3 + 1] === word[j * 3 + 1] &&
            word[i * 3 + 2] === word[j * 3 + 2]
        )
      ) {
        index[i] = candidate
        break
      }
      slot = (slot + 1) & (size - 1)
    }
  }

  return {
    index,
    arrays: arrays.map((array) => {
      const out = new Float32Array(unique * 3)
      for (let u = 0; u < unique; u++) {
        const s = source[u] * 3
        out[u * 3] = array[s] + 0
        out[u * 3 + 1] = array[s + 1] + 0
        out[u * 3 + 2] = array[s + 2] + 0
      }
      return out
    }),
  }
}

/** Cria uma peça a partir de triângulos soltos, unindo os vértices repetidos. */
export function fromSoup(name, positions, normals, colors) {
  const usable = positions.length - (positions.length % 9)
  const arrays = [positions, normals, colors].filter(Boolean).map((array) => array.subarray(0, usable))
  const welded = weld(arrays)
  return {
    name,
    positions: welded.arrays[0],
    normals: normals ? welded.arrays[1] : null,
    colors: colors ? welded.arrays[arrays.length - 1] : null,
    index: welded.index,
    color: null,
    group: 0,
  }
}

/** Junta várias superfícies em uma peça só, guardando a cor de cada uma nos vértices. */
export function mergeParts(parts) {
  if (parts.length === 1) return parts[0]
  const vertexCount = parts.reduce((sum, part) => sum + part.positions.length, 0)
  const indexCount = parts.reduce((sum, part) => sum + part.index.length, 0)
  const sameColor = parts.every((part) => !part.colors && String(part.color) === String(parts[0].color))
  const positions = new Float32Array(vertexCount)
  const normals = parts.every((part) => part.normals) ? new Float32Array(vertexCount) : null
  const colors = sameColor ? null : new Float32Array(vertexCount)
  const index = new Uint32Array(indexCount)
  let vertexOffset = 0
  let indexOffset = 0
  for (const part of parts) {
    positions.set(part.positions, vertexOffset)
    normals?.set(part.normals, vertexOffset)
    if (part.colors) colors.set(part.colors, vertexOffset)
    else if (colors) {
      const color = part.color || DEFAULT_COLOR
      for (let i = 0; i < part.positions.length; i++) colors[vertexOffset + i] = color[i % 3]
    }
    for (let i = 0; i < part.index.length; i++) index[indexOffset + i] = part.index[i] + vertexOffset / 3
    vertexOffset += part.positions.length
    indexOffset += part.index.length
  }
  return { ...parts[0], positions, normals, colors, color: sameColor ? parts[0].color : null, index }
}

/** Uma superfície é fechada quando toda aresta tem um triângulo vizinho no sentido oposto. */
export function isClosed(part) {
  const { index: canonical, arrays } = weld([part.positions])
  const vertices = arrays[0].length / 3
  const edges = new Set()
  const { index } = part
  for (let i = 0; i < index.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const a = canonical[index[i + k]]
      const b = canonical[index[i + ((k + 1) % 3)]]
      if (a !== b && !edges.delete(b * vertices + a)) edges.add(a * vertices + b)
    }
  }
  return edges.size === 0
}

export function transformPart(part, matrix) {
  const e = matrix.elements
  const src = part.positions
  const positions = new Float32Array(src.length)
  for (let i = 0; i < src.length; i += 3) {
    const x = src[i], y = src[i + 1], z = src[i + 2]
    positions[i] = e[0] * x + e[4] * y + e[8] * z + e[12]
    positions[i + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]
    positions[i + 2] = e[2] * x + e[6] * y + e[10] * z + e[14]
  }

  let normals = null
  if (part.normals) {
    const n = new Matrix3().getNormalMatrix(matrix).elements
    normals = new Float32Array(part.normals.length)
    for (let i = 0; i < normals.length; i += 3) {
      const x = part.normals[i], y = part.normals[i + 1], z = part.normals[i + 2]
      const nx = n[0] * x + n[3] * y + n[6] * z
      const ny = n[1] * x + n[4] * y + n[7] * z
      const nz = n[2] * x + n[5] * y + n[8] * z
      const length = Math.hypot(nx, ny, nz) || 1
      normals[i] = nx / length
      normals[i + 1] = ny / length
      normals[i + 2] = nz / length
    }
  }

  let { index } = part
  if (matrix.determinant() < 0) {
    // Espelhamento inverte o lado de fora: troca a ordem dos vértices para compensar
    index = index.slice()
    for (let i = 0; i < index.length; i += 3) {
      const swap = index[i + 1]
      index[i + 1] = index[i + 2]
      index[i + 2] = swap
    }
  }
  return { ...part, positions, normals, index }
}

/** Aplica unidade e eixo de origem: o resultado está sempre em milímetros com Z para cima. */
export function toMillimetersZUp(doc, options = {}) {
  const scale = MM_PER_UNIT[options.unit || doc.unit]
  const up = options.up || doc.up
  if (scale === 1 && up === 'z') return doc.parts
  const matrix = new Matrix4().makeScale(scale, scale, scale)
  if (up === 'y') matrix.multiply(new Matrix4().makeRotationX(Math.PI / 2))
  return doc.parts.map((part) => transformPart(part, matrix))
}

export function measure(parts) {
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  let triangles = 0
  for (const { positions, index } of parts) {
    triangles += index.length / 3
    for (let i = 0; i < positions.length; i++) {
      const v = positions[i]
      const axis = i % 3
      if (v < min[axis]) min[axis] = v
      if (v > max[axis]) max[axis] = v
    }
  }
  return { triangles, parts: parts.length, size: max.map((v, axis) => v - min[axis]) }
}

export function validate(doc) {
  doc.parts = doc.parts.filter((part) => part.index.length >= 3)
  if (!doc.parts.length) throw new ConversionError('Nenhuma superfície 3D foi encontrada neste arquivo.')
  for (const { positions, index } of doc.parts) {
    const vertices = positions.length / 3
    if (!positions.every(Number.isFinite) || index.some((i) => i >= vertices)) {
      throw new ConversionError('O arquivo contém coordenadas inválidas e pode estar corrompido.')
    }
  }
  return doc
}
