import { addImage, sniffImage } from '../images'
import { attr, child, children, parseXml, textOf } from '../xml'
import { resolvePath } from '../zip'

const LINKED_IMAGES = 'Algumas imagens são só um atalho para outro arquivo, não estão dentro do documento, e ficaram de fora.'

const WRAPPERS = new Set(['w:ins', 'w:moveTo', 'w:smartTag', 'w:customXml', 'w:sdtContent', 'w:dir', 'w:bdo'])

/** Caixa de seleção no meio do texto. Em volta de uma célula ou parágrafo, o controle é só moldura. */
const isInlineCheckbox = (sdt) =>
  Boolean(child(child(sdt, 'w:sdtPr'), 'w14:checkbox') && child(child(sdt, 'w:sdtContent'), 'w:r'))

/** Filhos que valem, sem as molduras (revisões aceitas, controles de conteúdo, etiquetas) em volta. */
export const contents = (element) =>
  children(element).flatMap((node) => {
    if (WRAPPERS.has(node.name)) return contents(node)
    if (node.name === 'w:sdt' && !isInlineCheckbox(node)) return contents(child(node, 'w:sdtContent'))
    if (node.name === 'mc:AlternateContent') return contents(chooseAlternate(node))
    return [node]
  })

const USABLE = new Set(['a:blip', 'v:imagedata', 'w:txbxContent', 'w:t'])

const isUsable = (node) => children(node).some((next) => USABLE.has(next.name) || isUsable(next))

/** Das versões do mesmo objeto, a primeira que tem imagem ou texto. */
function chooseAlternate(element) {
  const versions = [...children(element, 'mc:Choice'), ...children(element, 'mc:Fallback')]
  return versions.find(isUsable) || versions[0]
}

/** Uma parte do pacote (documento, notas) com as relações que valem dentro dela. */
export class Part {
  fields = [] // campos abertos (w:fldChar), que podem atravessar parágrafos

  constructor(shared, path) {
    this.shared = shared
    this.path = path
    this.root = parseXml(shared.zip.get(path))
    this.relations = readRelations(shared.zip, path)
  }

  /** Outra parte citada por esta, pelo final do tipo da relação ('/styles'), que varia entre edições. */
  related(type) {
    const relation = [...this.relations.values()].find((next) => next.type.endsWith(`/${type}`) && !next.isExternal)
    return relation ? new Part(this.shared, this.#locate(relation.target)) : null
  }

  #locate(target) {
    const path = resolvePath(this.path, target)
    if (this.shared.zip.get(path)) return path
    try {
      return decodeURIComponent(path)
    } catch {
      return path
    }
  }

  bytes(id) {
    const relation = this.relations.get(id)
    return relation && !relation.isExternal ? this.shared.zip.get(this.#locate(relation.target)) : null
  }

  /** Destino de um w:hyperlink. */
  link(element) {
    const target = this.relations.get(attr(element, 'r:id'))?.target || ''
    const anchor = attr(element, 'w:anchor')
    return joinLink(target, anchor)
  }

  /**
   * Guarda a primeira imagem que o navegador abre entre as versões citadas e devolve o id, ou null.
   * `edits` são os ajustes feitos no Word: { crop: [esquerda, topo, direita, base], turns }
   */
  image(ids, edits = null) {
    const { images, doc, pendingEdits } = this.shared
    const relations = ids.map((id) => this.relations.get(id)).filter(Boolean)
    if (!relations.length) return null
    const key = JSON.stringify([relations.map(({ target }) => resolvePath(this.path, target)), edits])
    if (images.has(key)) return images.get(key)

    const versions = ids.map((id) => this.bytes(id)).filter(Boolean)
    const bytes = versions.find(sniffImage) || versions[0]
    if (!bytes) doc.warnings.push(LINKED_IMAGES)
    const image = bytes ? addImage(doc, bytes) : null
    images.set(key, image)
    if (image && edits) pendingEdits.push({ image, ...edits })
    return image
  }
}

export function joinLink(target, anchor) {
  const url = /^www\./i.test(target) ? `http://${target}` : target
  if (!anchor) return url || null
  return url.includes('#') ? url : `${url}#${anchor}`
}

function readRelations(zip, path) {
  const name = path.split('/').at(-1)
  const root = parseXml(zip.get(resolvePath(path, `_rels/${name}.rels`)))
  return new Map(
    children(root, 'Relationship').map((element) => [
      attr(element, 'Id'),
      {
        type: attr(element, 'Type') || '',
        target: attr(element, 'Target') || '',
        isExternal: attr(element, 'TargetMode') === 'External',
      },
    ])
  )
}

/** Caminho do texto principal, que nem sempre é word/document.xml. */
export function findMainPath(zip) {
  const relation = [...readRelations(zip, '').values()].find(({ type }) => type.endsWith('/officeDocument'))
  return [relation && resolvePath('', relation.target), 'word/document.xml'].find((path) => path && zip.get(path))
}

export function readMetadata(shared) {
  const root = new Part(shared, '')
  const core = root.related('core-properties')?.root
  const app = root.related('extended-properties')?.root
  const value = (element, name) => textOf(child(element, name))
  // Geradores que não paginam deixam no arquivo a contagem do modelo que copiaram, com zero palavras
  const pages = Number(value(app, 'Words')) > 0 ? Number(value(app, 'Pages')) : 0
  return {
    title: value(core, 'dc:title'),
    author: value(core, 'dc:creator'),
    language: value(core, 'dc:language'),
    pageCount: pages || null,
  }
}

/** Refaz na própria imagem o corte e o giro que o Word aplica só na hora de mostrar. */
export async function applyEdits(image, { crop, turns }) {
  if (typeof OffscreenCanvas === 'undefined') return image
  let bitmap
  try {
    bitmap = await createImageBitmap(new Blob([image.bytes], { type: image.type }), { imageOrientation: 'none' })
  } catch {
    return image // SVG, ou imagem danificada: fica como está
  }
  const [left, top, right, bottom] = crop
  const width = Math.max(1, Math.round(bitmap.width * (1 - left - right)))
  const height = Math.max(1, Math.round(bitmap.height * (1 - top - bottom)))
  const isSideways = turns % 2 === 1
  const canvas = new OffscreenCanvas(isSideways ? height : width, isSideways ? width : height)
  const pen = canvas.getContext('2d')
  pen.translate(canvas.width / 2, canvas.height / 2)
  pen.rotate((turns * Math.PI) / 2)
  pen.drawImage(bitmap, -width / 2 - bitmap.width * left, -height / 2 - bitmap.height * top)
  bitmap.close()
  const type = image.type === 'image/jpeg' ? 'image/jpeg' : 'image/png'
  const blob = await canvas.convertToBlob({ type, quality: 0.92 })
  return { bytes: new Uint8Array(await blob.arrayBuffer()), type, width: canvas.width, height: canvas.height }
}
