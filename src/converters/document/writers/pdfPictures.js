import { imageAs } from '../images'

const IMAGES_LEFT_OUT = 'Algumas imagens não puderam ser incluídas no PDF.'

/** O pdfmake para no primeiro SVG que não entende: cada um é testado sozinho antes. */
async function readSvg({ bytes, width, height }, createPdf) {
  const svg = new TextDecoder().decode(bytes)
  await createPdf({ content: [{ svg, width, height }] }).getBuffer()
  return { svg, width, height }
}

async function readRaster(image) {
  const accepted = await imageAs(image, ['image/png', 'image/jpeg'])
  if (!accepted) return null
  // Confere se os dados abrem mesmo, e o tamanho já com a rotação que a câmera anotou na foto
  const bitmap = await createImageBitmap(new Blob([accepted.bytes], { type: accepted.type }))
  const { width, height } = bitmap
  bitmap.close()
  return { bytes: accepted.bytes, width, height }
}

/**
 * Imagens do documento prontas para o pdfmake: { [id]: { bytes, width, height } ou { svg, width, height } }.
 * As que não abrem ficam de fora, com aviso.
 */
export async function preparePictures(images, createPdf, warn) {
  const pictures = {}
  for (const [id, image] of Object.entries(images)) {
    try {
      const picture = await (image.type === 'image/svg+xml' ? readSvg(image, createPdf) : readRaster(image))
      if (picture) pictures[id] = picture
    } catch {
      // Arquivo danificado: o aviso abaixo basta
    }
    if (!pictures[id]) warn(IMAGES_LEFT_OUT)
  }
  return pictures
}
