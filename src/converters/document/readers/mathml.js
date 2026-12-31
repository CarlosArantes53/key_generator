import { DomUtils } from 'htmlparser2'

/* Fórmulas do MathML em uma linha de texto, como no leitor de DOCX: (a+b)/2, √x, x² com a marca `sup`. */

const SCRIPTS = {
  msup: ['sup'], msub: ['sub'], msubsup: ['sub', 'sup'], mover: ['sup'], munder: ['sub'], munderover: ['sub', 'sup'],
}
const isTerm = (node) => /^[\p{L}\p{N}.,\s]*$/u.test(DomUtils.textContent(node))
const isOperator = ({ name }) => /(^|:)mo$/.test(name)

/** Escreve a fórmula com `write(texto, marcas)`; `marks` são as do texto em volta. */
export function readFormula(node, write, marks) {
  if (node.type === 'text') {
    const text = /(^|:)mtext$/.test(node.parent.name) ? node.data : node.data.trim()
    if (text) write(text, marks)
    return
  }
  const name = node.name?.replace(/^.*:/, '')
  // A anotação repete a fórmula em TeX
  if (!name || name.startsWith('annotation') || name === 'mphantom') return

  const parts = node.children.filter((child) => child.name)
  const read = (part, own = marks) => part && readFormula(part, write, own)
  const readAll = (items) => items.forEach((item) => read(item))
  const joined = (items, separator) =>
    items.forEach((item, i) => {
      if (i) write(separator, marks)
      read(item)
    })
  /** Entre parênteses quando não é um termo só. */
  const grouped = (items) => {
    const isSingle = items.every(isTerm)
    if (!isSingle) write('(', marks)
    readAll(items)
    if (!isSingle) write(')', marks)
  }
  const script = (part, mark) => {
    if (!part) return
    if (marks.sup || marks.sub) {
      write(mark === 'sup' ? '^' : '_', marks) // expoente de expoente não tem marca própria
      grouped([part])
    } else {
      read(part, { ...marks, [mark]: true })
    }
  }

  if (name === 'mfrac') {
    grouped(parts.slice(0, 1))
    write('/', marks)
    grouped(parts.slice(1))
  } else if (name === 'msqrt') {
    write('√', marks)
    grouped(parts)
  } else if (name === 'mroot') {
    script(parts[1], 'sup')
    write('√', marks)
    grouped(parts.slice(0, 1))
  } else if (name === 'mover' && isOperator(parts[1] || {})) {
    readAll(parts) // acento, como em x̄
  } else if (SCRIPTS[name]) {
    read(parts[0])
    SCRIPTS[name].forEach((mark, i) => script(parts[i + 1], mark))
  } else if (name === 'mfenced') {
    write(node.attribs.open ?? '(', marks)
    joined(parts, node.attribs.separators?.trim()[0] ?? ',')
    write(node.attribs.close ?? ')', marks)
  } else if (name === 'mtable') {
    joined(parts, '; ')
  } else if (name === 'mtr') {
    joined(parts, ', ')
  } else {
    for (const child of node.children) readFormula(child, write, marks)
  }
}
