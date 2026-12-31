/* Números das listas. Os formatos têm os nomes do CSS; sem formato, a lista é decimal. */

const LIST_FORMATS = ['lower-alpha', 'upper-alpha', 'lower-roman', 'upper-roman']

export const isListFormat = (format) => LIST_FORMATS.includes(format)

const ROMAN = [
  [1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'],
  [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i'],
]

function toRoman(value) {
  let text = ''
  let rest = value
  for (const [amount, digits] of ROMAN) {
    text += digits.repeat(Math.floor(rest / amount))
    rest %= amount
  }
  return text
}

/** a…z, aa…zz, aaa…, como o Word e o LibreOffice contam. */
const toLetters = (value) => String.fromCharCode(97 + ((value - 1) % 26)).repeat(Math.min(20, Math.ceil(value / 26)))

/** O número no formato da lista: 3 vira 'c', 'C', 'iii', 'III' ou '3'. */
export function formatNumber(value, format) {
  if (!isListFormat(format) || value < 1 || value > 9999) return String(value)
  const text = format.endsWith('roman') ? toRoman(value) : toLetters(value)
  return format.startsWith('upper') ? text.toUpperCase() : text
}

/** O que vem depois do número: 'a)', mas '1.' e 'i.'. */
export const listSuffix = ({ format }) => (format?.endsWith('alpha') ? ')' : '.')

/** Marcador de um item da lista numerada: '3.', 'c)', 'iii.'. */
export const listMarker = (list, index) => formatNumber(list.start + index, list.format) + listSuffix(list)
