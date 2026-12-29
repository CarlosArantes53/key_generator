import { BufferAttribute, BufferGeometry, Color, Matrix4, Mesh, MeshStandardMaterial, Scene } from 'three'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import { OBJExporter } from 'three/examples/jsm/exporters/OBJExporter.js'
import { PLYExporter } from 'three/examples/jsm/exporters/PLYExporter.js'
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js'
import { DEFAULT_COLOR, transformPart } from './geometry'
import { write3mf } from './threemf'

const isColored = (part) => Boolean(part.colors || part.color)

function toScene(parts, { bakeColors = false } = {}) {
  const scene = new Scene()
  const bake = bakeColors && parts.some(isColored)
  for (const part of parts) {
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(part.positions, 3))
    geometry.setIndex(new BufferAttribute(part.index, 1))
    if (part.normals) geometry.setAttribute('normal', new BufferAttribute(part.normals, 3))

    let { colors } = part
    if (!colors && bake) {
      const color = part.color || DEFAULT_COLOR
      colors = new Float32Array(part.positions.length)
      for (let i = 0; i < colors.length; i++) colors[i] = color[i % 3]
    }
    if (colors) geometry.setAttribute('color', new BufferAttribute(colors, 3))

    const material = new MeshStandardMaterial({
      metalness: 0,
      roughness: 0.8,
      vertexColors: Boolean(colors),
      color: colors || !part.color ? 0xffffff : new Color(...part.color),
    })
    const mesh = new Mesh(geometry, material)
    mesh.name = part.name.replace(/[\r\n]+/g, ' ')
    scene.add(mesh)
  }
  return scene
}

const WRITERS = {
  '3mf': write3mf,
  stl: (parts) => new STLExporter().parse(toScene(parts), { binary: true }),
  obj: (parts) => new OBJExporter().parse(toScene(parts, { bakeColors: true })),
  ply: (parts) =>
    new PLYExporter().parse(toScene(parts, { bakeColors: true }), null, { binary: true, littleEndian: true }),
  glb: (parts) => {
    // glTF exige metros com Y para cima
    const matrix = new Matrix4().makeRotationX(-Math.PI / 2).scale({ x: 0.001, y: 0.001, z: 0.001 })
    return new GLTFExporter().parseAsync(toScene(parts.map((part) => transformPart(part, matrix))), { binary: true })
  },
}

const MIME_TYPES = {
  '3mf': 'model/3mf',
  stl: 'model/stl',
  obj: 'model/obj',
  ply: 'application/octet-stream',
  glb: 'model/gltf-binary',
}

/** Recebe peças em milímetros com Z para cima. */
export async function writeModel(parts, format, modelName) {
  const warnings = []
  if (format === 'stl' && parts.some(isColored)) warnings.push('O STL não guarda cores.')
  if ((format === 'stl' || format === 'ply') && parts.length > 1) {
    warnings.push(`As ${parts.length} peças foram unidas em uma só malha, sem nomes.`)
  }
  const data = await WRITERS[format](parts, modelName)
  return { blob: new Blob([data], { type: MIME_TYPES[format] }), warnings }
}
