import { serveOperations } from '../workerHost'
import { measureDocument } from './model'
import { formatOf, readDocument } from './readers'
import { writeDocument } from './writers'
import { renderPreview } from './writers/preview'

// Guarda só o último arquivo lido, para não acumular memória em lotes grandes
let cache = { key: null, doc: null }

async function load({ id, file, ext, options }) {
  const key = `${id}:${JSON.stringify(options)}`
  if (cache.key !== key) {
    cache = { key: null, doc: null }
    cache = { key, doc: await readDocument(file, ext, options) }
  }
  return cache.doc
}

const OPERATIONS = {
  async inspect(item) {
    const doc = await load(item)
    return { result: { ...measureDocument(doc), warnings: doc.warnings } }
  },

  async preview(item) {
    return { result: renderPreview(await load(item)) }
  },

  async convert(item, outputId) {
    // Juntar as linhas de um TXT é a única escolha que muda o próprio arquivo
    if (formatOf(item.ext) === outputId && item.options?.lines !== 'join') {
      // Lê já: o File é só uma referência, e o download falharia sem explicação se ele tiver mudado no disco
      const blob = new Blob([await item.file.arrayBuffer()], { type: item.file.type })
      return { result: { blob, warnings: ['O arquivo já estava neste formato e foi mantido como era.'] } }
    }
    const doc = await load(item)
    const { blob, warnings } = await writeDocument(doc, outputId, item.file.name.replace(/\.[^.]*$/, ''))
    return { result: { blob, warnings: [...doc.warnings, ...warnings] } }
  },
}

serveOperations(OPERATIONS, { tooLarge: 'O documento é grande demais para a memória do navegador.' })
