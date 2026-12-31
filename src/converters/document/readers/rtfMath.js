import { plainText } from '../model'

/* Fórmulas do Word em uma linha de texto, como no leitor de DOCX: (a+b)/2, √x, [x+y]. */

const skip = (reader) => reader.skipGroup()

/** Lê o grupo e o põe depois de `before`, entre parênteses quando não é um termo só. */
const term = (before) => (reader) => {
  const { story } = reader
  const { sup, sub } = reader.state.chars
  const outer = story.inlines
  const glue = (text) => ({ type: 'text', text, ...(sup && { sup }), ...(sub && { sub }) })
  story.inlines = []
  reader.state.mode = null
  reader.state.onClose = () => {
    const inner = story.inlines
    story.inlines = outer
    if (!inner.length) return
    if (/^[\p{L}\p{N}.,]*$/u.test(plainText(inner))) outer.push(glue(before), ...inner)
    else outer.push(glue(`${before}(`), ...inner, glue(')'))
  }
}

const script = (mark, sign) => (reader) => {
  const { sup, sub } = reader.state.chars
  if (sup || sub) return term(sign)(reader) // expoente de expoente não tem marca própria
  reader.state.mode = null
  reader.setChars({ [mark]: true })
}

/** Grupo de vários termos: o que vem antes do primeiro, entre eles e depois do último. */
const sequence = (next, separator, end) => (reader) => {
  const marks = { next, separator, end }
  Object.assign(reader.state, { mode: 'sequence', marks, onClose: () => reader.write(marks.end) })
}

function writeNext(reader) {
  const { marks } = reader.state
  reader.write(marks.next)
  marks.next = marks.separator
}

const captureMark = (name) => (reader) => {
  const { marks } = reader.state
  reader.capture((text) => (marks[name] = text))
}

export const MATH_WORDS = {
  mnum: term(''),
  mden: term('/'),
  msup: script('sup', '^'),
  mdeg: script('sup', '^'),
  msub: script('sub', '_'),
  mlim: script('sub', '_'),
  mrad: (reader) => (reader.state.mode = 'root'),
  md: sequence('(', '|', ')'),
  macc: sequence('', '', '\u0302'),
  mfunc: sequence(' ', '', ''),
  mnary: sequence(' ', '', ''),
  meqArr: sequence('', '; ', ''),
  mm: sequence('', '; ', ''),
  mfName: (reader) => (reader.state.mode = null),
  mnaryPr(reader) {
    const { written } = reader
    reader.state.mode = null
    reader.state.onClose = () => {
      if (reader.written === written) reader.write('∫') // sem \mchr, é uma integral
    }
  },
}

// Os valores das propriedades ('on', 'undOvr') vêm como texto
for (const name of [
  'mfPr', 'mradPr', 'mbarPr', 'mboxPr', 'mborderBoxPr', 'meqArrPr', 'mfuncPr', 'mgroupChrPr', 'mlimLowPr',
  'mlimUppPr', 'mmPr', 'mphantPr', 'msPrePr', 'msSubPr', 'msSubSupPr', 'msSupPr', 'mlimLoc', 'mgrow', 'msubHide',
  'msupHide', 'mshp',
]) {
  MATH_WORDS[name] = skip
}

export const MATH_MODES = {
  root: { me: term('√') },
  sequence: {
    mbegChr: captureMark('next'),
    msepChr: captureMark('separator'),
    mendChr: captureMark('end'),
    mchr: captureMark('end'), // o acento vem depois da letra
    me(reader) {
      writeNext(reader)
      reader.state.mode = null
    },
    mmr(reader) {
      writeNext(reader)
      sequence('', ', ', '')(reader)
    },
  },
}
