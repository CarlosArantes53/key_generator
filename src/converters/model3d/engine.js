const numberFormat = new Intl.NumberFormat('pt-BR')
const sizeFormat = new Intl.NumberFormat('pt-BR', { maximumSignificantDigits: 4 })

const plural = (count, one, many) => `${numberFormat.format(count)} ${count === 1 ? one : many}`

/** Fila de um Web Worker: um trabalho por vez, com cancelamento por item. */
export function createEngine() {
  let worker = null
  let active = null
  const queue = []

  const finish = (settle, value) => {
    const job = active
    active = null
    job?.[settle](value)
    pump()
  }

  const stopWorker = () => {
    worker?.terminate()
    worker = null
  }

  const startWorker = () => {
    let loaded = false
    worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }) => {
      loaded = true
      if (data.error) finish('reject', new Error(data.error))
      else finish('resolve', data.result)
    }
    worker.onerror = (event) => {
      event.preventDefault()
      stopWorker()
      finish(
        'reject',
        new Error(
          loaded
            ? 'A conversão foi interrompida. O arquivo pode ser grande demais para o navegador.'
            : 'Não foi possível carregar o conversor. Verifique a conexão e recarregue a página.'
        )
      )
    }
  }

  function pump() {
    if (active || !queue.length) return
    active = queue.shift()
    if (!worker) startWorker()
    worker.postMessage({ operation: active.operation, args: active.args })
  }

  const run = (operation, item, ...args) =>
    new Promise((resolve, reject) => {
      const { id, file, ext, options } = item
      const job = { itemId: id, operation, args: [{ id, file, ext, options }, ...args], resolve, reject }
      if (operation === 'preview') {
        // É o que o usuário está olhando: passa na frente e substitui a que ainda esperava
        const waiting = queue.findIndex((other) => other.operation === 'preview')
        if (waiting >= 0) queue.splice(waiting, 1)
        queue.unshift(job)
      } else {
        queue.push(job)
      }
      pump()
    })

  return {
    async inspect(item) {
      const { triangles, parts, size, warnings } = await run('inspect', item)
      const facts = [
        `${size.map((v) => sizeFormat.format(v)).join(' × ')} mm`,
        plural(triangles, 'triângulo', 'triângulos'),
      ]
      if (parts > 1) facts.push(plural(parts, 'peça', 'peças'))
      const longest = Math.max(...size)
      const suspicious = item.options.unit && (longest < 1 || longest > 5000)
      return {
        facts,
        warnings: suspicious ? [...warnings, 'Tamanho incomum: confira a unidade de origem.'] : warnings,
      }
    },
    convert: (item, outputId) => run('convert', item, outputId),
    preview: (item) => run('preview', item),
    /**
     * Descarta os trabalhos do item, ou só os de uma operação.
     * As promessas pendentes deles nunca são resolvidas.
     */
    abort(itemId, operation) {
      const matches = (job) => job.itemId === itemId && (!operation || job.operation === operation)
      for (let i = queue.length - 1; i >= 0; i--) {
        if (matches(queue[i])) queue.splice(i, 1)
      }
      if (active && matches(active)) {
        stopWorker()
        active = null
        pump()
      }
    },
    dispose() {
      queue.length = 0
      active = null
      stopWorker()
    },
  }
}
