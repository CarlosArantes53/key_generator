import { ConversionError } from '../errors'
import { DEFAULT_COLOR, fromSoup, srgbToLinear } from './geometry'
import { triangulate } from './polygons'

const TYPES = {
  char: ['getInt8', 1], int8: ['getInt8', 1],
  uchar: ['getUint8', 1], uint8: ['getUint8', 1],
  short: ['getInt16', 2], int16: ['getInt16', 2],
  ushort: ['getUint16', 2], uint16: ['getUint16', 2],
  int: ['getInt32', 4], int32: ['getInt32', 4],
  uint: ['getUint32', 4], uint32: ['getUint32', 4],
  float: ['getFloat32', 4], float32: ['getFloat32', 4],
  double: ['getFloat64', 8], float64: ['getFloat64', 8],
}
const COLOR_MAX = { getUint8: 255, getUint16: 65535 }

function parseHeader(buffer) {
  const text = new TextDecoder('latin1').decode(buffer.slice(0, 65536))
  const end = /end_header[^\n]*\n/.exec(text)
  if (!text.startsWith('ply') || !end) throw new ConversionError('O arquivo PLY está corrompido ou não é um PLY válido.')
  const elements = []
  let format = 'ascii'
  for (const line of text.slice(0, end.index).split(/\r?\n/)) {
    const [keyword, ...rest] = line.trim().split(/\s+/)
    if (keyword === 'format') format = rest[0]
    else if (keyword === 'element') elements.push({ name: rest[0], count: Number(rest[1]), properties: [] })
    else if (keyword === 'property') {
      const isList = rest[0] === 'list'
      elements.at(-1)?.properties.push({
        name: rest.at(-1).toLowerCase().replace(/^diffuse_/, ''),
        type: TYPES[isList ? rest[2] : rest[0]],
        countType: isList ? TYPES[rest[1]] : null,
      })
    }
  }
  if (elements.some(({ properties }) => properties.some(({ type, countType }) => !type || countType === undefined))) {
    throw new ConversionError('O arquivo PLY usa um tipo de dado desconhecido.')
  }
  return { format, elements, bodyStart: end.index + end[0].length }
}

/** Devolve uma função que lê o próximo número do corpo do arquivo. */
function createReader(buffer, format, start) {
  if (format === 'ascii') {
    const tokens = new TextDecoder().decode(new Uint8Array(buffer, start)).matchAll(/\S+/g)
    return () => {
      const { value, done } = tokens.next()
      if (done) throw new ConversionError('O arquivo PLY está incompleto.')
      return Number(value[0])
    }
  }
  const view = new DataView(buffer)
  const littleEndian = format === 'binary_little_endian'
  let offset = start
  return ([method, size]) => {
    if (offset + size > view.byteLength) throw new ConversionError('O arquivo PLY está incompleto.')
    const value = view[method](offset, littleEndian)
    offset += size
    return value
  }
}

/** Leitor PLY (texto e binário), com faces de qualquer número de lados. */
export function readPly(buffer) {
  const { format, elements, bodyStart } = parseHeader(buffer)
  const read = createReader(buffer, format, bodyStart)
  const vertexElement = elements.find(({ name }) => name === 'vertex')
  const vertexCount = vertexElement?.count || 0

  const has = (element, ...names) => names.every((name) => element?.properties.some((p) => p.name === name))
  const colorNames = (element) =>
    [['red', 'green', 'blue'], ['r', 'g', 'b']].find((names) => has(element, ...names)) || null
  const colorReader = (element) => {
    const names = colorNames(element)
    if (!names) return null
    const max = names.map((name) => COLOR_MAX[element.properties.find((p) => p.name === name).type[0]] || 1)
    return (row) => names.map((name, i) => srgbToLinear(row[name] / max[i]))
  }

  const positions = new Float32Array(vertexCount * 3)
  const normals = has(vertexElement, 'nx', 'ny', 'nz') ? new Float32Array(vertexCount * 3) : null
  const readVertexColor = colorReader(vertexElement)
  const colors = readVertexColor ? new Float32Array(vertexCount * 3) : null
  const triangles = []
  const faceColors = []

  for (const element of elements) {
    const isVertex = element === vertexElement
    const isFace = element.name === 'face'
    const readFaceColor = isFace && !colors ? colorReader(element) : null
    for (let i = 0; i < element.count; i++) {
      const row = {}
      for (const { name, type, countType } of element.properties) {
        row[name] = countType ? Array.from({ length: read(countType) }, () => read(type)) : read(type)
      }
      if (isVertex) {
        positions.set([row.x, row.y, row.z], i * 3)
        normals?.set([row.nx, row.ny, row.nz], i * 3)
        colors?.set(readVertexColor(row), i * 3)
      } else if (isFace) {
        const corners = row.vertex_indices || row.vertex_index
        if (!corners || corners.length < 3) continue
        if (corners.some((v) => !(v >= 0 && v < vertexCount))) {
          throw new ConversionError('O arquivo PLY tem faces que apontam para vértices inexistentes.')
        }
        const points = corners.map((v) => positions.subarray(v * 3, v * 3 + 3))
        const color = readFaceColor?.(row)
        for (const triangle of triangulate(points)) {
          for (const corner of triangle) triangles.push(corners[corner])
          if (color) faceColors.push(color)
        }
      }
    }
  }

  if (!triangles.length) {
    throw new ConversionError('Este PLY é uma nuvem de pontos: não há superfície para converter.')
  }

  let part
  if (faceColors.length) {
    const soup = new Float32Array(triangles.length * 3)
    const soupColors = new Float32Array(triangles.length * 3)
    triangles.forEach((v, i) => {
      soup.set(positions.subarray(v * 3, v * 3 + 3), i * 3)
      soupColors.set(faceColors[Math.floor(i / 3)] || DEFAULT_COLOR, i * 3)
    })
    part = fromSoup('', soup, null, soupColors)
  } else {
    part = { name: '', positions, normals, colors, color: null, index: Uint32Array.from(triangles), group: 0 }
  }
  return { parts: [part], unit: 'mm', up: 'z', warnings: [] }
}
