import { Matrix4 } from 'three'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { ConversionError } from '../errors'
import { DEFAULT_COLOR, hexToLinear, linearToHex, transformPart, weld } from './geometry'

/*
 * Leitor e gravador 3MF sem DOM, para rodar em Web Worker.
 * Lê o núcleo do formato, cores (basematerials/colorgroup), a extensão de produção
 * (peças em arquivos separados) e os metadados do Bambu/Orca e do PrusaSlicer.
 */

const UNITS = { micron: 'micron', millimeter: 'mm', centimeter: 'cm', inch: 'in', foot: 'ft', meter: 'm' }
const BAMBU_MODEL = 'Metadata/model_settings.config'
const BAMBU_PROJECT = 'Metadata/project_settings.config'
const PRUSA_MODEL = 'Metadata/Slic3r_PE_model.config'
const PRUSA_PROJECT = 'Metadata/Slic3r_PE.config'
const CONFIGS = new Set([BAMBU_MODEL, BAMBU_PROJECT, PRUSA_MODEL, PRUSA_PROJECT])
const MAX_DEPTH = 32

// ── XML ──

const TAG = /<!--[\s\S]*?-->|<(\/?)([\w:.-]+)((?:[^>"']|"[^"]*"|'[^']*')*)>/g
const ATTRIBUTE = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

const localName = (name) => name.slice(name.indexOf(':') + 1)

function decodeEntities(text) {
  if (!text.includes('&')) return text
  return text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (whole, hex, dec, name) => {
    if (name) return ENTITIES[name] ?? whole
    const code = hex ? parseInt(hex, 16) : Number(dec)
    return code <= 0x10ffff ? String.fromCodePoint(code) : whole
  })
}

/** Percorre as tags chamando open(nome, atributos) e close(nome), sem prefixos de namespace. */
function scanXml(text, open, close) {
  for (const match of text.matchAll(TAG)) {
    if (!match[2]) continue
    const name = localName(match[2])
    if (match[1]) {
      close(name)
      continue
    }
    const attributes = {}
    for (const [, key, double, single] of match[3].matchAll(ATTRIBUTE)) {
      attributes[localName(key)] = decodeEntities(double ?? single)
    }
    open(name, attributes)
    if (match[3].endsWith('/')) close(name)
  }
}

// ── Leitura ──

function parseModel(text) {
  const model = { unit: 'mm', objects: new Map(), palettes: new Map(), items: [], textured: false }
  let object = null
  let palette = null

  scanXml(
    text,
    (name, a) => {
      if (name === 'vertex') {
        object?.vertices.push(Number(a.x), Number(a.y), Number(a.z))
      } else if (name === 'triangle') {
        if (!object) return
        const triangle = object.triangles.length / 3
        object.triangles.push(Number(a.v1), Number(a.v2), Number(a.v3))
        const paint = a.paint_color || a.mmu_segmentation
        if (a.p1 !== undefined || paint) {
          object.properties.set(triangle, { pid: a.pid, p: [a.p1, a.p2 ?? a.p1, a.p3 ?? a.p1], paint })
        }
      } else if (name === 'model') {
        model.unit = UNITS[a.unit] || 'mm'
      } else if (name === 'object') {
        object = {
          id: a.id,
          name: a.name || '',
          type: a.type || 'model',
          pid: a.pid,
          pindex: a.pindex,
          vertices: [],
          triangles: [],
          properties: new Map(),
          components: [],
        }
        model.objects.set(a.id, object)
      } else if (name === 'component') {
        object?.components.push(a)
      } else if (name === 'item') {
        model.items.push(a)
      } else if (name === 'basematerials' || name === 'colorgroup') {
        palette = []
        model.palettes.set(a.id, palette)
      } else if (name === 'base') {
        palette?.push(hexToLinear(a.displaycolor))
      } else if (name === 'color') {
        palette?.push(hexToLinear(a.color))
      } else if (name === 'texture2dgroup') {
        model.textured = true
      }
    },
    (name) => {
      if (name === 'object') object = null
      else if (name === 'basematerials' || name === 'colorgroup') palette = null
    }
  )
  return model
}

/** Metadados por peça gravados pelo Bambu Studio e OrcaSlicer: "objeto/componente" → dados. */
function parseBambuParts(text) {
  const parts = new Map()
  let objectId = null
  let objectExtruder = 0
  let part = null
  scanXml(
    text,
    (name, a) => {
      if (name === 'object') {
        objectId = a.id
        objectExtruder = 0
      } else if (name === 'part') {
        part = { name: '', extruder: objectExtruder, solid: !a.subtype || a.subtype === 'normal_part' }
        parts.set(`${objectId}/${a.id}`, part)
      } else if (name === 'metadata') {
        if (a.key === 'extruder') {
          if (part) part.extruder = Number(a.value) || part.extruder
          else objectExtruder = Number(a.value) || 0
        } else if (a.key === 'name' && part) {
          part.name = a.value
        }
      }
    },
    (name) => {
      if (name === 'part') part = null
    }
  )
  return parts
}

/** O PrusaSlicer junta os volumes em uma malha só e guarda o intervalo de triângulos de cada um. */
function parsePrusaVolumes(text) {
  const objects = new Map()
  let volumes = null
  let volume = null
  let objectExtruder = 0
  scanXml(
    text,
    (name, a) => {
      if (name === 'object') {
        volumes = []
        objectExtruder = 0
        objects.set(a.id, volumes)
      } else if (name === 'volume') {
        volume = {
          first: Number(a.firstid),
          last: Number(a.lastid),
          name: '',
          extruder: objectExtruder,
          solid: true,
        }
        volumes?.push(volume)
      } else if (name === 'metadata') {
        if (a.key === 'extruder') {
          if (volume) volume.extruder = Number(a.value) || volume.extruder
          else objectExtruder = Number(a.value) || 0
        } else if (volume) {
          if (a.key === 'name') volume.name = a.value
          else if (a.key === 'volume_type') volume.solid = a.value === 'ModelPart'
          else if (a.key === 'modifier' && a.value === '1') volume.solid = false
        }
      }
    },
    (name) => {
      if (name === 'volume') volume = null
    }
  )
  return objects
}

function readFilaments(files) {
  try {
    if (files[BAMBU_PROJECT]) {
      const colours = JSON.parse(strFromU8(files[BAMBU_PROJECT])).filament_colour
      return Array.isArray(colours) ? colours.map(hexToLinear) : []
    }
  } catch {
    return []
  }
  if (!files[PRUSA_PROJECT]) return []
  const text = strFromU8(files[PRUSA_PROJECT])
  const list = (key) =>
    (new RegExp(`^; ${key} = (.*)$`, 'm').exec(text)?.[1] || '')
      .split(';')
      .map((value) => hexToLinear(value.replace(/"/g, '').trim()))
  const extruders = list('extruder_colour')
  return extruders.some(Boolean) ? extruders : list('filament_colour')
}

/**
 * Pintura do fatiador em um triângulo: devolve o extrusor (0 = cor da peça) ou -1 quando o
 * pincel dividiu o triângulo em pedaços menores, o que não tem equivalente em outros formatos.
 */
function paintedExtruder(code) {
  if (code.length === 1) {
    const value = parseInt(code, 16)
    return value & 3 ? -1 : value >> 2
  }
  return code.length === 2 && code[1].toUpperCase() === 'C' ? parseInt(code[0], 16) + 3 : -1
}

function parseTransform(text) {
  const m = (text || '').trim().split(/\s+/).map(Number)
  if (m.length !== 12 || !m.every(Number.isFinite)) return new Matrix4()
  return new Matrix4().set(
    m[0], m[3], m[6], m[9],
    m[1], m[4], m[7], m[10],
    m[2], m[5], m[8], m[11],
    0, 0, 0, 1
  )
}

function findRootPath(files) {
  if (files['_rels/.rels']) {
    let target = null
    scanXml(
      strFromU8(files['_rels/.rels']),
      (name, a) => {
        if (name === 'Relationship' && a.Type?.endsWith('/3dmodel')) target ??= a.Target
      },
      () => {}
    )
    const path = target?.replace(/^\//, '')
    if (path && files[path]) return path
  }
  return Object.keys(files).find((path) => /^3D\/[^/]+\.model$/i.test(path))
}

/** Monta uma peça com os triângulos [first, last] de um objeto, resolvendo as cores. */
function buildPart(object, palettes, filaments, range, stats) {
  const { vertices, triangles, properties } = object
  const objectColor = palettes.get(object.pid)?.[Number(object.pindex) || 0] || null
  const base = objectColor || filaments[(range.extruder || 1) - 1] || null
  const count = Math.max(0, range.last - range.first + 1)
  const corners = new Array(count * 3)
  let mixed = false
  let single = undefined

  for (let t = 0; t < count; t++) {
    const property = properties.get(range.first + t)
    let colours = [base, base, base]
    if (property) {
      const palette = palettes.get(property.pid ?? object.pid)
      if (palette && property.p[0] !== undefined) {
        colours = property.p.map((p) => palette[Number(p)] || base)
      }
      if (property.paint && filaments.length) {
        const extruder = paintedExtruder(property.paint)
        if (extruder < 0) stats.brushed = true
        else if (extruder > 0) colours = Array(3).fill(filaments[extruder - 1] || base)
      }
    }
    for (let k = 0; k < 3; k++) {
      corners[t * 3 + k] = colours[k]
      if (single === undefined) single = colours[k]
      else if (single !== colours[k]) mixed = true
    }
  }

  const name = range.name || object.name
  if (!mixed) {
    // Mantém só os vértices usados por este intervalo
    const remap = new Map()
    const positions = []
    const index = new Uint32Array(count * 3)
    for (let i = 0; i < index.length; i++) {
      const v = triangles[range.first * 3 + i]
      let id = remap.get(v)
      if (id === undefined) {
        id = remap.size
        remap.set(v, id)
        positions.push(vertices[v * 3], vertices[v * 3 + 1], vertices[v * 3 + 2])
      }
      index[i] = id
    }
    return { name, positions: Float32Array.from(positions), index, normals: null, colors: null, color: single ?? null }
  }

  const positions = new Float32Array(count * 9)
  const colors = new Float32Array(count * 9)
  for (let i = 0; i < count * 3; i++) {
    const v = triangles[range.first * 3 + i]
    for (let k = 0; k < 3; k++) positions[i * 3 + k] = vertices[v * 3 + k]
    colors.set(corners[i] || DEFAULT_COLOR, i * 3)
  }
  const welded = weld([positions, colors])
  return {
    name,
    positions: welded.arrays[0],
    colors: welded.arrays[1],
    index: welded.index,
    normals: null,
    color: null,
  }
}

export function read3mf(bytes) {
  let files
  try {
    files = unzipSync(bytes, {
      filter: ({ name }) => /\.model$/i.test(name) || name === '_rels/.rels' || CONFIGS.has(name),
    })
  } catch {
    throw new ConversionError('O arquivo 3MF está corrompido ou não é um 3MF válido.')
  }
  const rootPath = findRootPath(files)
  if (!rootPath) throw new ConversionError('O arquivo 3MF não contém um modelo 3D.')

  const models = new Map()
  const getModel = (path) => {
    if (!models.has(path)) models.set(path, files[path] ? parseModel(strFromU8(files[path])) : null)
    return models.get(path)
  }
  const resolvePath = (path, current) => (path ? path.replace(/^\//, '') : current)

  const root = getModel(rootPath)
  const filaments = readFilaments(files)
  const bambuParts = files[BAMBU_MODEL] ? parseBambuParts(strFromU8(files[BAMBU_MODEL])) : new Map()
  const prusaObjects = files[PRUSA_MODEL] ? parsePrusaVolumes(strFromU8(files[PRUSA_MODEL])) : new Map()
  const stats = { brushed: false, dropped: 0, missing: false }
  const parts = []

  const collect = (path, id, matrix, group, metadata, depth) => {
    const model = getModel(path)
    const object = model?.objects.get(id)
    if (!object || depth > MAX_DEPTH) {
      stats.missing = true
      return
    }
    if (object.type === 'support' || object.type === 'other') {
      stats.dropped++
      return
    }

    const triangles = object.triangles.length / 3
    if (triangles) {
      const volumes = path === rootPath ? prusaObjects.get(id) : null
      const ranges = volumes?.length
        ? volumes
        : [{ first: 0, last: triangles - 1, name: metadata?.name, extruder: metadata?.extruder, solid: true }]
      for (const range of ranges) {
        if (!range.solid) {
          stats.dropped++
          continue
        }
        const clipped = { ...range, last: Math.min(range.last, triangles - 1) }
        const part = buildPart(object, model.palettes, filaments, clipped, stats)
        parts.push({ ...transformPart(part, matrix), group })
      }
    }

    for (const component of object.components) {
      const partMetadata = bambuParts.get(`${id}/${component.objectid}`)
      if (partMetadata && !partMetadata.solid) {
        stats.dropped++
        continue
      }
      collect(
        resolvePath(component.path, path),
        component.objectid,
        matrix.clone().multiply(parseTransform(component.transform)),
        group,
        partMetadata || metadata,
        depth + 1
      )
    }
  }

  let { items } = root
  if (!items.length) {
    // Sem lista de montagem, valem os objetos que não são componentes de outro
    const used = new Set([...root.objects.values()].flatMap(({ components }) => components.map((c) => c.objectid)))
    items = [...root.objects.keys()].filter((id) => !used.has(id)).map((objectid) => ({ objectid }))
  }
  items.forEach((item, group) => {
    collect(resolvePath(item.path, rootPath), item.objectid, parseTransform(item.transform), group, null, 0)
  })

  const warnings = []
  if (stats.dropped) {
    warnings.push('Modificadores, volumes negativos e suportes do fatiador foram ignorados: furos feitos assim não aparecem.')
  }
  if (stats.brushed) warnings.push('A pintura feita com pincel no fatiador foi perdida em parte dos triângulos.')
  if (stats.missing) warnings.push('Algumas peças referenciadas no 3MF não foram encontradas.')
  if ([...models.values()].some((model) => model?.textured)) warnings.push('As texturas não são convertidas.')
  return { parts, unit: root.unit, up: 'z', warnings }
}

// ── Gravação ──

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>`
const RELATIONSHIPS = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>`

function escapeXml(text) {
  return text
    .replace(/[\0-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '')
    .replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
}

export function write3mf(parts, modelName) {
  const hasColors = parts.some((part) => part.color || part.colors)
  // Uma paleta única: é o tipo de cor que os fatiadores baseados no Bambu Studio importam
  const palette = new Map()
  const colorId = (r, g, b) => {
    const hex = linearToHex(r, g, b)
    if (!palette.has(hex)) palette.set(hex, palette.size)
    return palette.get(hex)
  }

  const objects = []
  const groups = new Map()
  let nextId = 2

  parts.forEach((part) => {
    const { index: canonical, arrays } = weld([part.positions])
    const positions = arrays[0]
    const vertices = []
    for (let i = 0; i < positions.length; i += 3) {
      const [x, y, z] = [positions[i], positions[i + 1], positions[i + 2]].map((v) => Number(v.toPrecision(9)))
      vertices.push(`<vertex x="${x}" y="${y}" z="${z}"/>`)
    }

    const partColor = hasColors ? colorId(...(part.color || DEFAULT_COLOR)) : 0
    const vertexColors = part.colors
      ? Array.from({ length: part.colors.length / 3 }, (_, v) =>
          colorId(part.colors[v * 3], part.colors[v * 3 + 1], part.colors[v * 3 + 2])
        )
      : null

    const triangles = []
    for (let i = 0; i < part.index.length; i += 3) {
      const corners = [part.index[i], part.index[i + 1], part.index[i + 2]]
      const [a, b, c] = corners.map((v) => canonical[v])
      if (a === b || b === c || a === c) continue // o 3MF não aceita triângulos degenerados
      let color = ''
      if (hasColors) {
        const [p1, p2, p3] = vertexColors ? corners.map((v) => vertexColors[v]) : [partColor, partColor, partColor]
        color = ` pid="1" p1="${p1}"${p1 === p2 && p2 === p3 ? '' : ` p2="${p2}" p3="${p3}"`}`
      }
      triangles.push(`<triangle v1="${a}" v2="${b}" v3="${c}"${color}/>`)
    }
    if (!triangles.length) return

    const id = nextId++
    const name = escapeXml(part.name)
    const property = hasColors ? ` pid="1" pindex="${partColor}"` : ''
    objects.push(
      `<object id="${id}" type="model" name="${name}"${property}><mesh><vertices>${vertices.join('')}</vertices><triangles>${triangles.join('')}</triangles></mesh></object>`
    )
    if (!groups.has(part.group)) groups.set(part.group, [])
    groups.get(part.group).push(id)
  })
  if (!objects.length) throw new ConversionError('O modelo não tem triângulos válidos para gravar em 3MF.')

  // Peças do mesmo grupo viram componentes de um só objeto, preservando a posição entre elas
  const groupName = (i) => escapeXml(groups.size > 1 ? `${modelName} ${i + 1}` : modelName)
  const items = [...groups.values()].map((ids, i) => {
    if (ids.length === 1) return `<item objectid="${ids[0]}"/>`
    const id = nextId++
    const components = ids.map((child) => `<component objectid="${child}"/>`).join('')
    objects.push(`<object id="${id}" type="model" name="${groupName(i)}"><components>${components}</components></object>`)
    return `<item objectid="${id}"/>`
  })

  const colors = hasColors
    ? `<m:colorgroup id="1">${[...palette.keys()].map((hex) => `<m:color color="${hex}"/>`).join('')}</m:colorgroup>`
    : ''
  const model = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="pt-BR" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:m="http://schemas.microsoft.com/3dmanufacturing/material/2015/02"><resources>${colors}${objects.join('')}</resources><build>${items.join('')}</build></model>`

  return zipSync(
    {
      '[Content_Types].xml': strToU8(CONTENT_TYPES),
      '_rels/.rels': strToU8(RELATIONSHIPS),
      '3D/3dmodel.model': strToU8(model),
    },
    { level: 6 }
  )
}
