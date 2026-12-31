import { ConversionError } from '../../errors'
import './pdfCompat'

// Endereços dos dados auxiliares do pdf.js, publicados junto com o site e baixados só se o PDF pedir.
// `no-inline` evita que os pequenos virem base64 dentro do código.
const urls = (modules) =>
  new Map(Object.entries(modules).map(([path, url]) => [path.slice(path.lastIndexOf('/') + 1), url]))

const DATA_FILES = {
  cMapUrl: urls(
    import.meta.glob('/node_modules/pdfjs-dist/cmaps/*.bcmap', { query: '?url&no-inline', import: 'default', eager: true })
  ),
  standardFontDataUrl: urls(
    import.meta.glob('/node_modules/pdfjs-dist/standard_fonts/*.{pfb,ttf}', { query: '?url&no-inline', import: 'default', eager: true })
  ),
  wasmUrl: urls(
    import.meta.glob('/node_modules/pdfjs-dist/wasm/{jbig2,openjpeg}.wasm', { query: '?url&no-inline', import: 'default', eager: true })
  ),
}

class DataFactory {
  async fetch({ kind, filename }) {
    const response = await fetch(DATA_FILES[kind].get(filename))
    if (!response.ok) throw new Error(`${filename}: ${response.status}`)
    return new Uint8Array(await response.arrayBuffer())
  }
}

class CanvasFactory {
  create(width, height) {
    const canvas = new OffscreenCanvas(width, height)
    return { canvas, context: canvas.getContext('2d', { willReadFrequently: true }) }
  }

  reset({ canvas }, width, height) {
    canvas.width = width
    canvas.height = height
  }

  destroy(entry) {
    entry.canvas.width = entry.canvas.height = 0
    entry.canvas = entry.context = null
  }

  getNoAlphaContext(canvas) {
    return canvas.getContext('2d', { alpha: false, willReadFrequently: true })
  }
}

let library = null

/**
 * Carrega o pdf.js para rodar inteiro nesta thread, que já é um worker: encerrar o worker cancela tudo.
 * A versão "legacy" é a que funciona fora dos navegadores mais novos: a outra exige recursos de 2026.
 */
async function loadLibrary() {
  // Ao ser importado em um worker, o módulo assume as mensagens dele, que são da conversão.
  // Ele só não faz isso onde existe `window`.
  const isWorker = typeof window === 'undefined'
  if (isWorker) globalThis.window = globalThis
  try {
    await import('pdfjs-dist/legacy/build/pdf.worker.mjs')
  } finally {
    if (isWorker) delete globalThis.window
  }
  return import('pdfjs-dist/legacy/build/pdf.mjs')
}

export const CORRUPTED = 'Não foi possível abrir este PDF: o arquivo está corrompido ou incompleto.'

const OPEN_ERRORS = {
  PasswordException: 'Este PDF está protegido por senha. Abra-o com a senha, salve uma cópia sem proteção e converta a cópia.',
  InvalidPDFException: CORRUPTED,
  UnknownErrorException: CORRUPTED,
}

/** Abre o PDF: { pdfjs, pdf }. */
export async function openPdf(bytes) {
  library ??= loadLibrary().catch((error) => {
    library = null
    throw error
  })
  const pdfjs = await library
  const task = pdfjs.getDocument({
    data: bytes.slice(), // o pdf.js fica com o buffer que recebe
    verbosity: pdfjs.VerbosityLevel.ERRORS,
    BinaryDataFactory: DataFactory,
    CanvasFactory,
    useWorkerFetch: false,
    // Sem `document` não há como registrar fontes: as letras são desenhadas como curvas
    disableFontFace: true,
    fontExtraProperties: true,
  })
  try {
    return { pdfjs, pdf: await task.promise }
  } catch (error) {
    if (OPEN_ERRORS[error.name]) throw new ConversionError(OPEN_ERRORS[error.name])
    throw error
  }
}
