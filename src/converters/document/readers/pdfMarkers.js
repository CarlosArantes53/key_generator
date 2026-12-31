import { formatNumber } from '../numbering'

/* Marcadores de lista como aparecem escritos na página: '•', '☐', '3.', 'b)', '(iv)'. */

export const BULLET = /^[•◦▪▫●○■□‣⁃∙·➢✓✔❖➔➤►▶◆◇☐☑☒]$/
export const CHECKBOX = /^[☐☑☒]$/
export const DASH = /^[-–—*o]$/

const NUMBER = /^\(?(\d{1,3}|[a-z]{1,7})[.)]$/i
const ROMAN = { i: 1, v: 5, x: 10, l: 50, c: 100, d: 500, m: 1000 }

export const romanValue = (text) =>
  [...text.toLowerCase()].map((digit) => ROMAN[digit]).reduce((sum, digit, i, all) => sum + (digit < (all[i + 1] || 0) ? -digit : digit), 0)

/**
 * Leituras possíveis de um número de lista, da mais provável para a menos: 'i.' é o primeiro número
 * romano ou a nona letra. Lista vazia se não for um número.
 */
export function readNumber(text) {
  const digits = NUMBER.exec(text)?.[1]
  if (!digits) return []
  if (/\d/.test(digits)) return [{ value: Number(digits) }]
  const letters = digits.toLowerCase()
  const size = { [letters]: 'lower', [letters.toUpperCase()]: 'upper' }[digits]
  if (!size) return []
  const readings = []
  if (/^[ivxl]+$/.test(letters)) readings.push({ format: `${size}-roman`, value: romanValue(letters) })
  if (/^([a-z])\1?$/.test(letters)) readings.push({ format: `${size}-alpha`, value: 26 * (letters.length - 1) + letters.charCodeAt(0) - 96 })
  return readings.filter(({ format, value }) => formatNumber(value, format) === digits).sort((a, b) => a.value - b.value)
}

const isSame = (a, b) => a.format === b.format && a.value === b.value
const nextOf = ({ format, value }) => ({ format, value: value + 1 })

/** A leitura que continua a contagem que está em `expected`, se houver. */
export const findReading = (readings, expected) => readings.find((reading) => isSame(reading, expected))

/** `b` traz o número que vem depois do que está em `a`? */
export const isNextNumber = (a, b) => a.some((reading) => findReading(b, nextOf(reading)))

/** Leitura do primeiro número de uma lista. O número seguinte, se houver, desfaz a dúvida. */
export const firstReading = (readings, following = []) =>
  readings.find((reading) => findReading(following, nextOf(reading))) || readings[0]
