import { DEFAULT_COLOR, fromSoup, isClosed, mergeParts, srgbToLinear } from './geometry'
import { triangulate } from './polygons'

/** Leitor OBJ: posições, normais, cor por vértice, objetos (o) e grupos (g). */
export function readObj(buffer) {
  const text = new TextDecoder().decode(buffer).replace(/\\\r?\n/g, ' ')
  const vertices = []
  const vertexColors = []
  const normals = []
  const sections = []
  let objectName = null
  let objectCount = 0
  let section = null
  let hasColors = false
  let hasMaterials = false

  const startSection = (name) => {
    section = { object: objectCount, name, corners: [], cornerNormals: [], smooth: true }
    sections.push(section)
  }

  const addFace = (corners) => {
    const refs = corners.map((corner) => {
      const [v, , n] = corner.split('/')
      const resolve = (value, count) => (value < 0 ? count + value : value - 1)
      return {
        v: resolve(Number(v), vertices.length / 3),
        n: n ? resolve(Number(n), normals.length / 3) : -1,
      }
    })
    if (refs.length < 3) return
    if (!section) startSection('')
    const points = refs.map(({ v }) => vertices.slice(v * 3, v * 3 + 3))
    for (const triangle of triangulate(points)) {
      for (const corner of triangle) {
        const { v, n } = refs[corner]
        section.corners.push(v)
        section.cornerNormals.push(n)
        if (n < 0) section.smooth = false
      }
    }
  }

  for (const [line] of text.matchAll(/[^\r\n]+/g)) {
    const parts = line.trim().split(/\s+/)
    const keyword = parts[0]
    if (keyword === 'v') {
      vertices.push(Number(parts[1]), Number(parts[2]), Number(parts[3]))
      if (parts.length >= 7) {
        hasColors = true
        vertexColors[vertices.length / 3 - 1] = parts.slice(4, 7).map((c) => srgbToLinear(Number(c)))
      }
    } else if (keyword === 'vn') {
      normals.push(Number(parts[1]), Number(parts[2]), Number(parts[3]))
    } else if (keyword === 'f') {
      addFace(parts.slice(1))
    } else if (keyword === 'o') {
      // Peças diferentes podem ter o mesmo nome: quem separa é a linha, não o nome
      objectName = parts.slice(1).join(' ')
      objectCount++
      startSection(objectName)
    } else if (keyword === 'g') {
      startSection(objectName ?? parts.slice(1).join(' '))
    } else if (keyword === 'usemtl') {
      hasMaterials = true
    }
  }

  const pick = (source, indices) => {
    const out = new Float32Array(indices.length * 3)
    indices.forEach((index, i) => {
      for (let k = 0; k < 3; k++) out[i * 3 + k] = source[index * 3 + k]
    })
    return out
  }
  const toPart = ({ name, corners, cornerNormals, smooth }) => {
    let colors = null
    if (hasColors) {
      colors = new Float32Array(corners.length * 3)
      corners.forEach((v, i) => colors.set(vertexColors[v] || DEFAULT_COLOR, i * 3))
    }
    return fromSoup(name, pick(vertices, corners), smooth ? pick(normals, cornerNormals) : null, colors)
  }

  const filled = sections.filter(({ corners }) => corners.length)
  let parts
  if (objectCount) {
    // Grupos dentro de um objeto são só regiões da mesma peça
    const byObject = new Map()
    for (const item of filled) {
      byObject.set(item.object, [...(byObject.get(item.object) || []), toPart(item)])
    }
    parts = [...byObject.values()].map(mergeParts)
  } else {
    // Sem objetos, os grupos podem ser peças ou pedaços de uma: pedaços são abertos nas bordas
    parts = filled.map(toPart)
    if (parts.length > 1 && !parts.every(isClosed)) parts = [{ ...mergeParts(parts), name: '' }]
  }

  return {
    parts,
    unit: 'mm',
    up: 'z',
    warnings: hasMaterials ? ['As cores e texturas do arquivo .mtl que acompanha o OBJ não são lidas.'] : [],
  }
}
