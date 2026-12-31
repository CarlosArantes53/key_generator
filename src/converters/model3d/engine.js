import { formatCount } from '../format'
import { createWorkerEngine } from '../workerEngine'

const sizeFormat = new Intl.NumberFormat('pt-BR', { maximumSignificantDigits: 4 })

export const createEngine = () =>
  createWorkerEngine({
    createWorker: () => new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }),
    describe({ triangles, parts, size, warnings }, item) {
      const facts = [
        `${size.map((v) => sizeFormat.format(v)).join(' × ')} mm`,
        formatCount(triangles, 'triângulo', 'triângulos'),
      ]
      if (parts > 1) facts.push(formatCount(parts, 'peça', 'peças'))
      const longest = Math.max(...size)
      const suspicious = item.options.unit && (longest < 1 || longest > 5000)
      return {
        facts,
        warnings: suspicious ? [...warnings, 'Tamanho incomum: confira a unidade de origem.'] : warnings,
      }
    },
  })
