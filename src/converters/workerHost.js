import { ConversionError } from './errors'

function describeError(error, tooLarge) {
  if (error instanceof ConversionError) return error.message
  console.error(error)
  const message = error?.message || ''
  if (['NotReadableError', 'NotFoundError'].includes(error?.name)) {
    return 'Não foi possível ler o arquivo: ele foi alterado, movido ou apagado depois de entrar na lista. Remova-o e adicione de novo.'
  }
  if (/memory|allocation|invalid (string|array|typed array) length/i.test(message)) return tooLarge
  if (/dynamically imported module|importing a module script/i.test(message)) {
    return 'Não foi possível carregar uma parte do conversor. Verifique a conexão e recarregue a página.'
  }
  return 'Não foi possível converter este arquivo. Ele pode estar corrompido ou usar um recurso não suportado.'
}

/**
 * Lado do Web Worker de `createWorkerEngine`.
 * operations = { [nome]: async (item, ...args) => ({ result, transfer? }) }
 */
export function serveOperations(operations, { tooLarge }) {
  self.onmessage = async ({ data: { operation, args } }) => {
    try {
      const { result, transfer = [] } = await operations[operation](...args)
      self.postMessage({ result }, transfer)
    } catch (error) {
      self.postMessage({ error: describeError(error, tooLarge) })
    }
  }
}
