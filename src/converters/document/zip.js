import { strToU8, unzipSync, zipSync } from 'fflate'
import { ConversionError } from '../errors'

const MAX_UNZIPPED = 1.5e9

const isOle = (bytes) => bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0

/** Resolve um caminho interno ('../img/a.png') a partir do arquivo que o cita. */
export function resolvePath(from, path) {
  const parts = path.startsWith('/') ? [] : from.split('/').slice(0, -1)
  for (const part of path.split('/')) {
    if (part === '..') parts.pop()
    else if (part && part !== '.') parts.push(part)
  }
  return parts.join('/')
}

/** Abre DOCX, ODT ou EPUB. `label` aparece nas mensagens de erro. */
export function openZip(bytes, label) {
  if (isOle(bytes)) {
    throw new ConversionError(
      `O arquivo está protegido por senha ou é de um formato antigo. Abra-o, remova a senha e salve de novo como ${label}.`
    )
  }
  let entries
  let total = 0
  try {
    entries = unzipSync(bytes, {
      filter: ({ originalSize }) => {
        total += originalSize
        if (total > MAX_UNZIPPED) throw new ConversionError('O arquivo é grande demais para o navegador.')
        return true
      },
    })
  } catch (error) {
    if (error instanceof ConversionError || error instanceof RangeError) throw error // RangeError: faltou memória
    throw new ConversionError(`O arquivo ${label} está corrompido ou incompleto.`)
  }

  const files = new Map()
  const lowerCase = new Map()
  for (const [name, content] of Object.entries(entries)) {
    const path = name.replaceAll('\\', '/').replace(/^\/+/, '')
    files.set(path, content)
    lowerCase.set(path.toLowerCase(), content)
  }
  return {
    paths: [...files.keys()],
    /** Uint8Array do arquivo interno, ou null. */
    get: (path) => files.get(path) || lowerCase.get(path.toLowerCase()) || null,
  }
}

const STORED = /\.(png|jpe?g|gif|webp)$/i

/**
 * Monta o .zip a partir de { [caminho]: string | Uint8Array }, na ordem recebida.
 * `mimetype` vai sem compressão, como EPUB e ODT exigem.
 */
export function createZip(files) {
  const entries = {}
  for (const [path, content] of Object.entries(files)) {
    const data = typeof content === 'string' ? strToU8(content) : content
    entries[path] = [data, { level: path === 'mimetype' || STORED.test(path) ? 0 : 6 }]
  }
  return zipSync(entries)
}
