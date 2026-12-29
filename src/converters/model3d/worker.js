import { ConversionError, measure, toMillimetersZUp } from './geometry'
import { readModel } from './readers'
import { writeModel } from './writers'

// Guarda só o último arquivo lido, para não acumular memória em lotes grandes
let cache = { key: null, doc: null }

async function load({ id, file, ext, options }) {
  const key = `${id}:${options.quality || ''}`
  if (cache.key !== key) {
    cache = { key: null, doc: null }
    cache = { key, doc: await readModel(file, ext, options) }
  }
  return { parts: toMillimetersZUp(cache.doc, options), warnings: cache.doc.warnings }
}

const OPERATIONS = {
  async inspect(item) {
    const { parts, warnings } = await load(item)
    return { result: { ...measure(parts), warnings } }
  },

  async preview(item) {
    const { parts } = await load(item)
    // Cópias, porque os buffers são transferidos e o cache continua em uso
    const result = parts.map((part) => ({
      positions: part.positions.slice(),
      index: part.index.slice(),
      colors: part.colors?.slice() || null,
      color: part.color,
    }))
    const transfer = result.flatMap(({ positions, index, colors }) =>
      [positions, index, colors].filter(Boolean).map((array) => array.buffer)
    )
    return { result, transfer }
  },

  async convert(item, outputId) {
    const { parts, warnings } = await load(item)
    const output = await writeModel(parts, outputId, item.file.name.replace(/\.[^.]*$/, ''))
    return { result: { blob: output.blob, warnings: [...warnings, ...output.warnings] } }
  },
}

function describeError(error) {
  if (error instanceof ConversionError) return error.message
  console.error(error)
  if (/memory|allocation|invalid (string|array|typed array) length/i.test(error?.message || '')) {
    return 'O modelo é grande demais para a memória do navegador.'
  }
  return 'Não foi possível converter este arquivo. Ele pode estar corrompido ou usar um recurso não suportado.'
}

self.onmessage = async ({ data: { operation, args } }) => {
  try {
    const { result, transfer = [] } = await OPERATIONS[operation](...args)
    self.postMessage({ result }, transfer)
  } catch (error) {
    self.postMessage({ error: describeError(error) })
  }
}
