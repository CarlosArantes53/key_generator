import { LoadingManager, Matrix4, Vector3 } from 'three'
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { ConversionError } from '../errors'
import { DEFAULT_COLOR, fromSoup, mergeParts, transformPart, validate } from './geometry'
import { readObj } from './obj'
import { readPly } from './ply'
import { read3mf } from './threemf'

const TEXTURE_WARNING = 'As texturas não são convertidas, só as cores sólidas e por vértice.'

/** Copia um atributo para Float32 com 3 componentes, resolvendo intercalação e normalização. */
function toFloat3(attribute) {
  const out = new Float32Array(attribute.count * 3)
  for (let i = 0; i < attribute.count; i++) {
    out[i * 3] = attribute.getX(i)
    out[i * 3 + 1] = attribute.getY(i)
    out[i * 3 + 2] = attribute.getZ(i)
  }
  return out
}

function readStl(buffer) {
  const geometry = new STLLoader().parse(buffer)
  const { position, color } = geometry.attributes
  if (!position?.count) throw new ConversionError('O arquivo STL está vazio ou corrompido.')
  return {
    parts: [fromSoup('', position.array, null, color ? toFloat3(color) : null)],
    unit: 'mm',
    up: 'z',
    warnings: [],
  }
}

function meshToPart(mesh) {
  const { geometry } = mesh
  const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material
  const { position, normal } = geometry.attributes
  if (!position) return null

  // Poses e morph targets são aplicados como estão no quadro inicial
  const deformed = mesh.isSkinnedMesh || Boolean(mesh.morphTargetInfluences?.some(Boolean))
  let positions
  if (deformed) {
    const vertex = new Vector3()
    positions = new Float32Array(position.count * 3)
    for (let i = 0; i < position.count; i++) mesh.getVertexPosition(i, vertex).toArray(positions, i * 3)
  } else {
    positions = toFloat3(position)
  }

  const color = material?.color ? material.color.toArray() : null
  let colors = null
  if (material?.vertexColors && geometry.attributes.color) {
    colors = toFloat3(geometry.attributes.color)
    if (color) for (let i = 0; i < colors.length; i++) colors[i] *= color[i % 3]
  }
  const index = geometry.index
    ? Uint32Array.from(geometry.index.array)
    : Uint32Array.from({ length: position.count }, (_, i) => i)

  return {
    name: mesh.userData.name || mesh.name,
    positions,
    normals: normal && !deformed ? toFloat3(normal) : null,
    colors,
    color: colors ? null : color,
    index: index.subarray(0, index.length - (index.length % 3)),
    group: 0,
  }
}

async function readGltf(buffer) {
  // Nada pode sair da página: só recursos embutidos no próprio arquivo são aceitos
  const manager = new LoadingManager()
  const draco = new DRACOLoader(manager)
  const loader = new GLTFLoader(manager).setDRACOLoader(draco).setMeshoptDecoder(MeshoptDecoder)
  const warnings = []
  loader.register((parser) => {
    if (parser.json.buffers?.some(({ uri }) => uri && !uri.startsWith('data:'))) {
      throw new ConversionError('Este GLTF depende de arquivos externos. Exporte como GLB, que reúne tudo em um só.')
    }
    if (parser.json.textures?.length) warnings.push(TEXTURE_WARNING)
    if (parser.json.animations?.length) warnings.push('As animações não são convertidas.')
    parser.assignTexture = () => Promise.resolve(null)
    return { name: 'devswiss-ignore-textures' }
  })

  let scene
  let parser
  try {
    ;({ scene, parser } = await loader.parseAsync(buffer, ''))
  } finally {
    draco.dispose()
  }

  scene.updateMatrixWorld(true)
  // O carregador separa a malha por material. As metades são abertas e o fatiador as recusa,
  // então elas voltam a ser uma peça só, com a cor guardada em cada região
  const surfaces = new Map()
  const add = (key, part) => surfaces.set(key, [...(surfaces.get(key) || []), part])
  scene.traverse((child) => {
    if (!child.isMesh) return
    const part = meshToPart(child)
    if (!part) return
    const { meshes } = parser.associations.get(child) || {}
    const isRegion = parser.json.meshes?.[meshes]?.primitives.length > 1
    const owner = isRegion ? child.parent : child
    part.name = owner.userData.name || owner.name || part.name
    if (!child.isInstancedMesh) {
      add(owner.uuid, transformPart(part, child.matrixWorld))
      return
    }
    for (let i = 0; i < child.count; i++) {
      const matrix = new Matrix4()
      child.getMatrixAt(i, matrix)
      add(`${owner.uuid}:${i}`, transformPart(part, matrix.premultiply(child.matrixWorld)))
    }
  })
  const parts = [...surfaces.values()].map(mergeParts)
  // Branco é o padrão do glTF: um modelo todo branco é um modelo sem cor definida
  if (parts.every(({ color }) => color?.every((v) => v === 1))) {
    for (const part of parts) part.color = null
  }
  return { parts, unit: 'm', up: 'y', warnings }
}

const TESSELLATION = {
  draft: { linearDeflection: 0.005, angularDeflection: 0.8 },
  standard: { linearDeflection: 0.001, angularDeflection: 0.5 },
  fine: { linearDeflection: 0.0002, angularDeflection: 0.2 },
}

let occtPromise = null

async function loadOcct() {
  const [{ default: init }, { default: wasmUrl }] = await Promise.all([
    import('occt-import-js'),
    import('occt-import-js/dist/occt-import-js.wasm?url'),
  ])
  return init({ locateFile: () => wasmUrl })
}

function getOcct() {
  occtPromise ??= loadOcct().catch((error) => {
    console.error(error)
    occtPromise = null
    throw new ConversionError('Não foi possível baixar o leitor de STEP e IGES. Verifique a conexão e tente de novo.')
  })
  return occtPromise
}

async function readCad(buffer, format, quality) {
  const occt = await getOcct()
  let result
  try {
    const read = format === 'iges' ? occt.ReadIgesFile : occt.ReadStepFile
    result = read(new Uint8Array(buffer), {
      linearUnit: 'millimeter',
      linearDeflectionType: 'bounding_box_ratio',
      ...(TESSELLATION[quality] || TESSELLATION.standard),
    })
  } catch (error) {
    occtPromise = null // depois de uma falha do WebAssembly a instância não é confiável
    throw error
  }
  if (!result.success) {
    throw new ConversionError(`O arquivo ${format.toUpperCase()} não pôde ser lido. Ele pode estar corrompido.`)
  }

  const parts = result.meshes.map((mesh) => {
    const positions = Float32Array.from(mesh.attributes.position.array)
    const index = Uint32Array.from(mesh.index.array)
    // O OpenCascade já entrega RGB linear. No IGES, preto é o valor de quem não definiu cor
    const undefinedColor = !mesh.color || (format === 'iges' && mesh.color.every((v) => v === 0))
    const base = undefinedColor ? null : mesh.color
    let colors = null
    if (mesh.brep_faces?.some((face) => face.color)) {
      colors = new Float32Array(positions.length)
      for (let i = 0; i < colors.length; i++) colors[i] = (base || DEFAULT_COLOR)[i % 3]
      for (const face of mesh.brep_faces) {
        if (!face.color) continue
        // Cada face tem vértices próprios, então colorir por vértice não mancha as vizinhas
        for (let i = face.first * 3; i < (face.last + 1) * 3; i++) colors.set(face.color, index[i] * 3)
      }
    }
    return {
      // Nome que o OpenCascade grava quando o autor não deu nenhum
      name: /^Open CASCADE STEP translator/.test(mesh.name) ? '' : mesh.name || '',
      positions,
      normals: mesh.attributes.normal ? Float32Array.from(mesh.attributes.normal.array) : null,
      colors,
      color: colors ? null : base,
      index,
      group: 0,
    }
  })
  return { parts, unit: 'mm', up: 'z', warnings: [] }
}

const READERS = {
  stl: readStl,
  obj: readObj,
  ply: readPly,
  '3mf': (buffer) => read3mf(new Uint8Array(buffer)),
  glb: readGltf,
  gltf: readGltf,
  step: (buffer, { quality }) => readCad(buffer, 'step', quality),
  stp: (buffer, { quality }) => readCad(buffer, 'step', quality),
  iges: (buffer, { quality }) => readCad(buffer, 'iges', quality),
  igs: (buffer, { quality }) => readCad(buffer, 'iges', quality),
}

export async function readModel(file, ext, options) {
  const doc = validate(await READERS[ext](await file.arrayBuffer(), options))
  // Peças sem nome aparecem no fatiador com o nome do arquivo
  const basename = file.name.replace(/\.[^.]*$/, '')
  doc.parts.forEach((part, i) => {
    part.name ||= doc.parts.length > 1 ? `${basename} ${i + 1}` : basename
  })
  return doc
}
