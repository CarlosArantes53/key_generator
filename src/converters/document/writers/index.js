import { cleanText } from '../model'

/*
 * Cada gravador exporta `write(doc, { title, warn }) → Promise<string | Uint8Array>`.
 *   doc: já passou por finishDocument (ver ../model.js); não pode ser alterado
 *   title: título do documento, ou o nome do arquivo quando ele não tem um
 *   warn(mensagem): registra o que o formato de saída não conseguiu levar
 */
const WRITERS = {
  pdf: { load: () => import('./pdf'), type: 'application/pdf' },
  docx: {
    load: () => import('./docx'),
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  },
  epub: { load: () => import('./epub'), type: 'application/epub+zip' },
  odt: { load: () => import('./odt'), type: 'application/vnd.oasis.opendocument.text' },
  rtf: { load: () => import('./rtf'), type: 'application/rtf' },
  html: { load: () => import('./html'), type: 'text/html;charset=utf-8' },
  md: { load: () => import('./markdown'), type: 'text/markdown;charset=utf-8' },
  txt: { load: () => import('./text'), type: 'text/plain;charset=utf-8' },
}

export async function writeDocument(doc, format, name) {
  const { load, type } = WRITERS[format]
  const { write } = await load()
  const warnings = new Set()
  const content = await write(doc, {
    title: doc.meta.title || cleanText(name).trim() || 'Documento',
    warn: (message) => warnings.add(message),
  })
  return { blob: new Blob([content], { type }), warnings: [...warnings] }
}
