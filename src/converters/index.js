import document from './document/definition'
import model3d from './model3d/definition'

/*
 * Registro de conversores. Para aceitar um novo tipo de arquivo, crie uma pasta com um
 * `definition.js` no mesmo formato de `model3d/definition.js` e inclua-o nesta lista.
 *
 * definition = {
 *   id, label,
 *   icon: traçado (atributo `d`) de um ícone 24 × 24,
 *   inputs:  { [ext]: { label, options?: { [optionId]: valorPadrão } } },
 *   outputs: [{ id, label, ext, hint }],   // o mesmo `label` da entrada indica o mesmo formato
 *   note?: 'o que a conversão preserva',
 *   options?: { [optionId]: { label, choices: [[valor, rótulo]] } },
 *   unsupported?: { [ext]: 'orientação para o usuário' },
 *   createEngine: () => Promise<engine>,
 *   loadPreview?: () => import(...)   // componente com props { engine, item }
 * }
 * engine = {
 *   inspect(item) → { facts: string[], warnings: string[] },
 *   convert(item, outputId) → { blob, warnings: string[] },
 *   abort(itemId, operação?), dispose()   // operação: 'inspect' | 'convert'
 * }
 * As bibliotecas pesadas devem ficar atrás de createEngine/loadPreview (import dinâmico).
 */
export const CONVERTERS = [document, model3d]

export function getExtension(filename) {
  const dot = filename.lastIndexOf('.')
  return dot > 0 ? filename.slice(dot + 1).toLowerCase() : ''
}

export function findConverter(ext) {
  return CONVERTERS.find((converter) => Object.hasOwn(converter.inputs, ext)) || null
}

export function getUnsupportedHint(ext) {
  for (const { unsupported } of CONVERTERS) {
    if (unsupported && Object.hasOwn(unsupported, ext)) return unsupported[ext]
  }
  return null
}

/** Valor de `accept`. Os não suportados entram para que o seletor os mostre e a orientação apareça. */
export const acceptedExtensions = ({ inputs, unsupported }) =>
  Object.keys({ ...inputs, ...unsupported }).map((ext) => `.${ext}`).join(',')
