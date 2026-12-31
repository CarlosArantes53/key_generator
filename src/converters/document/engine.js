import { formatCount } from '../format'
import { createWorkerEngine } from '../workerEngine'

export const createEngine = () =>
  createWorkerEngine({
    createWorker: () => new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }),
    describe({ pages, words, images, tables, warnings }) {
      const facts = []
      if (pages) facts.push(formatCount(pages, 'página', 'páginas'))
      if (words) facts.push(formatCount(words, 'palavra', 'palavras'))
      if (images) facts.push(formatCount(images, 'imagem', 'imagens'))
      if (tables) facts.push(formatCount(tables, 'tabela', 'tabelas'))
      return { facts, warnings }
    },
  })
