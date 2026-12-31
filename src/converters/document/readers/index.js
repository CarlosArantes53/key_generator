import { ConversionError } from '../../errors'
import { decodeText, peekAscii } from '../encoding'
import { finishDocument } from '../model'

const EXTENSIONS = { htm: 'html', xhtml: 'html', markdown: 'md', text: 'txt' }

/** Formato de um arquivo pela extensão, com o mesmo id usado nas saídas. */
export const formatOf = (ext) => EXTENSIONS[ext] || ext

/* Cada leitor exporta `read(bytes, options) → Promise<doc>`, no modelo descrito em ../model.js. */
const READERS = {
  pdf: () => import('./pdf'),
  docx: () => import('./docx'),
  odt: () => import('./odt'),
  epub: () => import('./epub'),
  rtf: () => import('./rtf'),
  html: () => import('./html'),
  md: () => import('./markdown'),
  txt: () => import('./text'),
}

const SIGNATURES = {
  pdf: /^%PDF-/,
  rtf: /^\{\\rtf/,
  epub: /^PK\x03\x04.{26}mimetypeapplication\/epub\+zip/s,
  odt: /^PK\x03\x04.{26}mimetypeapplication\/vnd\.oasis\.opendocument\.text/s,
  docx: /^PK\x03\x04.*word\/document\d*\.xml/s, // o índice, no fim do .zip, tem os nomes de todos os arquivos
}

/** Um arquivo com a extensão trocada viraria uma página de símbolos, ou pareceria corrompido. */
function assertFormat(bytes, ext) {
  const format = formatOf(ext)
  const sample = peekAscii(bytes, 1000) + peekAscii(bytes.subarray(-0x10000), 0x10000)
  const real = Object.keys(SIGNATURES).find((id) => SIGNATURES[id].test(sample))
  if (real && real !== format) {
    throw new ConversionError(
      `O conteúdo deste arquivo é ${real.toUpperCase()}, e não ${format.toUpperCase()}. Troque a extensão do nome para .${real} e adicione-o de novo.`
    )
  }
  if (!['html', 'md', 'txt'].includes(format)) return
  const text = decodeText(bytes.subarray(0, 4000))
  const controls = text.match(/[\0-\x08\x0e-\x1a\x1c-\x1f]/g)?.length || 0
  if (controls > text.length / 20) {
    throw new ConversionError(
      'Este arquivo não é de texto, apesar da extensão. Abra-o no programa em que foi criado e salve como DOCX ou PDF.'
    )
  }
}

export async function readDocument(file, ext, options) {
  if (!file.size) throw new ConversionError('O arquivo está vazio ou foi apagado do lugar em que estava.')
  const bytes = new Uint8Array(await file.arrayBuffer())
  assertFormat(bytes, ext)
  const { read } = await READERS[formatOf(ext)]()
  const doc = finishDocument(await read(bytes, options))
  if (!doc.blocks.length) throw new ConversionError('Não encontramos texto nem imagens neste arquivo.')
  return doc
}
